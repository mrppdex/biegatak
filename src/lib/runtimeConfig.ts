import type { CoachProvider } from '../types/coach';

export type RuntimeMode = 'snapshot' | 'live';

export interface RuntimeConfig {
  mode: RuntimeMode;
  backendUrl: string;
  backendToken: string;
  maptilerKey: string;
  coachProvider: CoachProvider;
  geminiApiKey: string;
  geminiModel: string;
  deepseekApiKey: string;
  deepseekModel: string;
}

export const RUNTIME_CONFIG_KEY = 'biegatak.runtimeConfig.v1';
export const LOCAL_CONFIG_UPDATED_AT_KEY = 'paweldos.biegatakUpdatedAt';

export function getLocalConfigUpdatedAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const n = Number(window.localStorage.getItem(LOCAL_CONFIG_UPDATED_AT_KEY) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function setLocalConfigUpdatedAt(ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    if (ts > 0) {
      window.localStorage.setItem(LOCAL_CONFIG_UPDATED_AT_KEY, String(Math.floor(ts)));
    } else {
      window.localStorage.removeItem(LOCAL_CONFIG_UPDATED_AT_KEY);
    }
  } catch {
    // ignore
  }
}

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = {
  mode: 'snapshot',
  backendUrl: '',
  backendToken: '',
  maptilerKey: '',
  coachProvider: 'aistudio',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  deepseekApiKey: '',
  deepseekModel: 'deepseek-chat',
};

export function normalizeBackendUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Backend URL must be a valid http:// or https:// URL (e.g. https://your-biegatak-api.example).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Backend URL must start with http:// or https://.');
  }
  // Keep origin + optional base pathname without trailing slash
  const basePath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${basePath}`;
}

export function tryNormalizeBackendUrl(raw: string): string {
  try {
    return normalizeBackendUrl(raw);
  } catch {
    return '';
  }
}

export const DEFAULT_BACKEND_URL = tryNormalizeBackendUrl(
  (import.meta as any).env?.VITE_DEFAULT_BACKEND_URL || 'https://www.pawelpiela.com/biegatak-api'
);

export function getEffectiveBackendUrl(cfg?: RuntimeConfig): string {
  const c = cfg ?? loadRuntimeConfig();
  return c.backendUrl || DEFAULT_BACKEND_URL;
}

export function isLoopbackOrLocalHost(hostname: string): 'loopback' | 'local' | null {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost')) {
    return 'loopback';
  }
  if (
    h.endsWith('.local') ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(h)
  ) {
    return 'local';
  }
  return null;
}

export function getTargetAddressSpace(urlString: string): 'loopback' | 'local' | null {
  if (typeof window === 'undefined') return null;
  try {
    const target = new URL(urlString);
    if (window.location.protocol === 'https:' && target.protocol === 'http:') {
      return isLoopbackOrLocalHost(target.hostname);
    }
    return isLoopbackOrLocalHost(target.hostname);
  } catch {
    return null;
  }
}

export async function queryLnaPermissionSafe(
  space: 'loopback' | 'local'
): Promise<'granted' | 'denied' | 'prompt'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'prompt';
  try {
    const name = space === 'loopback' ? 'loopback-network' : 'local-network';
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    // Firefox / Safari / older Chromium throw TypeError for unknown permission names
    return 'prompt';
  }
}

export function loadRuntimeConfig(): RuntimeConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_RUNTIME_CONFIG };
  try {
    const raw = window.localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_RUNTIME_CONFIG };
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
    const mode: RuntimeMode = parsed.mode === 'live' ? 'live' : 'snapshot';
    const backendUrl =
      typeof parsed.backendUrl === 'string' && parsed.backendUrl.trim()
        ? tryNormalizeBackendUrl(parsed.backendUrl)
        : '';
    const effectiveBackend = backendUrl || DEFAULT_BACKEND_URL;
    const coachProvider: CoachProvider =
      parsed.coachProvider === 'deepseek'
        ? 'deepseek'
        : parsed.coachProvider === 'agy' && mode === 'live'
        ? 'agy'
        : 'aistudio';

    return {
      mode: mode === 'live' && effectiveBackend ? 'live' : 'snapshot',
      backendUrl: backendUrl || (mode === 'live' ? DEFAULT_BACKEND_URL : ''),
      backendToken: typeof parsed.backendToken === 'string' ? parsed.backendToken.trim() : '',
      maptilerKey: typeof parsed.maptilerKey === 'string' ? parsed.maptilerKey.trim() : '',
      coachProvider,
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey.trim() : '',
      geminiModel:
        typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
          ? parsed.geminiModel.trim()
          : DEFAULT_RUNTIME_CONFIG.geminiModel,
      deepseekApiKey: typeof parsed.deepseekApiKey === 'string' ? parsed.deepseekApiKey.trim() : '',
      deepseekModel:
        typeof parsed.deepseekModel === 'string' && parsed.deepseekModel.trim()
          ? parsed.deepseekModel.trim()
          : DEFAULT_RUNTIME_CONFIG.deepseekModel,
    };
  } catch {
    return { ...DEFAULT_RUNTIME_CONFIG };
  }
}

export function saveRuntimeConfig(
  patch: Partial<RuntimeConfig>,
  opts?: { silentTimestamp?: boolean }
): RuntimeConfig {
  const current = loadRuntimeConfig();
  const nextBackend =
    patch.backendUrl !== undefined
      ? patch.backendUrl.trim()
        ? normalizeBackendUrl(patch.backendUrl)
        : ''
      : current.backendUrl;
  const effectiveBackend = nextBackend || DEFAULT_BACKEND_URL;

  const nextMode: RuntimeMode =
    (patch.mode ?? current.mode) === 'live'
      ? effectiveBackend
        ? 'live'
        : (() => {
            throw new Error('Enter a valid Live Backend URL before enabling Live Mode.');
          })()
      : 'snapshot';

  const rawProvider = patch.coachProvider ?? current.coachProvider;
  const nextProvider: CoachProvider =
    rawProvider === 'agy' && nextMode !== 'live' ? 'aistudio' : rawProvider;

  const merged: RuntimeConfig = {
    mode: nextMode,
    backendUrl: nextBackend,
    backendToken:
      patch.backendToken !== undefined ? patch.backendToken.trim() : current.backendToken,
    maptilerKey: patch.maptilerKey !== undefined ? patch.maptilerKey.trim() : current.maptilerKey,
    coachProvider: nextProvider,
    geminiApiKey: patch.geminiApiKey !== undefined ? patch.geminiApiKey.trim() : current.geminiApiKey,
    geminiModel:
      patch.geminiModel !== undefined && patch.geminiModel.trim()
        ? patch.geminiModel.trim()
        : current.geminiModel,
    deepseekApiKey: patch.deepseekApiKey !== undefined ? patch.deepseekApiKey.trim() : current.deepseekApiKey,
    deepseekModel:
      patch.deepseekModel !== undefined && patch.deepseekModel.trim()
        ? patch.deepseekModel.trim()
        : current.deepseekModel,
  };

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(merged));
    if (!opts?.silentTimestamp) {
      setLocalConfigUpdatedAt(Date.now());
    }
  }
  return merged;
}

export function resetToSnapshotMode(opts?: { silentTimestamp?: boolean }): RuntimeConfig {
  const current = loadRuntimeConfig();
  const next: RuntimeConfig = {
    ...current,
    mode: 'snapshot',
    coachProvider: current.coachProvider === 'agy' ? 'aistudio' : current.coachProvider,
  };
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(next));
    if (!opts?.silentTimestamp) {
      setLocalConfigUpdatedAt(Date.now());
    }
  }
  return next;
}

export function clearBackendSession(opts?: { silentTimestamp?: boolean }): RuntimeConfig {
  const current = loadRuntimeConfig();
  const next: RuntimeConfig = {
    ...current,
    mode: 'snapshot',
    backendToken: '',
    coachProvider: current.coachProvider === 'agy' ? 'aistudio' : current.coachProvider,
  };
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(next));
    if (!opts?.silentTimestamp) {
      setLocalConfigUpdatedAt(Date.now());
    }
  }
  return next;
}
