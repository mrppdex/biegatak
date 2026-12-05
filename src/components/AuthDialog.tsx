import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  LogIn,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api, LiveApiError } from '../lib/api';
import { cloudSync, type CloudIdentityCapabilities } from '../lib/cloudSync';
import {
  getEffectiveBackendUrl,
  loadRuntimeConfig,
  saveRuntimeConfig,
} from '../lib/runtimeConfig';
import type { AuthUser, BootstrapStatusResponse } from '../types/auth';

type AuthTab = 'login' | 'register' | 'reset' | 'setup';
type AuthScope = 'cloud' | 'live';

interface AuthDialogProps {
  open: boolean;
  initialMode?: 'cloud' | 'invite' | 'recovery' | 'live';
  inviteToken?: string;
  onClose: () => void;
  onAuthSuccess: (user: AuthUser) => void;
  onCloudAuthSuccess?: () => void;
  onOpenSettings: () => void;
}

export function AuthDialog({
  open,
  initialMode = 'cloud',
  inviteToken = '',
  onClose,
  onAuthSuccess,
  onCloudAuthSuccess,
  onOpenSettings,
}: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [scope, setScope] = useState<AuthScope>(initialMode === 'live' ? 'live' : 'cloud');
  const [cloudCaps, setCloudCaps] = useState<CloudIdentityCapabilities>({
    available: false,
    disableSignup: true,
    providers: [],
  });
  const [cloudMode, setCloudMode] = useState<'signin' | 'forgot' | 'invite' | 'recovery'>(
    initialMode === 'invite' ? 'invite' : initialMode === 'recovery' ? 'recovery' : 'signin',
  );
  const [cloudUser, setCloudUser] = useState(() => cloudSync.getStatus().user);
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
      setScope(initialMode === 'live' ? 'live' : 'cloud');
      setCloudMode(
        initialMode === 'invite' ? 'invite' : initialMode === 'recovery' ? 'recovery' : 'signin',
      );
      setCloudUser(cloudSync.getStatus().user);
      void cloudSync.getCapabilities().then((caps) => setCloudCaps(caps));
      const effective = getEffectiveBackendUrl(loadRuntimeConfig());
      setBackendUrl(effective);
      setNotice(null);
      setPassword('');
      setConfirmPassword('');
      if (effective && initialMode === 'live') {
        checkBootstrap(effective);
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialMode]);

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

  const handleTabChange = (next: AuthTab) => {
    setTab(next);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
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
        onAuthSuccess(res.user);
        dialogRef.current?.close();
      } else if (tab === 'register') {
        if (password !== confirmPassword) {
          setNotice({ kind: 'error', text: 'Passwords do not match.' });
          setSubmitting(false);
          return;
        }
        const res = await api.register({ email, displayName, password }, targetUrl);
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
          targetUrl
        );
        saveRuntimeConfig({
          mode: 'live',
          backendUrl: targetUrl,
          backendToken: res.token,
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
          <span className="card-eyebrow">
            {scope === 'cloud' ? 'PAWEL-DOS Cloud Sync (Netlify Identity)' : 'Live Backend Account'}
          </span>
          <h1 id="auth-dialog-title" className="card-title" style={{ marginTop: 2 }}>
            {scope === 'cloud'
              ? cloudUser
                ? 'Cloud Sync Connected'
                : cloudMode === 'invite'
                ? 'Accept Invitation'
                : cloudMode === 'recovery'
                ? 'Set New Password'
                : 'Sign In to Cloud Sync'
              : tab === 'login'
              ? 'Sign In to Biegatak'
              : tab === 'register'
              ? 'Request Account Access'
              : tab === 'reset'
              ? 'Reset Password'
              : 'Initial Admin Setup'}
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

      <div style={{ padding: '0.85rem 1.2rem 0', display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="toolbar-btn"
          style={{ flex: 1 }}
          aria-pressed={scope === 'cloud'}
          onClick={() => {
            setScope('cloud');
            setNotice(null);
          }}
        >
          Cloud Sync (Fieldwork + BiegaTak)
        </button>
        <button
          type="button"
          className="toolbar-btn"
          style={{ flex: 1 }}
          aria-pressed={scope === 'live'}
          onClick={() => {
            setScope('live');
            setNotice(null);
            if (backendUrl) void checkBootstrap(backendUrl);
          }}
        >
          Live Backend (Intervals.icu)
        </button>
      </div>

      {scope === 'cloud' ? (
        <div style={{ padding: '1.15rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          {cloudUser ? (
            <>
              <div className="mono" style={{ fontSize: '0.8rem' }}>
                Signed in as <strong>{cloudUser.email}</strong>
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Your BiegaTak settings, coach threads, encrypted DeepSeek API key, and Fieldwork cross-app notes sync automatically.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    await cloudSync.syncNow('push');
                    onCloudAuthSuccess?.();
                    setNotice({ kind: 'ok', text: 'Cloud sync complete.' });
                  }}
                >
                  Sync Now
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    await cloudSync.signOut(true);
                    setCloudUser(null);
                    onCloudAuthSuccess?.();
                    dialogRef.current?.close();
                  }}
                >
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}
              onSubmit={async (e) => {
                e.preventDefault();
                setNotice(null);
                setSubmitting(true);
                try {
                  if (cloudMode === 'invite' && inviteToken) {
                    const u = await cloudSync.acceptInvite(inviteToken, password);
                    setCloudUser(u);
                    onCloudAuthSuccess?.();
                    dialogRef.current?.close();
                  } else if (cloudMode === 'recovery') {
                    await cloudSync.completeRecoveryPassword(password);
                    onCloudAuthSuccess?.();
                    dialogRef.current?.close();
                  } else if (cloudMode === 'forgot') {
                    await cloudSync.requestPasswordRecovery(email.trim());
                    setNotice({ kind: 'ok', text: 'Recovery email sent if that address exists.' });
                  } else {
                    const u = await cloudSync.login(email.trim(), password);
                    setCloudUser(u);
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
              {cloudMode !== 'invite' && cloudMode !== 'recovery' && (
                <div>
                  <label htmlFor="cloud-auth-email" className="mono" style={{ fontSize: '0.72rem' }}>
                    Email
                  </label>
                  <input
                    id="cloud-auth-email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
              )}
              {cloudMode !== 'forgot' && (
                <div>
                  <label htmlFor="cloud-auth-pw" className="mono" style={{ fontSize: '0.72rem' }}>
                    {cloudMode === 'invite' || cloudMode === 'recovery' ? 'New Password' : 'Password'}
                  </label>
                  <input
                    id="cloud-auth-pw"
                    type="password"
                    autoComplete={cloudMode === 'signin' ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
              )}
              {notice && (
                <div className="mono" style={{ fontSize: '0.76rem', color: notice.kind === 'error' ? 'var(--accent-hot)' : 'var(--accent-hit)' }}>
                  {notice.text}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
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
          )}
        </div>
      ) : (
      <form
        onSubmit={handleSubmit}
        style={{ padding: '1.15rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}
      >
        {/* Tab Switcher */}
        <div className="toolbar-group" style={{ width: '100%' }}>
          <button
            type="button"
            className="toolbar-btn"
            style={{ flex: '1 1 95px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
            aria-pressed={tab === 'login'}
            onClick={() => handleTabChange('login')}
          >
            <LogIn size={13} aria-hidden="true" />
            Sign In
          </button>
          <button
            type="button"
            className="toolbar-btn"
            style={{ flex: '1 1 95px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
            aria-pressed={tab === 'register'}
            onClick={() => handleTabChange('register')}
          >
            <UserPlus size={13} aria-hidden="true" />
            Register
          </button>
          <button
            type="button"
            className="toolbar-btn"
            style={{ flex: '1 1 95px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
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
              style={{ flex: '1 1 110px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
              aria-pressed={tab === 'setup'}
              onClick={() => handleTabChange('setup')}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              Admin Setup
            </button>
          )}
        </div>

        {/* Backend URL field (shown if not preconfigured or when user wants to check) */}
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
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="runner@example.com"
            required
            autoComplete="email"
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
            paddingTop: '0.25rem',
          }}
        >
          <button
            type="button"
            className="btn btn-ghost"
            style={{ fontSize: '0.75rem' }}
            onClick={() => {
              dialogRef.current?.close();
              onOpenSettings();
            }}
          >
            Custom Backend / Token Settings
          </button>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? <RefreshCw size={14} className="spin" /> : null}
              {tab === 'login'
                ? 'Sign In'
                : tab === 'register'
                ? 'Request Access'
                : tab === 'reset'
                ? 'Update Password'
                : 'Create Admin & Sign In'}
            </button>
          </div>
        </div>
      </form>
      )}
    </dialog>
  );
}
