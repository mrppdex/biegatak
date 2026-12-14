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
import type {
  AdminUserRecord,
  AuthMeResponse,
  AuthUser,
  BootstrapStatusResponse,
  LoginResponse,
  RegisterResponse,
  ResetCodeResponse,
} from '../types/auth';
import {
  getEffectiveBackendUrl,
  getTargetAddressSpace,
  loadRuntimeConfig,
  normalizeBackendUrl,
  queryLnaPermissionSafe,
  saveRuntimeConfig,
} from './runtimeConfig';
import { snapshotApi } from '../data/snapshotApi';
import { getHydratedSnapshotCoachState } from '../data/snapshotCoach';
import { cloudSync, getCachedCrossAppContext } from './cloudSync';
import { applyCrossAppToReadiness, isDemoBiegatakProfile } from './crossAppCoach';

export class LiveApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type LnaRequestInit = RequestInit & {
  targetAddressSpace?: 'local' | 'loopback' | 'public';
};

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof (AbortSignal as any).any === 'function') {
    return (AbortSignal as any).any([externalSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal.addEventListener('abort', onAbort, { once: true });
  timeoutSignal.addEventListener('abort', onAbort, { once: true });
  return controller.signal;
}

function getLiveBaseUrl(explicitUrl?: string): string {
  if (explicitUrl !== undefined) {
    const normalized = normalizeBackendUrl(explicitUrl);
    if (!normalized) throw new Error('Enter a valid Live Backend URL first.');
    return normalized;
  }
  const effective = getEffectiveBackendUrl();
  if (!effective) {
    throw new Error('Live Backend URL is empty. Configure a URL in Settings or switch to Public Snapshot.');
  }
  return normalizeBackendUrl(effective);
}

async function prepareLnaFetchInit(
  fullUrl: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<LnaRequestInit> {
  const space = getTargetAddressSpace(fullUrl);
  if (space) {
    const perm = await queryLnaPermissionSafe(space);
    if (perm === 'denied') {
      throw new Error(
        `Browser denied ${space} network access for ${fullUrl}. Allow Local Network permission in site settings or switch back to Public Snapshot.`
      );
    }
  }

  const nextInit: LnaRequestInit = {
    ...init,
    signal: combineSignals(timeoutMs, externalSignal),
  };

  if (
    space &&
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    fullUrl.startsWith('http://')
  ) {
    nextInit.targetAddressSpace = space;
  }

  return nextInit;
}

function mapFetchError(err: unknown, fullUrl: string, timeoutMs: number): Error {
  if (err instanceof Error) {
    if (err.name === 'TimeoutError') {
      return new Error(
        `Timed out after ${Math.round(timeoutMs / 1000)}s reaching ${fullUrl}. Verify your backend is running or reset to Public Snapshot.`,
        { cause: err }
      );
    }
    if (err.name === 'AbortError') {
      return err;
    }
    if (err.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(err.message)) {
      const space = getTargetAddressSpace(fullUrl);
      const hint = space
        ? `Browser blocked or could not reach ${space} backend (${fullUrl}). Check CORS headers, Private Network permission, or switch to Public Snapshot.`
        : `Could not reach backend (${fullUrl}). Check CORS configuration, TLS/network connectivity, or switch to Public Snapshot.`;
      return new Error(hint, { cause: err });
    }
    return err;
  }
  return new Error(`Unexpected error contacting ${fullUrl}.`);
}

function getAuthHeaders(explicitToken?: string): Record<string, string> {
  const token = (explicitToken ?? loadRuntimeConfig().backendToken).trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function liveJsonFetch<T>(
  path: string,
  init?: RequestInit,
  opts?: { timeoutMs?: number; explicitBaseUrl?: string; explicitToken?: string }
): Promise<T> {
  const timeoutMs = opts?.timeoutMs ?? 12000;
  const base = getLiveBaseUrl(opts?.explicitBaseUrl);
  const fullUrl = `${base}${path}`;

  let res: Response;
  try {
    const fetchInit = await prepareLnaFetchInit(
      fullUrl,
      {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(opts?.explicitToken),
          ...(init?.headers || {}),
        },
      },
      timeoutMs,
      init?.signal ?? undefined
    );
    res = await fetch(fullUrl, fetchInit);
  } catch (err) {
    throw mapFetchError(err, fullUrl, timeoutMs);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new Error(
      `Backend at ${base} returned HTML instead of JSON for ${path}. Verify the URL points to your Biegatak API server.`
    );
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    if (bodyText.trimStart().startsWith('<')) {
      throw new LiveApiError(`HTTP ${res.status} (HTML error page) from ${fullUrl}.`, res.status);
    }
    let parsed: { error?: string; code?: string } | null = null;
    try {
      parsed = JSON.parse(bodyText) as { error?: string; code?: string };
    } catch {
      parsed = null;
    }
    if (parsed?.error) {
      throw new LiveApiError(parsed.error, res.status, parsed.code);
    }
    if (res.status === 401) {
      throw new LiveApiError(
        `Unauthorized (401) from ${fullUrl}. Sign in or check your access token in Settings.`,
        401,
        'UNAUTHORIZED'
      );
    }
    throw new LiveApiError(`HTTP ${res.status} (${res.statusText || 'Error'}) from ${fullUrl}`, res.status);
  }

  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error(`Backend at ${base} returned HTML instead of JSON for ${path}.`);
  }
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    throw new Error(`Invalid JSON response from ${fullUrl}.`, { cause: err });
  }
}

function isLiveMode(): boolean {
  const cfg = loadRuntimeConfig();
  return cfg.mode === 'live' && Boolean(getEffectiveBackendUrl(cfg));
}

export async function testLiveBackendConnection(rawUrl: string, rawToken?: string): Promise<{
  normalizedUrl: string;
  latencyMs: number;
  status: {
    configured: boolean;
    athleteId: string;
    hasApiKey: boolean;
    coachProvider: CoachProvider;
    agyInstalled: boolean;
    agyModel: string;
    hasGeminiKey: boolean;
    geminiModel: string;
    hasDeepseekKey: boolean;
    deepseekModel: string;
    hasPersonalGeminiKey?: boolean;
    hasPersonalDeepseekKey?: boolean;
    allowSharedAiKeys?: boolean;
    user?: AuthUser | null;
    lastSyncAt: string | null;
    maptilerKey: string;
    mapboxKey: string;
    counts: {
      activities: number;
      runs: number;
      cachedRoutes: number;
      totalGpsRuns: number;
    };
  };
}> {
  const normalizedUrl = normalizeBackendUrl(rawUrl);
  const t0 = performance.now();
  const status = await liveJsonFetch<Awaited<ReturnType<typeof api.getStatus>>>('/api/status', undefined, {
    timeoutMs: 8000,
    explicitBaseUrl: normalizedUrl,
    explicitToken: rawToken,
  });
  if (!status || typeof status !== 'object' || !status.counts) {
    throw new Error(`Unexpected response format from ${normalizedUrl}/api/status.`);
  }
  return {
    normalizedUrl,
    latencyMs: Math.round(performance.now() - t0),
    status,
  };
}

export function mergeCoachDashboardWithHydratedStore(
  dash: CoachDashboardResponse,
  hydrated: ReturnType<typeof getHydratedSnapshotCoachState>,
): CoachDashboardResponse {
  const storeProfile = hydrated.profile;
  const isRealStoreProfile = Boolean(storeProfile) && !isDemoBiegatakProfile(storeProfile);

  const mergedProfile: CoachProfile = isRealStoreProfile
    ? {
        ...dash.profile,
        ...storeProfile,
        schedule: { ...dash.profile.schedule, ...(storeProfile.schedule || {}) },
        physiology: { ...dash.profile.physiology, ...(storeProfile.physiology || {}) },
        abilities: storeProfile.abilities ?? dash.profile.abilities,
        goals:
          Array.isArray(storeProfile.goals) && storeProfile.goals.length > 0
            ? storeProfile.goals
            : dash.profile.goals,
        standingRules:
          Array.isArray(storeProfile.standingRules) && storeProfile.standingRules.length > 0
            ? Array.from(new Set([...(dash.profile.standingRules || []), ...storeProfile.standingRules]))
            : dash.profile.standingRules,
      }
    : dash.profile;

  const deletedMem = hydrated.deletedMemoryIds || {};
  const memMap = new Map<string, CoachMemoryItem>();
  for (const m of dash.memories || []) {
    if (!m) continue;
    if ((deletedMem[String(m.id ?? '')] || 0) > Date.parse(m.createdAt || '')) continue;
    memMap.set(`${m.category || ''}|${String(m.fact || '').trim().toLowerCase()}`, m);
  }
  for (const m of hydrated.memories || []) {
    if (!m || Number(m.id || 0) < 100) continue;
    if ((deletedMem[String(m.id ?? '')] || 0) > Date.parse(m.createdAt || '')) continue;
    const key = `${m.category || ''}|${String(m.fact || '').trim().toLowerCase()}`;
    if (!memMap.has(key)) memMap.set(key, m);
  }

  const dashPlan = dash.orchestratedPlan ?? null;
  const storePlan = hydrated.orchestratedPlan ?? null;
  const toPlanMs = (p: any) => {
    const t = Date.parse(String(p?.updatedAt || p?.syncedAt || ''));
    return Number.isFinite(t) ? t : 0;
  };
  const clearedTs = Number(hydrated.orchestratedPlanClearedAt || 0);
  const candidatePlan =
    dashPlan && storePlan
      ? (toPlanMs(storePlan) >= toPlanMs(dashPlan) ? storePlan : dashPlan)
      : (storePlan || dashPlan);
  const orchestratedPlan =
    candidatePlan && clearedTs > toPlanMs(candidatePlan) ? null : candidatePlan;

  return {
    ...dash,
    profile: mergedProfile,
    memories: [...memMap.values()],
    orchestratedPlan,
  };
}

export const api = {
  getStatus: () =>
    isLiveMode()
      ? liveJsonFetch<{
          configured: boolean;
          athleteId: string;
          hasApiKey: boolean;
          coachProvider: CoachProvider;
          agyInstalled: boolean;
          agyModel: string;
          hasGeminiKey: boolean;
          geminiModel: string;
          hasDeepseekKey: boolean;
          deepseekModel: string;
          hasPersonalGeminiKey?: boolean;
          hasPersonalDeepseekKey?: boolean;
          allowSharedAiKeys?: boolean;
          user?: AuthUser | null;
          lastSyncAt: string | null;
          maptilerKey: string;
          mapboxKey: string;
          counts: {
            activities: number;
            runs: number;
            cachedRoutes: number;
            totalGpsRuns: number;
          };
        }>('/api/status')
      : snapshotApi.getStatus(),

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
    if (!isLiveMode()) {
      return snapshotApi.saveConfig(payload);
    }
    const res = await liveJsonFetch<{ ok: boolean }>('/api/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    saveRuntimeConfig({
      maptilerKey: payload.maptilerKey,
      coachProvider: payload.coachProvider,
      geminiApiKey: payload.geminiApiKey,
      geminiModel: payload.geminiModel,
      deepseekApiKey: payload.deepseekApiKey,
      deepseekModel: payload.deepseekModel,
    });
    return res;
  },

  syncAll: () =>
    isLiveMode()
      ? liveJsonFetch<{
          ok: boolean;
          athlete: string;
          activitiesCount: number;
          eventsCount: number;
          wellnessCount: number;
          routeStats: { fetched: number; totalCached: number };
        }>('/api/sync', { method: 'POST' }, { timeoutMs: 60000 })
      : snapshotApi.syncAll(),

  syncMoreRoutes: (limit = 40) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; fetched: number; totalCached: number }>(
          '/api/sync/routes',
          {
            method: 'POST',
            body: JSON.stringify({ limit }),
          },
          { timeoutMs: 60000 }
        )
      : snapshotApi.syncMoreRoutes(limit),

  getOverview: async (allSports = false): Promise<OverviewResponse> => {
    if (!isLiveMode()) {
      return snapshotApi.getOverview(allSports);
    }
    const overview = await liveJsonFetch<OverviewResponse>(
      `/api/overview?allSports=${allSports ? 'true' : 'false'}`
    );
    const cfg = loadRuntimeConfig();
    if (cfg.maptilerKey && !overview.mapConfig?.maptilerKey) {
      return {
        ...overview,
        mapConfig: {
          ...overview.mapConfig,
          maptilerKey: cfg.maptilerKey,
        },
      };
    }
    return overview;
  },

  getActivity: (id: string, refresh = false) =>
    isLiveMode()
      ? liveJsonFetch<ActivityBundle>(
          `/api/activities/${encodeURIComponent(id)}?refresh=${refresh ? 'true' : 'false'}`
        )
      : snapshotApi.getActivity(id, refresh),

  getPatterns: (params: {
    from?: string;
    to?: string;
    cohort?: RunCohort;
    target?: PatternTargetKey;
    adjusted?: boolean;
    crossTraining?: boolean;
    forecastDate?: string;
    forecastHour?: number;
  }) => {
    if (!isLiveMode()) {
      return snapshotApi.getPatterns(params);
    }
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.cohort) qs.set('cohort', params.cohort);
    if (params.target) qs.set('target', params.target);
    if (params.adjusted !== undefined) qs.set('adjusted', String(params.adjusted));
    if (params.crossTraining !== undefined) qs.set('crossTraining', String(params.crossTraining));
    if (params.forecastDate) qs.set('forecastDate', params.forecastDate);
    if (params.forecastHour !== undefined) qs.set('forecastHour', String(params.forecastHour));
    return liveJsonFetch<PatternAnalysisResponse>(`/api/patterns?${qs.toString()}`);
  },

  getPatternForecast: (params: {
    date?: string;
    hour?: number;
    from?: string;
    to?: string;
    cohort?: RunCohort;
    target?: PatternTargetKey;
    adjusted?: boolean;
    crossTraining?: boolean;
  }) => {
    if (!isLiveMode()) {
      return snapshotApi.getPatternForecast(params);
    }
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.hour !== undefined) qs.set('hour', String(params.hour));
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.cohort) qs.set('cohort', params.cohort);
    if (params.target) qs.set('target', params.target);
    if (params.adjusted !== undefined) qs.set('adjusted', String(params.adjusted));
    if (params.crossTraining !== undefined) qs.set('crossTraining', String(params.crossTraining));
    return liveJsonFetch<{ forecast: TodayRunForecast | null; meta: PatternAnalysisResponse['meta'] }>(
      `/api/patterns/forecast?${qs.toString()}`
    );
  },

  getCoachModels: (provider?: CoachProvider) =>
    isLiveMode()
      ? liveJsonFetch<{
          provider: CoachProvider;
          configured: boolean;
          activeModel: string;
          models: GeminiModelInfo[];
        }>(provider ? `/api/coach/models?provider=${encodeURIComponent(provider)}` : '/api/coach/models')
      : snapshotApi.getCoachModels(provider),

  getCoachDashboard: async () => {
    if (!isLiveMode()) return snapshotApi.getCoachDashboard();
    const dash = await liveJsonFetch<CoachDashboardResponse>('/api/coach/dashboard');
    const crossApp = getCachedCrossAppContext();
    const merged = mergeCoachDashboardWithHydratedStore(dash, getHydratedSnapshotCoachState());
    return {
      ...merged,
      readiness: applyCrossAppToReadiness(merged.readiness, crossApp),
      crossApp,
    };
  },

  getCoachThreads: () =>
    isLiveMode()
      ? liveJsonFetch<{ threads: CoachThread[] }>('/api/coach/threads')
      : snapshotApi.getCoachThreads(),

  createCoachThread: (title?: string, kind?: string) =>
    isLiveMode()
      ? liveJsonFetch<CoachThread>('/api/coach/threads', {
          method: 'POST',
          body: JSON.stringify({ title, kind }),
        })
      : snapshotApi.createCoachThread(title, kind),

  deleteCoachThread: (id: string) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean }>(`/api/coach/threads/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        })
      : snapshotApi.deleteCoachThread(id),

  getCoachMessages: (threadId: string) =>
    isLiveMode()
      ? liveJsonFetch<{ messages: CoachMessage[]; actions: CoachActionRecord[] }>(
          `/api/coach/threads/${encodeURIComponent(threadId)}/messages`
        )
      : snapshotApi.getCoachMessages(threadId),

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
  ) => {
    if (!isLiveMode()) {
      return snapshotApi.streamCoachChat(payload, onEvent, signal);
    }

    const base = getLiveBaseUrl();
    const fullUrl = `${base}/api/coach/chat`;
    const timeoutMs = 300000;
    let res: Response;
    try {
      const fetchInit = await prepareLnaFetchInit(
        fullUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({
            ...payload,
            crossAppContext: getCachedCrossAppContext(),
          }),
        },
        timeoutMs,
        signal
      );
      res = await fetch(fullUrl, fetchInit);
    } catch (err) {
      throw mapFetchError(err, fullUrl, timeoutMs);
    }

    if (!res.ok || !res.body) {
      if (res.status === 401) {
        throw new Error(
          `Unauthorized (401) from ${fullUrl}. Check the Backend Access Token in Settings.`
        );
      }
      throw new Error(`Coach request failed (${res.status}) from ${fullUrl}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processBlock = (block: string) => {
      if (!block.trim()) return;
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length > 0) {
        try {
          const parsedData = JSON.parse(dataLines.join('\n'));
          if (eventName === 'cross_app_action') {
            if (parsedData?.type === 'ack' && parsedData.noteId) {
              void cloudSync.ackPeerNote(parsedData.noteId);
            } else if (parsedData?.type === 'create' && parsedData.note) {
              void cloudSync.createPeerNote(parsedData.note);
            }
          }
          onEvent(eventName, parsedData);
        } catch {
          // ignore partial JSON
        }
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() || '';
        for (const block of blocks) {
          processBlock(block);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processBlock(buffer);
      }
    } finally {
      reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  },

  approveCoachAction: (id: string) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; action: CoachActionRecord }>(
          `/api/coach/actions/${encodeURIComponent(id)}/approve`,
          { method: 'POST' }
        )
      : snapshotApi.approveCoachAction(id),

  rejectCoachAction: (id: string) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; action: CoachActionRecord }>(
          `/api/coach/actions/${encodeURIComponent(id)}/reject`,
          { method: 'POST' }
        )
      : snapshotApi.rejectCoachAction(id),

  updateCoachProfile: (patch: Partial<CoachProfile>) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; profile: CoachProfile }>('/api/coach/profile', {
          method: 'PUT',
          body: JSON.stringify(patch),
        })
      : snapshotApi.updateCoachProfile(patch),

  setShoeOverride: (payload: {
    activityId?: string;
    date?: string;
    shoeKey: string;
    reason?: string;
  }) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; shoes: ShoeLedgerReport }>('/api/coach/shoes/override', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      : snapshotApi.setShoeOverride(payload),

  addCoachMemory: (category: string, fact: string) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean; memory: CoachMemoryItem }>('/api/coach/memories', {
          method: 'POST',
          body: JSON.stringify({ category, fact }),
        })
      : snapshotApi.addCoachMemory(category, fact),

  deleteCoachMemory: (id: number) =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean }>(`/api/coach/memories/${id}`, { method: 'DELETE' })
      : snapshotApi.deleteCoachMemory(id),

  // Auth & Admin endpoints
  getAuthBootstrapStatus: (explicitBaseUrl?: string) =>
    liveJsonFetch<BootstrapStatusResponse>(
      '/api/auth/bootstrap-status',
      undefined,
      { explicitBaseUrl: explicitBaseUrl ?? getEffectiveBackendUrl(), explicitToken: '' }
    ),

  setupAdmin: (
    payload: { setupToken?: string; email: string; displayName?: string; password: string },
    explicitBaseUrl?: string
  ) =>
    liveJsonFetch<LoginResponse>(
      '/api/auth/setup-admin',
      { method: 'POST', body: JSON.stringify(payload) },
      { explicitBaseUrl: explicitBaseUrl ?? getEffectiveBackendUrl(), explicitToken: '' }
    ),

  register: (
    payload: { email: string; displayName: string; password: string },
    explicitBaseUrl?: string
  ) =>
    liveJsonFetch<RegisterResponse>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      { explicitBaseUrl: explicitBaseUrl ?? getEffectiveBackendUrl(), explicitToken: '' }
    ),

  login: (payload: { email: string; password: string }, explicitBaseUrl?: string) =>
    liveJsonFetch<LoginResponse>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      { explicitBaseUrl: explicitBaseUrl ?? getEffectiveBackendUrl(), explicitToken: '' }
    ),

  resetPassword: (
    payload: { email: string; code: string; newPassword: string },
    explicitBaseUrl?: string
  ) =>
    liveJsonFetch<{ ok: boolean; message: string }>(
      '/api/auth/reset-password',
      { method: 'POST', body: JSON.stringify(payload) },
      { explicitBaseUrl: explicitBaseUrl ?? getEffectiveBackendUrl(), explicitToken: '' }
    ),

  getAuthMe: async (): Promise<AuthMeResponse | null> =>
    isLiveMode() ? liveJsonFetch<AuthMeResponse>('/api/auth/me') : null,

  logout: async () =>
    isLiveMode()
      ? liveJsonFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
      : { ok: true },

  changePassword: (currentPassword: string, newPassword: string) =>
    liveJsonFetch<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  adminListUsers: () =>
    liveJsonFetch<{ users: AdminUserRecord[] }>('/api/admin/users'),

  adminApproveUser: (id: string) =>
    liveJsonFetch<{ ok: boolean; user: AdminUserRecord }>(
      `/api/admin/users/${encodeURIComponent(id)}/approve`,
      { method: 'POST' }
    ),

  adminRejectUser: (id: string) =>
    liveJsonFetch<{ ok: boolean; user: AdminUserRecord }>(
      `/api/admin/users/${encodeURIComponent(id)}/reject`,
      { method: 'POST' }
    ),

  adminSuspendUser: (id: string) =>
    liveJsonFetch<{ ok: boolean; user: AdminUserRecord }>(
      `/api/admin/users/${encodeURIComponent(id)}/suspend`,
      { method: 'POST' }
    ),

  adminUpdateUser: (id: string, patch: { allowSharedAiKeys?: boolean }) =>
    liveJsonFetch<{ ok: boolean; user: AdminUserRecord }>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  adminGenerateResetCode: (id: string) =>
    liveJsonFetch<ResetCodeResponse>(
      `/api/admin/users/${encodeURIComponent(id)}/reset-code`,
      { method: 'POST' }
    ),

  adminDeleteUser: (id: string) =>
    liveJsonFetch<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
};
