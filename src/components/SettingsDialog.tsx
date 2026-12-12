import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Globe,
  KeyRound,
  Map,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { api, testLiveBackendConnection } from '../lib/api';
import { cloudSync } from '../lib/cloudSync';
import {
  getEffectiveBackendUrl,
  loadRuntimeConfig,
  resetToSnapshotMode,
  saveRuntimeConfig,
  type RuntimeMode,
} from '../lib/runtimeConfig';
import type { UnitSystem } from '../types/intervals';
import type { CoachProvider, GeminiModelInfo } from '../types/coach';
import type { AuthUser } from '../types/auth';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  units: UnitSystem;
  onChangeUnits: (u: UnitSystem) => void;
  onConfigSaved: () => void;
  currentUser?: AuthUser | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
}

export function SettingsDialog({
  open,
  onClose,
  units,
  onChangeUnits,
  onConfigSaved,
  currentUser,
  onOpenAuth,
  onSignOut,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [mode, setMode] = useState<RuntimeMode>(() => loadRuntimeConfig().mode);
  const [backendUrl, setBackendUrl] = useState(() => getEffectiveBackendUrl());
  const [backendToken, setBackendToken] = useState(() => loadRuntimeConfig().backendToken);
  const [testingConn, setTestingConn] = useState(false);
  const [connStatus, setConnStatus] = useState<{
    kind: 'ok' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [athleteId, setAthleteId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [coachProvider, setCoachProvider] = useState<CoachProvider>('aistudio');
  const [agyInstalled, setAgyInstalled] = useState(false);
  const [agyModel, setAgyModel] = useState('gemini-3.8-flash-medium');
  const [hasGeminiKey, setHasGeminiKey] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [hasDeepseekKey, setHasDeepseekKey] = useState(false);
  const [deepseekApiKey, setDeepseekApiKey] = useState('');
  const [deepseekModel, setDeepseekModel] = useState('deepseek-chat');
  const [geminiModels, setGeminiModels] = useState<GeminiModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [maptilerKey, setMaptilerKey] = useState('');
  const [counts, setCounts] = useState<{
    activities: number;
    runs: number;
    cachedRoutes: number;
    totalGpsRuns: number;
  } | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [allowSharedAiKeys, setAllowSharedAiKeys] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      const cfg = loadRuntimeConfig();
      setMode(cfg.mode);
      setBackendUrl(cfg.backendUrl || getEffectiveBackendUrl(cfg));
      setBackendToken(cfg.backendToken);
      setMessage(null);
      setConnStatus(null);
      setShowChangePassword(false);
      setCurrentPassword('');
      setNewPassword('');
      setPwMessage(null);

      api
        .getStatus()
        .then((s) => {
          setAthleteId(s.athleteId || '');
          setHasApiKey(s.hasApiKey);
          setAllowSharedAiKeys(Boolean(s.allowSharedAiKeys));
          const nextProvider =
            s.coachProvider === 'agy' && !(cfg.mode === 'live' && s.agyInstalled)
              ? 'aistudio'
              : s.coachProvider || (cfg.mode === 'live' && s.agyInstalled ? 'agy' : 'aistudio');
          setCoachProvider(nextProvider);
          setAgyInstalled(Boolean(cfg.mode === 'live' && s.agyInstalled));
          setAgyModel(s.agyModel || 'gemini-3.8-flash-medium');
          setHasGeminiKey(Boolean(s.hasGeminiKey));
          setGeminiModel(s.geminiModel || cfg.geminiModel || 'gemini-2.5-flash');
          setHasDeepseekKey(Boolean(s.hasDeepseekKey));
          setDeepseekModel(s.deepseekModel || cfg.deepseekModel || 'deepseek-chat');
          setMaptilerKey(s.maptilerKey || cfg.maptilerKey || '');
          setCounts(s.counts);
          setLastSyncAt(s.lastSyncAt);
          return api.getCoachModels(nextProvider);
        })
        .then((m) => {
          if (m) setGeminiModels(m.models || []);
        })
        .catch((err: any) => {
          setConnStatus({
            kind: 'error',
            text: err?.message || 'Unable to fetch backend status. You can reset to Public Snapshot below.',
          });
        });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onClose]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus(null);
    setMessage(null);
    try {
      const res = await testLiveBackendConnection(backendUrl, backendToken);
      setBackendUrl(res.normalizedUrl);
      setAgyInstalled(Boolean(res.status.agyInstalled));
      setCounts(res.status.counts);
      setAthleteId(res.status.athleteId || '');
      setHasApiKey(res.status.hasApiKey);
      setConnStatus({
        kind: 'ok',
        text: `Connected to ${res.normalizedUrl} in ${res.latencyMs}ms (${res.status.counts.runs} runs, ${res.status.counts.cachedRoutes} routes).`,
      });
    } catch (err: any) {
      setAgyInstalled(false);
      setConnStatus({
        kind: 'error',
        text: err?.message || 'Connection test failed.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleResetToSnapshot = async () => {
    resetToSnapshotMode();
    setMode('snapshot');
    setAgyInstalled(false);
    if (coachProvider === 'agy') setCoachProvider('aistudio');
    setConnStatus({
      kind: 'info',
      text: 'Reset to Public Snapshot mode. Zero external backend calls will be made.',
    });
    setMessage(null);
    try {
      const s = await api.getStatus();
      setCounts(s.counts);
      setHasGeminiKey(Boolean(s.hasGeminiKey));
      setHasDeepseekKey(Boolean(s.hasDeepseekKey));
      const m = await api.getCoachModels(s.coachProvider);
      setGeminiModels(m.models || []);
    } catch {
      // snapshot is synchronous/safe
    }
    if (cloudSync.getStatus().user) {
      cloudSync.schedulePush(200);
    }
    onConfigSaved();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      let effectiveBackendUrl = backendUrl.trim();
      if (mode === 'live') {
        const probe = await testLiveBackendConnection(effectiveBackendUrl, backendToken);
        effectiveBackendUrl = probe.normalizedUrl;
        setBackendUrl(probe.normalizedUrl);
        setAgyInstalled(Boolean(probe.status.agyInstalled));
        setCounts(probe.status.counts);
        setConnStatus({
          kind: 'ok',
          text: `Connected to ${probe.normalizedUrl} in ${probe.latencyMs}ms (${probe.status.counts.runs} runs, ${probe.status.counts.cachedRoutes} routes).`,
        });
      }

      const savedCfg = saveRuntimeConfig({
        mode,
        backendUrl: effectiveBackendUrl,
        backendToken: backendToken.trim(),
        maptilerKey: maptilerKey.trim(),
        coachProvider: mode === 'live' && agyInstalled ? coachProvider : coachProvider === 'agy' ? 'aistudio' : coachProvider,
        geminiApiKey: geminiApiKey.trim() || undefined,
        geminiModel: geminiModel.trim() || undefined,
        deepseekApiKey: deepseekApiKey.trim() || undefined,
        deepseekModel: deepseekModel.trim() || undefined,
      });

      await api.saveConfig({
        athleteId: mode === 'live' ? athleteId.trim() || undefined : undefined,
        apiKey: mode === 'live' ? apiKey.trim() || undefined : undefined,
        maptilerKey: savedCfg.maptilerKey,
        coachProvider: savedCfg.coachProvider,
        agyModel: mode === 'live' ? agyModel.trim() || undefined : undefined,
        geminiApiKey: geminiApiKey.trim() || undefined,
        geminiModel: savedCfg.geminiModel,
        deepseekApiKey: deepseekApiKey.trim() || undefined,
        deepseekModel: savedCfg.deepseekModel,
      });

      if (cloudSync.getStatus().user) {
        const secretsToSave: Record<string, string | null> = {};
        if (deepseekApiKey.trim()) secretsToSave.deepseekApiKey = deepseekApiKey.trim();
        if (geminiApiKey.trim()) secretsToSave.geminiApiKey = geminiApiKey.trim();
        if (maptilerKey.trim()) secretsToSave.maptilerKey = maptilerKey.trim();
        if (backendToken.trim()) secretsToSave.backendToken = backendToken.trim();
        if (Object.keys(secretsToSave).length > 0) {
          await cloudSync.saveSecrets(secretsToSave).catch(() => {});
        }
        if (apiKey.trim()) {
          await fetch('/api/sync/secrets', {
            method: 'PUT',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secrets: { intervals_api_key: apiKey.trim() } }),
          }).catch(() => {});
        }
        if (athleteId.trim()) {
          await fetch('/api/sync/secrets', {
            method: 'PUT',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secrets: { intervals_athlete_id: athleteId.trim() } }),
          }).catch(() => {});
        }
        cloudSync.schedulePush(200);
      }

      setApiKey('');
      if (geminiApiKey.trim()) {
        setHasGeminiKey(true);
        setGeminiApiKey('');
      }
      if (deepseekApiKey.trim()) {
        setHasDeepseekKey(true);
        setDeepseekApiKey('');
      }
      setMessage({
        kind: 'ok',
        text:
          savedCfg.mode === 'live'
            ? `Saved Live Backend settings (${savedCfg.backendUrl}) in browser localStorage.`
            : 'Saved Public Snapshot preferences & browser-local keys in localStorage.',
      });
      onConfigSaved();
    } catch (err: any) {
      const errText = err?.message || 'Failed to save configuration.';
      if (mode === 'live') {
        setConnStatus({
          kind: 'error',
          text: `${errText} Keeping Public Snapshot active until backend is reachable.`,
        });
      }
      setMessage({
        kind: 'error',
        text: errText,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchProvider = async (next: CoachProvider) => {
    setCoachProvider(next);
    setLoadingModels(true);
    try {
      const res = await api.getCoachModels(next);
      setGeminiModels(res.models || []);
    } catch (err: any) {
      setMessage({
        kind: 'error',
        text: err?.message || 'Could not load model list for selected provider.',
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleRefreshModels = async () => {
    setLoadingModels(true);
    setMessage(null);
    try {
      if (coachProvider === 'aistudio' && geminiApiKey.trim()) {
        saveRuntimeConfig({ geminiApiKey: geminiApiKey.trim() });
        setHasGeminiKey(true);
        setGeminiApiKey('');
      }
      if (coachProvider === 'deepseek' && deepseekApiKey.trim()) {
        saveRuntimeConfig({ deepseekApiKey: deepseekApiKey.trim() });
        setHasDeepseekKey(true);
        setDeepseekApiKey('');
      }
      const res = await api.getCoachModels(coachProvider);
      setGeminiModels(res.models || []);
      setMessage({
        kind: 'ok',
        text: `Loaded ${res.models.length} models from ${
          coachProvider === 'agy'
            ? 'Antigravity CLI (Google AI Ultra)'
            : coachProvider === 'deepseek'
            ? 'DeepSeek API'
            : 'Google AI Studio'
        }.`,
      });
    } catch (err: any) {
      setMessage({
        kind: 'error',
        text: err?.message || 'Could not verify models.',
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleChangePassword = async () => {
    setPwMessage(null);
    setChangingPw(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPwMessage({ kind: 'ok', text: 'Password updated successfully.' });
    } catch (err: any) {
      setPwMessage({ kind: 'error', text: err?.message || 'Failed to update password.' });
    } finally {
      setChangingPw(false);
    }
  };

  const showAgyOption = mode === 'live' && agyInstalled;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="settings-dialog-title"
      {...({ closedby: 'any' } as any)}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '1rem 1.2rem',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div>
          <span className="card-eyebrow">Runtime Source &amp; Browser LocalStorage</span>
          <h1 id="settings-dialog-title" className="card-title" style={{ marginTop: 2 }}>
            Settings &amp; Data Connection
          </h1>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Close settings"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSave} style={{ padding: '1.15rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Data Source Mode Switcher */}
        <div className="form-field">
          <label>Data Source Mode</label>
          <div className="toolbar-group" style={{ width: '100%' }}>
            <button
              type="button"
              className="toolbar-btn"
              style={{ flex: '1 1 160px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              aria-pressed={mode === 'snapshot'}
              onClick={() => {
                setMode('snapshot');
                setAgyInstalled(false);
                if (coachProvider === 'agy') setCoachProvider('aistudio');
                setConnStatus(null);
              }}
            >
              <Database size={13} aria-hidden="true" />
              Public Snapshot (Demo)
            </button>
            <button
              type="button"
              className="toolbar-btn"
              style={{ flex: '1 1 160px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              aria-pressed={mode === 'live'}
              onClick={() => {
                setMode('live');
                if (!backendUrl.trim()) {
                  const eff = getEffectiveBackendUrl();
                  if (eff) setBackendUrl(eff);
                }
                setConnStatus(null);
              }}
            >
              <Globe size={13} aria-hidden="true" />
              External Live Backend
            </button>
          </div>
          <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            All preferences and optional API keys entered here are saved in your browser&apos;s{' '}
            <code>localStorage</code> and synced encrypted when signed into your Master Cloud Account.
          </span>
        </div>

        {/* Active Status Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            padding: '0.7rem 0.85rem',
            borderRadius: 'var(--radius-md)',
            background:
              mode === 'snapshot'
                ? 'var(--accent-cobalt-soft)'
                : hasApiKey
                ? 'var(--accent-mint-soft)'
                : 'var(--accent-amber-soft)',
            border: `1px solid ${
              mode === 'snapshot'
                ? 'rgba(56,189,248,0.3)'
                : hasApiKey
                ? 'rgba(45,212,160,0.3)'
                : 'rgba(245,176,65,0.3)'
            }`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.82rem' }}>
            <CheckCircle2
              size={16}
              color={
                mode === 'snapshot'
                  ? 'var(--accent-cobalt)'
                  : hasApiKey
                  ? 'var(--accent-mint)'
                  : 'var(--accent-amber)'
              }
            />
            <span>
              {mode === 'snapshot'
                ? 'Public Snapshot Active · Synthetic Chamonix telemetry'
                : hasApiKey
                ? `Live Backend Connected (${athleteId || 'configured'})`
                : 'External Live Backend Mode'}
            </span>
          </div>
          {counts && (
            <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {counts.runs} runs · {counts.cachedRoutes}/{counts.totalGpsRuns} routes
            </span>
          )}
        </div>

        {/* Live Backend Configuration */}
        {mode === 'live' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              padding: '0.85rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {currentUser && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  paddingBottom: '0.65rem',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                      Signed in as {currentUser.displayName} ({currentUser.role})
                    </div>
                    <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {currentUser.email}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    {currentUser.authMethod === 'session' && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                        onClick={() => setShowChangePassword((v) => !v)}
                      >
                        Change Password
                      </button>
                    )}
                    {onSignOut && (
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                        onClick={() => {
                          dialogRef.current?.close();
                          onSignOut();
                        }}
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>

                {showChangePassword && currentUser.authMethod === 'session' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', paddingTop: '0.35rem' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Current password"
                        autoComplete="current-password"
                        style={{ flex: '1 1 160px' }}
                      />
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        autoComplete="new-password"
                        style={{ flex: '1 1 180px' }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={changingPw || !currentPassword || newPassword.length < 8}
                        onClick={handleChangePassword}
                      >
                        {changingPw ? 'Saving…' : 'Update'}
                      </button>
                    </div>
                    {pwMessage && (
                      <div
                        className="mono"
                        style={{
                          fontSize: '0.72rem',
                          color: pwMessage.kind === 'error' ? 'var(--accent-crimson)' : 'var(--accent-mint)',
                        }}
                      >
                        {pwMessage.text}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {!currentUser && onOpenAuth && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Have an invited account? Sign in with your email and password.
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 28, padding: '0 0.7rem', fontSize: '0.74rem' }}
                  onClick={() => {
                    dialogRef.current?.close();
                    onOpenAuth();
                  }}
                >
                  Connect Live Backend
                </button>
              </div>
            )}
            <div className="form-field">
              <label htmlFor="cfg-backend-url">Live Biegatak Backend URL</label>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input
                  id="cfg-backend-url"
                  type="url"
                  value={backendUrl}
                  onChange={(e) => setBackendUrl(e.target.value)}
                  placeholder="https://www.pawelpiela.com/biegatak-api"
                  style={{ flex: '1 1 220px' }}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={handleTestConnection}
                  disabled={testingConn || !backendUrl.trim()}
                >
                  {testingConn ? <RefreshCw size={13} className="spin" /> : null}
                  Test Connection
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={handleResetToSnapshot}
                  title="Switch back to built-in Public Snapshot"
                >
                  <RotateCcw size={13} />
                  Reset to Public Snapshot
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="cfg-backend-token">Backend Access Token (Bearer)</label>
              <input
                id="cfg-backend-token"
                type="password"
                value={backendToken}
                onChange={(e) => setBackendToken(e.target.value)}
                placeholder="Matches BIEGATAK_API_TOKEN on your server (optional locally)"
                autoComplete="off"
                data-1p-ignore="true"
                data-lpignore="true"
              />
            </div>

            {connStatus && (
              <div
                role={connStatus.kind === 'error' ? 'alert' : 'status'}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.5rem',
                  padding: '0.55rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.78rem',
                  background:
                    connStatus.kind === 'error'
                      ? 'var(--accent-crimson-soft)'
                      : connStatus.kind === 'ok'
                      ? 'var(--accent-mint-soft)'
                      : 'var(--accent-cobalt-soft)',
                  border: `1px solid ${
                    connStatus.kind === 'error'
                      ? 'rgba(244,63,94,0.35)'
                      : connStatus.kind === 'ok'
                      ? 'rgba(45,212,160,0.35)'
                      : 'rgba(56,189,248,0.35)'
                  }`,
                }}
              >
                {connStatus.kind === 'error' ? (
                  <AlertTriangle size={15} color="var(--accent-crimson)" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <CheckCircle2 size={15} color="var(--accent-mint)" style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <span>{connStatus.text}</span>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="cfg-athlete">
                <KeyRound size={11} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                Intervals.icu Athlete ID (on your live backend)
              </label>
              <input
                id="cfg-athlete"
                type="text"
                value={athleteId}
                onChange={(e) => setAthleteId(e.target.value)}
                placeholder="iXXXXXX or 0"
                autoComplete="off"
              />
            </div>

            <div className="form-field">
              <label htmlFor="cfg-apikey">Intervals.icu API Key (sent only to your live backend)</label>
              <input
                id="cfg-apikey"
                type="password"
                autoComplete="off"
                data-1p-ignore="true"
                data-lpignore="true"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={hasApiKey ? '•••••••••••••••••••••• (configured on backend)' : 'Paste Intervals.icu API key'}
              />
            </div>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="cfg-units">Measurement Units</label>
          <select
            id="cfg-units"
            value={units}
            onChange={(e) => onChangeUnits(e.target.value as UnitSystem)}
          >
            <option value="metric">Metric (km, min/km, m)</option>
            <option value="imperial">Imperial (mi, min/mi, ft)</option>
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="cfg-maptiler">
            <Map size={11} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            Optional MapTiler Key (upgrades Topo layer to MapTiler Outdoor v2)
          </label>
          <input
            id="cfg-maptiler"
            type="text"
            autoComplete="off"
            value={maptilerKey}
            onChange={(e) => setMaptilerKey(e.target.value)}
            placeholder="Optional — free open topo & 3D terrain work without a key"
          />
        </div>

        <div
          style={{
            marginTop: '0.25rem',
            paddingTop: '0.9rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
          }}
        >
          <div className="form-field">
            <label>Coach AI Provider (BYO Key in Browser LocalStorage)</label>
            <div className="toolbar-group" style={{ width: '100%' }}>
              {showAgyOption && (
                <button
                  type="button"
                  className="toolbar-btn"
                  style={{ flex: '1 1 140px' }}
                  aria-pressed={coachProvider === 'agy'}
                  onClick={() => handleSwitchProvider('agy')}
                >
                  Antigravity CLI (Google AI Ultra)
                </button>
              )}
              <button
                type="button"
                className="toolbar-btn"
                style={{ flex: '1 1 140px' }}
                aria-pressed={coachProvider === 'aistudio'}
                onClick={() => handleSwitchProvider('aistudio')}
              >
                Google AI Studio (API Key)
              </button>
              <button
                type="button"
                className="toolbar-btn"
                style={{ flex: '1 1 140px' }}
                aria-pressed={coachProvider === 'deepseek'}
                onClick={() => handleSwitchProvider('deepseek')}
              >
                DeepSeek API (API Key)
              </button>
            </div>
          </div>

          {coachProvider === 'agy' && showAgyOption ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.6rem 0.85rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-mint-soft)',
                border: '1px solid rgba(45,212,160,0.3)',
                fontSize: '0.8rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sparkles size={15} color="var(--accent-mint)" />
                <span>Antigravity CLI detected on live backend ({agyModel})</span>
              </div>
            </div>
          ) : coachProvider === 'deepseek' ? (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  padding: '0.6rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: hasDeepseekKey ? 'var(--accent-mint-soft)' : 'var(--accent-cobalt-soft)',
                  border: `1px solid ${hasDeepseekKey ? 'rgba(45,212,160,0.3)' : 'rgba(56,189,248,0.3)'}`,
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Sparkles size={15} color={hasDeepseekKey ? 'var(--accent-mint)' : 'var(--accent-cobalt)'} />
                  <span>
                    {hasDeepseekKey
                      ? mode === 'live' && allowSharedAiKeys
                        ? `DeepSeek API connected (${deepseekModel} · shared server key enabled)`
                        : `DeepSeek API connected (${deepseekModel})`
                      : 'Optional: paste a DeepSeek API Key for live browser chat'}
                  </span>
                </div>
                <a
                  href="https://platform.deepseek.com/api_keys"
                  target="_blank"
                  rel="noreferrer"
                  className="mono"
                  style={{ fontSize: '0.68rem', color: 'var(--accent-cobalt)' }}
                >
                  Get DeepSeek Key ↗
                </a>
              </div>

              <div className="form-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <label htmlFor="cfg-deepseek-key">DeepSeek API Key (localStorage + Cloud Vault)</label>
                  {hasDeepseekKey && (
                    <button
                      type="button"
                      className="btn btn-ghost mono"
                      style={{ height: 22, padding: '0 0.45rem', fontSize: '0.66rem', color: 'var(--accent-crimson, #f87171)' }}
                      onClick={async () => {
                        saveRuntimeConfig({ deepseekApiKey: '' });
                        setDeepseekApiKey('');
                        setHasDeepseekKey(false);
                        await api.saveConfig({ deepseekApiKey: '' }).catch(() => {});
                        if (cloudSync.getStatus().user) {
                          await cloudSync.saveSecrets({ deepseekApiKey: null }).catch(() => {});
                        }
                        setMessage({ kind: 'ok', text: 'Cleared DeepSeek API key from local storage and cloud vault.' });
                        onConfigSaved();
                      }}
                    >
                      Clear Key
                    </button>
                  )}
                </div>
                <input
                  id="cfg-deepseek-key"
                  type="password"
                  autoComplete="off"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={deepseekApiKey}
                  onChange={(e) => setDeepseekApiKey(e.target.value)}
                  placeholder={
                    hasDeepseekKey
                      ? '•••••••••••••••••••••• (stored in localStorage)'
                      : 'Paste key from DeepSeek Platform'
                  }
                />
              </div>
            </>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  padding: '0.6rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: hasGeminiKey ? 'var(--accent-mint-soft)' : 'var(--accent-cobalt-soft)',
                  border: `1px solid ${hasGeminiKey ? 'rgba(45,212,160,0.3)' : 'rgba(56,189,248,0.3)'}`,
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Sparkles size={15} color={hasGeminiKey ? 'var(--accent-mint)' : 'var(--accent-cobalt)'} />
                  <span>
                    {hasGeminiKey
                      ? mode === 'live' && allowSharedAiKeys
                        ? `Gemini AI Studio connected (${geminiModel} · shared server key enabled)`
                        : `Gemini AI Studio connected (${geminiModel})`
                      : 'Optional: paste a Gemini API Key for live browser chat'}
                  </span>
                </div>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="mono"
                  style={{ fontSize: '0.68rem', color: 'var(--accent-cobalt)' }}
                >
                  Get AI Studio Key ↗
                </a>
              </div>

              <div className="form-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <label htmlFor="cfg-gemini-key">Google AI Studio Gemini API Key (localStorage + Cloud Vault)</label>
                  {hasGeminiKey && (
                    <button
                      type="button"
                      className="btn btn-ghost mono"
                      style={{ height: 22, padding: '0 0.45rem', fontSize: '0.66rem', color: 'var(--accent-crimson, #f87171)' }}
                      onClick={async () => {
                        saveRuntimeConfig({ geminiApiKey: '' });
                        setGeminiApiKey('');
                        setHasGeminiKey(false);
                        await api.saveConfig({ geminiApiKey: '' }).catch(() => {});
                        if (cloudSync.getStatus().user) {
                          await cloudSync.saveSecrets({ geminiApiKey: null }).catch(() => {});
                        }
                        setMessage({ kind: 'ok', text: 'Cleared Gemini API key from local storage and cloud vault.' });
                        onConfigSaved();
                      }}
                    >
                      Clear Key
                    </button>
                  )}
                </div>
                <input
                  id="cfg-gemini-key"
                  type="password"
                  autoComplete="off"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder={
                    hasGeminiKey
                      ? '•••••••••••••••••••••• (stored in localStorage)'
                      : 'Paste key from Google AI Studio'
                  }
                />
              </div>
            </>
          )}

          <div className="form-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
              <label htmlFor="cfg-gemini-model">Coach Model</label>
              <button
                type="button"
                className="btn btn-ghost mono"
                style={{ height: 24, padding: '0 0.5rem', fontSize: '0.68rem' }}
                onClick={handleRefreshModels}
                disabled={loadingModels}
              >
                <RefreshCw size={11} className={loadingModels ? 'spin' : ''} />
                Verify &amp; Refresh Models
              </button>
            </div>
            <select
              id="cfg-gemini-model"
              value={
                coachProvider === 'agy' && showAgyOption
                  ? agyModel
                  : coachProvider === 'deepseek'
                  ? deepseekModel
                  : geminiModel
              }
              onChange={(e) => {
                if (coachProvider === 'agy' && showAgyOption) setAgyModel(e.target.value);
                else if (coachProvider === 'deepseek') setDeepseekModel(e.target.value);
                else setGeminiModel(e.target.value);
              }}
            >
              {!geminiModels.some(
                (m) =>
                  m.id ===
                  (coachProvider === 'agy' && showAgyOption
                    ? agyModel
                    : coachProvider === 'deepseek'
                    ? deepseekModel
                    : geminiModel)
              ) && (
                <option
                  value={
                    coachProvider === 'agy' && showAgyOption
                      ? agyModel
                      : coachProvider === 'deepseek'
                      ? deepseekModel
                      : geminiModel
                  }
                >
                  {coachProvider === 'agy' && showAgyOption
                    ? agyModel
                    : coachProvider === 'deepseek'
                    ? deepseekModel
                    : geminiModel}
                </option>
              )}
              {geminiModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
            </select>
          </div>
        </div>

        {lastSyncAt && (
          <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            {mode === 'snapshot' ? 'Snapshot generated: ' : 'Last full sync: '}
            {new Date(lastSyncAt).toLocaleString()}
          </div>
        )}

        {message && (
          <div
            role={message.kind === 'error' ? 'alert' : 'status'}
            className="mono"
            style={{
              fontSize: '0.76rem',
              color: message.kind === 'error' ? 'var(--accent-crimson)' : 'var(--accent-mint)',
            }}
          >
            {message.text}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.55rem', paddingTop: '0.4rem' }}>
          {mode === 'live' ? (
            <button
              type="button"
              className="btn"
              onClick={handleResetToSnapshot}
            >
              <RotateCcw size={13} />
              Reset to Public Snapshot
            </button>
          ) : (
            <span />
          )}
          <div style={{ display: 'flex', gap: '0.55rem' }}>
            <button
              type="button"
              className="btn"
              onClick={() => dialogRef.current?.close()}
            >
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <RefreshCw size={14} className="spin" /> : null}
              Save Changes
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
