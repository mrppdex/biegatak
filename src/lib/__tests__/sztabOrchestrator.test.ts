import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntervalsUpsertPayloads,
  enforceWeeklyKmAndLongRunCap,
  formatSessionToIntervalsDescription,
  proposeRunningMicrocycle,
  validateRunningWorkoutSteps,
} from '../sztabOrchestrator.ts';
import { applyCrossAppToReadiness, mergeBiegatakLocalAndRemote } from '../crossAppCoach.ts';
import { getSnapshotCoachDashboard } from '../../data/snapshotCoach.ts';
import type {
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossAppPeerNote,
  FieldworkLoadEventMetadata,
  SztabStrengthPlanSummary,
} from '../../types/coach.ts';

describe('BiegaTak Sztab orchestrator & coachStore.orchestratedPlan sync', () => {
  it('proposes a structured running microcycle with Intervals.icu steps and tool trace in snapshot mode', async () => {
    const res = await proposeRunningMicrocycle({
      directiveId: 'dir-1',
      weekStart: '2026-12-07',
      priorityTier: 'primary_peak',
      maxSessions: 5,
      mode: 'snapshot',
      persistToStore: false,
    });

    assert.equal(res.mode, 'snapshot');
    assert.equal(res.plan.orchestratedBy, 'sztab');
    assert.equal(res.plan.priorityTier, 'primary_peak');
    assert.equal(res.sessions.length, 5);
    assert.equal(res.intervalsWorkouts.length, 5);
    assert.ok(res.toolTrace.length >= 2);
    assert.equal(res.guardrailWarnings.length, 0);

    for (const s of res.sessions) {
      assert.ok(s.description.startsWith('- '), `Expected Intervals.icu step format, got: ${s.description}`);
      assert.ok(s.steps.length >= 1);
      assert.ok(s.durationMin > 0);
      assert.ok(s.distanceKm > 0);
    }
  });

  it('returns empty sessions when priorityTier is excluded', async () => {
    const res = await proposeRunningMicrocycle({
      weekStart: '2026-12-07',
      priorityTier: 'excluded',
      mode: 'snapshot',
      persistToStore: false,
    });

    assert.equal(res.sessions.length, 0);
    assert.equal(res.intervalsWorkouts.length, 0);
    assert.equal(res.plan.priorityTier, 'excluded');
  });

  it('downgrades quality sessions when readiness is RED or heavyLegDates overlap', async () => {
    const baseDash = getSnapshotCoachDashboard();
    const redDash = {
      ...baseDash,
      readiness: {
        ...baseDash.readiness,
        verdict: 'RED' as const,
      },
    };

    const res = await proposeRunningMicrocycle(
      {
        weekStart: '2026-12-07',
        priorityTier: 'primary_peak',
        maxSessions: 4,
        mode: 'snapshot',
        persistToStore: false,
      },
      { dashboard: redDash },
    );

    assert.equal(res.sessions.length, 4);
    assert.ok(
      res.sessions.every((s) => s.intensity !== 'high'),
      'Expected no high-intensity sessions when readiness is RED',
    );
  });

  it('validates Intervals.icu workout syntax & LTHR/readiness guardrails', () => {
    const dash = getSnapshotCoachDashboard();
    const bad = validateRunningWorkoutSteps(
      {
        date: '2026-12-08',
        name: 'Easy Recovery',
        description: '- Easy 30m 155 bpm\n- Tempo 10m 4:00/km 88% LTHR\n- Cooldown 10m 75-96% LTHR',
      },
      dash.profile,
      { ...dash.readiness, verdict: 'RED' },
    );

    assert.equal(bad.valid, false);
    assert.ok(bad.warnings.some((w) => w.includes('Raw bpm target')));
    assert.ok(bad.warnings.some((w) => w.includes('Combined pace and HR')));
    assert.ok(bad.warnings.some((w) => w.includes('easy cap')));
  });

  it('merges coachStore.orchestratedPlan deterministically by updatedAt in mergeBiegatakLocalAndRemote', () => {
    const olderPlan = {
      id: 'sztab-run-2026-12-07',
      orchestratedBy: 'sztab',
      priorityTier: 'maintenance',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      syncedAt: '2026-12-07T08:00:00Z',
      updatedAt: '2026-12-07T08:00:00Z',
      rationale: 'Old plan',
      mode: 'snapshot',
      sessions: [],
    };
    const newerPlan = {
      ...olderPlan,
      priorityTier: 'primary_peak',
      updatedAt: '2026-12-08T09:00:00Z',
      rationale: 'Newer Sztab plan',
    };

    const merged = mergeBiegatakLocalAndRemote(
      { app: 'biegatak', updatedAt: 1000, coachStore: { orchestratedPlan: olderPlan } },
      { app: 'biegatak', updatedAt: 2000, coachStore: { orchestratedPlan: newerPlan } },
    );

    assert.equal(merged.coachStore.orchestratedPlan.priorityTier, 'primary_peak');
    assert.equal(merged.coachStore.orchestratedPlan.rationale, 'Newer Sztab plan');
  });

  it('handles Fieldwork heavy-eccentric load metadata and Sztab peer notes in readiness & microcycle orchestration', async () => {
    const baseDash = getSnapshotCoachDashboard();
    const nowMs = Date.parse('2026-12-08T08:00:00Z');

    const fieldworkMetadata: FieldworkLoadEventMetadata = {
      muscleSets: { quads: 6, hamstrings: 5.5, glutes: 5, calves_achilles: 3 },
      eccentricLoad: 4.5,
      cnsLoad: 4.2,
      tendonLoad: 3.8,
      difficultyScalePct: 20,
      averageDifficulty: 7.4,
      concurrentRunCautionHours: 48,
      methodsCited: ['banister_fitness_fatigue', 'wilson_concurrent_interference'],
    };

    const heavyEccentricEvent: CrossAppLoadEvent = {
      id: 'fw-ecc-1',
      sourceApp: 'fieldwork',
      externalEventId: 'fw-session-2026-12-07',
      occurredAt: '2026-12-07T18:00:00Z',
      localDate: '2026-12-07',
      durationMin: 68,
      modality: 'lower_eccentric_strength',
      rpe: 8.5,
      loadScore: 82,
      lowerBodyLoad: 84,
      upperBodyLoad: 12,
      fingerLoad: 0,
      cardioLoad: 24,
      summary: 'Heavy eccentric lower-body strength (RDLs + Nordic curls + split squats)',
      metadata: fieldworkMetadata,
    };

    const sztabNote: CrossAppPeerNote = {
      id: 'note-sztab-1',
      from_app: 'sztab',
      to_app: 'biegatak',
      category: 'fatigue_warning',
      priority: 'high',
      message: 'Fieldwork logged heavy eccentric lower-body session (48h run caution); protect threshold quality.',
      created_at: '2026-12-07T18:30:00Z',
      expires_at: '2026-12-09T18:30:00Z',
    };

    const strengthPlanSummary: SztabStrengthPlanSummary = {
      planId: 'sztab-str-2026-12-07',
      directiveId: 'dir-2026-w50',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      priorityTier: 'secondary_build',
      plannedSessions: 3,
      heavyLegDates: ['2026-12-07', '2026-12-10'],
      cautionHours: 48,
      focusMuscles: ['quads', 'hamstrings', 'glutes'],
      difficultyScalePct: 20,
    };

    const crossAppContext: CrossAppContextSummary = {
      app: 'biegatak',
      peerApp: 'sztab',
      peerApps: ['fieldwork', 'cruxlab', 'sztab'],
      days: 14,
      recentLoad: [heavyEccentricEvent],
      peerLoad: [heavyEccentricEvent],
      activePeerNotes: [sztabNote],
      strengthPlanSummary,
    };

    const adjustedReadiness = applyCrossAppToReadiness(
      { ...baseDash.readiness, verdict: 'GREEN', reasons: [] },
      crossAppContext,
      nowMs,
    );

    assert.equal(adjustedReadiness.verdict, 'AMBER');
    assert.ok(
      adjustedReadiness.reasons.some((r) => r.includes('heavy eccentric lower-body session')),
      'Expected Sztab high-priority fatigue_warning note in readiness reasons',
    );
    assert.ok(
      adjustedReadiness.recentCrossTraining48h.some((c) => c.id === 'fw-fw-session-2026-12-07'),
      'Expected Fieldwork heavy-eccentric session in recentCrossTraining48h',
    );

    const res = await proposeRunningMicrocycle(
      {
        directiveId: strengthPlanSummary.directiveId,
        weekStart: '2026-12-07',
        priorityTier: 'primary_peak',
        maxSessions: 5,
        heavyLegDates: strengthPlanSummary.heavyLegDates,
        mode: 'snapshot',
        persistToStore: false,
      },
      {
        dashboard: {
          ...baseDash,
          readiness: adjustedReadiness,
          crossApp: crossAppContext,
        },
        crossAppContext,
      },
    );

    assert.equal(res.sessions.length, 5);
    assert.equal(res.guardrailWarnings.length, 0);
    assert.ok(
      res.sessions.every((s) => s.intensity !== 'high'),
      'Expected AMBER readiness from Fieldwork eccentric load + Sztab note to suppress high-intensity runs',
    );
    assert.equal(
      (heavyEccentricEvent.metadata as FieldworkLoadEventMetadata).concurrentRunCautionHours,
      48,
    );
  });

  it('strictly enforces runsPerWeek, weeklyKmCap, and maxLongRunKm in orchestrator', async () => {
    const baseDash = getSnapshotCoachDashboard();
    const cappedProfile = {
      ...baseDash.profile,
      schedule: {
        ...baseDash.profile.schedule,
        runsPerWeek: 5,
        restDays: ['Monday', 'Friday'],
      },
      abilities: {
        ...(baseDash.profile.abilities || {}),
        weeklyKmCap: 65,
        maxLongRunKm: 20,
      },
    };

    const res = await proposeRunningMicrocycle(
      {
        directiveId: 'dir-caps-1',
        weekStart: '2026-12-07',
        priorityTier: 'primary_peak',
        maxSessions: 7,
        mode: 'snapshot',
        persistToStore: false,
      },
      {
        dashboard: {
          ...baseDash,
          profile: cappedProfile,
        },
        profile: cappedProfile,
      },
    );

    assert.ok(res.sessions.length <= 5, `Expected <= 5 runs, got ${res.sessions.length}`);
    const totalKm = res.sessions.reduce((s, x) => s + x.distanceKm, 0);
    assert.ok(totalKm <= 65, `Expected weekly total <= 65 km, got ${totalKm}`);
    for (const s of res.sessions) {
      assert.ok(s.distanceKm <= 20, `Expected session <= 20 km, got ${s.distanceKm}`);
    }

    // Direct test on enforceWeeklyKmAndLongRunCap with oversized sessions
    const oversized = [
      { ...res.sessions[0], id: 'ov-1', distanceKm: 28, durationMin: 150 },
      { ...res.sessions[1], id: 'ov-2', distanceKm: 22, durationMin: 110 },
      { ...res.sessions[2], id: 'ov-3', distanceKm: 25, durationMin: 130 },
    ];
    const capped = enforceWeeklyKmAndLongRunCap(oversized, cappedProfile);
    assert.ok(capped.sessions.every((s) => s.distanceKm <= 20));
    const cappedTotal = Number(capped.sessions.reduce((s, x) => s + x.distanceKm, 0).toFixed(1));
    assert.ok(cappedTotal <= 65, `Expected cappedTotal <= 65, got ${cappedTotal}`);
    assert.ok(capped.warnings.length >= 2);
  });

  it('formats sessions and builds Intervals.icu bulk upsert payloads', () => {
    const sessions = [
      {
        id: 'bt-1',
        date: '2026-12-12',
        name: 'Threshold 4x6m',
        modality: 'run_threshold' as const,
        durationMin: 56,
        distanceKm: 11.5,
        intensity: 'high' as const,
        description: 'stale description',
        steps: [
          { label: 'Warmup', durationMin: 15, targetType: 'hr' as const, targetValue: '74-84% LTHR' },
          { label: 'Threshold', durationMin: 24, targetType: 'pace' as const, targetValue: '4:05-4:13/km' },
        ],
        externalId: 'sztab-bt-1',
      },
      {
        id: 'bt-2',
        date: '2026-12-13',
        name: 'Easy Recovery',
        modality: 'recovery' as const,
        durationMin: 35,
        distanceKm: 6.5,
        intensity: 'low' as const,
        description: '',
        rationale: 'Keep cadence light',
        steps: [],
      },
    ];

    const desc1 = formatSessionToIntervalsDescription(sessions[0]);
    assert.equal(desc1, '- Warmup 15m 74-84% LTHR\n- Threshold 24m 4:05-4:13/km');
    const desc2 = formatSessionToIntervalsDescription(sessions[1]);
    assert.equal(desc2, 'Keep cadence light');

    const payloads = buildIntervalsUpsertPayloads(sessions, '06:30');
    assert.equal(payloads.length, 2);
    assert.equal(payloads[0].start_date_local, '2026-12-12T06:30:00');
    assert.equal(payloads[0].category, 'WORKOUT');
    assert.equal(payloads[0].type, 'Run');
    assert.equal(payloads[0].external_id, 'sztab-bt-1');
    assert.equal(payloads[0].description, desc1);
    assert.equal(payloads[1].external_id, 'bt-2');
  });
});
