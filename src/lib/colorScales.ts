import { formatElevation } from './format';
import type { PathColorChannel, StreamPoint, UnitSystem } from '../types/intervals';

export interface ColorStop {
  t: number; // 0..1
  color: [number, number, number];
}

const PACE_RAMP: ColorStop[] = [
  { t: 0.0, color: [56, 189, 248] },   // Easy glacier blue
  { t: 0.35, color: [45, 212, 160] },  // Steady alpine emerald
  { t: 0.65, color: [245, 176, 65] },  // Tempo amber
  { t: 0.85, color: [255, 90, 38] },   // Threshold blaze orange
  { t: 1.0, color: [244, 63, 94] },    // VO2max crimson
];

const HR_RAMP: ColorStop[] = [
  { t: 0.0, color: [100, 116, 139] },  // Z1 slate
  { t: 0.25, color: [56, 189, 248] },  // Z2 cobalt
  { t: 0.5, color: [45, 212, 160] },   // Z3 mint
  { t: 0.72, color: [245, 176, 65] },  // Z4 amber
  { t: 0.88, color: [255, 90, 38] },   // Z5 orange
  { t: 1.0, color: [244, 63, 94] },    // Z6-7 crimson
];

const ALT_RAMP: ColorStop[] = [
  { t: 0.0, color: [34, 150, 128] },   // Valley teal
  { t: 0.4, color: [132, 204, 22] },   // Ridge moss
  { t: 0.72, color: [245, 176, 65] },  // Timberline ochre
  { t: 1.0, color: [248, 243, 232] },  // Summit snow
];

const GRADE_RAMP: ColorStop[] = [
  { t: 0.0, color: [56, 189, 248] },   // Steep descent
  { t: 0.35, color: [45, 212, 160] },  // Gentle descent
  { t: 0.5, color: [226, 232, 240] },  // Flat
  { t: 0.72, color: [245, 176, 65] },  // Uphill
  { t: 1.0, color: [244, 63, 94] },    // Steep climb
];

const WIND_RAMP: ColorStop[] = [
  { t: 0.0, color: [45, 212, 160] },   // Strong tailwind
  { t: 0.25, color: [56, 189, 248] },  // Light tailwind
  { t: 0.5, color: [226, 232, 240] },  // Crosswind / calm
  { t: 0.75, color: [245, 176, 65] },  // Moderate headwind
  { t: 1.0, color: [244, 63, 94] },    // Strong headwind
];

export const HR_ZONE_COLORS = [
  '#64748b', // Z1 Recovery
  '#38bdf8', // Z2 Aerobic
  '#2dd4a0', // Z3 Tempo
  '#f5b041', // Z4 SubThreshold
  '#ff5a26', // Z5 SuperThreshold
  '#f43f5e', // Z6 Aerobic Cap
  '#c026d3', // Z7 Anaerobic
];

function lerpRampRgb(t: number, ramp: ColorStop[]): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < ramp.length - 1; i++) {
    const a = ramp[i];
    const b = ramp[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const f = (clamped - a.t) / (b.t - a.t || 1);
      const r = Math.round(a.color[0] + (b.color[0] - a.color[0]) * f);
      const g = Math.round(a.color[1] + (b.color[1] - a.color[1]) * f);
      const bl = Math.round(a.color[2] + (b.color[2] - a.color[2]) * f);
      return [r, g, bl];
    }
  }
  const last = ramp[ramp.length - 1].color;
  return [last[0], last[1], last[2]];
}

function lerpRamp(t: number, ramp: ColorStop[]): string {
  const [r, g, b] = lerpRampRgb(t, ramp);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Maps signed headwind (m/s, +headwind / -tailwind) onto WIND_RAMP RGB.
 */
export function sampleWindColorRgb(headwindMs: number, maxAbsMs = 4): [number, number, number] {
  const maxAbs = Math.max(1, maxAbsMs);
  const t = (headwindMs + maxAbs) / (2 * maxAbs);
  return lerpRampRgb(t, WIND_RAMP);
}

export interface ChannelRange {
  min: number;
  max: number;
  label: string;
  lowLabel: string;
  highLabel: string;
  gradientCss: string;
}

export function computeChannelRange(
  points: StreamPoint[],
  channel: PathColorChannel,
  units: UnitSystem = 'metric'
): ChannelRange {
  const vals: number[] = [];
  for (const p of points) {
    const v = getChannelValue(p, channel);
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const p5 = vals.length > 0 ? vals[Math.floor(vals.length * 0.05)] : 0;
  const p95 = vals.length > 0 ? vals[Math.floor(vals.length * 0.95)] : 1;

  switch (channel) {
    case 'pace':
      return {
        min: Math.max(1.8, p5),
        max: Math.max(p5 + 0.6, p95),
        label: 'Pace',
        lowLabel: 'Easy',
        highLabel: 'Fast',
        gradientCss: 'linear-gradient(90deg, #38bdf8, #2dd4a0, #f5b041, #ff5a26, #f43f5e)',
      };
    case 'gap':
      return {
        min: Math.max(1.8, p5),
        max: Math.max(p5 + 0.6, p95),
        label: 'Grade-Adj Pace (GAP)',
        lowLabel: 'Easy',
        highLabel: 'Fast',
        gradientCss: 'linear-gradient(90deg, #38bdf8, #2dd4a0, #f5b041, #ff5a26, #f43f5e)',
      };
    case 'hr':
      return {
        min: Math.max(100, p5),
        max: Math.max(p5 + 15, p95),
        label: 'Heart Rate',
        lowLabel: `${Math.round(Math.max(100, p5))} bpm`,
        highLabel: `${Math.round(Math.max(p5 + 15, p95))} bpm`,
        gradientCss: 'linear-gradient(90deg, #64748b, #38bdf8, #2dd4a0, #f5b041, #ff5a26, #f43f5e)',
      };
    case 'hrZone':
      return {
        min: 1,
        max: 7,
        label: 'HR Zones',
        lowLabel: 'Z1 Recovery',
        highLabel: 'Z7 Max',
        gradientCss: 'linear-gradient(90deg, #64748b, #38bdf8, #2dd4a0, #f5b041, #ff5a26, #f43f5e, #c026d3)',
      };
    case 'altitude':
      return {
        min: p5,
        max: Math.max(p5 + 5, p95),
        label: 'Elevation',
        lowLabel: formatElevation(p5, units),
        highLabel: formatElevation(Math.max(p5 + 5, p95), units),
        gradientCss: 'linear-gradient(90deg, #229680, #84cc16, #f5b041, #f8f3e8)',
      };
    case 'grade':
      return {
        min: -8,
        max: 8,
        label: 'Gradient',
        lowLabel: '-8% Descent',
        highLabel: '+8% Climb',
        gradientCss: 'linear-gradient(90deg, #38bdf8, #2dd4a0, #e2e8f0, #f5b041, #f43f5e)',
      };
    case 'cadence':
      return {
        min: Math.max(145, p5),
        max: Math.max(p5 + 15, p95),
        label: 'Cadence',
        lowLabel: `${Math.round(Math.max(145, p5))} spm`,
        highLabel: `${Math.round(Math.max(p5 + 15, p95))} spm`,
        gradientCss: 'linear-gradient(90deg, #38bdf8, #2dd4a0, #f5b041, #ff5a26)',
      };
    case 'watts':
      return {
        min: Math.max(100, p5),
        max: Math.max(p5 + 40, p95),
        label: 'Power',
        lowLabel: `${Math.round(Math.max(100, p5))} W`,
        highLabel: `${Math.round(Math.max(p5 + 40, p95))} W`,
        gradientCss: 'linear-gradient(90deg, #38bdf8, #2dd4a0, #f5b041, #ff5a26, #f43f5e)',
      };
    case 'wind': {
      const maxAbs = Math.max(4, ...vals.map((v) => Math.abs(v)));
      return {
        min: -maxAbs,
        max: maxAbs,
        label: 'Wind (Head/Tail)',
        lowLabel: 'Tailwind',
        highLabel: 'Headwind',
        gradientCss: 'linear-gradient(90deg, #2dd4a0, #38bdf8, #e2e8f0, #f5b041, #f43f5e)',
      };
    }
  }
}

export function getChannelValue(p: StreamPoint, channel: PathColorChannel): number | null {
  switch (channel) {
    case 'pace':
      return p.speed;
    case 'gap':
      return p.gapSpeed;
    case 'hr':
      return p.hr;
    case 'hrZone':
      return p.hrZone;
    case 'altitude':
      return p.alt;
    case 'grade':
      return p.grade;
    case 'cadence':
      return p.cadence;
    case 'watts':
      return p.watts;
    case 'wind':
      return p.headwind ?? null;
  }
}

export function getPointColor(
  p: StreamPoint,
  channel: PathColorChannel,
  range: ChannelRange
): string {
  const val = getChannelValue(p, channel);
  if (val === null) return '#94a3b8';
  if (channel === 'hrZone') {
    const idx = Math.max(0, Math.min(HR_ZONE_COLORS.length - 1, Math.round(val) - 1));
    return HR_ZONE_COLORS[idx];
  }
  const t = (val - range.min) / (range.max - range.min || 1);
  if (channel === 'altitude') return lerpRamp(t, ALT_RAMP);
  if (channel === 'grade') return lerpRamp(t, GRADE_RAMP);
  if (channel === 'wind') return lerpRamp(t, WIND_RAMP);
  if (channel === 'hr') return lerpRamp(t, HR_RAMP);
  return lerpRamp(t, PACE_RAMP);
}
