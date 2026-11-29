import { db } from './db.js';
import type { StreamPoint } from './analytics.js';

export interface WindMeta {
  source: 'open-meteo-15m' | 'open-meteo-hourly' | 'intervals' | 'none';
  avgWindMs: number | null;
  maxGustMs: number | null;
  prevailingDeg: number | null;
  sampleCount: number;
}

interface WindSample {
  ts: number; // UTC ms
  speed: number; // m/s
  gust: number | null; // m/s
  deg: number; // 0..359 meteorological (blowing FROM)
}

interface CachedWindPayload {
  source: 'open-meteo-15m' | 'open-meteo-hourly';
  samples: WindSample[];
}

function parseUtcIso(raw: string): number {
  const s = raw.trim();
  if (!s) return NaN;
  const hasZone = /([Zz]|[+-]\d{2}:?\d{2})$/.test(s);
  return Date.parse(hasZone ? s : `${s}Z`);
}

function computeBearingDeg(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const dLon = toRad(bLng - aLng);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function parseOpenMeteoSeries(block: any): WindSample[] {
  if (!block || !Array.isArray(block.time)) return [];
  const times: string[] = block.time;
  const speeds: any[] = Array.isArray(block.wind_speed_10m) ? block.wind_speed_10m : [];
  const dirs: any[] = Array.isArray(block.wind_direction_10m) ? block.wind_direction_10m : [];
  const gusts: any[] = Array.isArray(block.wind_gusts_10m) ? block.wind_gusts_10m : [];
  const out: WindSample[] = [];
  for (let i = 0; i < times.length; i++) {
    const ts = parseUtcIso(String(times[i] || ''));
    const sp = typeof speeds[i] === 'number' && Number.isFinite(speeds[i]) ? speeds[i] : null;
    const deg = typeof dirs[i] === 'number' && Number.isFinite(dirs[i]) ? dirs[i] : null;
    if (!Number.isFinite(ts) || sp === null || deg === null) continue;
    const g = typeof gusts[i] === 'number' && Number.isFinite(gusts[i]) ? gusts[i] : null;
    out.push({
      ts,
      speed: Math.max(0, sp),
      gust: g !== null ? Math.max(0, g) : null,
      deg: ((deg % 360) + 360) % 360,
    });
  }
  out.sort((a, b) => a.ts - b.ts);
  return out;
}

async function fetchOpenMeteoWind(
  lat: number,
  lng: number,
  startDate: string,
  endDate: string,
  ageDays: number
): Promise<CachedWindPayload | null> {
  const latStr = lat.toFixed(4);
  const lngStr = lng.toFixed(4);

  const tryForecast = async (): Promise<CachedWindPayload | null> => {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${latStr}&longitude=${lngStr}` +
      `&minutely_15=wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&wind_speed_unit=ms&timezone=GMT&start_date=${startDate}&end_date=${endDate}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    const m15 = parseOpenMeteoSeries(json?.minutely_15);
    if (m15.length >= 2) {
      return { source: 'open-meteo-15m', samples: m15 };
    }
    const hr = parseOpenMeteoSeries(json?.hourly);
    if (hr.length >= 1) {
      return { source: 'open-meteo-hourly', samples: hr };
    }
    return null;
  };

  const tryArchive = async (): Promise<CachedWindPayload | null> => {
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${latStr}&longitude=${lngStr}` +
      `&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&wind_speed_unit=ms&timezone=GMT&start_date=${startDate}&end_date=${endDate}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    const hr = parseOpenMeteoSeries(json?.hourly);
    if (hr.length >= 1) {
      return { source: 'open-meteo-hourly', samples: hr };
    }
    return null;
  };

  try {
    if (ageDays <= 5) {
      const f = await tryForecast();
      if (f) return f;
      return await tryArchive();
    } else {
      const a = await tryArchive();
      if (a) return a;
      return await tryForecast();
    }
  } catch {
    return null;
  }
}

function getRunnerBearingAt(points: StreamPoint[], idx: number): number | null {
  const n = points.length;
  let bIdx = Math.max(0, idx - 5);
  while (bIdx > 0 && (points[bIdx].lat == null || points[bIdx].lng == null)) bIdx--;
  let fIdx = Math.min(n - 1, idx + 5);
  while (fIdx < n - 1 && (points[fIdx].lat == null || points[fIdx].lng == null)) fIdx++;

  const pA = points[bIdx];
  const pB = points[fIdx];
  if (pA?.lat != null && pA?.lng != null && pB?.lat != null && pB?.lng != null && bIdx !== fIdx) {
    if (Math.abs(pA.lat - pB.lat) > 1e-6 || Math.abs(pA.lng - pB.lng) > 1e-6) {
      return computeBearingDeg(pA.lat, pA.lng, pB.lat, pB.lng);
    }
  }
  return null;
}

export async function enrichPointsWithWind(
  points: StreamPoint[],
  detail: any,
  _mapData?: any
): Promise<WindMeta> {
  if (points.length === 0) {
    return { source: 'none', avgWindMs: null, maxGustMs: null, prevailingDeg: null, sampleCount: 0 };
  }

  // Representative GPS coordinate (midpoint valid GPS)
  const gpsPts = points.filter((p) => p.lat != null && p.lng != null);
  const midPt = gpsPts.length > 0 ? gpsPts[Math.floor(gpsPts.length / 2)] : null;
  const startRaw = detail?.start_date || detail?.start_date_local || '';
  const startUtcMs = parseUtcIso(String(startRaw));

  let cachedPayload: CachedWindPayload | null = null;

  if (midPt && Number.isFinite(startUtcMs)) {
    const durationSec = Math.max(0, points[points.length - 1]?.t || 0);
    const endUtcMs = startUtcMs + durationSec * 1000;
    const startDate = new Date(startUtcMs - 3600_000).toISOString().slice(0, 10);
    const endDate = new Date(endUtcMs + 3600_000).toISOString().slice(0, 10);
    const ageDays = (Date.now() - startUtcMs) / 86_400_000;
    const cacheKey = `wind-run-v1:${midPt.lat!.toFixed(2)},${midPt.lng!.toFixed(2)}:${startDate}:${endDate}`;

    const row = db
      .prepare('SELECT payload_json, fetched_at FROM weather_cache WHERE cache_key = ?')
      .get(cacheKey) as { payload_json: string; fetched_at: string } | undefined;

    if (row) {
      const cacheAgeMs = Date.now() - Date.parse(row.fetched_at);
      if (ageDays > 3 || cacheAgeMs < 3600_000) {
        try {
          cachedPayload = JSON.parse(row.payload_json) as CachedWindPayload;
        } catch {
          cachedPayload = null;
        }
      }
    }

    if (!cachedPayload) {
      cachedPayload = await fetchOpenMeteoWind(midPt.lat!, midPt.lng!, startDate, endDate, ageDays);
      if (cachedPayload && cachedPayload.samples.length > 0) {
        db.prepare(
          `INSERT INTO weather_cache (cache_key, payload_json, fetched_at)
           VALUES (?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, fetched_at = excluded.fetched_at`
        ).run(cacheKey, JSON.stringify(cachedPayload), new Date().toISOString());
      }
    }
  }

  let source: WindMeta['source'] = 'none';
  let samples: WindSample[] = [];

  if (cachedPayload && cachedPayload.samples.length > 0) {
    source = cachedPayload.source;
    samples = cachedPayload.samples;
  } else if (
    typeof detail?.average_wind_speed === 'number' &&
    typeof detail?.prevailing_wind_deg === 'number' &&
    Number.isFinite(startUtcMs)
  ) {
    source = 'intervals';
    samples = [
      {
        ts: startUtcMs,
        speed: Math.max(0, detail.average_wind_speed),
        gust:
          typeof detail.average_wind_gust === 'number'
            ? Math.max(0, detail.average_wind_gust)
            : null,
        deg: ((detail.prevailing_wind_deg % 360) + 360) % 360,
      },
    ];
  }

  if (samples.length === 0 || !Number.isFinite(startUtcMs)) {
    return { source: 'none', avgWindMs: null, maxGustMs: null, prevailingDeg: null, sampleCount: 0 };
  }

  let sCursor = 0;
  let sumWind = 0;
  let maxGust: number | null = null;
  let sumSin = 0;
  let sumCos = 0;
  let count = 0;
  let lastBearing: number | null = null;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const epochMs = startUtcMs + p.t * 1000;

    while (sCursor < samples.length - 2 && samples[sCursor + 1].ts <= epochMs) {
      sCursor++;
    }

    const s0 = samples[sCursor];
    const s1 = samples[Math.min(samples.length - 1, sCursor + 1)];
    const span = s1.ts - s0.ts;
    const alpha = span > 0 ? Math.max(0, Math.min(1, (epochMs - s0.ts) / span)) : 0;

    const windSpeed = s0.speed + (s1.speed - s0.speed) * alpha;
    const g0 = s0.gust ?? s0.speed;
    const g1 = s1.gust ?? s1.speed;
    const windGust = s0.gust !== null || s1.gust !== null ? g0 + (g1 - g0) * alpha : null;

    // Circular shortest-arc interpolation for wind direction
    const deltaDeg = ((s1.deg - s0.deg + 540) % 360) - 180;
    const windDeg = ((s0.deg + deltaDeg * alpha) % 360 + 360) % 360;

    const bearing: number | null = getRunnerBearingAt(points, i) ?? lastBearing;
    if (bearing !== null) lastBearing = bearing;

    let headwind: number | null = null;
    if (bearing !== null) {
      const windToDeg = (windDeg + 180) % 360;
      headwind = -windSpeed * Math.cos(((windToDeg - bearing) * Math.PI) / 180);
    }

    p.windSpeed = Number(windSpeed.toFixed(2));
    p.windGust = windGust !== null ? Number(windGust.toFixed(2)) : null;
    p.windDeg = Math.round(windDeg) % 360;
    p.headwind = headwind !== null ? Number(headwind.toFixed(2)) : null;

    sumWind += windSpeed;
    if (windGust !== null) {
      maxGust = maxGust === null ? windGust : Math.max(maxGust, windGust);
    }
    const rad = (windDeg * Math.PI) / 180;
    sumSin += Math.sin(rad);
    sumCos += Math.cos(rad);
    count++;
  }

  const prevailingDeg =
    count > 0 ? Math.round(((Math.atan2(sumSin, sumCos) * 180) / Math.PI + 360) % 360) : null;

  return {
    source,
    avgWindMs: count > 0 ? Number((sumWind / count).toFixed(2)) : null,
    maxGustMs: maxGust !== null ? Number(maxGust.toFixed(2)) : null,
    prevailingDeg,
    sampleCount: samples.length,
  };
}
