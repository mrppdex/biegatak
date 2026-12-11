import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { enforceCurrentAbilityPaceCeiling } from '../sztabOrchestrator.ts';
import {
  addSnapshotCoachMemory,
  autoEstimateAbilitiesFromRuns,
  decideSnapshotPendingSztabPlan,
  detectDurableMemoryCandidate,
  getSnapshotCoachDashboard,
  getSnapshotOrchestratedPlan,
  getSnapshotPendingSztabPlan,
  setSnapshotOrchestratedPlan,
  setSnapshotPendingSztabPlan,
} from '../../data/snapshotCoach.ts';
import type { CoachProfile, OrchestratedRunningSession } from '../../types/coach.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe('Hard pace ceiling, SZTAB plan acceptance, and memory opt-in staging', () => {
  let prevWindow: any;

  beforeEach(() => {
    prevWindow = (globalThis as any).window;
    const storage = createMemoryStorage();
    (globalThis as any).window = {
      localStorage: storage,
      dispatchEvent: () => true,
      Event: class {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      },
    };
  });

  afterEach(() => {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  });

  it('enforces current-ability pace ceiling on reps, threshold, and easy/long steps', () => {
    const profile: CoachProfile = {
      ...getSnapshotCoachDashboard().profile,
      physiology: {
        ...getSnapshotCoachDashboard().profile.physiology,
        // threshold = 4:10/km = 250 sec/km -> mps = 4.0
        thresholdPaceMps: 4.0,
        vdotEstimate: 52,
      },
    };
    // Threshold 250s -> VO2 min = 220s (3:40), Threshold min = 245s (4:05), Easy min = 295s (4:55)
    const overlyFastVo2: OrchestratedRunningSession = {
      id: 's-vo2',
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

    const ceiledVo2 = enforceCurrentAbilityPaceCeiling(overlyFastVo2, profile);
    assert.equal(ceiledVo2.steps[0].targetValue, '4:55-5:01/km');
    assert.equal(ceiledVo2.steps[1].targetValue, '3:40-3:46/km');
    assert.ok((ceiledVo2.warnings || []).some((w) => w.includes('Pace ceiling enforced')));

    const overlyFastThreshold: OrchestratedRunningSession = {
      id: 's-thr',
      date: '2026-12-11',
      name: 'Threshold Cruise',
      modality: 'run_threshold',
      durationMin: 50,
      distanceKm: 11,
      intensity: 'high',
      description: '- Threshold 20m 3:50/km',
      steps: [{ label: 'Threshold', durationMin: 20, targetType: 'pace', targetValue: '3:50/km' }],
    };
    const ceiledThr = enforceCurrentAbilityPaceCeiling(overlyFastThreshold, profile);
    assert.equal(ceiledThr.steps[0].targetValue, '4:05/km');
  });

  it('auto-estimates realistic abilities from runs without throwing', () => {
    const est = autoEstimateAbilitiesFromRuns({ persist: true });
    assert.ok(est.estimated.vdotEstimate >= 30 && est.estimated.vdotEstimate <= 72);
    assert.ok(est.estimated.thresholdPaceMps > 2);
    assert.ok(est.profile.abilities?.weeklyKmCap && est.profile.abilities.weeklyKmCap >= 20);
  });

  it('supports non-destructive pending SZTAB inbox and partial/whole acceptance', () => {
    // Seed an existing active session on 2026-12-08
    setSnapshotOrchestratedPlan({
      id: 'active-1',
      orchestratedBy: 'sztab',
      priorityTier: 'secondary_build',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      syncedAt: '2026-12-07T08:00:00Z',
      updatedAt: '2026-12-07T08:00:00Z',
      rationale: 'Existing active plan',
      mode: 'snapshot',
      sessions: [
        {
          id: 'keep-mon',
          date: '2026-12-08',
          name: 'Existing Monday Easy',
          modality: 'run_easy',
          durationMin: 40,
          distanceKm: 8,
          intensity: 'low',
          description: '- Easy 40m 74-84% LTHR',
          steps: [{ label: 'Easy', durationMin: 40, targetType: 'hr', targetValue: '74-84% LTHR' }],
        },
      ],
    });

    // Stage a pending SZTAB plan for Wed & Fri
    setSnapshotPendingSztabPlan({
      id: 'sztab-run-2026-12-07',
      proposalId: 'prop-42',
      pushedAt: '2026-12-07T09:00:00Z',
      orchestratedBy: 'sztab',
      priorityTier: 'primary_peak',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      syncedAt: '2026-12-07T09:00:00Z',
      updatedAt: '2026-12-07T09:00:00Z',
      rationale: 'Proposed microcycle',
      mode: 'snapshot',
      sessions: [
        {
          id: 'prop-wed',
          date: '2026-12-10',
          name: 'Wednesday Threshold',
          modality: 'run_threshold',
          durationMin: 55,
          distanceKm: 11.5,
          intensity: 'high',
          description: '- Threshold 20m 4:10/km',
          steps: [{ label: 'Threshold', durationMin: 20, targetType: 'pace', targetValue: '4:10/km' }],
        },
        {
          id: 'prop-fri',
          date: '2026-12-12',
          name: 'Friday Easy',
          modality: 'run_easy',
          durationMin: 45,
          distanceKm: 9,
          intensity: 'low',
          description: '- Easy 45m 74-84% LTHR',
          steps: [{ label: 'Easy', durationMin: 45, targetType: 'hr', targetValue: '74-84% LTHR' }],
        },
      ],
    });

    // Active plan must remain untouched while pending is staged
    assert.equal(getSnapshotOrchestratedPlan()?.sessions.length, 1);
    assert.equal(getSnapshotPendingSztabPlan()?.sessions.length, 2);

    // Partial accept: only prop-wed
    const res = decideSnapshotPendingSztabPlan({ mode: 'accept_selected', selectedIds: ['prop-wed'] });
    assert.equal(res.acceptedSessions.length, 1);
    assert.equal(res.decisions['prop-wed'], 'accepted');
    assert.equal(res.decisions['prop-fri'], 'rejected');

    const active = getSnapshotOrchestratedPlan();
    assert.equal(active?.sessions.length, 2);
    assert.ok(active?.sessions.some((s) => s.id === 'keep-mon'));
    assert.ok(active?.sessions.some((s) => s.id === 'prop-wed'));
    assert.equal(getSnapshotPendingSztabPlan(), null);

    // Verify sztab_acceptance_ledger_v1 & paweldos.sharedCalendar.v1
    const ledger = JSON.parse((globalThis as any).window.localStorage.getItem('sztab_acceptance_ledger_v1'));
    assert.equal(ledger['prop-wed'].status, 'accepted');
    assert.equal(ledger['prop-fri'].status, 'rejected');

    const sharedCal = JSON.parse((globalThis as any).window.localStorage.getItem('paweldos.sharedCalendar.v1'));
    assert.equal(sharedCal.sessions.length, 2);
    assert.equal(sharedCal.sessions.find((s: any) => s.id === 'prop-wed').acceptanceStatus, 'accepted');
    assert.equal(sharedCal.sessions.find((s: any) => s.id === 'prop-wed').status, 'accepted');
    assert.equal(sharedCal.sessions.find((s: any) => s.id === 'prop-fri').acceptanceStatus, 'rejected');
    assert.equal(sharedCal.sessions.find((s: any) => s.id === 'prop-fri').status, 'rejected');
  });

  it('detects durable memory candidates without silent auto-save and mirrors on confirm', () => {
    assert.equal(detectDurableMemoryCandidate('What is my HRV today?'), null);

    const candidate = detectDurableMemoryCandidate(
      'My left Achilles has been a bit sore after hills this week.',
    );
    assert.ok(candidate);
    assert.equal(candidate.category, 'injury');

    // Confirm save
    const saved = addSnapshotCoachMemory(candidate.category, candidate.fact);
    assert.equal(saved.ok, true);

    const sharedRaw = (globalThis as any).window.localStorage.getItem('paweldos.sharedMemories.v1');
    const shared = JSON.parse(sharedRaw);
    assert.equal(shared.length, 1);
    assert.equal(shared[0].source, 'biegatak');
    assert.equal(shared[0].category, 'injury');
  });
});
