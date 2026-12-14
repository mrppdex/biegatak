import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntervalsUpsertPayloads,
  enforceCurrentAbilityPaceCeiling,
  enforceWeeklyKmAndLongRunCap,
  formatSessionToIntervalsDescription,
  isMcpCoachPlan,
  stampPlanAsAthleteOverride,
  validateRunningWorkoutSteps,
} from '../runningPlanUtils.ts';
import { getPlanOriginBadgeLabel } from '../../components/CoachPlanBanner.tsx';
import { getSnapshotCoachDashboard } from '../../data/snapshotCoach.ts';
import type { CoachProfile, OrchestratedPlan, OrchestratedRunningSession } from '../../types/coach.ts';

describe('runningPlanUtils & CoachPlanBanner helpers', () => {
  it('enforces current-ability pace ceiling and validates Intervals.icu steps', () => {
    const baseDash = getSnapshotCoachDashboard();
    const profile: CoachProfile = {
      ...baseDash.profile,
      physiology: {
        ...baseDash.profile.physiology,
        thresholdPaceMps: 4.0,
        vdotEstimate: 52,
      },
    };
    const session: OrchestratedRunningSession = {
      id: 's-1',
      date: '2026-12-10',
      name: 'VO2 5x3m',
      modality: 'run_intervals',
      durationMin: 45,
      distanceKm: 9,
      intensity: 'high',
      description: '- 5x 3m VO2 15m 3:20-3:25/km',
      steps: [
        { label: 'Warmup', durationMin: 15, targetType: 'pace', targetValue: '4:30-4:40/km' },
        { label: '5x 3m VO2', durationMin: 15, targetType: 'pace', targetValue: '3:20-3:25/km' },
      ],
    };

    const ceiled = enforceCurrentAbilityPaceCeiling(session, profile);
    assert.equal(ceiled.steps[0].targetValue, '4:55-5:01/km');
    assert.equal(ceiled.steps[1].targetValue, '3:40-3:46/km');

    const badValidation = validateRunningWorkoutSteps(
      { date: '2026-12-10', name: 'Easy Run', description: '- Easy 30m 155 bpm' },
      profile,
      { ...baseDash.readiness, verdict: 'GREEN' },
    );
    assert.equal(badValidation.valid, false);
    assert.ok(badValidation.warnings.some((w) => w.includes('bpm')));
  });

  it('enforces weeklyKmCap and maxLongRunKm', () => {
    const baseDash = getSnapshotCoachDashboard();
    const cappedProfile: CoachProfile = {
      ...baseDash.profile,
      abilities: {
        ...(baseDash.profile.abilities || {}),
        weeklyKmCap: 50,
        maxLongRunKm: 18,
      },
    };
    const sessions: OrchestratedRunningSession[] = [
      {
        id: 'ov-1',
        date: '2026-12-08',
        name: 'Long Run',
        modality: 'run_long',
        durationMin: 140,
        distanceKm: 26,
        intensity: 'moderate',
        description: '- Long 140m 74-84% LTHR',
        steps: [{ label: 'Long', durationMin: 140, targetType: 'hr', targetValue: '74-84% LTHR' }],
      },
      {
        id: 'ov-2',
        date: '2026-12-10',
        name: 'Medium Run',
        modality: 'run_easy',
        durationMin: 95,
        distanceKm: 20,
        intensity: 'low',
        description: '- Easy 95m 74-84% LTHR',
        steps: [{ label: 'Easy', durationMin: 95, targetType: 'hr', targetValue: '74-84% LTHR' }],
      },
      {
        id: 'ov-3',
        date: '2026-12-12',
        name: 'Tempo Run',
        modality: 'run_threshold',
        durationMin: 90,
        distanceKm: 19,
        intensity: 'high',
        description: '- Tempo 90m 4:10/km',
        steps: [{ label: 'Tempo', durationMin: 90, targetType: 'pace', targetValue: '4:10/km' }],
      },
    ];
    const capped = enforceWeeklyKmAndLongRunCap(sessions, cappedProfile);
    assert.ok(capped.sessions.every((s) => s.distanceKm <= 18));
    const total = Number(capped.sessions.reduce((sum, s) => sum + s.distanceKm, 0).toFixed(1));
    assert.ok(total <= 50, `Expected <= 50, got ${total}`);
    assert.ok(capped.warnings.length >= 2);
  });

  it('builds Intervals.icu upsert payloads with default bt-plan- external_id', () => {
    const sessions: OrchestratedRunningSession[] = [
      {
        id: 'run-1',
        date: '2026-12-12',
        name: 'Threshold 4x6m',
        modality: 'run_threshold',
        durationMin: 56,
        distanceKm: 11.5,
        intensity: 'high',
        description: 'stale',
        steps: [
          { label: 'Warmup', durationMin: 15, targetType: 'hr', targetValue: '74-84% LTHR' },
          { label: 'Threshold', durationMin: 24, targetType: 'pace', targetValue: '4:05-4:13/km' },
        ],
      },
      {
        id: 'bt-plan-custom',
        date: '2026-12-13',
        name: 'Recovery',
        modality: 'recovery',
        durationMin: 30,
        distanceKm: 5.5,
        intensity: 'low',
        description: '',
        rationale: 'Keep cadence light',
        steps: [],
        externalId: 'mcp-bt-2',
      },
    ];
    assert.equal(
      formatSessionToIntervalsDescription(sessions[0]),
      '- Warmup 15m 74-84% LTHR\n- Threshold 24m 4:05-4:13/km',
    );
    const payloads = buildIntervalsUpsertPayloads(sessions, '06:30');
    assert.equal(payloads[0].start_date_local, '2026-12-12T06:30:00');
    assert.equal(payloads[0].external_id, 'bt-plan-run-1');
    assert.equal(payloads[1].external_id, 'mcp-bt-2');
  });

  it('resolves origin badges and stamps MCP coach plans as athlete overrides on local mutation', () => {
    assert.equal(getPlanOriginBadgeLabel('coach', 'running'), 'MCP Coach Plan');
    assert.equal(getPlanOriginBadgeLabel(undefined, 'running'), 'MCP Coach Plan');
    assert.equal(getPlanOriginBadgeLabel('athlete', 'athlete'), 'Local Plan');
    assert.equal(getPlanOriginBadgeLabel('prior_plan', 'coach'), 'Prior Plan');

    const mcpPlan: OrchestratedPlan = {
      id: 'mcp-run-2026-12-14',
      orchestratedBy: 'running',
      origin: 'coach',
      ownership: 'coach_editable',
      priorityTier: 'primary_peak',
      weekStart: '2026-12-14',
      weekEnd: '2026-12-20',
      syncedAt: '2026-12-14T08:00:00Z',
      updatedAt: '2026-12-14T08:00:00Z',
      rationale: 'MCP generated microcycle',
      mode: 'live',
      sessions: [
        {
          id: 's-1',
          date: '2026-12-15',
          name: 'Easy Aerobic',
          modality: 'run_easy',
          durationMin: 45,
          distanceKm: 8.5,
          intensity: 'low',
          description: '- Easy 45m 74-84% LTHR',
          steps: [],
          origin: 'coach',
          ownership: 'coach_editable',
        },
      ],
    };

    assert.equal(isMcpCoachPlan(mcpPlan), true);
    const overridden = stampPlanAsAthleteOverride(mcpPlan, '2026-12-14T09:00:00Z');
    assert.ok(overridden);
    assert.equal(overridden.orchestratedBy, 'athlete');
    assert.equal(overridden.origin, 'athlete');
    assert.equal(overridden.ownership, 'athlete_owned');
    assert.equal(overridden.sessions[0].origin, 'athlete');
    assert.equal(overridden.sessions[0].ownership, 'athlete_owned');
    assert.equal(isMcpCoachPlan(overridden), false);
  });
});
