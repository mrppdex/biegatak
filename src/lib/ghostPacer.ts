import type { ActivityBundle, StreamPoint } from '../types/intervals';

export interface GhostSegment {
  label: string;
  startT: number;
  endT: number;
  startD: number;
  endD: number;
  paceSecKm: number;
  speedMs: number;
}

export interface GhostSchedule {
  mode: 'workout' | 'constant';
  segments: GhostSegment[];
  fallbackPaceSecKm: number;
}

export interface GhostEvaluation {
  index: number;
  point: StreamPoint;
  distanceM: number;
  paceSecKm: number;
  segmentLabel: string | null;
}

const clampPace = (secKm: number) => Math.max(150, Math.min(720, secKm));

/**
 * Builds a step-by-step Ghost Pacer schedule from Intervals.icu planned workout steps.
 * Falls back to a constant-pace ghost when no structured workout is paired.
 */
export function buildGhostSchedule(
  bundle: ActivityBundle,
  baseConstantPaceSecKm: number,
  offsetSecKm: number
): GhostSchedule {
  const defaultAvgPace =
    bundle.activity.average_speed && bundle.activity.average_speed > 0.4
      ? 1000 / bundle.activity.average_speed
      : baseConstantPaceSecKm;

  if (!bundle.plannedTargets || bundle.plannedTargets.length === 0) {
    const paceSecKm = clampPace(baseConstantPaceSecKm + offsetSecKm);
    return {
      mode: 'constant',
      segments: [],
      fallbackPaceSecKm: paceSecKm,
    };
  }

  const segments: GhostSegment[] = [];
  let cursorT = 0;
  let cursorD = 0;

  for (const step of bundle.plannedTargets) {
    let baseStepPace = defaultAvgPace;

    if (step.targetType === 'pace' && step.targetMin != null && step.targetMax != null) {
      baseStepPace = (step.targetMin + step.targetMax) / 2;
    } else if (
      step.plannedDistance != null &&
      step.plannedDistance > 0 &&
      step.plannedDuration != null &&
      step.plannedDuration > 0
    ) {
      baseStepPace = (step.plannedDuration / step.plannedDistance) * 1000;
    } else if (step.actualSpeed != null && step.actualSpeed > 0.4) {
      baseStepPace = 1000 / step.actualSpeed;
    }

    const paceSecKm = clampPace(baseStepPace + offsetSecKm);
    const speedMs = 1000 / paceSecKm;

    let durationSec: number;
    if (step.plannedDistance != null && step.plannedDistance > 0 && step.targetType !== 'pace') {
      durationSec = step.plannedDistance / speedMs;
    } else if (step.plannedDuration != null && step.plannedDuration > 0) {
      durationSec = step.plannedDuration;
    } else if (step.plannedDistance != null && step.plannedDistance > 0) {
      durationSec = step.plannedDistance / speedMs;
    } else {
      durationSec = Math.max(1, step.actualDuration || 60);
    }

    const distM = durationSec * speedMs;
    segments.push({
      label: step.label,
      startT: cursorT,
      endT: cursorT + durationSec,
      startD: cursorD,
      endD: cursorD + distM,
      paceSecKm: Math.round(paceSecKm),
      speedMs,
    });

    cursorT += durationSec;
    cursorD += distM;
  }

  const lastPace = segments[segments.length - 1]?.paceSecKm ?? clampPace(defaultAvgPace + offsetSecKm);
  return {
    mode: 'workout',
    segments,
    fallbackPaceSecKm: lastPace,
  };
}

export function evaluateGhostAtTime(
  schedule: GhostSchedule,
  points: StreamPoint[],
  elapsedSec: number
): GhostEvaluation | null {
  if (points.length === 0) return null;

  let distanceM = 0;
  let paceSecKm = schedule.fallbackPaceSecKm;
  let segmentLabel: string | null = null;

  if (schedule.mode === 'constant' || schedule.segments.length === 0) {
    const speedMs = 1000 / Math.max(120, schedule.fallbackPaceSecKm);
    distanceM = Math.max(0, elapsedSec) * speedMs;
    paceSecKm = Math.round(schedule.fallbackPaceSecKm);
  } else {
    const t = Math.max(0, elapsedSec);
    const lastSeg = schedule.segments[schedule.segments.length - 1];

    if (t >= lastSeg.endT) {
      const extraT = t - lastSeg.endT;
      distanceM = lastSeg.endD + extraT * lastSeg.speedMs;
      paceSecKm = lastSeg.paceSecKm;
      segmentLabel = lastSeg.label;
    } else {
      for (const seg of schedule.segments) {
        if (t <= seg.endT) {
          const dt = Math.max(0, t - seg.startT);
          distanceM = seg.startD + dt * seg.speedMs;
          paceSecKm = seg.paceSecKm;
          segmentLabel = seg.label;
          break;
        }
      }
    }
  }

  // Binary search stream point closest to ghost distanceM
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].d < distanceM) lo = mid + 1;
    else hi = mid;
  }

  return {
    index: lo,
    point: points[lo],
    distanceM,
    paceSecKm,
    segmentLabel,
  };
}
