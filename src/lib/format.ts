import type { UnitSystem } from '../types/intervals';

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

export function formatDistance(meters: number | null | undefined, units: UnitSystem, decimals = 2): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    return `${(meters / METERS_PER_MILE).toFixed(decimals)} mi`;
  }
  return `${(meters / 1000).toFixed(decimals)} km`;
}

export function formatDistanceValue(meters: number | null | undefined, units: UnitSystem, decimals = 2): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  return units === 'imperial'
    ? (meters / METERS_PER_MILE).toFixed(decimals)
    : (meters / 1000).toFixed(decimals);
}

export function formatElevation(meters: number | null | undefined, units: UnitSystem, withSign = false): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  const val = units === 'imperial' ? Math.round(meters * FEET_PER_METER) : Math.round(meters);
  const unit = units === 'imperial' ? 'ft' : 'm';
  const sign = withSign && val > 0 ? '+' : '';
  return `${sign}${val.toLocaleString()} ${unit}`;
}

export function formatPaceFromSpeed(speedMs: number | null | undefined, units: UnitSystem, withUnit = true): string {
  if (speedMs == null || !Number.isFinite(speedMs) || speedMs <= 0.35) return '—';
  const secPerUnit = units === 'imperial' ? METERS_PER_MILE / speedMs : 1000 / speedMs;
  if (secPerUnit > 1800) return '—';
  const m = Math.floor(secPerUnit / 60);
  const s = Math.round(secPerUnit % 60);
  const formatted = s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
  return withUnit ? `${formatted} /${units === 'imperial' ? 'mi' : 'km'}` : formatted;
}

export function formatPaceFromSecKm(secPerKm: number | null | undefined, units: UnitSystem, withUnit = true): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const secPerUnit = units === 'imperial' ? secPerKm * 1.609344 : secPerKm;
  const m = Math.floor(secPerUnit / 60);
  const s = Math.round(secPerUnit % 60);
  const formatted = s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
  return withUnit ? `${formatted} /${units === 'imperial' ? 'mi' : 'km'}` : formatted;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatHoursMins(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatCadence(rawCadence: number | null | undefined): string {
  if (rawCadence == null || !Number.isFinite(rawCadence) || rawCadence <= 0) return '—';
  const spm = rawCadence < 120 ? Math.round(rawCadence * 2) : Math.round(rawCadence);
  return `${spm} spm`;
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

export function formatDateDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatWindSpeed(
  speedMs: number | null | undefined,
  units: UnitSystem,
  withUnit = true
): string {
  if (speedMs == null || !Number.isFinite(speedMs)) return '—';
  const val = units === 'imperial' ? speedMs * 2.23694 : speedMs * 3.6;
  const rounded = val >= 10 ? Math.round(val).toString() : val.toFixed(1);
  if (!withUnit) return rounded;
  return `${rounded} ${units === 'imperial' ? 'mph' : 'km/h'}`;
}

const COMPASS_16 = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
];

export function formatCompassDir(deg: number | null | undefined): string {
  if (deg == null || !Number.isFinite(deg)) return '—';
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_16[Math.round(norm / 22.5) % 16];
}

export function formatTemperature(
  tempC: number | null | undefined,
  units: UnitSystem,
  decimals = 0
): string {
  if (tempC == null || !Number.isFinite(tempC)) return '—';
  const val = units === 'imperial' ? (tempC * 9) / 5 + 32 : tempC;
  const formatted = decimals === 0 ? String(Math.round(val)) : val.toFixed(decimals);
  return `${formatted}°${units === 'imperial' ? 'F' : 'C'}`;
}

export function formatWindSpeedKmh(
  speedKmh: number | null | undefined,
  units: UnitSystem
): string {
  if (speedKmh == null || !Number.isFinite(speedKmh)) return '—';
  const val = units === 'imperial' ? speedKmh * 0.621371 : speedKmh;
  return `${Math.round(val)} ${units === 'imperial' ? 'mph' : 'km/h'}`;
}

export function formatStride(meters: number | null | undefined, units: UnitSystem): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    return `${(meters * FEET_PER_METER).toFixed(2)} ft`;
  }
  return `${meters.toFixed(2)} m`;
}

export function formatClimbDensity(elevPerKm: number | null | undefined, units: UnitSystem): string {
  if (elevPerKm == null || !Number.isFinite(elevPerKm)) return '—';
  if (units === 'imperial') {
    return `${Math.round(elevPerKm * FEET_PER_METER * 1.609344)} ft/mi`;
  }
  return `${Math.round(elevPerKm)} m/km`;
}

export function formatSplitDelta(deltaSecPerKm: number | null | undefined, units: UnitSystem): string {
  if (deltaSecPerKm == null || !Number.isFinite(deltaSecPerKm)) return '—';
  if (units === 'imperial') {
    return `${Math.round(deltaSecPerKm * 1.609344)}s/mi`;
  }
  return `${Math.round(deltaSecPerKm)}s/km`;
}

export function formatCovariateForUnits(
  rawUnit: string,
  units: UnitSystem,
  rawVal?: number | null,
  shortLabel?: string,
  label?: string
): {
  unit: string;
  value: number | null;
  shortLabel: string;
  label: string;
} {
  let unit = rawUnit;
  let value = rawVal ?? null;
  let nextShort = shortLabel ?? '';
  let nextLabel = label ?? '';

  if (units === 'imperial') {
    if (rawUnit === 'km') {
      unit = 'mi';
      if (value != null && Number.isFinite(value)) value = Number((value * 0.621371).toFixed(1));
      nextShort = nextShort.replace(/\bkm\b/gi, 'mi');
      nextLabel = nextLabel.replace(/\bkm\b/gi, 'mi');
    } else if (rawUnit === '°C') {
      unit = '°F';
      if (value != null && Number.isFinite(value)) value = Number(((value * 9) / 5 + 32).toFixed(1));
      nextShort = nextShort.replace(/°C/g, '°F');
      nextLabel = nextLabel.replace(/°C/g, '°F');
    } else if (rawUnit === 'm/s') {
      unit = 'mph';
      if (value != null && Number.isFinite(value)) value = Number((value * 2.23694).toFixed(1));
      nextShort = nextShort.replace(/\bm\/s\b/gi, 'mph');
      nextLabel = nextLabel.replace(/\bm\/s\b/gi, 'mph');
    }
  }

  return { unit, value, shortLabel: nextShort, label: nextLabel };
}

export function formatPatternTextForUnits(text: string, units: UnitSystem): string {
  if (units !== 'imperial' || !text) return text;
  let out = text
    .replace(/\b48h Max km\b/gi, '48h Max mi')
    .replace(/Temp \(°C\)/g, 'Temp (°F)');

  out = out.replace(
    /(-?\d+(?:\.\d+)?)(?:(\s*[–-]\s*)(-?\d+(?:\.\d+)?))?\s*km\b/gi,
    (_m, a, sep, b) => {
      const ca = (Number(a) * 0.621371).toFixed(1);
      if (b !== undefined) {
        const cb = (Number(b) * 0.621371).toFixed(1);
        return `${ca}${sep}${cb} mi`;
      }
      return `${ca} mi`;
    }
  );

  out = out.replace(
    /(-?\d+(?:\.\d+)?)(?:(\s*[–-]\s*)(-?\d+(?:\.\d+)?))?\s*°C\b/g,
    (_m, a, sep, b) => {
      const ca = ((Number(a) * 9) / 5 + 32).toFixed(1);
      if (b !== undefined) {
        const cb = ((Number(b) * 9) / 5 + 32).toFixed(1);
        return `${ca}${sep}${cb} °F`;
      }
      return `${ca} °F`;
    }
  );

  out = out.replace(
    /(-?\d+(?:\.\d+)?)(?:(\s*[–-]\s*)(-?\d+(?:\.\d+)?))?\s*m\/s\b/g,
    (_m, a, sep, b) => {
      const ca = (Number(a) * 2.23694).toFixed(1);
      if (b !== undefined) {
        const cb = (Number(b) * 2.23694).toFixed(1);
        return `${ca}${sep}${cb} mph`;
      }
      return `${ca} mph`;
    }
  );

  return out;
}
