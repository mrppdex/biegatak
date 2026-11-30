import { db, getConfig, isAdminContext, setConfig } from './db.js';
import {
  buildDerivedStreams,
  computeSplits,
  detectClimbs,
  matchPlannedWorkoutTargets,
  computeRunBadges,
} from './analytics.js';
import { enrichPointsWithWind } from './wind.js';

const BASE_URL = 'https://intervals.icu/api/v1';

export function getCredentials(): { athleteId: string; apiKey: string } {
  const admin = isAdminContext();
  const athleteId =
    getConfig('athlete_id') || (admin ? process.env.INTERVALS_ATHLETE_ID || '' : '');
  const apiKey =
    getConfig('api_key') || (admin ? process.env.INTERVALS_API_KEY || '' : '');
  return { athleteId, apiKey };
}

async function icuRequest<T = any>(
  endpoint: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: any } = {}
): Promise<T> {
  const { apiKey } = getCredentials();
  if (!apiKey) {
    throw new Error('Intervals.icu API key is not configured');
  }
  const method = options.method || 'GET';
  const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`).toString('base64');
  const headers: Record<string, string> = {
    Authorization: auth,
    Accept: 'application/json',
  };
  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify(options.body);
  }
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: bodyStr,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Intervals.icu API ${res.status} on ${method} ${endpoint}: ${body.slice(0, 200)}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

async function icuFetch<T = any>(endpoint: string): Promise<T> {
  return icuRequest<T>(endpoint, { method: 'GET' });
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function syncOverview() {
  const { athleteId } = getCredentials();
  if (!athleteId) throw new Error('Intervals.icu Athlete ID is not configured');

  const now = new Date();
  const future30 = new Date(now);
  future30.setDate(future30.getDate() + 30);
  const future90 = new Date(now);
  future90.setDate(future90.getDate() + 90);
  const past365 = new Date(now);
  past365.setFullYear(past365.getFullYear() - 1);

  const [athlete, activities, events, wellness, paceCurves, gear] = await Promise.all([
    icuFetch<any>(`/athlete/${athleteId}`),
    icuFetch<any[]>(`/athlete/${athleteId}/activities?oldest=2018-01-01&newest=${formatDate(future30)}`),
    icuFetch<any[]>(`/athlete/${athleteId}/events?oldest=2024-01-01&newest=${formatDate(future90)}`).catch(() => []),
    icuFetch<any[]>(`/athlete/${athleteId}/wellness?oldest=2024-01-01&newest=${formatDate(future30)}`).catch(() => []),
    icuFetch<any>(`/athlete/${athleteId}/pace-curves?type=Run&curves=all`).catch(() => null),
    icuFetch<any[]>(`/athlete/${athleteId}/gear`).catch(() => []),
  ]);

  // Strip sensitive fields from stored athlete JSON
  const safeAthlete = { ...athlete };
  delete safeAthlete.icu_api_key;
  delete safeAthlete.icu_friend_invite_token;

  db.exec('BEGIN');
  try {
    setConfig('athlete_json', JSON.stringify(safeAthlete));
    if (paceCurves) setConfig('pace_curves_json', JSON.stringify(paceCurves));
    setConfig('gear_json', JSON.stringify(Array.isArray(gear) ? gear : []));
    setConfig('last_sync_at', new Date().toISOString());

    const insertAct = db.prepare(`
      INSERT INTO activities (
        id, start_date_local, type, name, distance, moving_time, elapsed_time,
        total_elevation_gain, average_speed, gap, average_heartrate, max_heartrate,
        average_cadence, average_stride, icu_training_load, icu_ctl, icu_atl,
        compliance, paired_event_id, has_gps, summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        start_date_local=excluded.start_date_local,
        type=excluded.type,
        name=excluded.name,
        distance=excluded.distance,
        moving_time=excluded.moving_time,
        elapsed_time=excluded.elapsed_time,
        total_elevation_gain=excluded.total_elevation_gain,
        average_speed=excluded.average_speed,
        gap=excluded.gap,
        average_heartrate=excluded.average_heartrate,
        max_heartrate=excluded.max_heartrate,
        average_cadence=excluded.average_cadence,
        average_stride=excluded.average_stride,
        icu_training_load=excluded.icu_training_load,
        icu_ctl=excluded.icu_ctl,
        icu_atl=excluded.icu_atl,
        compliance=excluded.compliance,
        paired_event_id=excluded.paired_event_id,
        has_gps=excluded.has_gps,
        summary_json=excluded.summary_json
    `);

    if (Array.isArray(activities)) {
      for (const a of activities) {
        if (!a?.id) continue;
        const hasGps = Array.isArray(a.stream_types) && a.stream_types.includes('latlng') ? 1 : 0;
        insertAct.run(
          a.id,
          a.start_date_local || a.start_date || '',
          a.type || 'Unknown',
          a.name || a.type || 'Activity',
          a.distance ?? null,
          a.moving_time ?? null,
          a.elapsed_time ?? null,
          a.total_elevation_gain ?? null,
          a.average_speed ?? null,
          a.gap ?? null,
          a.average_heartrate ?? null,
          a.max_heartrate ?? null,
          a.average_cadence ?? null,
          a.average_stride ?? null,
          a.icu_training_load ?? null,
          a.icu_ctl ?? null,
          a.icu_atl ?? null,
          a.compliance ?? null,
          a.paired_event_id ?? null,
          hasGps,
          JSON.stringify(a)
        );
      }
    }

    const insertEv = db.prepare(`
      INSERT INTO events (id, start_date_local, category, type, name, paired_activity_id, event_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        start_date_local=excluded.start_date_local,
        category=excluded.category,
        type=excluded.type,
        name=excluded.name,
        paired_activity_id=excluded.paired_activity_id,
        event_json=excluded.event_json
    `);

    if (Array.isArray(events)) {
      for (const e of events) {
        if (!e?.id) continue;
        insertEv.run(
          e.id,
          e.start_date_local || '',
          e.category || 'NOTE',
          e.type || null,
          e.name || null,
          e.paired_activity_id || null,
          JSON.stringify(e)
        );
      }
    }

    const insertWell = db.prepare(`
      INSERT INTO wellness (id, ctl, atl, ramp_rate, resting_hr, hrv, sleep_secs, sleep_score, weight, wellness_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        ctl=excluded.ctl,
        atl=excluded.atl,
        ramp_rate=excluded.ramp_rate,
        resting_hr=excluded.resting_hr,
        hrv=excluded.hrv,
        sleep_secs=excluded.sleep_secs,
        sleep_score=excluded.sleep_score,
        weight=excluded.weight,
        wellness_json=excluded.wellness_json
    `);

    if (Array.isArray(wellness)) {
      for (const w of wellness) {
        if (!w?.id) continue;
        insertWell.run(
          w.id,
          w.ctl ?? null,
          w.atl ?? null,
          w.rampRate ?? null,
          w.restingHR ?? null,
          w.hrv ?? null,
          w.sleepSecs ?? null,
          w.sleepScore ?? null,
          w.weight ?? null,
          JSON.stringify(w)
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    athlete: safeAthlete.name || athleteId,
    activitiesCount: Array.isArray(activities) ? activities.length : 0,
    eventsCount: Array.isArray(events) ? events.length : 0,
    wellnessCount: Array.isArray(wellness) ? wellness.length : 0,
  };
}

function simplifyLatLngs(latlngs: any[], maxPoints = 140): [number, number][] {
  const valid: [number, number][] = [];
  for (const pt of latlngs) {
    if (Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
      // GeoJSON order: [lng, lat]
      valid.push([Number(pt[1].toFixed(5)), Number(pt[0].toFixed(5))]);
    }
  }
  if (valid.length <= maxPoints) return valid;
  const step = (valid.length - 1) / (maxPoints - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(valid[Math.round(i * step)]);
  }
  return out;
}

export async function syncRoutePolylines(limit = 35): Promise<{ fetched: number; totalCached: number }> {
  const missing = db
    .prepare(
      `SELECT a.id, a.start_date_local, a.type, a.name, a.distance, a.moving_time,
              a.average_speed, a.average_heartrate, a.total_elevation_gain
       FROM activities a
       LEFT JOIN route_polylines r ON r.activity_id = a.id
       WHERE a.has_gps = 1 AND r.activity_id IS NULL
         AND a.type IN ('Run', 'TrailRun', 'VirtualRun', 'Track', 'Walk', 'Hike')
       ORDER BY a.start_date_local DESC
       LIMIT ?`
    )
    .all(limit) as any[];

  let fetched = 0;
  const insertRoute = db.prepare(`
    INSERT INTO route_polylines (
      activity_id, start_date_local, type, name, distance, moving_time,
      average_speed, average_heartrate, total_elevation_gain, coords_json, bounds_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      coords_json=excluded.coords_json,
      bounds_json=excluded.bounds_json
  `);

  // Fetch in small parallel batches of 5 to stay friendly to Intervals.icu rate limits
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    await Promise.all(
      batch.map(async (act) => {
        try {
          const mapData = await icuFetch<any>(`/activity/${act.id}/map`);
          if (mapData?.latlngs && Array.isArray(mapData.latlngs)) {
            const coords = simplifyLatLngs(mapData.latlngs, 140);
            if (coords.length >= 2) {
              insertRoute.run(
                act.id,
                act.start_date_local,
                act.type,
                act.name,
                act.distance,
                act.moving_time,
                act.average_speed,
                act.average_heartrate,
                act.total_elevation_gain,
                JSON.stringify(coords),
                JSON.stringify(mapData.bounds || null)
              );
              fetched++;
            }
          }
        } catch {
          // Ignore individual map failures (e.g. indoor/corrupt GPS)
        }
      })
    );
  }

  const countRow = db.prepare('SELECT COUNT(*) as c FROM route_polylines').get() as { c: number };
  return { fetched, totalCached: countRow.c };
}

export async function getActivityBundle(activityId: string, forceRefresh = false) {
  let cached = !forceRefresh
    ? (db
        .prepare('SELECT detail_json, streams_json, map_json, fetched_at FROM activity_details WHERE activity_id = ?')
        .get(activityId) as any)
    : null;

  let detail: any;
  let streams: any[];
  let mapData: any;

  if (cached) {
    detail = JSON.parse(cached.detail_json);
    streams = JSON.parse(cached.streams_json);
    mapData = cached.map_json ? JSON.parse(cached.map_json) : null;
  } else {
    const [d, s, m] = await Promise.all([
      icuFetch<any>(`/activity/${activityId}?intervals=true`),
      icuFetch<any[]>(`/activity/${activityId}/streams`).catch(() => []),
      icuFetch<any>(`/activity/${activityId}/map`).catch(() => null),
    ]);
    detail = d;
    streams = Array.isArray(s) ? s : [];
    mapData = m;

    db.prepare(
      `INSERT INTO activity_details (activity_id, detail_json, streams_json, map_json, fetched_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(activity_id) DO UPDATE SET
         detail_json=excluded.detail_json,
         streams_json=excluded.streams_json,
         map_json=excluded.map_json,
         fetched_at=excluded.fetched_at`
    ).run(
      activityId,
      JSON.stringify(detail),
      JSON.stringify(streams),
      JSON.stringify(mapData),
      new Date().toISOString()
    );

    // Also populate route_polylines if GPS exists
    if (mapData?.latlngs && Array.isArray(mapData.latlngs)) {
      const coords = simplifyLatLngs(mapData.latlngs, 140);
      if (coords.length >= 2) {
        db.prepare(
          `INSERT INTO route_polylines (
             activity_id, start_date_local, type, name, distance, moving_time,
             average_speed, average_heartrate, total_elevation_gain, coords_json, bounds_json
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(activity_id) DO UPDATE SET coords_json=excluded.coords_json, bounds_json=excluded.bounds_json`
        ).run(
          detail.id,
          detail.start_date_local || '',
          detail.type || 'Run',
          detail.name || 'Run',
          detail.distance ?? null,
          detail.moving_time ?? null,
          detail.average_speed ?? null,
          detail.average_heartrate ?? null,
          detail.total_elevation_gain ?? null,
          JSON.stringify(coords),
          JSON.stringify(mapData.bounds || null)
        );
      }
    }
  }

  // Resolve paired event if present
  let pairedEvent: any = null;
  if (detail?.paired_event_id) {
    const evRow = db
      .prepare('SELECT event_json FROM events WHERE id = ?')
      .get(detail.paired_event_id) as { event_json: string } | undefined;
    if (evRow) {
      pairedEvent = JSON.parse(evRow.event_json);
    } else {
      const { athleteId } = getCredentials();
      try {
        pairedEvent = await icuFetch<any>(`/athlete/${athleteId}/events/${detail.paired_event_id}`);
      } catch {
        pairedEvent = null;
      }
    }
  }

  const athleteJson = getConfig('athlete_json');
  const athlete = athleteJson ? JSON.parse(athleteJson) : null;
  const runSettings = athlete?.sportSettings?.find((s: any) => s.types?.includes('Run'));

  const points = buildDerivedStreams(streams, detail, runSettings);
  const windMeta = await enrichPointsWithWind(points, detail, mapData);
  const splitsKm = computeSplits(points, 1000);
  const splitsMi = computeSplits(points, 1609.344);
  const climbs = detectClimbs(points);
  const plannedTargets = matchPlannedWorkoutTargets(pairedEvent, points, detail, runSettings);
  const badges = computeRunBadges(points, detail);

  // Enrich icu_intervals with start/end coordinates for 3D map pins
  const intervals = Array.isArray(detail?.icu_intervals)
    ? detail.icu_intervals.map((iv: any, idx: number) => {
        const sIdx = Math.max(0, Math.min(points.length - 1, iv.start_index ?? 0));
        const eIdx = Math.max(0, Math.min(points.length - 1, iv.end_index ?? sIdx));
        const sp = points[sIdx];
        const ep = points[eIdx];
        return {
          ...iv,
          seq: idx + 1,
          startCoord: sp?.lng != null && sp?.lat != null ? [sp.lng, sp.lat] : null,
          endCoord: ep?.lng != null && ep?.lat != null ? [ep.lng, ep.lat] : null,
        };
      })
    : [];

  return {
    activity: detail,
    pairedEvent,
    runSettings,
    points,
    splitsKm,
    splitsMi,
    climbs,
    intervals,
    plannedTargets,
    badges,
    bounds: mapData?.bounds || null,
    weather: mapData?.weather || null,
    windMeta,
  };
}

function upsertEventRow(e: any) {
  if (!e?.id) return;
  db.prepare(`
    INSERT INTO events (id, start_date_local, category, type, name, paired_activity_id, event_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      start_date_local=excluded.start_date_local,
      category=excluded.category,
      type=excluded.type,
      name=excluded.name,
      paired_activity_id=excluded.paired_activity_id,
      event_json=excluded.event_json
  `).run(
    e.id,
    e.start_date_local || '',
    e.category || 'WORKOUT',
    e.type || null,
    e.name || null,
    e.paired_activity_id || null,
    JSON.stringify(e)
  );
}

export interface UpsertWorkoutInput {
  start_date_local: string;
  category?: 'WORKOUT';
  type?: string;
  name: string;
  description: string;
  external_id?: string;
}

/**
 * Approval-gated write helper: upserts planned workouts to Intervals.icu and
 * syncs the returned rows into local SQLite `events`.
 */
export async function upsertPlannedWorkouts(workouts: UpsertWorkoutInput[]): Promise<any[]> {
  const { athleteId } = getCredentials();
  if (!athleteId) throw new Error('Intervals.icu Athlete ID is not configured');
  const payload = workouts.map((w) => ({
    category: w.category || 'WORKOUT',
    type: w.type || 'Run',
    start_date_local: w.start_date_local,
    name: w.name,
    description: w.description,
    ...(w.external_id ? { external_id: w.external_id } : {}),
  }));
  const created = await icuRequest<any[]>(
    `/athlete/${athleteId}/events/bulk?upsert=true`,
    { method: 'POST', body: payload }
  );
  if (Array.isArray(created)) {
    for (const ev of created) upsertEventRow(ev);
    return created;
  }
  return [];
}

/**
 * Approval-gated write helper: updates a single planned event on Intervals.icu
 * and updates local SQLite `events`.
 */
export async function updatePlannedEvent(
  eventId: number,
  patch: Record<string, any>
): Promise<any> {
  const { athleteId } = getCredentials();
  if (!athleteId) throw new Error('Intervals.icu Athlete ID is not configured');
  const existingRow = db
    .prepare('SELECT event_json FROM events WHERE id = ?')
    .get(eventId) as { event_json: string } | undefined;
  const existing = existingRow
    ? JSON.parse(existingRow.event_json)
    : await icuFetch<any>(`/athlete/${athleteId}/events/${eventId}`);
  const merged = {
    ...existing,
    ...patch,
    id: eventId,
  };
  const updated = await icuRequest<any>(
    `/athlete/${athleteId}/events/${eventId}`,
    { method: 'PUT', body: merged }
  );
  upsertEventRow(updated || merged);
  return updated || merged;
}

/**
 * Approval-gated write helper: deletes a planned event from Intervals.icu
 * and removes it from local SQLite `events`.
 */
export async function deletePlannedEvent(eventId: number): Promise<void> {
  const { athleteId } = getCredentials();
  if (!athleteId) throw new Error('Intervals.icu Athlete ID is not configured');
  await icuRequest<void>(`/athlete/${athleteId}/events/${eventId}`, {
    method: 'DELETE',
  });
  db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
}
