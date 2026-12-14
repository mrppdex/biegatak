import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCrossAppToReadiness,
  evaluateRunningHandoffNotes,
  mergeBiegatakLocalAndRemote,
  normalizeRunActivityToLoadEvent,
} from '../crossAppCoach.ts';
import {
  buildLocalSnapshotCoachReply,
  getSnapshotCoachDashboard,
} from '../../data/snapshotCoach.ts';
import type { ActivitySummary } from '../../types/intervals.ts';
import type { ReadinessSnapshot } from '../../types/coach.ts';

describe('BiegaTak cross-app coach & sync', () => {
  const nowMs = Date.parse('2026-12-05T12:00:00Z');

  it('normalizes run activities and emits Fieldwork fatigue warnings for long/hard runs', () => {
    const longRun: ActivitySummary = {
      id: 'i9991',
      start_date_local: '2026-12-05T07:00:00',
      type: 'TrailRun',
      name: 'Montenvers Long Climb',
      distance: 21350,
      moving_time: 6300,
      total_elevation_gain: 520,
      average_speed: 3.38,
      average_heartrate: 152,
      icu_training_load: 132,
    };

    const ev = normalizeRunActivityToLoadEvent(longRun);
    assert.equal(ev.sourceApp, 'biegatak');
    assert.equal(ev.modality, 'trail_run');
    assert.equal(ev.distanceKm, 21.35);
    assert.equal(ev.elevationGainM, 520);
    assert.ok((ev.lowerBodyLoad ?? 0) >= 80);

    const notes = evaluateRunningHandoffNotes([longRun], nowMs);
    assert.equal(notes.length, 2);
    assert.equal(notes[0].toApp, 'fieldwork');
    assert.equal(notes[0].priority, 'high');
    assert.equal(notes[0].dedupeKey, 'bt-run-i9991');
    assert.equal(notes[1].toApp, 'cruxlab');
    assert.equal(notes[1].dedupeKey, 'bt-run-cl-i9991');
  });

  it('downgrades GREEN readiness to AMBER when Fieldwork reports heavy legs or high-priority note', () => {
    const baseReadiness: ReadinessSnapshot = {
      asOfDate: '2026-12-05',
      verdict: 'GREEN',
      reasons: ['HRV stable'],
      recommendation: 'Proceed as planned.',
      hrv: {
        todayMs: 70,
        mean60Ms: 68,
        sd60Ms: 4,
        lowBoundMs: 66,
        highBoundMs: 70,
        n60: 60,
        legacyLowDaysInLast3: 0,
        legacyRuleTriggered: false,
        todayZ: 0.5,
        lnMean60: 4.2,
        lnSd60: 0.06,
        swcLowLn: 4.17,
        swcHighLn: 4.23,
        lnMean7: 4.22,
        lnCv7Pct: 1.5,
        rawCv7Pct: 4.0,
        lnStatus: 'normal',
        recent7Days: [],
      },
      rhr: { todayBpm: 45, mean60Bpm: 46, sd60Bpm: 1.5, todayZ: -0.6 },
      sleep: { lastNightH: 7.8, median60H: 7.5, balance3dH: 0.5 },
      load: {
        ctl: 54,
        atl: 55,
        tsb: -1,
        ewmaAcuteRun: 50,
        ewmaChronicRun: 52,
        ewmaAcwrRun: 0.96,
        ewmaAcwrStatus: 'sweet_spot',
        ewmaAcuteAll: 55,
        ewmaChronicAll: 54,
        ewmaAcwrAll: 1.02,
        monotony7dRun: 1.3,
        strain7dRun: 400,
        monotony7dAll: 1.4,
        strain7dAll: 450,
        runLoad7d: 310,
        allLoad7d: 340,
      },
      recentCrossTraining48h: [],
    };

    const adjusted = applyCrossAppToReadiness(
      baseReadiness,
      {
        app: 'biegatak',
        recentLoad: [],
        peerLoad: [
          {
            source_app: 'fieldwork',
            external_event_id: 'fw-legs-1',
            occurred_at: '2026-12-04T18:00:00Z',
            local_date: '2026-12-04',
            duration_min: 45,
            modality: 'run_conditioning',
            rpe: 9,
            load_score: 405,
            lower_body_load: 78,
            summary: '45m Fieldwork lower-body strength',
          },
        ],
        activePeerNotes: [
          {
            id: 'note-fw-1',
            from_app: 'fieldwork',
            to_app: 'biegatak',
            category: 'fatigue_warning',
            priority: 'high',
            message: 'Heavy lower-body strength logged; keep runs easy <=151 bpm.',
            created_at: '2026-12-04T19:00:00Z',
            expires_at: '2026-12-06T19:00:00Z',
          },
        ],
      },
      nowMs,
    );

    assert.equal(adjusted.verdict, 'AMBER');
    assert.equal(adjusted.recentCrossTraining48h.length, 1);
    assert.ok(adjusted.reasons[0].includes('Fieldwork Coach Note'));
  });

  it('merges BiegaTak state with deletion tombstones and strips secrets', () => {
    const merged = mergeBiegatakLocalAndRemote(
      {
        updatedAt: 5000,
        runtimeConfig: { mode: 'snapshot', deepseekApiKey: 'sk-local', deepseekModel: 'deepseek-chat' },
        coachStore: {
          todayAnchor: '2026-12-05',
          threads: [{ id: 't1', title: 'Keep', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-05T08:00:00Z' }],
          deletedThreadIds: { t_old: Date.parse('2026-12-05T09:00:00Z') },
          messagesByThread: { t1: [{ id: 1, clientId: 'm1', role: 'user', content: 'Hi', createdAt: '2026-12-05T08:00:00Z' }] },
          memories: [],
          actionsById: {},
        },
      },
      {
        updatedAt: 4000,
        runtimeConfig: { mode: 'snapshot', deepseekApiKey: 'sk-remote' },
        coachStore: {
          todayAnchor: '2026-12-04',
          threads: [
            { id: 't1', title: 'Keep', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-04T08:00:00Z' },
            { id: 't_old', title: 'Old', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
          ],
          messagesByThread: { t1: [{ id: 2, clientId: 'm2', role: 'assistant', content: 'Hello', createdAt: '2026-12-05T08:01:00Z' }] },
          memories: [],
          actionsById: {},
        },
      },
    );

    assert.equal(merged.runtimeConfig.deepseekApiKey, undefined);
    assert.deepEqual(merged.coachStore.threads.map((t: any) => t.id), ['t1']);
    assert.equal(merged.coachStore.messagesByThread.t1.length, 2);
  });

  it('produces deterministic local fallback coach replies grounded in snapshot dashboard', () => {
    const dash = getSnapshotCoachDashboard();
    const reply = buildLocalSnapshotCoachReply(dash, 'interference', 'Check Fieldwork interference');
    assert.ok(reply.includes('Cross-Training & Interference Audit'));
    assert.ok(reply.includes(dash.readiness.verdict));
  });

  it('preserves remote live runtimeConfig when local device has updatedAt = 0, and prefers newer local switch', () => {
    const hydrated = mergeBiegatakLocalAndRemote(
      {
        updatedAt: 0,
        runtimeConfig: { mode: 'snapshot', backendUrl: '' },
        viewConfig: { units: 'metric', basemap: 'dark' },
        coachStore: {},
      },
      {
        updatedAt: 5000,
        runtimeConfig: { mode: 'live', backendUrl: 'https://www.pawelpiela.com/biegatak-api' },
        viewConfig: { units: 'imperial', basemap: 'topo' },
        coachStore: {},
      },
    );
    assert.equal(hydrated.runtimeConfig.mode, 'live');
    assert.equal(hydrated.runtimeConfig.backendUrl, 'https://www.pawelpiela.com/biegatak-api');
    assert.equal(hydrated.viewConfig.units, 'imperial');
    assert.equal(hydrated.updatedAt, 5000);

    const switchedBack = mergeBiegatakLocalAndRemote(
      {
        updatedAt: 9000,
        runtimeConfig: { mode: 'snapshot', backendUrl: 'https://www.pawelpiela.com/biegatak-api' },
        viewConfig: { units: 'metric', basemap: 'dark' },
        coachStore: {},
      },
      {
        updatedAt: 5000,
        runtimeConfig: { mode: 'live', backendUrl: 'https://www.pawelpiela.com/biegatak-api' },
        viewConfig: { units: 'imperial', basemap: 'topo' },
        coachStore: {},
      },
    );
    assert.equal(switchedBack.runtimeConfig.mode, 'snapshot');
    assert.equal(switchedBack.viewConfig.units, 'metric');
    assert.equal(switchedBack.updatedAt, 9000);
  });

  it('incorporates CruxLab climbing load and notes into BiegaTak readiness', () => {
    const adjusted = applyCrossAppToReadiness(
      {
        asOfDate: '2026-12-05',
        verdict: 'GREEN',
        reasons: ['HRV stable'],
        recommendation: 'Proceed as planned.',
        hrv: {
          todayMs: 70, mean60Ms: 68, sd60Ms: 4, lowBoundMs: 66, highBoundMs: 70, n60: 60,
          legacyLowDaysInLast3: 0, legacyRuleTriggered: false, todayZ: 0.5,
          lnMean60: 4.2, lnSd60: 0.06, swcLowLn: 4.17, swcHighLn: 4.23,
          lnMean7: 4.22, lnCv7Pct: 1.5, rawCv7Pct: 4.0, lnStatus: 'normal', recent7Days: [],
        },
        rhr: { todayBpm: 45, mean60Bpm: 46, sd60Bpm: 1.5, todayZ: -0.6 },
        sleep: { lastNightH: 7.8, median60H: 7.5, balance3dH: 0.5 },
        load: {
          ctl: 54, atl: 55, tsb: -1, ewmaAcuteRun: 50, ewmaChronicRun: 52,
          ewmaAcwrRun: 0.96, ewmaAcwrStatus: 'sweet_spot', ewmaAcuteAll: 55, ewmaChronicAll: 54,
          ewmaAcwrAll: 1.02, monotony7dRun: 1.3, strain7dRun: 400, monotony7dAll: 1.4,
          strain7dAll: 450, runLoad7d: 310, allLoad7d: 340,
        },
        recentCrossTraining48h: [],
      },
      {
        app: 'biegatak',
        recentLoad: [],
        peerLoad: [
          {
            source_app: 'cruxlab',
            external_event_id: 'cl-comp-1',
            occurred_at: '2026-12-05T08:00:00Z',
            local_date: '2026-12-05',
            duration_min: 120,
            modality: 'climbing_competition',
            rpe: 9,
            load_score: 1080,
            finger_load: 88,
            summary: '120m CruxLab Regional Finals',
          },
        ],
        activePeerNotes: [],
      },
      nowMs,
    );

    assert.equal(adjusted.verdict, 'AMBER');
    assert.equal(adjusted.recentCrossTraining48h.length, 1);
    assert.equal(adjusted.recentCrossTraining48h[0].type, 'RockClimbing');
    assert.ok(adjusted.reasons[0].includes('CruxLab'));
  });

  it('preserves origin/ownership/orchestratedBy on orchestratedPlan and honors plan-clear tombstones', () => {
    const mcpPlan = {
      id: 'mcp-plan-1',
      orchestratedBy: 'running',
      origin: 'coach',
      ownership: 'coach_editable',
      priorityTier: 'primary_peak',
      weekStart: '2026-12-14',
      weekEnd: '2026-12-20',
      syncedAt: '2026-12-14T08:00:00Z',
      updatedAt: '2026-12-14T08:00:00Z',
      rationale: 'MCP plan',
      mode: 'live',
      sessions: [
        {
          id: 's-1',
          date: '2026-12-15',
          name: 'Easy Run',
          modality: 'run_easy',
          durationMin: 40,
          distanceKm: 7.5,
          intensity: 'low',
          description: '- Easy 40m',
          steps: [],
          origin: 'coach',
          ownership: 'coach_editable',
        },
      ],
    };

    const merged = mergeBiegatakLocalAndRemote(
      { updatedAt: 1000, coachStore: {} },
      { updatedAt: 2000, coachStore: { orchestratedPlan: mcpPlan } },
    );
    assert.equal(merged.coachStore.orchestratedPlan.orchestratedBy, 'running');
    assert.equal(merged.coachStore.orchestratedPlan.origin, 'coach');
    assert.equal(merged.coachStore.orchestratedPlan.ownership, 'coach_editable');
    assert.equal(merged.coachStore.orchestratedPlan.sessions[0].origin, 'coach');

    const clearedAt = Date.parse('2026-12-14T09:00:00Z');
    const mergedCleared = mergeBiegatakLocalAndRemote(
      { updatedAt: clearedAt, coachStore: { orchestratedPlan: null, orchestratedPlanClearedAt: clearedAt } },
      { updatedAt: 2000, coachStore: { orchestratedPlan: mcpPlan } },
    );
    assert.equal(mergedCleared.coachStore.orchestratedPlan, null);
    assert.equal(mergedCleared.coachStore.orchestratedPlanClearedAt, clearedAt);
  });

  it('sets rpeSource=athlete for perceived_exertion or athlete override and rpeSource=derived for modality default (#87)', () => {
    const baseRun = {
      id: 'i221873334',
      start_date_local: '2026-12-12T08:30:00',
      type: 'Run',
      name: 'Easy Run',
      distance: 10160,
      moving_time: 2880,
      total_elevation_gain: 50,
      icu_training_load: 65,
    };

    const derivedEv = normalizeRunActivityToLoadEvent(baseRun as any);
    assert.equal(derivedEv.rpe, 5.5);
    assert.equal(derivedEv.metadata?.rpeSource, 'derived');

    const icuEv = normalizeRunActivityToLoadEvent({ ...baseRun, perceived_exertion: 7.5 } as any);
    assert.equal(icuEv.rpe, 7.5);
    assert.equal(icuEv.metadata?.rpeSource, 'athlete');

    const overrideEv = normalizeRunActivityToLoadEvent(
      { ...baseRun, perceived_exertion: 7.5 } as any,
      { rpe: 8, durationMin: 52, rpeSource: 'athlete', updatedAt: 1000 },
    );
    assert.equal(overrideEv.rpe, 8);
    assert.equal(overrideEv.durationMin, 52);
    assert.equal(overrideEv.metadata?.rpeSource, 'athlete');

    const merged = mergeBiegatakLocalAndRemote(
      {
        updatedAt: 2000,
        coachStore: {
          activityRpeOverrides: {
            i221873334: { rpe: 8, durationMin: 52, rpeSource: 'athlete', updatedAt: 2000 },
          },
        },
      },
      {
        updatedAt: 1000,
        coachStore: {
          activityRpeOverrides: {
            i221873334: { rpe: 6, durationMin: 48, rpeSource: 'athlete', updatedAt: 1000 },
          },
        },
      },
    );
    assert.equal(merged.coachStore.activityRpeOverrides.i221873334.rpe, 8);
  });
});
