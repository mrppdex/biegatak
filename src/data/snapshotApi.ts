import type { ActivityBundle, OverviewResponse } from '../types/intervals';
import type {
  PatternAnalysisResponse,
  PatternTargetKey,
  RunCohort,
  TodayRunForecast,
} from '../types/patterns';
import type {
  CoachActionRecord,
  CoachDashboardResponse,
  CoachMemoryItem,
  CoachMessage,
  CoachProfile,
  CoachProvider,
  CoachRoutineKey,
  CoachThread,
  GeminiModelInfo,
  ShoeLedgerReport,
} from '../types/coach';
import { loadRuntimeConfig, saveRuntimeConfig } from '../lib/runtimeConfig';
import { getSnapshotState, SNAPSHOT_RUN_SETTINGS } from './snapshotDataset';
import {
  buildSnapshotPatternAnalysis,
  buildSnapshotRunForecastForDate,
} from './snapshotPatterns';
import {
  addSnapshotCoachMemory,
  approveSnapshotCoachAction,
  createSnapshotCoachThread,
  deleteSnapshotCoachMemory,
  deleteSnapshotCoachThread,
  getSnapshotCoachDashboard,
  getSnapshotCoachMessages,
  getSnapshotCoachModels,
  getSnapshotCoachThreads,
  rejectSnapshotCoachAction,
  setSnapshotShoeOverride,
  streamSnapshotCoachChat,
  updateSnapshotCoachProfile,
} from './snapshotCoach';
import { buildRollups, generateSyntheticBundle } from './snapshotTelemetry';

export const snapshotApi = {
  getStatus: async () => {
    const state = getSnapshotState();
    const cfg = loadRuntimeConfig();
    const runs = state.activities.filter((a) => a.type === 'Run' || a.type === 'TrailRun');
    return {
      configured: true,
      athleteId: state.athlete.id,
      hasApiKey: false,
      coachProvider: (cfg.coachProvider === 'deepseek' ? 'deepseek' : 'aistudio') as CoachProvider,
      agyInstalled: false,
      agyModel: 'gemini-3.8-flash-medium',
      hasGeminiKey: Boolean(cfg.geminiApiKey),
      geminiModel: cfg.geminiModel,
      hasDeepseekKey: Boolean(cfg.deepseekApiKey),
      deepseekModel: cfg.deepseekModel,
      hasPersonalGeminiKey: Boolean(cfg.geminiApiKey),
      hasPersonalDeepseekKey: Boolean(cfg.deepseekApiKey),
      allowSharedAiKeys: false,
      user: null,
      lastSyncAt: new Date().toISOString(),
      maptilerKey: cfg.maptilerKey,
      mapboxKey: '',
      counts: {
        activities: state.activities.length,
        runs: runs.length,
        cachedRoutes: state.routes.length,
        totalGpsRuns: runs.length,
      },
    };
  },

  saveConfig: async (payload: {
    athleteId?: string;
    apiKey?: string;
    maptilerKey?: string;
    mapboxKey?: string;
    geminiApiKey?: string;
    geminiModel?: string;
    deepseekApiKey?: string;
    deepseekModel?: string;
    coachProvider?: CoachProvider;
    agyModel?: string;
  }) => {
    saveRuntimeConfig({
      maptilerKey: payload.maptilerKey,
      coachProvider: payload.coachProvider === 'agy' ? 'aistudio' : payload.coachProvider,
      geminiApiKey: payload.geminiApiKey,
      geminiModel: payload.geminiModel,
      deepseekApiKey: payload.deepseekApiKey,
      deepseekModel: payload.deepseekModel,
    });
    return { ok: true };
  },

  syncAll: async () => {
    const state = getSnapshotState();
    return {
      ok: true,
      athlete: state.athlete.name,
      activitiesCount: state.activities.length,
      eventsCount: state.events.length,
      wellnessCount: state.wellness.length,
      routeStats: { fetched: 0, totalCached: state.routes.length },
    };
  },

  syncMoreRoutes: async (_limit = 40) => {
    const state = getSnapshotState();
    return {
      ok: true,
      fetched: 0,
      totalCached: state.routes.length,
    };
  },

  getOverview: async (allSports = false): Promise<OverviewResponse> => {
    const state = getSnapshotState();
    const cfg = loadRuntimeConfig();
    const filteredActivities = allSports
      ? state.activities
      : state.activities.filter((a) => a.type === 'Run' || a.type === 'TrailRun');

    const sportCounts: Record<string, number> = {};
    for (const a of state.activities) {
      sportCounts[a.type] = (sportCounts[a.type] || 0) + 1;
    }

    const rollups = allSports ? buildRollups(filteredActivities) : state.rollups;

    return {
      athlete: state.athlete,
      runSettings: state.runSettings,
      lastSyncAt: new Date().toISOString(),
      sportCounts,
      activities: filteredActivities,
      wellness: state.wellness,
      events: state.events,
      routes: state.routes,
      rollups,
      bestEfforts: state.bestEfforts,
      gear: state.gear,
      mapConfig: {
        maptilerKey: cfg.maptilerKey || '',
        mapboxKey: '',
      },
    };
  },

  getActivity: async (id: string, _refresh = false): Promise<ActivityBundle> => {
    const state = getSnapshotState();
    const direct = state.bundlesById.get(id);
    if (direct) return direct;

    // Fallback: synthesize a valid bundle if a non-run or arbitrary ID is requested
    const act =
      state.activities.find((a) => a.id === id) ||
      state.activities.find((a) => a.type === 'Run' || a.type === 'TrailRun')!;
    const pairedEvent = act.paired_event_id
      ? state.events.find((e) => e.id === act.paired_event_id) ?? null
      : null;

    return generateSyntheticBundle({
      activity: {
        ...act,
        distance: act.distance || 8000,
        moving_time: act.moving_time || 2400,
        total_elevation_gain: act.total_elevation_gain || 85,
        average_speed: act.average_speed || 3.33,
      },
      pairedEvent,
      runSettings: SNAPSHOT_RUN_SETTINGS,
      corridor: {
        centerLat: 45.9275,
        centerLng: 6.876,
        radiusLat: 0.01,
        radiusLng: 0.016,
        rotationRad: 0.35,
        baseAlt: 1035,
        peakGain: 72,
        climbNames: ['Valley Loop Rise'],
        hasIntervals: false,
        windSpeedMs: 2.5,
        windDeg: 225,
      },
      seedNum: 7,
    });
  },

  getPatterns: async (params: {
    from?: string;
    to?: string;
    cohort?: RunCohort;
    target?: PatternTargetKey;
    adjusted?: boolean;
    crossTraining?: boolean;
    forecastDate?: string;
    forecastHour?: number;
  }): Promise<PatternAnalysisResponse> =>
    buildSnapshotPatternAnalysis({
      from: params.from,
      to: params.to,
      cohort: params.cohort,
      target: params.target,
      adjusted: params.adjusted,
      includeCrossTraining: params.crossTraining,
      forecastDate: params.forecastDate,
      forecastHour: params.forecastHour,
    }),

  getPatternForecast: async (params: {
    date?: string;
    hour?: number;
    from?: string;
    to?: string;
    cohort?: RunCohort;
    target?: PatternTargetKey;
    adjusted?: boolean;
    crossTraining?: boolean;
  }): Promise<{ forecast: TodayRunForecast | null; meta: PatternAnalysisResponse['meta'] }> =>
    buildSnapshotRunForecastForDate(params),

  getCoachModels: async (
    provider?: CoachProvider
  ): Promise<{
    provider: CoachProvider;
    configured: boolean;
    activeModel: string;
    models: GeminiModelInfo[];
  }> => getSnapshotCoachModels(provider),

  getCoachDashboard: async (): Promise<CoachDashboardResponse> => getSnapshotCoachDashboard(),

  getCoachThreads: async (): Promise<{ threads: CoachThread[] }> => getSnapshotCoachThreads(),

  createCoachThread: async (title?: string, kind?: string): Promise<CoachThread> =>
    createSnapshotCoachThread(title, kind),

  deleteCoachThread: async (id: string): Promise<{ ok: boolean }> =>
    deleteSnapshotCoachThread(id),

  getCoachMessages: async (
    threadId: string
  ): Promise<{ messages: CoachMessage[]; actions: CoachActionRecord[] }> =>
    getSnapshotCoachMessages(threadId),

  streamCoachChat: async (
    payload: {
      threadId?: string;
      message?: string;
      routine?: CoachRoutineKey;
      runId?: string;
      model?: string;
      provider?: CoachProvider;
    },
    onEvent: (event: string, data: any) => void,
    signal?: AbortSignal
  ): Promise<void> => streamSnapshotCoachChat(payload, onEvent, signal),

  approveCoachAction: async (
    id: string
  ): Promise<{ ok: boolean; action: CoachActionRecord }> => approveSnapshotCoachAction(id),

  rejectCoachAction: async (
    id: string
  ): Promise<{ ok: boolean; action: CoachActionRecord }> => rejectSnapshotCoachAction(id),

  updateCoachProfile: async (
    patch: Partial<CoachProfile>
  ): Promise<{ ok: boolean; profile: CoachProfile }> => updateSnapshotCoachProfile(patch),

  setShoeOverride: async (payload: {
    activityId?: string;
    date?: string;
    shoeKey: string;
    reason?: string;
  }): Promise<{ ok: boolean; shoes: ShoeLedgerReport }> => setSnapshotShoeOverride(payload),

  addCoachMemory: async (
    category: string,
    fact: string
  ): Promise<{ ok: boolean; memory: CoachMemoryItem }> => addSnapshotCoachMemory(category, fact),

  deleteCoachMemory: async (id: number): Promise<{ ok: boolean }> =>
    deleteSnapshotCoachMemory(id),
};
