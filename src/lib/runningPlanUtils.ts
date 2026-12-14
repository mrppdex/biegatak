import type {
  CoachProfile,
  OrchestratedPlan,
  OrchestratedRunningSession,
  OrchestratedWorkoutStep,
  ReadinessSnapshot,
} from '../types/coach';

export function isMcpCoachPlan(plan?: OrchestratedPlan | null): boolean {
  if (!plan) return false;
  return plan.origin === 'coach' || plan.orchestratedBy === 'running';
}

export function stampPlanAsAthleteOverride(
  plan: OrchestratedPlan | null | undefined,
  nowIso = new Date().toISOString(),
): OrchestratedPlan | null {
  if (!plan) return null;
  return {
    ...plan,
    orchestratedBy: 'athlete',
    origin: 'athlete',
    ownership: 'athlete_owned',
    updatedAt: nowIso,
    sessions: (plan.sessions || []).map((s) => ({
      ...s,
      origin: 'athlete',
      ownership: 'athlete_owned',
    })),
  };
}

export interface IntervalsWorkoutPayload {
  start_date_local: string;
  category: 'WORKOUT';
  type: 'Run';
  name: string;
  description: string;
  external_id: string;
}

function formatPaceMinSec(secPerKm: number): string {
  const clamped = Math.max(180, Math.min(480, Math.round(secPerKm)));
  const min = Math.floor(clamped / 60);
  const sec = clamped % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function parsePaceToSecKm(token: string): number | null {
  const m = token.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  if (!Number.isFinite(min) || !Number.isFinite(sec) || sec >= 60) return null;
  return min * 60 + sec;
}

export function resolveThresholdSecKm(profile: CoachProfile): number {
  if (profile.physiology.thresholdPaceMps > 0) {
    return Math.round(1000 / profile.physiology.thresholdPaceMps);
  }
  const vdot = profile.physiology.vdotEstimate;
  if (vdot > 0) {
    const vo2T = vdot * 0.88;
    const vMMin = (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (4.6 + vo2T))) / (2 * 0.000104);
    if (vMMin > 0) return Math.round(60000 / vMMin);
  }
  return 250;
}

function formatStepsToIntervalsDescription(steps: OrchestratedWorkoutStep[]): string {
  return steps
    .map((s) => {
      const dur = s.durationMin ? `${s.durationMin}m` : s.distanceKm ? `${s.distanceKm}km` : '10m';
      const target = s.targetType === 'free' ? '' : ` ${s.targetValue}`;
      return `- ${s.label} ${dur}${target}`.trim();
    })
    .join('\n');
}

/**
 * Hard pace ceiling grounded strictly in verified current fitness (never aspirational goal pace).
 * - Reps / VO2: >= thresholdSecKm * 0.88
 * - Threshold / Tempo: >= thresholdSecKm * 0.98
 * - Easy / Long / Recovery: >= thresholdSecKm * 1.18
 */
export function enforceCurrentAbilityPaceCeiling(
  session: OrchestratedRunningSession,
  profile: CoachProfile,
): OrchestratedRunningSession {
  const thresholdSecKm = resolveThresholdSecKm(profile);
  const warnings = [...(session.warnings || [])];
  let adjusted = false;

  const nextSteps = (session.steps || []).map((step) => {
    if (step.targetType !== 'pace') return step;
    const labelText = `${step.label} ${session.name}`.toLowerCase();
    let factor = 1.18;
    if (
      session.modality === 'run_intervals' ||
      /\b(rep|reps|vo2|interval|intervals|sharpen|400m|800m|1km)\b/i.test(labelText)
    ) {
      factor = 0.88;
    } else if (
      session.modality === 'run_threshold' ||
      /\b(threshold|tempo|cruise|steady finish)\b/i.test(labelText)
    ) {
      factor = 0.98;
    }
    if (/\b(warmup|warm-up|warm|cooldown|cool-down|cool|easy|recovery|aerobic)\b/i.test(step.label)) {
      factor = 1.18;
    }

    const minAllowedSecKm = Math.round(thresholdSecKm * factor);
    const rangeMatch = step.targetValue.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*\/km/i);
    if (rangeMatch) {
      const lo = parsePaceToSecKm(rangeMatch[1]);
      const hi = parsePaceToSecKm(rangeMatch[2]);
      if (lo !== null && hi !== null && lo < minAllowedSecKm) {
        adjusted = true;
        const clampedLo = minAllowedSecKm;
        const clampedHi = Math.max(hi, clampedLo + 6);
        return {
          ...step,
          targetValue: `${formatPaceMinSec(clampedLo)}-${formatPaceMinSec(clampedHi)}/km`,
        };
      }
      return step;
    }

    const singleMatch = step.targetValue.match(/(\d{1,2}:\d{2})\s*\/km/i);
    if (singleMatch) {
      const sec = parsePaceToSecKm(singleMatch[1]);
      if (sec !== null && sec < minAllowedSecKm) {
        adjusted = true;
        return {
          ...step,
          targetValue: `${formatPaceMinSec(minAllowedSecKm)}/km`,
        };
      }
    }
    return step;
  });

  if (adjusted) {
    warnings.push(
      `Pace ceiling enforced from current fitness (threshold ${formatPaceMinSec(thresholdSecKm)}/km): clamped faster-than-current-ability targets.`,
    );
  }

  return {
    ...session,
    steps: nextSteps,
    description: nextSteps.length > 0 ? formatStepsToIntervalsDescription(nextSteps) : session.description,
    warnings: Array.from(new Set(warnings)),
  };
}

/**
 * Client-side mirror of server/coachScience.ts `validateProposedWorkout` + readiness/VDOT guardrails.
 */
export function validateRunningWorkoutSteps(
  workout: { date?: string; name: string; description: string },
  profile: CoachProfile,
  readiness?: ReadinessSnapshot,
): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const lines = (workout.description || '').split('\n');
  let hasPaceTarget = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('-')) continue;
    if (/\bbpm\b/i.test(line)) {
      warnings.push(
        `Raw bpm target found ("${line}"): Intervals.icu cannot export bpm targets to Garmin; use "76-90% LTHR" instead.`,
      );
    }
    const hasPace = /\/km|\/mi|%pace/i.test(line);
    const hasHr = /%lthr|lthr|hr\b/i.test(line);
    if (hasPace) hasPaceTarget = true;
    if (hasPace && hasHr) {
      warnings.push(
        `Combined pace and HR on the same step ("${line}"): Intervals.icu syntax allows only one target type per step.`,
      );
    }
    const lthrMatch = line.match(/(\d+)\s*-\s*(\d+)\s*%\s*lthr/i);
    if (lthrMatch) {
      const hi = Number(lthrMatch[2]);
      if (
        hi > profile.physiology.easyHrCapPctLthr &&
        /easy|warm|long|recovery|cooldown/i.test(`${workout.name} ${line}`)
      ) {
        warnings.push(
          `HR cap ${hi}% LTHR exceeds ${profile.physiology.easyHrCapPctLthr}% LTHR (${profile.physiology.easyHrCapBpm} bpm) easy cap.`,
        );
      }
    }
  }

  if (hasPaceTarget && (!profile.physiology.thresholdPaceMps || profile.physiology.thresholdPaceMps <= 0)) {
    warnings.push(
      'Pace targets detected, but thresholdPaceMps is not set — Garmin pace export requires threshold_pace.',
    );
  }

  if (
    readiness &&
    readiness.verdict === 'RED' &&
    /threshold|interval|vo2|tempo|race/i.test(workout.name)
  ) {
    warnings.push(`Readiness is RED (${readiness.asOfDate}): downgrade quality session to easy aerobic or rest.`);
  }

  return { valid: warnings.length === 0, warnings };
}

export function formatSessionToIntervalsDescription(session: OrchestratedRunningSession): string {
  if (Array.isArray(session.steps) && session.steps.length > 0) {
    return formatStepsToIntervalsDescription(session.steps);
  }
  return (session.description || session.rationale || session.name || '').trim();
}

export function buildIntervalsUpsertPayloads(
  sessions: OrchestratedRunningSession[],
  defaultStartTime = '07:00',
): IntervalsWorkoutPayload[] {
  const timePart = /^\d{2}:\d{2}$/.test(defaultStartTime) ? `${defaultStartTime}:00` : '07:00:00';
  return sessions.map((s) => ({
    start_date_local: `${s.date}T${timePart}`,
    category: 'WORKOUT',
    type: 'Run',
    name: s.name,
    description: formatSessionToIntervalsDescription(s),
    external_id: s.externalId || (s.id.startsWith('bt-plan-') ? s.id : `bt-plan-${s.id}`),
  }));
}

function scaleRunningSession(
  session: OrchestratedRunningSession,
  scale: number,
  maxDistanceKm?: number,
): OrchestratedRunningSession {
  const clampedScale = Math.max(0.2, Math.min(1, scale));
  const scaledDist = Number((session.distanceKm * clampedScale).toFixed(1));
  const nextDistanceKm =
    maxDistanceKm !== undefined ? Math.min(maxDistanceKm, Math.max(1, scaledDist)) : Math.max(1, scaledDist);
  const nextDurationMin = Math.max(20, Math.round(session.durationMin * clampedScale));
  const nextSteps = (session.steps || []).map((st) => ({
    ...st,
    durationMin: st.durationMin ? Math.max(5, Math.round(st.durationMin * clampedScale)) : undefined,
    distanceKm: st.distanceKm ? Number(Math.max(0.2, st.distanceKm * clampedScale).toFixed(1)) : undefined,
  }));
  return {
    ...session,
    durationMin: nextDurationMin,
    distanceKm: nextDistanceKm,
    steps: nextSteps,
    description: nextSteps.length > 0 ? formatStepsToIntervalsDescription(nextSteps) : session.description,
  };
}

export function enforceWeeklyKmAndLongRunCap(
  sessions: OrchestratedRunningSession[],
  profile: CoachProfile,
): { sessions: OrchestratedRunningSession[]; warnings: string[] } {
  const warnings: string[] = [];
  const maxLongRunKm = profile.abilities?.maxLongRunKm;
  const weeklyKmCap = profile.abilities?.weeklyKmCap;

  let next: OrchestratedRunningSession[] = sessions.map((s) => ({
    ...s,
    warnings: [...(s.warnings || [])],
  }));

  if (typeof maxLongRunKm === 'number' && maxLongRunKm > 0) {
    next = next.map((s) => {
      if (s.distanceKm <= maxLongRunKm) return s;
      const scaled = scaleRunningSession(s, maxLongRunKm / s.distanceKm, maxLongRunKm);
      const msg = `Long run capped to <= ${maxLongRunKm} km (was ${s.distanceKm} km).`;
      warnings.push(msg);
      return { ...scaled, warnings: Array.from(new Set([...(scaled.warnings || []), msg])) };
    });
  }

  if (typeof weeklyKmCap === 'number' && weeklyKmCap > 0) {
    const totalKm = next.reduce((sum, s) => sum + s.distanceKm, 0);
    if (totalKm > weeklyKmCap) {
      const scale = weeklyKmCap / totalKm;
      next = next.map((s) => scaleRunningSession(s, scale));
      let postTotal = Number(next.reduce((sum, s) => sum + s.distanceKm, 0).toFixed(1));
      if (postTotal > weeklyKmCap && next.length > 0) {
        const diff = Number((postTotal - weeklyKmCap).toFixed(1));
        const idx = next.reduce((bestIdx, s, i, arr) => (s.distanceKm > arr[bestIdx].distanceKm ? i : bestIdx), 0);
        next[idx] = {
          ...next[idx],
          distanceKm: Number(Math.max(1, next[idx].distanceKm - diff).toFixed(1)),
        };
        postTotal = Number(next.reduce((sum, s) => sum + s.distanceKm, 0).toFixed(1));
      }
      const msg = `Weekly volume capped at ${postTotal} km (<= ${weeklyKmCap} km cap, was ${totalKm.toFixed(1)} km).`;
      warnings.push(msg);
    }
  }

  return { sessions: next, warnings };
}
