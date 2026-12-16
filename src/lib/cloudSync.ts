import {
  acceptInvite,
  getSettings,
  getUser,
  handleAuthCallback,
  hydrateSession,
  login,
  logout,
  oauthLogin,
  onAuthChange,
  refreshSession,
  requestPasswordRecovery,
  signup,
  updateUser,
} from '@netlify/identity';
import type { CrossAppContextSummary, CrossAppLoadEvent } from '../types/coach';
import {
  clearBackendSession,
  getLocalConfigUpdatedAt,
  loadRuntimeConfig,
  saveRuntimeConfig,
  setLocalConfigUpdatedAt,
} from './runtimeConfig';
import { loadViewConfig, saveViewConfig } from './viewConfig';
import {
  isDemoBiegatakProfile,
  isSnapshotDemoActivityId,
  mergeBiegatakLocalAndRemote,
  normalizeRunActivityToLoadEvent,
  type RunRpeOverrideInput,
} from './crossAppCoach';

export interface CloudUser {
  id: string;
  email: string;
  name?: string;
  roles?: string[];
}

export interface CloudIdentityCapabilities {
  available: boolean;
  disableSignup: boolean;
  providers: string[];
}

export interface CloudSyncStatus {
  available: boolean;
  user: CloudUser | null;
  state: 'local_only' | 'signed_out' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  revision: number;
  lastSyncedAt: string | null;
  error: string | null;
}

export interface McpTokenMetadata {
  id: string;
  label: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

const REV_KEY = 'paweldos.syncRevision.biegatak';
const DEVICE_KEY = 'paweldos.deviceId';
const SECTION_TS_KEY = 'paweldos.biegatakSectionTs';
const COACH_STORE_KEY = 'biegatak.snapshotCoachStore.v1';
const CROSS_APP_CACHE_KEY = 'biegatak.crossAppCache.v1';
const CROSS_APP_QUEUE_KEY = 'biegatak.crossAppQueue.v1';

type Listener = (status: CloudSyncStatus) => void;
const listeners = new Set<Listener>();
let currentStatus: CloudSyncStatus = {
  available: true,
  user: null,
  state: 'signed_out',
  revision: readRevision(),
  lastSyncedAt: null,
  error: null,
};
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let initialized = false;

function readRevision(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(window.localStorage.getItem(REV_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function writeRevision(rev: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REV_KEY, String(rev));
  } catch {
    // ignore
  }
}

function getDeviceId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID?.() || `bt_${Date.now().toString(36)}`;
    window.localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `bt_${Date.now().toString(36)}`;
  }
}

function emitStatus(patch: Partial<CloudSyncStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const fn of listeners) fn(currentStatus);
}

const GOTRUE_USER_KEY = 'gotrue.user';
const DEMO_RUN_NOTE_DEDUPE_RE = /^bt-run-(?:cl-)?i9001\d{2}$/;
const MAX_LOAD_EVENTS_PER_BATCH = 50;

function readBrowserCookie(name: string): string {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return '';
  try {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|; )${escaped}=([^;]*)`).exec(document.cookie);
    if (!match) return '';
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  } catch {
    return '';
  }
}

export function getCloudAccessToken(explicitToken?: string): string {
  if (typeof explicitToken === 'string' && explicitToken.trim()) {
    return explicitToken.trim();
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(GOTRUE_USER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const token = parsed?.token?.access_token;
        if (typeof token === 'string' && token.trim()) {
          return token.trim();
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return readBrowserCookie('nf_jwt');
}

export function isDemoRunPeerNote(note: unknown): boolean {
  if (!note || typeof note !== 'object') return false;
  const n = note as Record<string, any>;
  if (typeof n.dedupeKey === 'string' && DEMO_RUN_NOTE_DEDUPE_RE.test(n.dedupeKey.trim())) {
    return true;
  }
  if (n.context && typeof n.context === 'object' && isSnapshotDemoActivityId((n.context as any).activityId)) {
    return true;
  }
  return false;
}

export function sanitizeCoachStoreForCloud(coachStore: any): any {
  if (!coachStore || typeof coachStore !== 'object' || Array.isArray(coachStore)) {
    return coachStore ?? null;
  }
  const copy = structuredClone(coachStore);
  if (isDemoBiegatakProfile(copy.profile)) {
    delete copy.profile;
  }
  if (Array.isArray(copy.threads)) {
    const demoIds = new Set<string>();
    copy.threads = copy.threads.filter((t: any) => {
      const id = String(t?.id || '');
      if (id.startsWith('thread-demo-')) {
        demoIds.add(id);
        return false;
      }
      return true;
    });
    if (copy.messagesByThread && typeof copy.messagesByThread === 'object') {
      for (const id of Object.keys(copy.messagesByThread)) {
        if (demoIds.has(id) || id.startsWith('thread-demo-')) {
          delete copy.messagesByThread[id];
        }
      }
    }
  }
  if (Array.isArray(copy.memories)) {
    copy.memories = copy.memories.filter((m: any) => {
      const numId = Number(m?.id);
      return !(Number.isFinite(numId) && numId > 0 && numId < 100);
    });
  }
  if (copy.actionsById && typeof copy.actionsById === 'object') {
    for (const [id, act] of Object.entries(copy.actionsById)) {
      if (id.startsWith('act-demo-') && (act as any)?.status === 'pending') {
        delete copy.actionsById[id];
      }
    }
  }
  return copy;
}

export function sanitizeSnapshotForCloud(snap: any): any {
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return snap;
  const copy = structuredClone(snap);
  if (copy.runtimeConfig && typeof copy.runtimeConfig === 'object') {
    delete copy.runtimeConfig.deepseekApiKey;
    delete copy.runtimeConfig.geminiApiKey;
    delete copy.runtimeConfig.maptilerKey;
    delete copy.runtimeConfig.backendToken;
  }
  if (copy.coachStore !== undefined) {
    copy.coachStore = sanitizeCoachStoreForCloud(copy.coachStore);
  }
  return copy;
}

export async function apiJson<T>(
  path: string,
  init?: RequestInit,
  allowRefresh = true,
  overrideToken?: string,
  deps?: {
    refreshSessionFn?: () => Promise<string | null>;
    hydrateSessionFn?: () => Promise<unknown>;
  },
): Promise<T> {
  const token = getCloudAccessToken(overrideToken);
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401 && allowRefresh) {
    const refreshFn = deps?.refreshSessionFn ?? refreshSession;
    const hydrateFn = deps?.hydrateSessionFn ?? hydrateSession;
    const refreshed = await refreshFn().catch(() => null);
    if (typeof refreshed === 'string' && refreshed.trim()) {
      return apiJson<T>(path, init, false, refreshed.trim(), deps);
    }
    await hydrateFn().catch(() => null);
    const hydratedToken = getCloudAccessToken();
    if (hydratedToken && hydratedToken !== token) {
      return apiJson<T>(path, init, false, hydratedToken, deps);
    }
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`) as Error & { status?: number; data?: any };
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

export function readLocalSnapshot() {
  const rt = loadRuntimeConfig();
  const {
    deepseekApiKey: _d,
    geminiApiKey: _g,
    maptilerKey: _m,
    backendToken: _b,
    ...safeRt
  } = rt;
  const viewConfig = loadViewConfig();
  let coachStore: any = null;
  let sectionTimestamps: Record<string, number> | undefined;
  try {
    const raw = window.localStorage.getItem(COACH_STORE_KEY);
    coachStore = raw ? JSON.parse(raw) : null;
  } catch {
    coachStore = null;
  }
  try {
    const rawTs = window.localStorage.getItem(SECTION_TS_KEY);
    const parsedTs = rawTs ? JSON.parse(rawTs) : null;
    if (parsedTs && typeof parsedTs === 'object' && !Array.isArray(parsedTs)) {
      sectionTimestamps = parsedTs;
    }
  } catch {
    sectionTimestamps = undefined;
  }
  return sanitizeSnapshotForCloud({
    app: 'biegatak',
    updatedAt: getLocalConfigUpdatedAt(),
    ...(sectionTimestamps && Object.keys(sectionTimestamps).length > 0 ? { sectionTimestamps } : {}),
    runtimeConfig: safeRt,
    viewConfig,
    coachStore,
  });
}

function writeLocalSnapshot(snap: any): void {
  if (!snap || typeof snap !== 'object') return;
  if (snap.runtimeConfig && typeof snap.runtimeConfig === 'object') {
    const cur = loadRuntimeConfig();
    saveRuntimeConfig(
      {
        ...snap.runtimeConfig,
        deepseekApiKey: cur.deepseekApiKey,
        geminiApiKey: cur.geminiApiKey,
        maptilerKey: cur.maptilerKey,
        backendToken: cur.backendToken,
      },
      { silentTimestamp: true },
    );
  }
  if (snap.viewConfig && typeof snap.viewConfig === 'object') {
    saveViewConfig(snap.viewConfig);
  }
  if (snap.coachStore && typeof snap.coachStore === 'object') {
    try {
      window.localStorage.setItem(COACH_STORE_KEY, JSON.stringify(snap.coachStore));
      window.dispatchEvent(new Event('biegatak:coach-store-updated'));
    } catch {
      // ignore
    }
  }
  if (snap.sectionTimestamps && typeof snap.sectionTimestamps === 'object' && !Array.isArray(snap.sectionTimestamps)) {
    try {
      window.localStorage.setItem(SECTION_TS_KEY, JSON.stringify(snap.sectionTimestamps));
    } catch {
      // ignore
    }
  }
  const nextUpdatedAt = Number(snap.updatedAt || 0);
  if (Number.isFinite(nextUpdatedAt) && nextUpdatedAt > 0) {
    setLocalConfigUpdatedAt(nextUpdatedAt);
  }
}

export function hasLocalUserData(snap: any): boolean {
  const coach = snap?.coachStore;
  const threads = Array.isArray(coach?.threads) ? coach.threads : [];
  const hasCustomThreads = threads.some((t: any) => !String(t?.id || '').startsWith('thread-demo-'));
  const hasCustomMemories = (Array.isArray(coach?.memories) ? coach.memories : []).some(
    (m: any) => Number(m?.id || 0) >= 100,
  );
  const hasCustomProfile = Boolean(coach?.profile) && !isDemoBiegatakProfile(coach.profile);
  const hasPlans = Boolean(coach?.orchestratedPlan);
  const hasShoeOverrides =
    Object.keys(coach?.shoeOverrides?.activityOverrides || {}).length > 0 ||
    Object.keys(coach?.shoeOverrides?.dateOverrides || {}).length > 0;
  const updatedAt = Number(snap?.updatedAt || 0);
  return (
    hasCustomThreads ||
    hasCustomMemories ||
    hasCustomProfile ||
    hasPlans ||
    hasShoeOverrides ||
    (Number.isFinite(updatedAt) && updatedAt > 0)
  );
}

async function syncSecretsOnHydrate(): Promise<void> {
  const cur = loadRuntimeConfig();
  const localSecrets: Record<string, string> = {};
  if (cur.deepseekApiKey) localSecrets.deepseek_api_key = cur.deepseekApiKey;
  if (cur.geminiApiKey) localSecrets.gemini_api_key = cur.geminiApiKey;
  if (cur.maptilerKey) localSecrets.maptiler_key = cur.maptilerKey;
  if (cur.backendToken) localSecrets.biegatak_backend_token = cur.backendToken;

  const res = await apiJson<{ secrets: Record<string, string> }>('/api/sync/secrets?mode=decrypt');
  const remote = res?.secrets || {};

  const patch: Record<string, string> = {};
  if (remote.deepseek_api_key) patch.deepseekApiKey = remote.deepseek_api_key;
  if (remote.gemini_api_key) patch.geminiApiKey = remote.gemini_api_key;
  if (remote.maptiler_key) patch.maptilerKey = remote.maptiler_key;
  if (remote.biegatak_backend_token) patch.backendToken = remote.biegatak_backend_token;
  if (Object.keys(patch).length > 0) {
    saveRuntimeConfig(patch, { silentTimestamp: true });
  }

  const toUpload: Record<string, string> = {};
  for (const [k, v] of Object.entries(localSecrets)) {
    if (v && !remote[k]) toUpload[k] = v;
  }
  if (Object.keys(toUpload).length > 0) {
    await apiJson('/api/sync/secrets', {
      method: 'PUT',
      body: JSON.stringify({ secrets: toUpload }),
    });
  }
}

export function parsePeerNoteContext(note: unknown): Record<string, unknown> | null {
  if (!note || typeof note !== 'object') return null;
  const raw = (note as any).context ?? (note as any).context_json;
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function normalizeCrossAppNote<T extends Record<string, any>>(note: T): T {
  if (!note || typeof note !== 'object') return note;
  const parsedContext = parsePeerNoteContext(note);
  if (!parsedContext) return note;
  return {
    ...note,
    context: parsedContext,
    context_json: parsedContext,
  };
}

function normalizeCrossAppContext(ctx: CrossAppContextSummary | null): CrossAppContextSummary | null {
  if (!ctx || typeof ctx !== 'object') return null;
  return {
    ...ctx,
    activePeerNotes: Array.isArray(ctx.activePeerNotes)
      ? ctx.activePeerNotes.map((n) => normalizeCrossAppNote(n))
      : [],
    ...(Array.isArray(ctx.recentSentNotes)
      ? { recentSentNotes: ctx.recentSentNotes.map((n) => normalizeCrossAppNote(n)) }
      : {}),
  };
}

export function getCachedCrossAppContext(): CrossAppContextSummary | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CROSS_APP_CACHE_KEY);
    return raw ? normalizeCrossAppContext(JSON.parse(raw) as CrossAppContextSummary) : null;
  } catch {
    return null;
  }
}

function writeCachedCrossApp(ctx: CrossAppContextSummary | null): void {
  if (typeof window === 'undefined' || !ctx) return;
  try {
    window.localStorage.setItem(CROSS_APP_CACHE_KEY, JSON.stringify(normalizeCrossAppContext(ctx)));
  } catch {
    // ignore
  }
}

function enqueueCrossAppOp(op: any): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(CROSS_APP_QUEUE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const next = [...(Array.isArray(arr) ? arr : []), { ...op, queuedAt: new Date().toISOString() }].slice(-60);
    window.localStorage.setItem(CROSS_APP_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

async function flushCrossAppQueue(): Promise<{ flushed: number; remaining: number }> {
  if (typeof window === 'undefined' || !currentStatus.user) return { flushed: 0, remaining: 0 };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { flushed: 0, remaining: 0 };
  let arr: any[] = [];
  try {
    const raw = window.localStorage.getItem(CROSS_APP_QUEUE_KEY);
    arr = raw ? JSON.parse(raw) : [];
  } catch {
    return { flushed: 0, remaining: 0 };
  }
  if (!Array.isArray(arr) || arr.length === 0) return { flushed: 0, remaining: 0 };

  let flushed = 0;
  const remaining: any[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    try {
      if (item.type === 'load') {
        const cleanEvents = (Array.isArray(item.events) ? item.events : []).filter(
          (ev: any) => !isSnapshotDemoActivityId(ev?.externalEventId ?? ev?.external_event_id),
        );
        if (cleanEvents.length === 0) continue;
        for (let offset = 0; offset < cleanEvents.length; offset += MAX_LOAD_EVENTS_PER_BATCH) {
          const batch = cleanEvents.slice(offset, offset + MAX_LOAD_EVENTS_PER_BATCH);
          await apiJson('/api/coach/load', { method: 'POST', body: JSON.stringify({ events: batch }) });
        }
        flushed += 1;
      } else if (item.type === 'note') {
        if (isDemoRunPeerNote(item.note)) continue;
        await apiJson('/api/coach/notes', { method: 'POST', body: JSON.stringify(item.note) });
        flushed += 1;
      } else if (item.type === 'ack') {
        await apiJson(`/api/coach/notes/${encodeURIComponent(item.noteId)}/ack`, {
          method: 'POST',
          body: JSON.stringify({ acknowledgedByApp: 'biegatak' }),
        });
        flushed += 1;
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        remaining.push(...arr.slice(i));
        break;
      }
      if (err?.status && err.status >= 400 && err.status < 500) continue;
      remaining.push(...arr.slice(i));
      break;
    }
  }
  try {
    window.localStorage.setItem(CROSS_APP_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
  return { flushed, remaining: remaining.length };
}

export async function storePasswordCredential(input: {
  id: string;
  password: string;
  name?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const sdkFn =
      (globalThis as any)?.__paweldosAuthSyncSdk?.storeBrowserPasswordCredential ||
      (globalThis as any)?.storeBrowserPasswordCredential;
    if (typeof sdkFn === 'function') {
      return Boolean(await sdkFn(input));
    }
    const id = String(input?.id || '').trim();
    const password = String(input?.password || '');
    if (!id || !password) return false;
    const PasswordCtor = (window as any).PasswordCredential;
    if (typeof PasswordCtor !== 'function' || typeof navigator.credentials?.store !== 'function') {
      return false;
    }
    const cred = new PasswordCtor({
      id,
      password,
      ...(input.name ? { name: String(input.name) } : {}),
    });
    await navigator.credentials.store(cred);
    return true;
  } catch {
    return false;
  }
}

export function getRunRpeOverrides(): Record<string, RunRpeOverrideInput> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COACH_STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const overrides = parsed?.activityRpeOverrides;
    return overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {};
  } catch {
    return {};
  }
}

export async function saveRunRpeOverride(
  activity: import('../types/intervals').ActivitySummary,
  input: { rpe: number; durationMin?: number },
): Promise<RunRpeOverrideInput> {
  const cleanRpe = Math.max(1, Math.min(10, Math.round(Number(input.rpe) * 10) / 10));
  const cleanDur =
    input.durationMin !== undefined && Number.isFinite(Number(input.durationMin))
      ? Math.max(1, Math.min(1440, Math.round(Number(input.durationMin))))
      : undefined;
  const entry: RunRpeOverrideInput = {
    rpe: cleanRpe,
    ...(cleanDur !== undefined ? { durationMin: cleanDur } : {}),
    rpeSource: 'athlete',
    updatedAt: Date.now(),
  };

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(COACH_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const next = {
        ...(parsed && typeof parsed === 'object' ? parsed : {}),
        activityRpeOverrides: {
          ...(parsed?.activityRpeOverrides || {}),
          [String(activity.id)]: entry,
        },
      };
      window.localStorage.setItem(COACH_STORE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('biegatak:coach-store-updated'));
      setLocalConfigUpdatedAt(Date.now());
      cloudSync.schedulePush();
    } catch {
      // ignore storage errors
    }
  }

  if (currentStatus.user) {
    const loadEv = normalizeRunActivityToLoadEvent(activity, entry);
    await cloudSync.pushLoadEvents([loadEv]).catch(() => null);
  }
  return entry;
}

export const cloudSync = {
  storePasswordCredential,
  refreshSession: () => refreshSession().catch(() => null),
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    fn(currentStatus);
    return () => listeners.delete(fn);
  },

  getStatus(): CloudSyncStatus {
    return currentStatus;
  },

  async getCapabilities(): Promise<CloudIdentityCapabilities> {
    try {
      const s = await getSettings();
      const providers = Object.entries(s.providers || {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([name]) => name);
      return { available: true, disableSignup: Boolean(s.disableSignup), providers };
    } catch {
      return { available: false, disableSignup: true, providers: [] };
    }
  },

  async init(): Promise<{ user: CloudUser | null; callbackType?: string; inviteToken?: string }> {
    let cbResult: any = null;
    try {
      cbResult = await handleAuthCallback().catch(() => null);
    } catch {
      cbResult = null;
    }

    if (!initialized) {
      initialized = true;
      onAuthChange((_event, nextUser) => {
        emitStatus({
          user: nextUser ? { id: nextUser.id, email: nextUser.email ?? '', name: nextUser.name, roles: nextUser.roles } : null,
          state: nextUser ? 'idle' : 'signed_out',
        });
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          if (currentStatus.user) void cloudSync.syncNow('push');
        });
      }
    }

    const user = await getUser().catch(() => null);
    if (user) {
      const mapped: CloudUser = { id: user.id, email: user.email ?? '', name: user.name, roles: user.roles };
      emitStatus({ user: mapped, state: 'idle', available: true });
      await cloudSync.syncNow('hydrate');
      await cloudSync.refreshCrossAppContext().catch(() => {});
      return { user: mapped, callbackType: cbResult?.type, inviteToken: cbResult?.token };
    }

    emitStatus({ user: null, state: 'signed_out' });
    return { user: null, callbackType: cbResult?.type, inviteToken: cbResult?.token };
  },

  async login(email: string, password: string): Promise<CloudUser> {
    const u = await login(email, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle' });
    await cloudSync.syncNow('hydrate');
    await cloudSync.refreshCrossAppContext().catch(() => {});
    return mapped;
  },

  async signup(email: string, password: string): Promise<CloudUser> {
    const u = await signup(email, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle' });
    await cloudSync.syncNow('hydrate');
    await cloudSync.refreshCrossAppContext().catch(() => {});
    return mapped;
  },

  oauthLogin(provider: string): void {
    oauthLogin(provider as any);
  },

  async acceptInvite(token: string, password: string): Promise<CloudUser> {
    const u = await acceptInvite(token, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle' });
    await cloudSync.syncNow('hydrate');
    return mapped;
  },

  async requestPasswordRecovery(email: string): Promise<void> {
    await requestPasswordRecovery(email);
  },

  async completeRecoveryPassword(newPassword: string): Promise<void> {
    await updateUser({ password: newPassword });
  },

  async signOut(clearLocalSecrets = true): Promise<void> {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    try {
      await logout();
    } finally {
      if (clearLocalSecrets) {
        clearBackendSession({ silentTimestamp: true });
        saveRuntimeConfig(
          {
            deepseekApiKey: '',
            geminiApiKey: '',
            maptilerKey: '',
            backendToken: '',
          },
          { silentTimestamp: true },
        );
        writeRevision(0);
        setLocalConfigUpdatedAt(0);
      }
      emitStatus({ user: null, state: 'signed_out', revision: clearLocalSecrets ? 0 : currentStatus.revision, error: null });
    }
  },

  async syncLiveBackendCredentials(opts: {
    mode: 'live' | 'snapshot';
    backendUrl?: string;
    backendToken?: string;
  }): Promise<void> {
    if (!currentStatus.user) return;
    try {
      const token = opts.backendToken ? opts.backendToken.trim() : '';
      await cloudSync.pushSecrets({
        biegatak_backend_token: token || null,
      });
      await cloudSync.syncNow('push');
    } catch {
      // Non-fatal so offline / flaky networks stay resilient
    }
  },

  async syncNow(
    mode: 'hydrate' | 'push' = 'push',
    opts?: { pullBeforePush?: boolean },
  ): Promise<void> {
    if (syncInFlight) {
      if (mode === 'hydrate') return syncInFlight;
      await syncInFlight.catch(() => {});
    }
    if (!currentStatus.user) {
      emitStatus({ state: 'signed_out' });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      emitStatus({ state: 'offline' });
      return;
    }

    syncInFlight = (async () => {
      emitStatus({ state: 'syncing', error: null });
      try {
        await flushCrossAppQueue();
        if (mode === 'hydrate') {
          await syncSecretsOnHydrate();
        }

        let local = readLocalSnapshot();
        let baseRev = readRevision();
        const needsPull =
          mode === 'hydrate' ||
          baseRev === 0 ||
          Boolean(opts?.pullBeforePush) ||
          !local?.coachStore?.profile;

        if (needsPull) {
          const remoteRes = await apiJson<{ revision: number; state: any }>('/api/sync/state/biegatak');
          if (remoteRes.state && remoteRes.revision > 0) {
            if (mode === 'hydrate' && !hasLocalUserData(local)) {
              writeLocalSnapshot(remoteRes.state);
              writeRevision(remoteRes.revision);
              emitStatus({
                state: 'synced',
                revision: remoteRes.revision,
                lastSyncedAt: new Date().toISOString(),
              });
              return;
            }
            local = sanitizeSnapshotForCloud(mergeBiegatakLocalAndRemote(local, remoteRes.state));
            writeLocalSnapshot(local);
            baseRev = remoteRes.revision;
          } else if (!hasLocalUserData(local)) {
            writeRevision(0);
            emitStatus({
              state: 'synced',
              revision: 0,
              lastSyncedAt: new Date().toISOString(),
            });
            return;
          } else {
            baseRev = 0;
          }
        }

        const pushAttempt = (stateToPush: any, rev: number) =>
          apiJson<{ ok: boolean; revision: number }>('/api/sync/state/biegatak', {
            method: 'PUT',
            body: JSON.stringify({
              baseRevision: rev,
              schemaVersion: 1,
              state: sanitizeSnapshotForCloud(stateToPush),
              deviceId: getDeviceId(),
              clientUpdatedAt: new Date().toISOString(),
            }),
          });

        try {
          const res = await pushAttempt(local, baseRev);
          writeRevision(res.revision);
          emitStatus({
            state: 'synced',
            revision: res.revision,
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err: any) {
          if (err?.status === 409 && err?.data) {
            const merged = err.data.serverState
              ? sanitizeSnapshotForCloud(mergeBiegatakLocalAndRemote(readLocalSnapshot(), err.data.serverState))
              : readLocalSnapshot();
            writeLocalSnapshot(merged);
            const retry = await pushAttempt(
              merged,
              Number(err.data.serverRevision ?? err.data.revision ?? 0),
            );
            writeRevision(retry.revision);
            emitStatus({
              state: 'synced',
              revision: retry.revision,
              lastSyncedAt: new Date().toISOString(),
            });
          } else {
            throw err;
          }
        }
      } catch (err: any) {
        if (err?.status === 401) {
          emitStatus({ user: null, state: 'signed_out', error: null });
          return;
        }
        emitStatus({
          state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
          error: err?.message || 'Sync failed',
        });
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  },

  schedulePush(delayMs = 1200): void {
    if (!currentStatus.user) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void cloudSync.syncNow('push');
    }, delayMs);
  },

  scheduleSync(delayMs = 1200): void {
    cloudSync.schedulePush(delayMs);
  },

  async pushSecrets(secrets: Record<string, string | null>): Promise<void> {
    if (!currentStatus.user) return;
    await apiJson('/api/sync/secrets', {
      method: 'PUT',
      body: JSON.stringify({ secrets }),
    });
  },

  async saveSecrets(
    patch: Record<string, string | null | undefined>,
  ): Promise<void> {
    if (!currentStatus.user) return;
    const keyMap: Record<string, string> = {
      geminiApiKey: 'gemini_api_key',
      deepseekApiKey: 'deepseek_api_key',
      maptilerKey: 'maptiler_key',
      backendToken: 'biegatak_backend_token',
    };
    const toPut: Record<string, string> = {};
    const toDelete: string[] = [];
    for (const [rawKey, rawVal] of Object.entries(patch)) {
      if (rawVal === undefined) continue;
      const mapped = keyMap[rawKey] || rawKey;
      const trimmed = typeof rawVal === 'string' ? rawVal.trim() : '';
      if (trimmed) {
        toPut[mapped] = trimmed;
      } else {
        toDelete.push(mapped);
      }
    }
    if (Object.keys(toPut).length > 0) {
      await apiJson('/api/sync/secrets', {
        method: 'PUT',
        body: JSON.stringify({ secrets: toPut }),
      });
    }
    for (const key of toDelete) {
      await apiJson(`/api/sync/secrets?key=${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
    }
  },

  async refreshCrossAppContext(): Promise<CrossAppContextSummary | null> {
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return getCachedCrossAppContext();
    }
    try {
      await flushCrossAppQueue();
      const rawCtx = await apiJson<CrossAppContextSummary>('/api/coach/context?app=biegatak&days=14');
      const ctx = normalizeCrossAppContext(rawCtx);
      writeCachedCrossApp(ctx);
      return ctx;
    } catch {
      return getCachedCrossAppContext();
    }
  },

  flushCrossAppQueue,

  async pushLoadEvents(
    events: CrossAppLoadEvent[],
    opts?: { allowInSnapshot?: boolean },
  ): Promise<{ ok: boolean; pushedCount: number; queued?: boolean; skipped?: boolean; error?: string }> {
    const cleanEvents = (Array.isArray(events) ? events : []).filter(
      (ev) => !isSnapshotDemoActivityId((ev as any)?.externalEventId ?? (ev as any)?.external_event_id),
    );
    if (!cleanEvents.length) return { ok: true, pushedCount: 0, skipped: true };
    if (!opts?.allowInSnapshot && loadRuntimeConfig().mode !== 'live') {
      return { ok: false, pushedCount: 0, skipped: true };
    }
    if (!currentStatus.user) {
      return { ok: false, pushedCount: 0, skipped: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'load', events: cleanEvents });
      return { ok: false, pushedCount: 0, queued: true };
    }
    let pushedCount = 0;
    for (let offset = 0; offset < cleanEvents.length; offset += MAX_LOAD_EVENTS_PER_BATCH) {
      const batch = cleanEvents.slice(offset, offset + MAX_LOAD_EVENTS_PER_BATCH);
      try {
        await apiJson('/api/coach/load', { method: 'POST', body: JSON.stringify({ events: batch }) });
        pushedCount += batch.length;
      } catch (err: any) {
        enqueueCrossAppOp({ type: 'load', events: cleanEvents.slice(offset) });
        return {
          ok: false,
          pushedCount,
          queued: true,
          error: err?.message || 'Failed to push load events',
        };
      }
    }
    return { ok: true, pushedCount };
  },

  async createPeerNote(note: {
    fromApp: 'biegatak';
    toApp: 'fieldwork' | 'cruxlab' | 'sztab';
    category: string;
    priority: string;
    message: string;
    context?: Record<string, unknown>;
    dedupeKey?: string;
    ttlHours?: number;
  }): Promise<{ ok: boolean; queued?: boolean; skipped?: boolean; error?: string }> {
    if (isDemoRunPeerNote(note)) return { ok: true, skipped: true };
    if (!currentStatus.user) return { ok: false, skipped: true };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'note', note });
      return { ok: false, queued: true };
    }
    try {
      await apiJson('/api/coach/notes', { method: 'POST', body: JSON.stringify(note) });
      return { ok: true };
    } catch (err: any) {
      enqueueCrossAppOp({ type: 'note', note });
      return { ok: false, queued: true, error: err?.message || 'Failed to create peer note' };
    }
  },

  async ackPeerNote(noteId: string): Promise<void> {
    const cached = getCachedCrossAppContext();
    if (cached && Array.isArray(cached.activePeerNotes)) {
      cached.activePeerNotes = cached.activePeerNotes.filter((n) => n.id !== noteId);
      writeCachedCrossApp(cached);
    }
    if (!currentStatus.user) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'ack', noteId });
      return;
    }
    try {
      await apiJson(`/api/coach/notes/${encodeURIComponent(noteId)}/ack`, {
        method: 'POST',
        body: JSON.stringify({ acknowledgedByApp: 'biegatak' }),
      });
    } catch {
      enqueueCrossAppOp({ type: 'ack', noteId });
    }
  },

  async listMcpTokens(): Promise<{
    tokens: McpTokenMetadata[];
    endpoints: { proxy: string; direct: string };
  }> {
    if (!currentStatus.user) {
      return { tokens: [], endpoints: { proxy: '', direct: '' } };
    }
    return apiJson<{
      tokens: McpTokenMetadata[];
      endpoints: { proxy: string; direct: string };
    }>('/api/sync/mcp-tokens');
  },

  async createMcpToken(input: {
    label: string;
    expiresInDays?: number | null;
  }): Promise<{ ok: true; token: string; key: McpTokenMetadata }> {
    if (!currentStatus.user) {
      throw new Error('Sign in required to create an MCP access key.');
    }
    const label = String(input?.label || '').trim();
    if (!label) {
      throw new Error('Key label is required.');
    }
    const body: { label: string; expiresInDays?: number | null } = { label };
    if (input.expiresInDays !== undefined) {
      body.expiresInDays = input.expiresInDays;
    }
    return apiJson<{ ok: true; token: string; key: McpTokenMetadata }>('/api/sync/mcp-tokens', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async revokeMcpToken(id: string): Promise<{ ok: true; revokedId: string; key: McpTokenMetadata }> {
    if (!currentStatus.user) {
      throw new Error('Sign in required to revoke an MCP access key.');
    }
    const trimmed = String(id || '').trim();
    if (!trimmed) {
      throw new Error('Token ID is required.');
    }
    return apiJson<{ ok: true; revokedId: string; key: McpTokenMetadata }>(
      `/api/sync/mcp-tokens/${encodeURIComponent(trimmed)}`,
      { method: 'DELETE' },
    );
  },
};
