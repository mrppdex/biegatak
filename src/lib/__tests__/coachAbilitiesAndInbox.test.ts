import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { enforceCurrentAbilityPaceCeiling } from '../runningPlanUtils.ts';
import { mergeCoachDashboardWithHydratedStore } from '../api.ts';
import {
  addSnapshotCoachMemory,
  autoEstimateAbilitiesFromRuns,
  detectDurableMemoryCandidate,
  getHydratedSnapshotCoachState,
  getSnapshotCoachDashboard,
  getSnapshotOrchestratedPlan,
  setSnapshotOrchestratedPlan,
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

describe('Hard pace ceiling, MCP plan hydration, live cloudStore merge, and memory opt-in', () => {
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

  it('hydrates MCP coach plan (orchestratedBy: running, origin: coach) and merges cloudStore into live dashboard', () => {
    setSnapshotOrchestratedPlan({
      id: 'mcp-run-2026-12-14',
      orchestratedBy: 'running',
      origin: 'coach',
      ownership: 'coach_editable',
      priorityTier: 'primary_peak',
      weekStart: '2026-12-14',
      weekEnd: '2026-12-20',
      syncedAt: '2026-12-14T08:00:00Z',
      updatedAt: '2026-12-14T08:00:00Z',
      rationale: 'MCP-written running microcycle',
      mode: 'live',
      sessions: [
        {
          id: 'mcp-mon',
          date: '2026-12-14',
          name: 'Monday Aerobic Base',
          modality: 'run_easy',
          durationMin: 45,
          distanceKm: 8.5,
          intensity: 'low',
          description: '- Easy 45m 74-84% LTHR',
          steps: [{ label: 'Easy', durationMin: 45, targetType: 'hr', targetValue: '74-84% LTHR' }],
          origin: 'coach',
          ownership: 'coach_editable',
        },
      ],
    });

    const active = getSnapshotOrchestratedPlan();
    assert.equal(active?.orchestratedBy, 'running');
    assert.equal(active?.origin, 'coach');
    assert.equal(active?.sessions.length, 1);

    // Simulate live /api/coach/dashboard lacking MCP plan/standingRules/memory, merged with hydrated cloud coachStore
    const liveDash = getSnapshotCoachDashboard();
    liveDash.orchestratedPlan = null;
    liveDash.profile = {
      ...liveDash.profile,
      standingRules: ['Never prescribe goal pace'],
    };
    liveDash.memories = [];

    const hydrated = getHydratedSnapshotCoachState();
    hydrated.profile = {
      ...hydrated.profile,
      athleteName: 'Pawel Piela',
      standingRules: ['Keep Friday flexible'],
    };
    hydrated.memories = [
      {
        id: 105,
        category: 'constraint',
        fact: 'Prefer morning runs before 08:00',
        source: 'mcp',
        createdAt: '2026-12-14T07:00:00Z',
      },
    ];

    const merged = mergeCoachDashboardWithHydratedStore(liveDash, hydrated);
    assert.equal(merged.orchestratedPlan?.id, 'mcp-run-2026-12-14');
    assert.equal(merged.orchestratedPlan?.origin, 'coach');
    assert.ok(merged.profile.standingRules.includes('Keep Friday flexible'));
    assert.ok(merged.memories.some((m) => m.id === 105));
  });

  it('detects durable memory candidates without silent auto-save or sharedMemories mirror', () => {
    assert.equal(detectDurableMemoryCandidate('What is my HRV today?'), null);

    const candidate = detectDurableMemoryCandidate(
      'My left Achilles has been a bit sore after hills this week.',
    );
    assert.ok(candidate);
    assert.equal(candidate.category, 'injury');

    const saved = addSnapshotCoachMemory(candidate.category, candidate.fact);
    assert.equal(saved.ok, true);
    assert.equal((globalThis as any).window.localStorage.getItem('paweldos.sharedMemories.v1'), null);
  });
});
