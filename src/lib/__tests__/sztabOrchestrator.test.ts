import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  proposeRunningMicrocycle,
  validateRunningWorkoutSteps,
} from '../sztabOrchestrator.ts';
import { mergeBiegatakLocalAndRemote } from '../crossAppCoach.ts';
import { getSnapshotCoachDashboard } from '../../data/snapshotCoach.ts';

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
});
