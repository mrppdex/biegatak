import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRunningHandoffNotes,
  extractRecentLiveRunsForSync,
  isDemoBiegatakProfile,
  isSnapshotDemoActivityId,
  isSnapshotOverviewData,
  mergeBiegatakLocalAndRemote,
} from '../crossAppCoach.ts';
import {
  apiJson,
  cloudSync,
  getCloudAccessToken,
  hasLocalUserData,
  isDemoRunPeerNote,
  sanitizeSnapshotForCloud,
} from '../cloudSync.ts';
import { SNAPSHOT_ATHLETE, SNAPSHOT_COACH_PROFILE, getSnapshotState } from '../../data/snapshotDataset.ts';
import { getSnapshotCoachDashboard } from '../../data/snapshotCoach.ts';
import type { ActivitySummary } from '../../types/intervals.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

const origWindow = (globalThis as any).window;
const origDocument = (globalThis as any).document;
const origFetch = globalThis.fetch;

afterEach(() => {
  if (origWindow === undefined) delete (globalThis as any).window;
  else (globalThis as any).window = origWindow;

  if (origDocument === undefined) delete (globalThis as any).document;
  else (globalThis as any).document = origDocument;

  globalThis.fetch = origFetch;
});

describe('BiegaTak #72/#81/#73 cloud sync, auth, and demo guards', () => {
  it('#72: apiJson sends Authorization Bearer from gotrue.user / nf_jwt and retries once after 401 refresh', async () => {
    const ls = createMemoryStorage();
    ls.setItem(
      'gotrue.user',
      JSON.stringify({ token: { access_token: 'stale-jwt-123' } }),
    );
    (globalThis as any).window = {
      localStorage: ls,
      dispatchEvent: () => true,
    };
    (globalThis as any).document = { cookie: 'nf_jwt=cookie-jwt-fallback' };

    assert.equal(getCloudAccessToken(), 'stale-jwt-123');

    const calls: Array<{ url: string; auth: string | undefined; credentials: RequestCredentials | undefined }> = [];
    globalThis.fetch = (async (url: any, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({
        url: String(url),
        auth: headers.Authorization,
        credentials: init?.credentials,
      });
      if (calls.length === 1) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      }
      return new Response(JSON.stringify({ ok: true, upsertedCount: 2 }), { status: 200 });
    }) as typeof fetch;

    const result = await apiJson<{ ok: boolean; upsertedCount: number }>(
      '/api/coach/load',
      { method: 'POST', body: JSON.stringify({ events: [] }) },
      true,
      undefined,
      {
        refreshSessionFn: async () => 'fresh-jwt-456',
      },
    );

    assert.equal(result.ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].auth, 'Bearer stale-jwt-123');
    assert.equal(calls[0].credentials, 'same-origin');
    assert.equal(calls[1].auth, 'Bearer fresh-jwt-456');

    // Falls back to nf_jwt cookie when gotrue.user is absent
    ls.removeItem('gotrue.user');
    assert.equal(getCloudAccessToken(), 'cookie-jwt-fallback');
  });

  it('#72 + #81: extractRecentLiveRunsForSync includes real 12/13 Dec runs in live mode and blocks snapshot/demo runs', () => {
    const nowMs = Date.parse('2026-12-14T16:15:00Z');
    const dec12: ActivitySummary = {
      id: 'i221300100',
      start_date_local: '2026-12-12T10:15:00',
      type: 'Run',
      name: 'Easy 10.2 km',
      distance: 10200,
      moving_time: 3120,
      total_elevation_gain: 65,
      average_speed: 3.27,
      average_heartrate: 144,
      icu_training_load: 58,
    };
    const dec13: ActivitySummary = {
      id: 'i221399900',
      start_date_local: '2026-12-13T14:00:00',
      type: 'Run',
      name: 'Sunday Long Run 20.1 km',
      distance: 20100,
      moving_time: 6420,
      total_elevation_gain: 185,
      average_speed: 3.13,
      average_heartrate: 149,
      icu_training_load: 118,
    };
    const oldNov: ActivitySummary = {
      id: 'i210000001',
      start_date_local: '2026-11-20T09:00:00',
      type: 'Run',
      name: 'Too old',
      distance: 10000,
      moving_time: 3000,
      total_elevation_gain: 50,
      average_speed: 3.33,
      average_heartrate: 145,
      icu_training_load: 55,
    };
    const demoRun: ActivitySummary = {
      id: 'i900101',
      start_date_local: '2026-12-13T18:00:00',
      type: 'Run',
      name: 'Arve Valley Threshold Cruise 5x1km',
      distance: 11420,
      moving_time: 2925,
      total_elevation_gain: 124,
      average_speed: 3.9,
      average_heartrate: 158,
      icu_training_load: 84,
    };

    const liveOverview = {
      athlete: { id: 'i12345', name: 'Pawel Piela' },
      activities: [dec12, oldNov, dec13, demoRun],
    };

    // Live mode returns real Dec 13 & Dec 12 runs newest-first, stripping oldNov & i900101
    const extracted = extractRecentLiveRunsForSync(liveOverview, 'live', nowMs);
    assert.deepEqual(
      extracted.map((a) => a.id),
      ['i221399900', 'i221300100'],
    );

    // Snapshot mode ALWAYS returns empty even with real-looking runs
    assert.deepEqual(extractRecentLiveRunsForSync(liveOverview, 'snapshot', nowMs), []);

    // Snapshot dataset (DEMO-01 / i900101..i900140) is blocked even if mode were misreported as live
    const snap = getSnapshotState();
    assert.equal(isSnapshotOverviewData({ athlete: SNAPSHOT_ATHLETE, activities: snap.activities }, 'live'), true);
    assert.deepEqual(
      extractRecentLiveRunsForSync({ athlete: SNAPSHOT_ATHLETE, activities: snap.activities }, 'live', nowMs),
      [],
    );
  });

  it('#81: blocks i900101-i900103 from handoff notes, peer note helpers, and pushLoadEvents', async () => {
    assert.equal(isSnapshotDemoActivityId('i900101'), true);
    assert.equal(isSnapshotDemoActivityId('i900102'), true);
    assert.equal(isSnapshotDemoActivityId('i900103'), true);
    assert.equal(isSnapshotDemoActivityId('i900140'), true);
    assert.equal(isSnapshotDemoActivityId('i221259571'), false);

    const nowMs = Date.parse('2026-12-14T16:00:00Z');
    const demoActivities: ActivitySummary[] = [
      {
        id: 'i900101',
        start_date_local: '2026-12-14T08:00:00',
        type: 'Run',
        name: 'Arve Valley Threshold Cruise 5x1km',
        distance: 11420,
        moving_time: 2925,
        total_elevation_gain: 124,
        average_speed: 3.9,
        average_heartrate: 158,
        icu_training_load: 84,
      },
      {
        id: 'i900102',
        start_date_local: '2026-12-13T10:00:00',
        type: 'TrailRun',
        name: 'Montenvers Ridge Trail Climb',
        distance: 15640,
        moving_time: 4680,
        total_elevation_gain: 542,
        average_speed: 3.34,
        average_heartrate: 153,
        icu_training_load: 112,
      },
    ];
    assert.deepEqual(evaluateRunningHandoffNotes(demoActivities, nowMs), []);

    assert.equal(
      isDemoRunPeerNote({
        fromApp: 'biegatak',
        toApp: 'fieldwork',
        dedupeKey: 'bt-run-i900101',
        context: { activityId: 'i900101' },
      }),
      true,
    );
    assert.equal(
      isDemoRunPeerNote({
        fromApp: 'biegatak',
        toApp: 'fieldwork',
        dedupeKey: 'bt-run-i221399900',
        context: { activityId: 'i221399900' },
      }),
      false,
    );

    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const pushRes = await cloudSync.pushLoadEvents([
      {
        sourceApp: 'biegatak',
        externalEventId: 'i900101',
        occurredAt: '2026-12-14T08:00:00Z',
        localDate: '2026-12-14',
        durationMin: 49,
        modality: 'run_threshold',
        rpe: 8,
        loadScore: 84,
      },
    ]);
    assert.equal(pushRes.skipped, true);
    assert.equal(fetchCalled, false);

    // Signed-out guard: never fires /api/sync/state/* or /api/coach/* when signed out
    const ls = createMemoryStorage();
    ls.setItem(
      'biegatak.runtimeConfig.v1',
      JSON.stringify({ mode: 'live', backendUrl: 'https://www.pawelpiela.com/biegatak-api' }),
    );
    (globalThis as any).window = {
      localStorage: ls,
      dispatchEvent: () => true,
    };
    const realPushWhenSignedOut = await cloudSync.pushLoadEvents([
      {
        sourceApp: 'biegatak',
        externalEventId: 'i221399900',
        occurredAt: '2026-12-13T14:00:00Z',
        localDate: '2026-12-13',
        durationMin: 107,
        modality: 'run_long',
        rpe: 7.5,
        loadScore: 118,
      },
    ]);
    assert.equal(realPushWhenSignedOut.skipped, true);
    await cloudSync.syncNow('push');
    await cloudSync.flushCrossAppQueue();
    assert.equal(fetchCalled, false);
  });

  it('#73: identifies Alex Rivera demo profile, excludes it from hasLocalUserData/cloud snapshot, and never overwrites real cloud profiles', () => {
    assert.equal(isDemoBiegatakProfile(SNAPSHOT_COACH_PROFILE), true);
    assert.equal(
      isDemoBiegatakProfile({ athleteName: 'Alex Rivera', goals: [], schedule: {}, standingRules: [] }),
      true,
    );

    const realProfile = {
      athleteName: 'Pawel Piela',
      location: { name: 'Dublin', lat: 53.35, lon: -6.26, timezone: 'Europe/Dublin' },
      goals: [
        {
          distance: 'Marathon',
          distanceKm: 42.195,
          targetTimeSec: 12600,
          targetLabel: '3:30:00',
          targetPaceSecKm: 298,
          horizon: 'Autumn',
        },
      ],
      schedule: {
        weekdayRunTime: '18:00',
        weekendRunTime: '14:00',
        weekdayQualityMaxMin: 60,
        restDays: ['Monday'],
        runsPerWeek: 5,
        flexibleFridayRest: true,
      },
      physiology: {
        vdotEstimate: 49.5,
        thresholdPaceMps: 3.7,
        lthr: 168,
        maxHr: 190,
        easyHrCapBpm: 151,
        easyHrCapPctLthr: 90,
        hrZones: [139, 151, 161, 168, 176, 184, 190],
      },
      standingRules: ['Weekend runs at 14:00.'],
    };
    assert.equal(isDemoBiegatakProfile(realProfile), false);

    // Untouched snapshot state is NOT treated as user data
    const untouchedSnap = {
      app: 'biegatak',
      updatedAt: 0,
      runtimeConfig: { mode: 'snapshot', backendUrl: '' },
      viewConfig: { units: 'metric', basemap: 'dark' },
      coachStore: {
        profile: structuredClone(SNAPSHOT_COACH_PROFILE),
        threads: [{ id: 'thread-demo-debrief', title: 'Demo' }],
        messagesByThread: { 'thread-demo-debrief': [{ id: 1, role: 'user', content: 'demo' }] },
        memories: [{ id: 1, category: 'goal', fact: 'Annecy 10K' }],
        actionsById: { 'act-demo-1': { id: 'act-demo-1', status: 'pending' } },
      },
    };
    assert.equal(hasLocalUserData(untouchedSnap), false);

    // Sanitizing strips demo profile, demo threads, seed memories, pending demo actions, and secrets
    const sanitized = sanitizeSnapshotForCloud({
      ...untouchedSnap,
      runtimeConfig: { mode: 'live', backendToken: 'secret-tok', geminiApiKey: 'secret-gm' },
    });
    assert.equal(sanitized.coachStore.profile, undefined);
    assert.deepEqual(sanitized.coachStore.threads, []);
    assert.deepEqual(sanitized.coachStore.messagesByThread, {});
    assert.deepEqual(sanitized.coachStore.memories, []);
    assert.deepEqual(sanitized.coachStore.actionsById, {});
    assert.equal(sanitized.runtimeConfig.backendToken, undefined);
    assert.equal(sanitized.runtimeConfig.geminiApiKey, undefined);

    // Real profile IS treated as user data and preserved by sanitization
    const realSnap = {
      ...untouchedSnap,
      coachStore: {
        ...untouchedSnap.coachStore,
        profile: realProfile,
      },
    };
    assert.equal(hasLocalUserData(realSnap), true);
    assert.equal(sanitizeSnapshotForCloud(realSnap).coachStore.profile.athleteName, 'Pawel Piela');

    // Merge: newer local updatedAt with Alex Rivera demo profile MUST NOT overwrite remote Pawel Piela
    const mergedRemoteWins = mergeBiegatakLocalAndRemote(
      {
        app: 'biegatak',
        updatedAt: 999999,
        coachStore: {
          profile: structuredClone(SNAPSHOT_COACH_PROFILE),
          threads: [],
          memories: [],
        },
      },
      {
        app: 'biegatak',
        updatedAt: 1000,
        coachStore: {
          profile: realProfile,
          threads: [],
          memories: [],
        },
      },
    );
    assert.equal(mergedRemoteWins.coachStore.profile.athleteName, 'Pawel Piela');
    assert.equal(mergedRemoteWins.coachStore.profile.schedule.weekendRunTime, '14:00');

    // Merge: if both sides only have Alex Rivera demo profile, merged profile is omitted (not Alex Rivera)
    const mergedBothDemo = mergeBiegatakLocalAndRemote(
      { app: 'biegatak', updatedAt: 5000, coachStore: { profile: structuredClone(SNAPSHOT_COACH_PROFILE) } },
      { app: 'biegatak', updatedAt: 4000, coachStore: { profile: structuredClone(SNAPSHOT_COACH_PROFILE) } },
    );
    assert.equal(mergedBothDemo.coachStore.profile, undefined);

    // Merge: sectionTimestamps.coachProfile protects newer MCP edit from top-level updatedAt bump on Sync
    const mergedSectionTs = mergeBiegatakLocalAndRemote(
      {
        app: 'biegatak',
        updatedAt: 9000,
        sectionTimestamps: { coachProfile: 1000 },
        coachStore: {
          profile: { ...realProfile, athleteName: 'Pawel Old' },
        },
      },
      {
        app: 'biegatak',
        updatedAt: 2000,
        sectionTimestamps: { coachProfile: 2000 },
        coachStore: {
          profile: { ...realProfile, athleteName: 'Pawel Piela' },
        },
      },
    );
    assert.equal(mergedSectionTs.coachStore.profile.athleteName, 'Pawel Piela');
  });

  it('#73: snapshotCoach loadStore hydrates partial MCP-written profile instead of resetting to Alex Rivera', () => {
    const ls = createMemoryStorage();
    ls.setItem(
      'biegatak.snapshotCoachStore.v1',
      JSON.stringify({
        profile: {
          athleteName: 'Pawel Piela',
          schedule: { weekendRunTime: '14:00' },
          goals: [
            {
              distance: 'Marathon',
              distanceKm: 42.195,
              targetTimeSec: 12600,
              targetLabel: '3:30:00',
              targetPaceSecKm: 298,
              horizon: '2027',
            },
          ],
        },
        memories: [{ id: 105, category: 'goal', fact: 'Sub-20 5K', source: 'user', createdAt: '2026-12-14T10:00:00Z' }],
      }),
    );
    (globalThis as any).window = {
      localStorage: ls,
      dispatchEvent: () => true,
    };

    const dash = getSnapshotCoachDashboard();
    assert.equal(dash.profile.athleteName, 'Pawel Piela');
    assert.equal(dash.profile.schedule.weekendRunTime, '14:00');
    assert.equal(dash.profile.goals[0].distance, 'Marathon');
    assert.ok(dash.memories.some((m) => m.fact === 'Sub-20 5K'));
  });

  it('signed-out zero-network guard: makes zero fetch requests when signed out', async () => {
    const ls = createMemoryStorage();
    (globalThis as any).window = {
      localStorage: ls,
      dispatchEvent: () => true,
    };
    let fetchCalls = 0;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error('Network should not be called when signed out');
    }) as any;

    try {
      assert.equal(cloudSync.getStatus().user, null);
      await cloudSync.refreshCrossAppContext();
      const pushRes = await cloudSync.pushLoadEvents([
        {
          sourceApp: 'biegatak',
          externalEventId: 'run-test-1',
          occurredAt: '2026-12-14T08:00:00Z',
          localDate: '2026-12-14',
          durationMin: 45,
          modality: 'run_easy',
          rpe: 5,
          loadScore: 50,
          lowerBodyLoad: 50,
          upperBodyLoad: 0,
          fingerLoad: 0,
          cardioLoad: 50,
        },
      ]);
      assert.equal(pushRes.skipped, true);
      await cloudSync.syncNow('hydrate');
      assert.equal(fetchCalls, 0);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
