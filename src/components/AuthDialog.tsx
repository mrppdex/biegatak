import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  ExternalLink,
  KeyRound,
  LogIn,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api, LiveApiError } from '../lib/api';
import {
  cloudSync,
  type CloudIdentityCapabilities,
  type CloudSyncStatus,
  type McpTokenMetadata,
} from '../lib/cloudSync';
import {
  getEffectiveBackendUrl,
  loadRuntimeConfig,
  saveRuntimeConfig,
} from '../lib/runtimeConfig';
import type { AuthUser, BootstrapStatusResponse } from '../types/auth';

type AuthTab = 'login' | 'register' | 'reset' | 'setup';

interface AuthDialogProps {
  open: boolean;
  initialMode?: 'cloud' | 'invite' | 'recovery' | 'live';
  inviteToken?: string;
  cloudStatus: CloudSyncStatus;
  currentUser: AuthUser | null;
  intervalsConfigured?: boolean;
  onClose: () => void;
  onAuthSuccess: (user: AuthUser) => void;
  onCloudAuthSuccess?: () => void;
  onMasterSignOut: () => Promise<void>;
  onDisconnectLiveBackend: () => Promise<void>;
  onOpenSettings: () => void;
}

export function AuthDialog({
  open,
  initialMode = 'cloud',
  inviteToken = '',
  cloudStatus,
  currentUser,
  intervalsConfigured = true,
  onClose,
  onAuthSuccess,
  onCloudAuthSuccess,
  onMasterSignOut,
  onDisconnectLiveBackend,
  onOpenSettings,
}: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [standaloneLive, setStandaloneLive] = useState(initialMode === 'live');
  const [cloudCaps, setCloudCaps] = useState<CloudIdentityCapabilities>({
    available: false,
    disableSignup: true,
    providers: [],
  });
  const [cloudMode, setCloudMode] = useState<'signin' | 'forgot' | 'invite' | 'recovery'>(
    initialMode === 'invite' ? 'invite' : initialMode === 'recovery' ? 'recovery' : 'signin',
  );
  const [tab, setTab] = useState<AuthTab>('login');
  const [backendUrl, setBackendUrl] = useState(() => getEffectiveBackendUrl());
  const [bootstrap, setBootstrap] = useState<BootstrapStatusResponse | null>(null);
  const [checkingBackend, setCheckingBackend] = useState(false);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{
    kind: 'ok' | 'error' | 'pending';
    text: string;
  } | null>(null);

  const mcpLabelId = useId();
  const mcpExpiryId = useId();
  const [mcpTokens, setMcpTokens] = useState<McpTokenMetadata[]>([]);
  const [mcpEndpoints, setMcpEndpoints] = useState<{ proxy: string; direct: string }>({
    proxy: '',
    direct: '',
  });
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [mcpLabel, setMcpLabel] = useState('');
  const [mcpExpiryDays, setMcpExpiryDays] = useState('');
  const [mcpCreating, setMcpCreating] = useState(false);
  const [mcpRevokingId, setMcpRevokingId] = useState<string | null>(null);
  const [revealedMcpToken, setRevealedMcpToken] = useState<string | null>(null);
  const [copiedMcpKind, setCopiedMcpKind] = useState<'token' | 'json' | null>(null);

  const cloudUser = cloudStatus.user;

  const checkBootstrap = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setBootstrap(null);
      return;
    }
    setCheckingBackend(true);
    try {
      const status = await api.getAuthBootstrapStatus(trimmed);
      setBootstrap(status);
      if (status.needsAdminSetup) {
        setTab((prev) => (prev === 'login' ? 'setup' : prev));
      }
    } catch (err: any) {
      setBootstrap(null);
      setNotice({
        kind: 'error',
        text: err?.message || 'Could not reach backend server.',
      });
    } finally {
      setCheckingBackend(false);
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      setStandaloneLive(!cloudStatus.user && initialMode === 'live');
      setCloudMode(
        initialMode === 'invite' ? 'invite' : initialMode === 'recovery' ? 'recovery' : 'signin',
      );
      void cloudSync.getCapabilities().then((caps) => setCloudCaps(caps));
      const effective = getEffectiveBackendUrl(loadRuntimeConfig());
      setBackendUrl(effective);
      setNotice(null);
      setPassword('');
      setConfirmPassword('');
      if (cloudStatus.user && !currentUser) {
        setEmail((prev) => prev || cloudStatus.user?.email || '');
      }
      if (effective && ((cloudStatus.user && !currentUser) || (!cloudStatus.user && initialMode === 'live'))) {
        void checkBootstrap(effective);
      }
    } else {
      setRevealedMcpToken(null);
      setCopiedMcpKind(null);
      if (dialog.open) dialog.close();
    }
  }, [open, initialMode, cloudStatus.user, currentUser]);

  useEffect(() => {
    if (!open || !cloudUser) {
      if (!cloudUser) {
        setMcpTokens([]);
        setRevealedMcpToken(null);
        setCopiedMcpKind(null);
        setMcpError(null);
      }
      return;
    }
    let cancelled = false;
    setMcpLoading(true);
    setMcpError(null);
    void cloudSync
      .listMcpTokens()
      .then((res) => {
        if (cancelled) return;
        setMcpTokens((res.tokens || []).filter((t) => !t.revokedAt));
        setMcpEndpoints(res.endpoints || { proxy: '', direct: '' });
      })
      .catch((err: any) => {
        if (cancelled) return;
        setMcpTokens([]);
        setMcpError(err?.message || 'MCP keys unavailable offline or on local host.');
      })
      .finally(() => {
        if (!cancelled) setMcpLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, cloudUser]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      setRevealedMcpToken(null);
      setCopiedMcpKind(null);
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

  const formatMcpDate = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toISOString().slice(0, 10);
  };

  const handleCreateMcpKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mcpLabel.trim();
    if (!trimmed || mcpCreating) return;
    setMcpCreating(true);
    setMcpError(null);
    setCopiedMcpKind(null);
    try {
      const expiresInDays = mcpExpiryDays ? Number(mcpExpiryDays) : null;
      const res = await cloudSync.createMcpToken({
        label: trimmed,
        expiresInDays,
      });
      setRevealedMcpToken(res.token);
      setMcpLabel('');
      setMcpTokens((prev) => [res.key, ...prev.filter((k) => k.id !== res.key.id)]);
    } catch (err: any) {
      setMcpError(err?.message || 'Failed to create MCP key.');
    } finally {
      setMcpCreating(false);
    }
  };

  const handleRevokeMcpKey = async (id: string) => {
    if (mcpRevokingId) return;
    setMcpRevokingId(id);
    setMcpError(null);
    try {
      await cloudSync.revokeMcpToken(id);
      setMcpTokens((prev) => prev.filter((k) => k.id !== id));
    } catch (err: any) {
      setMcpError(err?.message || 'Failed to revoke MCP key.');
    } finally {
      setMcpRevokingId(null);
    }
  };

  const handleCopyMcp = async (kind: 'token' | 'json') => {
    if (!revealedMcpToken || typeof navigator === 'undefined' || !navigator.clipboard) return;
    const endpoint = mcpEndpoints.proxy || mcpEndpoints.direct || 'https://www.pawelpiela.com/api/mcp';
    const text =
      kind === 'token'
        ? revealedMcpToken
        : JSON.stringify(
            {
              mcpServers: {
                'paweldos-training': {
                  type: 'http',
                  url: endpoint,
                  headers: {
                    Authorization: `Bearer ${revealedMcpToken}`,
                  },
                },
              },
            },
            null,
            2,
          );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMcpKind(kind);
    } catch {
      setMcpError('Clipboard write failed.');
    }
  };

  const handleTabChange = (next: AuthTab) => {
    setTab(next);
    setNotice(null);
  };

  const handleLiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const targetUrl = backendUrl.trim();
    if (!targetUrl) {
      setNotice({
        kind: 'error',
        text: 'Enter the Live Backend URL first.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'login') {
        const res = await api.login({ email, password }, targetUrl);
        saveRuntimeConfig({
          mode: 'live',
          backendUrl: targetUrl,
          backendToken: res.token,
        });
        await cloudSync.syncLiveBackendCredentials({
          mode: 'live',
          backendUrl: targetUrl,
          backendToken: res.token,
        });
        await cloudSync.storePasswordCredential({
          id: email.trim(),
          password,
          name: res?.user?.displayName || displayName || email.trim(),
        });
        onAuthSuccess(res.user);
        dialogRef.current?.close();
      } else if (tab === 'register') {
        if (password !== confirmPassword) {
          setNotice({ kind: 'error', text: 'Passwords do not match.' });
          setSubmitting(false);
          return;
        }
        const res = await api.register({ email, displayName, password }, targetUrl);
        await cloudSync.storePasswordCredential({
          id: email.trim(),
          password,
          name: displayName || email.trim(),
        });
        setPassword('');
        setConfirmPassword('');
        setNotice({
          kind: 'pending',
          text:
            res.message ||
            'Account created! An administrator must approve your account before you can sign in.',
        });
      } else if (tab === 'reset') {
        if (password !== confirmPassword) {
          setNotice({ kind: 'error', text: 'New passwords do not match.' });
          setSubmitting(false);
          return;
        }
        const res = await api.resetPassword({ email, code: resetCode, newPassword: password }, targetUrl);
        await cloudSync.storePasswordCredential({
          id: email.trim(),
          password,
          name: displayName || email.trim(),
        });
        setResetCode('');
        setPassword('');
        setConfirmPassword('');
        setTab('login');
        setNotice({
          kind: 'ok',
          text: res.message || 'Password updated. Sign in with your new password.',
        });
      } else if (tab === 'setup') {
        if (password !== confirmPassword) {
          setNotice({ kind: 'error', text: 'Passwords do not match.' });
          setSubmitting(false);
          return;
        }
        const res = await api.setupAdmin(
          { setupToken, email, displayName, password },
          targetUrl,
        );
        saveRuntimeConfig({
          mode: 'live',
          backendUrl: targetUrl,
          backendToken: res.token,
        });
        await cloudSync.syncLiveBackendCredentials({
          mode: 'live',
          backendUrl: targetUrl,
          backendToken: res.token,
        });
        await cloudSync.storePasswordCredential({
          id: email.trim(),
          password,
          name: res?.user?.displayName || displayName || email.trim(),
        });
        onAuthSuccess(res.user);
        dialogRef.current?.close();
      }
    } catch (err: any) {
      if (err instanceof LiveApiError && err.code === 'PENDING_APPROVAL') {
        setNotice({
          kind: 'pending',
          text: err.message,
        });
      } else {
        setNotice({
          kind: 'error',
          text: err?.message || 'Request failed.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const renderLiveBackendForm = () => (
    <form
      method="post"
      action="/biegatak/live-login"
      onSubmit={handleLiveSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
    >
      <div className="toolbar-group" style={{ width: '100%' }}>
        <button
          type="button"
          className="toolbar-btn"
          style={{ flex: '1 1 85px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          aria-pressed={tab === 'login'}
          onClick={() => handleTabChange('login')}
        >
          <LogIn size={13} aria-hidden="true" />
          Sign In
        </button>
        <button
          type="button"
          className="toolbar-btn"
          style={{ flex: '1 1 85px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          aria-pressed={tab === 'register'}
          onClick={() => handleTabChange('register')}
        >
          <UserPlus size={13} aria-hidden="true" />
          Register
        </button>
        <button
          type="button"
          className="toolbar-btn"
          style={{ flex: '1 1 85px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          aria-pressed={tab === 'reset'}
          onClick={() => handleTabChange('reset')}
        >
          <KeyRound size={13} aria-hidden="true" />
          Reset
        </button>
        {bootstrap?.needsAdminSetup && (
          <button
            type="button"
            className="toolbar-btn"
            style={{ flex: '1 1 100px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
            aria-pressed={tab === 'setup'}
            onClick={() => handleTabChange('setup')}
          >
            <ShieldCheck size={13} aria-hidden="true" />
            Admin Setup
          </button>
        )}
      </div>

      {!getEffectiveBackendUrl() && (
        <div className="form-field">
          <label htmlFor="auth-backend-url">Live Backend URL</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              id="auth-backend-url"
              type="url"
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              placeholder="https://www.pawelpiela.com/biegatak-api"
              required
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn"
              onClick={() => checkBootstrap(backendUrl)}
              disabled={checkingBackend || !backendUrl.trim()}
            >
              {checkingBackend ? <RefreshCw size={13} className="spin" /> : 'Check'}
            </button>
          </div>
        </div>
      )}

      {tab === 'setup' && (
        <div
          style={{
            padding: '0.65rem 0.85rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-cobalt-soft)',
            border: '1px solid rgba(56,189,248,0.3)',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
          }}
        >
          Claim the administrator account for this server. Your existing telemetry database will remain bound to this admin account.
        </div>
      )}

      {tab === 'setup' && bootstrap?.requiresSetupToken && (
        <div className="form-field">
          <label htmlFor="auth-setup-token">Server Setup Token (BIEGATAK_API_TOKEN)</label>
          <input
            id="auth-setup-token"
            type="password"
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
            placeholder="Paste BIEGATAK_API_TOKEN from your VM .env"
            required
            autoComplete="off"
            data-1p-ignore="true"
            data-lpignore="true"
          />
        </div>
      )}

      {(tab === 'register' || tab === 'setup') && (
        <div className="form-field">
          <label htmlFor="auth-display-name">Display Name</label>
          <input
            id="auth-display-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name"
            required
            minLength={2}
            maxLength={80}
            autoComplete="name"
          />
        </div>
      )}

      <div className="form-field">
        <label htmlFor="auth-email">Email</label>
        <input
          id="auth-email"
          name="username"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="runner@example.com"
          required
          autoComplete="username"
          spellCheck={false}
        />
      </div>

      {tab === 'reset' && (
        <div className="form-field">
          <label htmlFor="auth-reset-code">One-Time Reset Code (from Admin)</label>
          <input
            id="auth-reset-code"
            type="text"
            value={resetCode}
            onChange={(e) => setResetCode(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX"
            required
            autoComplete="off"
            className="mono"
          />
        </div>
      )}

      <div className="form-field">
        <label htmlFor="auth-password">
          {tab === 'reset' ? 'New Password (min 8 chars)' : 'Password'}
        </label>
        <input
          id="auth-password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={tab === 'login' ? 'Enter password' : 'At least 8 characters'}
          required
          minLength={tab === 'login' ? 1 : 8}
          autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
        />
      </div>

      {(tab === 'register' || tab === 'reset' || tab === 'setup') && (
        <div className="form-field">
          <label htmlFor="auth-confirm-password">Confirm Password</label>
          <input
            id="auth-confirm-password"
            name="confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            required
            minLength={8}
            autoComplete="new-password"
          />
        </div>
      )}

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.55rem',
            padding: '0.65rem 0.8rem',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.8rem',
            background:
              notice.kind === 'error'
                ? 'var(--accent-crimson-soft)'
                : notice.kind === 'pending'
                ? 'var(--accent-amber-soft)'
                : 'var(--accent-mint-soft)',
            border: `1px solid ${
              notice.kind === 'error'
                ? 'rgba(244,63,94,0.35)'
                : notice.kind === 'pending'
                ? 'rgba(245,176,65,0.35)'
                : 'rgba(45,212,160,0.35)'
            }`,
          }}
        >
          {notice.kind === 'error' ? (
            <AlertTriangle size={16} color="var(--accent-crimson)" style={{ flexShrink: 0, marginTop: 2 }} />
          ) : notice.kind === 'pending' ? (
            <Clock size={16} color="var(--accent-amber)" style={{ flexShrink: 0, marginTop: 2 }} />
          ) : (
            <CheckCircle2 size={16} color="var(--accent-mint)" style={{ flexShrink: 0, marginTop: 2 }} />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          paddingTop: '0.15rem',
        }}
      >
        <button
          type="button"
          className="btn btn-ghost"
          style={{ fontSize: '0.74rem' }}
          onClick={() => {
            dialogRef.current?.close();
            onOpenSettings();
          }}
        >
          Backend Settings
        </button>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {!cloudUser && (
            <button
              type="button"
              className="btn"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? <RefreshCw size={14} className="spin" /> : null}
            {tab === 'login'
              ? 'Connect Live Backend'
              : tab === 'register'
              ? 'Request Access'
              : tab === 'reset'
              ? 'Update Password'
              : 'Create Admin & Connect'}
          </button>
        </div>
      </div>
    </form>
  );

  const heading = cloudUser
    ? 'Account & Live Backend'
    : standaloneLive
    ? tab === 'login'
      ? 'Standalone Live Backend'
      : tab === 'register'
      ? 'Request Backend Access'
      : tab === 'reset'
      ? 'Reset Backend Password'
      : 'Initial Admin Setup'
    : cloudMode === 'invite'
    ? 'Accept Invitation'
    : cloudMode === 'recovery'
    ? 'Set New Password'
    : cloudMode === 'forgot'
    ? 'Reset Cloud Password'
    : 'Sign In to BiegaTak';

  const eyebrow = cloudUser
    ? 'PAWEL-DOS Master Account'
    : standaloneLive
    ? 'Standalone Live Backend (No Cloud Sync)'
    : 'Master Account · Fieldwork + BiegaTak + CruxLab';

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="auth-dialog-title"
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
          <span className="card-eyebrow">{eyebrow}</span>
          <h1 id="auth-dialog-title" className="card-title" style={{ marginTop: 2 }}>
            {heading}
          </h1>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Close sign in dialog"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={16} />
        </button>
      </div>

      {cloudUser ? (
        <div style={{ padding: '1.1rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Card 1: Master Cloud Account */}
          <section
            style={{
              padding: '0.9rem 1rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Cloud size={16} color="var(--accent-mint)" aria-hidden="true" />
                <strong style={{ fontSize: '0.88rem' }}>Master Cloud Account</strong>
              </div>
              <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {cloudStatus.state}
                {cloudStatus.revision > 0 ? ` · rev ${cloudStatus.revision}` : ''}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '0.78rem' }}>
              {cloudUser.email}
            </div>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Syncs your Fieldwork, BiegaTak &amp; CruxLab settings, encrypted API keys, coach threads, and Live Backend connection across devices.
            </p>
            {cloudStatus.error && (
              <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-crimson)' }}>
                {cloudStatus.error}
              </div>
            )}
            {notice && currentUser && (
              <div
                className="mono"
                style={{
                  fontSize: '0.74rem',
                  color: notice.kind === 'error' ? 'var(--accent-crimson)' : 'var(--accent-mint)',
                }}
              >
                {notice.text}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: '0.15rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await cloudSync.syncNow('push');
                    onCloudAuthSuccess?.();
                    setNotice({ kind: 'ok', text: 'Cloud sync complete.' });
                  } finally {
                    setSubmitting(false);
                  }
                }}
                disabled={submitting}
              >
                {submitting ? <RefreshCw size={13} className="spin" /> : null}
                Sync Now
              </button>
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    setRevealedMcpToken(null);
                    setCopiedMcpKind(null);
                    await onMasterSignOut();
                    dialogRef.current?.close();
                  } finally {
                    setSubmitting(false);
                  }
                }}
                disabled={submitting}
              >
                Sign Out
              </button>
            </div>
          </section>

          {/* Card 2: Live Backend (Intervals.icu) */}
          <section
            style={{
              padding: '0.9rem 1rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Server size={16} color={currentUser ? 'var(--accent-mint)' : 'var(--accent-amber)'} aria-hidden="true" />
                <strong style={{ fontSize: '0.88rem' }}>Live Backend (Intervals.icu)</strong>
              </div>
              <span
                className="mono"
                style={{
                  fontSize: '0.72rem',
                  color: currentUser ? 'var(--accent-mint)' : 'var(--text-muted)',
                }}
              >
                {currentUser ? (intervalsConfigured ? 'Connected' : 'Setup needed') : 'Not connected'}
              </span>
            </div>

            {currentUser ? (
              <>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div>
                    Account: <strong>{currentUser.displayName}</strong> ({currentUser.email} · {currentUser.role})
                  </div>
                  <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {getEffectiveBackendUrl()}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Your Live Backend session token is encrypted and synced with your Master Cloud Account.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      dialogRef.current?.close();
                      onOpenSettings();
                    }}
                  >
                    Backend Settings
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={async () => {
                      setSubmitting(true);
                      try {
                        await onDisconnectLiveBackend();
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    disabled={submitting}
                  >
                    Disconnect Live Backend
                  </button>
                </div>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Connect your BiegaTak Live Backend to pull live Intervals.icu telemetry. Credentials will be encrypted and synced across your devices.
                </p>
                {renderLiveBackendForm()}
              </>
            )}
          </section>

          {/* Card 3: MCP Access Keys */}
          <section
            style={{
              padding: '0.9rem 1rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <KeyRound size={16} color="var(--accent-cobalt)" aria-hidden="true" />
                <strong style={{ fontSize: '0.88rem' }}>MCP Access Keys</strong>
              </div>
              <a
                href="/#mcp-keys"
                target="_blank"
                rel="noopener noreferrer"
                className="mono"
                style={{
                  fontSize: '0.72rem',
                  color: 'var(--accent-cobalt)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  textDecoration: 'none',
                }}
              >
                Open PAWEL-DOS Account
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>

            <form
              onSubmit={handleCreateMcpKey}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}
            >
              <div className="form-field" style={{ flex: '1 1 160px', marginBottom: 0 }}>
                <label htmlFor={mcpLabelId} style={{ fontSize: '0.72rem' }}>Key Label</label>
                <input
                  id={mcpLabelId}
                  type="text"
                  required
                  value={mcpLabel}
                  onChange={(e) => setMcpLabel(e.target.value)}
                  placeholder="e.g. Claude Desktop"
                />
              </div>
              <div className="form-field" style={{ width: '96px', marginBottom: 0 }}>
                <label htmlFor={mcpExpiryId} style={{ fontSize: '0.72rem' }}>Expires</label>
                <select
                  id={mcpExpiryId}
                  value={mcpExpiryDays}
                  onChange={(e) => setMcpExpiryDays(e.target.value)}
                >
                  <option value="">Never</option>
                  <option value="30">30d</option>
                  <option value="90">90d</option>
                  <option value="365">365d</option>
                </select>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={mcpCreating || !mcpLabel.trim()}
              >
                {mcpCreating ? 'Creating...' : 'Create Key'}
              </button>
            </form>

            {revealedMcpToken && (
              <div
                style={{
                  padding: '0.7rem 0.8rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                }}
              >
                <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--accent-mint)' }}>
                  Copy this key now — it will only be shown once.
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: '0.72rem',
                    wordBreak: 'break-all',
                    padding: '0.4rem 0.55rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {revealedMcpToken}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleCopyMcp('token')}
                  >
                    <Copy size={12} aria-hidden="true" />
                    {copiedMcpKind === 'token' ? 'Copied Token' : 'Copy Token'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleCopyMcp('json')}
                  >
                    <Copy size={12} aria-hidden="true" />
                    {copiedMcpKind === 'json' ? 'Copied MCP JSON' : 'Copy MCP JSON'}
                  </button>
                </div>
              </div>
            )}

            {mcpError && (
              <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-crimson)' }}>
                {mcpError}
              </div>
            )}

            {mcpLoading ? (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Loading keys...</div>
            ) : mcpTokens.length === 0 ? (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>No active MCP keys yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {mcpTokens.map((k) => {
                  const lastUsed = formatMcpDate(k.lastUsedAt);
                  const expires = formatMcpDate(k.expiresAt);
                  return (
                    <div
                      key={k.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        padding: '0.5rem 0.65rem',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {k.label}
                        </div>
                        <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {k.tokenPrefix}... · {lastUsed ? `used ${lastUsed}` : 'never used'} ·{' '}
                          {expires ? `exp ${expires}` : 'no expiry'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ color: 'var(--accent-crimson)', fontSize: '0.72rem', flexShrink: 0 }}
                        disabled={mcpRevokingId === k.id}
                        onClick={() => void handleRevokeMcpKey(k.id)}
                        aria-label={`Revoke ${k.label}`}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {mcpRevokingId === k.id ? 'Revoking...' : 'Revoke'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : standaloneLive ? (
        <div style={{ padding: '1.1rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ fontSize: '0.75rem', paddingLeft: 0 }}
              onClick={() => {
                setStandaloneLive(false);
                setNotice(null);
              }}
            >
              ← Back to Master Cloud Sign In
            </button>
          </div>
          {renderLiveBackendForm()}
        </div>
      ) : (
        <div style={{ padding: '1.15rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Sign in with your PAWEL-DOS invite-only account (shared with Fieldwork) to sync your progress, encrypted API keys, and Live Backend connection across devices.
          </p>
          <form
            method="post"
            action="/biegatak/login"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}
            onSubmit={async (e) => {
              e.preventDefault();
              setNotice(null);
              setSubmitting(true);
              try {
                if (cloudMode === 'invite' && inviteToken) {
                  const user = await cloudSync.acceptInvite(inviteToken, password);
                  const resolvedEmail = user?.email || email.trim();
                  await cloudSync.storePasswordCredential({
                    id: resolvedEmail,
                    password,
                    name: user?.name || resolvedEmail,
                  });
                  onCloudAuthSuccess?.();
                  dialogRef.current?.close();
                } else if (cloudMode === 'recovery') {
                  await cloudSync.completeRecoveryPassword(password);
                  const currentCloud = cloudSync.getStatus().user;
                  const resolvedEmail = currentCloud?.email || email.trim();
                  await cloudSync.storePasswordCredential({
                    id: resolvedEmail,
                    password,
                    name: currentCloud?.name || resolvedEmail,
                  });
                  onCloudAuthSuccess?.();
                  dialogRef.current?.close();
                } else if (cloudMode === 'forgot') {
                  await cloudSync.requestPasswordRecovery(email.trim());
                  setNotice({ kind: 'ok', text: 'Recovery email sent if that address exists.' });
                } else {
                  const user = await cloudSync.login(email.trim(), password);
                  const resolvedEmail = user?.email || email.trim();
                  await cloudSync.storePasswordCredential({
                    id: resolvedEmail,
                    password,
                    name: user?.name || resolvedEmail,
                  });
                  onCloudAuthSuccess?.();
                  dialogRef.current?.close();
                }
              } catch (err: any) {
                setNotice({ kind: 'error', text: err?.message || 'Cloud authentication failed.' });
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {cloudCaps.providers.length > 0 && cloudMode === 'signin' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {cloudCaps.providers.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="btn"
                    onClick={() => cloudSync.oauthLogin(p)}
                  >
                    Sign in with {p}
                  </button>
                ))}
              </div>
            )}
            {cloudMode === 'recovery' && (
              <input
                type="email"
                name="username"
                autoComplete="username"
                value={cloudSync.getStatus().user?.email || email}
                readOnly
                hidden
              />
            )}
            {cloudMode !== 'invite' && cloudMode !== 'recovery' && (
              <div className="form-field">
                <label htmlFor="cloud-auth-email">Email</label>
                <input
                  id="cloud-auth-email"
                  name="username"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="athlete@example.com"
                />
              </div>
            )}
            {cloudMode !== 'forgot' && (
              <div className="form-field">
                <label htmlFor="cloud-auth-pw">
                  {cloudMode === 'invite' || cloudMode === 'recovery' ? 'New Password' : 'Password'}
                </label>
                <input
                  id="cloud-auth-pw"
                  name="password"
                  type="password"
                  autoComplete={cloudMode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}
            {notice && (
              <div
                className="mono"
                style={{
                  fontSize: '0.76rem',
                  color: notice.kind === 'error' ? 'var(--accent-crimson)' : 'var(--accent-mint)',
                }}
              >
                {notice.text}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? <RefreshCw size={14} className="spin" /> : null}
                {cloudMode === 'forgot'
                  ? 'Send Reset Link'
                  : cloudMode === 'invite'
                  ? 'Activate Account'
                  : cloudMode === 'recovery'
                  ? 'Update Password'
                  : 'Sign In'}
              </button>
              {cloudMode === 'signin' && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setCloudMode('forgot')}
                >
                  Forgot Password
                </button>
              )}
              {cloudMode === 'forgot' && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setCloudMode('signin')}
                >
                  Back to Sign In
                </button>
              )}
            </div>
          </form>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.65rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ fontSize: '0.74rem', paddingLeft: 0 }}
              onClick={() => {
                setStandaloneLive(true);
                setNotice(null);
                if (backendUrl) void checkBootstrap(backendUrl);
              }}
            >
              Use standalone Live Backend without Cloud Sync
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
