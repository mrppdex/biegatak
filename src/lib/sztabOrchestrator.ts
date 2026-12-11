import {
  getSnapshotCoachDashboard,
  setSnapshotPendingSztabPlan,
} from '../data/snapshotCoach';
import { loadRuntimeConfig, normalizeBackendUrl } from './runtimeConfig';
import type {
  CoachDashboardResponse,
  CoachProfile,
  CoachToolTraceItem,
  CrossAppContextSummary,
  OrchestratedPlan,
  OrchestratedRunningSession,
  OrchestratedWorkoutStep,
  ReadinessSnapshot,
} from '../types/coach';

export interface SztabRunningDirective {
  directiveId?: string;
  weekStart: string;
  weekEnd?: string;
  priorityTier: 'primary_peak' | 'secondary_build' | 'maintenance' | 'excluded';
  maxSessions?: number;
  maxHours?: number;
  availableDays?: string[];
  doubleDayDates?: string[];
  targetEvent?: {
    name?: string;
    date?: string;
    distanceKm?: number;
  };
  excludedSports?: string[];
  heavyLegDates?: string[];
  peerConstraints?: string[];
  mode?: 'auto' | 'live' | 'snapshot' | 'byok';
  persistToStore?: boolean;
}

export interface BiegatakOrchestratorState {
  dashboard?: CoachDashboardResponse;
  profile?: CoachProfile;
  readiness?: ReadinessSnapshot;
  crossAppContext?: CrossAppContextSummary | null;
  backendUrl?: string;
  backendToken?: string;
}

export interface IntervalsWorkoutPayload {
  start_date_local: string;
  category: 'WORKOUT';
  type: 'Run';
  name: string;
  description: string;
  external_id: string;
}

export interface ProposeRunningMicrocycleResult {
  plan: OrchestratedPlan;
  sessions: OrchestratedRunningSession[];
  intervalsWorkouts: IntervalsWorkoutPayload[];
  toolTrace: CoachToolTraceItem[];
  guardrailWarnings: string[];
  mode: 'live' | 'snapshot' | 'byok';
}

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate.slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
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

function buildWeekDates(weekStart: string, availableDays?: string[]): string[] {
  const allDays = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));
  if (!availableDays || availableDays.length === 0) return allDays;
  const isoSet = new Set(availableDays.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (isoSet.size > 0) {
    const filtered = allDays.filter((d) => isoSet.has(d));
    return filtered.length > 0 ? filtered : allDays;
  }
  return allDays;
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
    external_id: s.externalId || s.id,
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
      // Rounding guard: ensure sum(distanceKm) <= weeklyKmCap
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

export function buildDeterministicRunningMicrocycle(
  directive: SztabRunningDirective,
  dash: CoachDashboardResponse,
  mode: 'snapshot' | 'byok' = 'snapshot',
): ProposeRunningMicrocycleResult {
  const profile = dash.profile;
  const readiness = dash.readiness;
  const weekStart = directive.weekStart.slice(0, 10);
  const weekEnd = directive.weekEnd?.slice(0, 10) || addDaysIso(weekStart, 6);
  const toolTrace: CoachToolTraceItem[] = [
    {
      name: 'get_readiness_and_vdot',
      args: { weekStart, priorityTier: directive.priorityTier },
      summary: `Readiness ${readiness.verdict} (ACWR ${readiness.load.ewmaAcwrRun ?? '—'}), VDOT ${dash.efficiency.vdot.current}`,
    },
  ];

  if (directive.priorityTier === 'excluded') {
    const nowIso = new Date().toISOString();
    const plan: OrchestratedPlan = {
      id: `sztab-run-${weekStart}`,
      orchestratedBy: 'sztab',
      directiveId: directive.directiveId,
      priorityTier: 'excluded',
      weekStart,
      weekEnd,
      syncedAt: nowIso,
      updatedAt: nowIso,
      rationale: 'Running excluded by Sztab directive for this microcycle.',
      mode,
      sessions: [],
      toolTrace,
    };
    return {
      plan,
      sessions: [],
      intervalsWorkouts: [],
      toolTrace,
      guardrailWarnings: [],
      mode,
    };
  }

  const thresholdSecKm =
    dash.efficiency.vdot.thresholdPaceSecKm ||
    (profile.physiology.thresholdPaceMps > 0 ? Math.round(1000 / profile.physiology.thresholdPaceMps) : 250);
  const easyPaceSecKm = Math.round(thresholdSecKm * 1.24);
  const vo2PaceSecKm = Math.round(thresholdSecKm * 0.93);
  const easyHrTarget = `74-${Math.min(89, profile.physiology.easyHrCapPctLthr)}% LTHR`;
  const thresholdPaceTarget = `${formatPaceMinSec(thresholdSecKm - 4)}-${formatPaceMinSec(thresholdSecKm + 4)}/km`;
  const vo2PaceTarget = `${formatPaceMinSec(vo2PaceSecKm - 4)}-${formatPaceMinSec(vo2PaceSecKm + 4)}/km`;

  const rawCandidateDays = buildWeekDates(weekStart, directive.availableDays);
  const heavyLegSet = new Set(directive.heavyLegDates || []);
  const isAmberOrRed = readiness.verdict !== 'GREEN';

  const defaultCount =
    directive.priorityTier === 'primary_peak'
      ? 5
      : directive.priorityTier === 'secondary_build'
        ? 4
        : 3;
  const maxByHours =
    directive.maxHours && directive.maxHours > 0
      ? Math.max(1, Math.floor((directive.maxHours * 60) / 45))
      : 7;
  const profileRunsCap =
    profile.schedule?.runsPerWeek && profile.schedule.runsPerWeek > 0
      ? profile.schedule.runsPerWeek
      : 7;
  const targetSessions = Math.min(
    rawCandidateDays.length,
    directive.maxSessions ?? defaultCount,
    profileRunsCap,
    maxByHours,
  );

  const restSet = new Set((profile.schedule?.restDays || []).map((r) => r.trim().toLowerCase()));
  let candidateDays = rawCandidateDays;
  if (restSet.size > 0 && rawCandidateDays.length > targetSessions) {
    const nonRest = rawCandidateDays.filter((iso) => {
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
        .format(new Date(`${iso}T12:00:00Z`))
        .toLowerCase();
      return !restSet.has(iso.toLowerCase()) && !restSet.has(weekday) && !restSet.has(weekday.slice(0, 3));
    });
    if (nonRest.length >= targetSessions) {
      candidateDays = nonRest;
    }
  }

  // Pick evenly spaced days, preferring non-heavy-leg days for quality
  const chosenDays: string[] = [];
  if (targetSessions >= candidateDays.length) {
    chosenDays.push(...candidateDays);
  } else {
    const step = candidateDays.length / targetSessions;
    for (let i = 0; i < targetSessions; i++) {
      chosenDays.push(candidateDays[Math.min(candidateDays.length - 1, Math.floor(i * step))]);
    }
  }

  const qualityDayIdx = chosenDays.findIndex((d) => !heavyLegSet.has(d));
  const longDayIdx = chosenDays.length - 1;

  const sessions: OrchestratedRunningSession[] = [];
  const guardrailWarnings: string[] = [];

  for (let i = 0; i < chosenDays.length; i++) {
    const date = chosenDays[i];
    const isQuality =
      !isAmberOrRed &&
      directive.priorityTier !== 'maintenance' &&
      i === (qualityDayIdx >= 0 ? qualityDayIdx : 1) &&
      chosenDays.length >= 3;
    const isSecondaryQuality =
      !isAmberOrRed &&
      directive.priorityTier === 'primary_peak' &&
      chosenDays.length >= 5 &&
      i === 3 &&
      !heavyLegSet.has(date);
    const isLong = i === longDayIdx && chosenDays.length >= 2;

    let name = 'Aerobic Base Run';
    let modality: OrchestratedRunningSession['modality'] = 'run_easy';
    let intensity: OrchestratedRunningSession['intensity'] = 'low';
    let durationMin = 45;
    let distanceKm = Number(((durationMin * 60) / easyPaceSecKm).toFixed(1));
    let steps: OrchestratedWorkoutStep[] = [
      { label: 'Easy aerobic', durationMin, targetType: 'hr', targetValue: easyHrTarget },
    ];
    let rationale = `Aerobic volume capped at <=${profile.physiology.easyHrCapPctLthr}% LTHR (${profile.physiology.easyHrCapBpm} bpm).`;

    if (isQuality) {
      name = 'Threshold Cruise 4x6m';
      modality = 'run_threshold';
      intensity = 'high';
      durationMin = 56;
      distanceKm = Number((11.5).toFixed(1));
      steps = [
        { label: 'Warmup', durationMin: 15, targetType: 'hr', targetValue: easyHrTarget },
        { label: '4x Threshold', durationMin: 24, targetType: 'pace', targetValue: thresholdPaceTarget },
        { label: 'Cooldown', durationMin: 12, targetType: 'hr', targetValue: easyHrTarget },
      ];
      rationale = `VDOT ${dash.efficiency.vdot.current} threshold stimulus (${thresholdPaceTarget}) placed clear of heavy leg days.`;
    } else if (isSecondaryQuality) {
      name = 'VO2 Sharpening 5x3m';
      modality = 'run_intervals';
      intensity = 'high';
      durationMin = 52;
      distanceKm = Number((10.4).toFixed(1));
      steps = [
        { label: 'Warmup', durationMin: 15, targetType: 'hr', targetValue: easyHrTarget },
        { label: '5x 3m VO2', durationMin: 15, targetType: 'pace', targetValue: vo2PaceTarget },
        { label: 'Cooldown', durationMin: 12, targetType: 'hr', targetValue: easyHrTarget },
      ];
      rationale = `Primary peak neuromuscular/VO2 stimulus (${vo2PaceTarget}).`;
    } else if (isLong) {
      name = directive.priorityTier === 'primary_peak' ? 'Progressive Long Run' : 'Steady Long Run';
      modality = 'run_long';
      intensity = 'moderate';
      durationMin = directive.priorityTier === 'primary_peak' ? 90 : directive.priorityTier === 'secondary_build' ? 75 : 60;
      distanceKm = Number(((durationMin * 60) / easyPaceSecKm).toFixed(1));
      steps = [
        { label: 'Aerobic long', durationMin: Math.round(durationMin * 0.8), targetType: 'hr', targetValue: easyHrTarget },
        {
          label: 'Steady finish',
          durationMin: Math.max(10, Math.round(durationMin * 0.2)),
          targetType: 'pace',
          targetValue: `${formatPaceMinSec(thresholdSecKm + 15)}-${formatPaceMinSec(thresholdSecKm + 25)}/km`,
        },
      ];
      rationale = `Weekend durability run with HR ceiling <=${profile.physiology.easyHrCapPctLthr}% LTHR on aerobic portion.`;
    } else if (heavyLegSet.has(date) || isAmberOrRed) {
      name = 'Recovery Flush Run';
      modality = 'recovery';
      intensity = 'low';
      durationMin = 35;
      distanceKm = Number(((durationMin * 60) / (easyPaceSecKm + 15)).toFixed(1));
      steps = [
        { label: 'Recovery easy', durationMin, targetType: 'hr', targetValue: `70-${Math.min(84, profile.physiology.easyHrCapPctLthr)}% LTHR` },
      ];
      rationale = heavyLegSet.has(date)
        ? 'Downgraded to recovery flush due to Fieldwork heavy lower-body load.'
        : `Downgraded due to ${readiness.verdict} readiness.`;
    }

    const description = formatStepsToIntervalsDescription(steps);
    const rawSession: OrchestratedRunningSession = {
      id: `bt-${date}-${i + 1}`,
      date,
      slot: 'AM',
      name,
      modality,
      durationMin,
      distanceKm,
      intensity,
      description,
      steps,
      warnings: [],
      rationale,
      externalId: `sztab-bt-${date}-${i + 1}`,
    };
    const ceiled = enforceCurrentAbilityPaceCeiling(rawSession, profile);
    const revalidated = validateRunningWorkoutSteps(
      { date: ceiled.date, name: ceiled.name, description: ceiled.description },
      profile,
      readiness,
    );
    ceiled.warnings = Array.from(new Set([...(ceiled.warnings || []), ...revalidated.warnings]));
    guardrailWarnings.push(...(ceiled.warnings || []));
    sessions.push(ceiled);
  }

  const capped = enforceWeeklyKmAndLongRunCap(sessions, profile);
  const finalSessions = capped.sessions;
  guardrailWarnings.push(...capped.warnings);

  toolTrace.push({
    name: 'validate_intervals_workouts',
    args: { count: finalSessions.length, easyHrCapPctLthr: profile.physiology.easyHrCapPctLthr },
    summary: `Validated ${finalSessions.length} running sessions (${guardrailWarnings.length} guardrail warnings)`,
  });

  const intervalsWorkouts: IntervalsWorkoutPayload[] = finalSessions.map((s) => ({
    start_date_local: `${s.date}T${profile.schedule.weekdayRunTime || '07:00'}:00`,
    category: 'WORKOUT',
    type: 'Run',
    name: s.name,
    description: s.description,
    external_id: s.externalId || s.id,
  }));

  const nowIso = new Date().toISOString();
  const plan: OrchestratedPlan = {
    id: `sztab-run-${weekStart}`,
    orchestratedBy: 'sztab',
    directiveId: directive.directiveId,
    priorityTier: directive.priorityTier,
    weekStart,
    weekEnd,
    syncedAt: nowIso,
    updatedAt: nowIso,
    rationale: `BiegaTak ${directive.priorityTier} microcycle: ${finalSessions.length} runs grounded in VDOT ${dash.efficiency.vdot.current} & ${readiness.verdict} readiness.`,
    mode,
    sessions: finalSessions,
    toolTrace,
  };

  return {
    plan,
    sessions: finalSessions,
    intervalsWorkouts,
    toolTrace,
    guardrailWarnings,
    mode,
  };
}

/**
 * Orchestrate a running microcycle for Sztab:
 * - In live mode, calls POST `/api/coach/orchestrate` on the BiegaTak server.
 * - In snapshot/BYOK mode (or if live server is unreachable), runs BiegaTak's client coach
 *   snapshot + coachScience pace/VDOT/readiness guardrails deterministically.
 */
export async function proposeRunningMicrocycle(
  directive: SztabRunningDirective,
  state: BiegatakOrchestratorState = {},
): Promise<ProposeRunningMicrocycleResult> {
  const cfg = loadRuntimeConfig();
  const requestedMode = directive.mode || 'auto';
  const shouldTryLive =
    requestedMode === 'live' || (requestedMode === 'auto' && cfg.mode === 'live');

  if (shouldTryLive) {
    const baseUrl = normalizeBackendUrl(state.backendUrl || cfg.backendUrl || '');
    const endpoint = baseUrl ? `${baseUrl}/api/coach/orchestrate` : '/api/coach/orchestrate';
    const token = (state.backendToken || cfg.backendToken || '').trim();
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          directive,
          crossAppContext: state.crossAppContext ?? undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as ProposeRunningMicrocycleResult;
        if (directive.persistToStore !== false && data?.plan) {
          setSnapshotPendingSztabPlan({
            ...data.plan,
            proposalId: data.plan.directiveId || data.plan.id,
            pushedAt: data.plan.syncedAt || new Date().toISOString(),
          });
        }
        return data;
      }
    } catch {
      // Fall back cleanly to snapshot/BYOK client harness when live server is unreachable
    }
  }

  const baseDash = state.dashboard || getSnapshotCoachDashboard();
  const dash: CoachDashboardResponse = {
    ...baseDash,
    profile: state.profile || baseDash.profile,
    readiness: state.readiness || baseDash.readiness,
    crossApp: state.crossAppContext !== undefined ? state.crossAppContext : baseDash.crossApp,
  };

  const hasByok = Boolean(cfg.geminiApiKey || cfg.deepseekApiKey);
  const resolvedMode: 'snapshot' | 'byok' =
    requestedMode === 'byok' || (requestedMode === 'auto' && hasByok) ? 'byok' : 'snapshot';

  let result = buildDeterministicRunningMicrocycle(directive, dash, resolvedMode);

  if (resolvedMode === 'byok' && result.sessions.length > 0 && (cfg.geminiApiKey || cfg.deepseekApiKey)) {
    try {
      const tailored = await tailorSessionsWithByok(result.sessions, directive, dash, cfg);
      if (tailored && tailored.length === result.sessions.length) {
        const ceiledSessions = tailored.map((s) => enforceCurrentAbilityPaceCeiling(s, dash.profile));
        const warnings = ceiledSessions.flatMap((s) => s.warnings || []);
        result = {
          ...result,
          sessions: ceiledSessions,
          plan: { ...result.plan, sessions: ceiledSessions },
          intervalsWorkouts: ceiledSessions.map((s) => ({
            start_date_local: `${s.date}T${dash.profile.schedule.weekdayRunTime || '07:00'}:00`,
            category: 'WORKOUT',
            type: 'Run',
            name: s.name,
            description: s.description,
            external_id: s.externalId || s.id,
          })),
          guardrailWarnings: warnings,
        };
        result.toolTrace.push({
          name: 'byok_tailor_microcycle',
          args: { provider: cfg.coachProvider },
          summary: `Tailored ${ceiledSessions.length} sessions with ${cfg.coachProvider} + current-ability pace ceiling`,
        });
      }
    } catch {
      // Keep deterministic microcycle if BYOK network call fails
    }
  }

  if (directive.persistToStore !== false) {
    setSnapshotPendingSztabPlan({
      ...result.plan,
      proposalId: result.plan.directiveId || result.plan.id,
      pushedAt: result.plan.syncedAt || new Date().toISOString(),
    });
  }

  return result;
}

async function tailorSessionsWithByok(
  sessions: OrchestratedRunningSession[],
  directive: SztabRunningDirective,
  dash: CoachDashboardResponse,
  cfg: ReturnType<typeof loadRuntimeConfig>,
): Promise<OrchestratedRunningSession[] | null> {
  const thresholdSecKm = resolveThresholdSecKm(dash.profile);
  const prompt = [
    `You are BiegaTak's running coach. Tailor the ${sessions.length} running sessions for week ${directive.weekStart}.`,
    `Current verified fitness ONLY: VDOT ${dash.profile.physiology.vdotEstimate}, threshold ${formatPaceMinSec(thresholdSecKm)}/km, LTHR ${dash.profile.physiology.lthr} bpm, easy HR cap ${dash.profile.physiology.easyHrCapPctLthr}% LTHR.`,
    `NEVER prescribe aspirational goal pace as current training pace.`,
    `Return ONLY a JSON array of objects matching the input length, each with { "id": string, "name": string, "rationale": string }.`,
    `Input sessions: ${JSON.stringify(sessions.map((s) => ({ id: s.id, date: s.date, modality: s.modality, name: s.name, rationale: s.rationale })))}`,
  ].join('\n');

  let rawText = '';
  const useDeepseek =
    (cfg.coachProvider === 'deepseek' && cfg.deepseekApiKey) ||
    (!cfg.geminiApiKey && Boolean(cfg.deepseekApiKey));

  if (useDeepseek && cfg.deepseekApiKey) {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.deepseekApiKey}`,
      },
      body: JSON.stringify({
        model: cfg.deepseekModel || 'deepseek-chat',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || '';
  } else if (cfg.geminiApiKey) {
    const model = cfg.geminiModel || 'gemini-2.5-flash';
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.3 },
        }),
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  const jsonMatch = rawText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return null;
  const parsed = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(parsed)) return null;
  const byId = new Map<string, { name?: string; rationale?: string }>();
  for (const item of parsed) {
    if (item && typeof item.id === 'string') byId.set(item.id, item);
  }
  return sessions.map((s) => {
    const patch = byId.get(s.id);
    if (!patch) return s;
    return {
      ...s,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : s.name,
      rationale: typeof patch.rationale === 'string' && patch.rationale.trim() ? patch.rationale.trim() : s.rationale,
    };
  });
}
