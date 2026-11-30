import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { AdminUserRecord, AuthUser } from '../../types/auth';

interface AdminPanelProps {
  currentUser: AuthUser | null;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function StatusBadge({ status }: { status: AdminUserRecord['status'] }) {
  const styles: Record<AdminUserRecord['status'], { bg: string; border: string; color: string; label: string }> = {
    pending: {
      bg: 'var(--accent-amber-soft)',
      border: 'rgba(245,176,65,0.35)',
      color: 'var(--accent-amber)',
      label: 'Pending',
    },
    approved: {
      bg: 'var(--accent-mint-soft)',
      border: 'rgba(45,212,160,0.35)',
      color: 'var(--accent-mint)',
      label: 'Approved',
    },
    suspended: {
      bg: 'var(--accent-crimson-soft)',
      border: 'rgba(244,63,94,0.35)',
      color: 'var(--accent-crimson)',
      label: 'Suspended',
    },
    rejected: {
      bg: 'rgba(148,163,184,0.12)',
      border: 'rgba(148,163,184,0.28)',
      color: 'var(--text-muted)',
      label: 'Rejected',
    },
  };
  const s = styles[status];
  return (
    <span
      className="mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.18rem 0.5rem',
        borderRadius: 999,
        fontSize: '0.68rem',
        background: s.bg,
        border: `1px solid ${s.border}`,
        color: s.color,
      }}
    >
      {s.label}
    </span>
  );
}

export function AdminPanel({ currentUser }: AdminPanelProps) {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetBanner, setResetBanner] = useState<{
    email: string;
    code: string;
    expiresAt: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminListUsers();
      setUsers(res.users);
    } catch (err: any) {
      setError(err?.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      loadUsers();
    } else {
      setLoading(false);
    }
  }, [currentUser?.role, loadUsers]);

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <div style={{ maxWidth: 640, margin: '3rem auto', padding: '0 1rem' }}>
        <section className="card" style={{ padding: '1.5rem', textAlign: 'center' }}>
          <ShieldAlert size={28} color="var(--accent-crimson)" style={{ marginBottom: 8 }} />
          <h1 className="serif" style={{ margin: '0 0 0.4rem', fontSize: '1.5rem', fontWeight: 400 }}>
            Administrator Access Required
          </h1>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            Sign in with your administrator account to manage user approvals and permissions.
          </p>
        </section>
      </div>
    );
  }

  const runAction = async (userId: string, fn: () => Promise<void>) => {
    setBusyId(userId);
    setError(null);
    try {
      await fn();
      await loadUsers();
    } catch (err: any) {
      setError(err?.message || 'Action failed.');
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  };

  const handleGenerateReset = async (u: AdminUserRecord) => {
    setBusyId(u.id);
    setError(null);
    setCopiedCode(false);
    try {
      const res = await api.adminGenerateResetCode(u.id);
      setResetBanner({
        email: u.email,
        code: res.code,
        expiresAt: res.expiresAt,
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to generate reset code.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCode = async () => {
    if (!resetBanner) return;
    try {
      await navigator.clipboard.writeText(resetBanner.code);
      setCopiedCode(true);
    } catch {
      // ignore clipboard errors
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const approvedCount = users.filter((u) => u.status === 'approved').length;
  const disabledCount = users.filter((u) => u.status === 'suspended' || u.status === 'rejected').length;
  const sharedAiCount = users.filter((u) => u.allowSharedAiKeys && u.role !== 'admin').length;

  return (
    <main style={{ maxWidth: 1200, margin: '0 auto', padding: '1.25rem max(0.85rem, var(--safe-right)) 3rem max(0.85rem, var(--safe-left))', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <span className="card-eyebrow">Administrator Control Plane</span>
          <h1 className="serif" style={{ margin: '0.15rem 0 0', fontSize: '1.85rem', fontWeight: 400 }}>
            User Approvals &amp; Access Management
          </h1>
        </div>
        <button type="button" className="btn" onClick={loadUsers} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          Refresh
        </button>
      </div>

      {/* KPI Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <span className="card-eyebrow">Pending Approval</span>
          <div className="mono" style={{ fontSize: '1.65rem', marginTop: 4, color: pendingUsers.length > 0 ? 'var(--accent-amber)' : 'var(--text-primary)' }}>
            {pendingUsers.length}
          </div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <span className="card-eyebrow">Approved Users</span>
          <div className="mono" style={{ fontSize: '1.65rem', marginTop: 4, color: 'var(--accent-mint)' }}>
            {approvedCount}
          </div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <span className="card-eyebrow">Suspended / Rejected</span>
          <div className="mono" style={{ fontSize: '1.65rem', marginTop: 4 }}>
            {disabledCount}
          </div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <span className="card-eyebrow">Shared AI Keys</span>
          <div className="mono" style={{ fontSize: '1.65rem', marginTop: 4, color: 'var(--accent-cobalt)' }}>
            {sharedAiCount}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.55rem',
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-crimson-soft)',
            border: '1px solid rgba(244,63,94,0.35)',
            fontSize: '0.84rem',
          }}
        >
          <AlertTriangle size={16} color="var(--accent-crimson)" style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {resetBanner && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-cobalt-soft)',
            border: '1px solid rgba(56,189,248,0.35)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              One-Time Password Reset Code for {resetBanner.email}
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Share this code privately with the user. It expires {formatDateTime(resetBanner.expiresAt)} and can only be used once.
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <code
              className="mono"
              style={{
                padding: '0.35rem 0.65rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
                fontSize: '0.92rem',
                letterSpacing: '0.06em',
              }}
            >
              {resetBanner.code}
            </code>
            <button type="button" className="btn btn-primary" onClick={handleCopyCode}>
              {copiedCode ? <Check size={13} /> : <Copy size={13} />}
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setResetBanner(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Pending Approvals Queue */}
      {pendingUsers.length > 0 && (
        <section className="card" style={{ padding: '1.1rem 1.2rem', borderColor: 'rgba(245,176,65,0.4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div>
              <span className="card-eyebrow" style={{ color: 'var(--accent-amber)' }}>
                Action Required
              </span>
              <h2 className="card-title" style={{ marginTop: 2 }}>
                Pending Approval Queue ({pendingUsers.length})
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {pendingUsers.map((u) => {
              const busy = busyId === u.id;
              return (
                <div
                  key={u.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.75rem',
                    padding: '0.75rem 0.9rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{u.displayName}</div>
                    <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {u.email} · requested {formatDateTime(u.createdAt)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => runAction(u.id, () => api.adminApproveUser(u.id).then(() => {}))}
                    >
                      <UserCheck size={14} />
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busy}
                      onClick={() => runAction(u.id, () => api.adminRejectUser(u.id).then(() => {}))}
                    >
                      <UserX size={14} />
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* All Users Table */}
      <section className="card" style={{ padding: '1.1rem 1.2rem' }}>
        <div style={{ marginBottom: '0.85rem' }}>
          <span className="card-eyebrow">Directory</span>
          <h2 className="card-title" style={{ marginTop: 2 }}>
            All Accounts ({users.length})
          </h2>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Status</th>
                <th>Registered</th>
                <th>Last Login</th>
                <th>Shared AI Keys</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isAdmin = u.role === 'admin' || u.id === currentUser.id;
                const busy = busyId === u.id;
                const confirmingDelete = confirmDeleteId === u.id;

                return (
                  <tr key={u.id}>
                    <th scope="row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{u.displayName}</span>
                        {u.role === 'admin' && (
                          <span
                            className="mono"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: '0.64rem',
                              padding: '0.1rem 0.4rem',
                              borderRadius: 999,
                              background: 'var(--accent-cobalt-soft)',
                              color: 'var(--accent-cobalt)',
                            }}
                          >
                            <Shield size={10} /> ADMIN
                          </span>
                        )}
                      </div>
                      <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                        {u.email}
                      </div>
                    </th>

                    <td data-label="Status">
                      <StatusBadge status={u.status} />
                    </td>

                    <td data-label="Registered" className="mono" style={{ fontSize: '0.75rem' }}>
                      {formatDateTime(u.createdAt)}
                    </td>

                    <td data-label="Last Login" className="mono" style={{ fontSize: '0.75rem' }}>
                      {formatDateTime(u.lastLoginAt)}
                    </td>

                    <td data-label="Shared AI Keys">
                      {u.role === 'admin' ? (
                        <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          Always (Admin)
                        </span>
                      ) : (
                        <button
                          type="button"
                          className={`btn ${u.allowSharedAiKeys ? 'btn-active' : 'btn-ghost'}`}
                          style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                          disabled={busy}
                          onClick={() =>
                            runAction(u.id, () =>
                              api.adminUpdateUser(u.id, { allowSharedAiKeys: !u.allowSharedAiKeys }).then(() => {})
                            )
                          }
                          title="Allow this user to use server GEMINI_API_KEY / DEEPSEEK_API_KEY"
                        >
                          <Sparkles size={12} />
                          {u.allowSharedAiKeys ? 'Shared Enabled' : 'BYO Key Only'}
                        </button>
                      )}
                    </td>

                    <td data-label="Actions">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                        {!isAdmin && u.status !== 'approved' && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                            disabled={busy}
                            onClick={() => runAction(u.id, () => api.adminApproveUser(u.id).then(() => {}))}
                          >
                            <CheckCircle2 size={12} />
                            {u.status === 'suspended' ? 'Reactivate' : 'Approve'}
                          </button>
                        )}

                        {!isAdmin && u.status === 'approved' && (
                          <button
                            type="button"
                            className="btn"
                            style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                            disabled={busy}
                            onClick={() => runAction(u.id, () => api.adminSuspendUser(u.id).then(() => {}))}
                          >
                            Suspend
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 28, padding: '0 0.6rem', fontSize: '0.72rem' }}
                          disabled={busy}
                          onClick={() => handleGenerateReset(u)}
                          title="Generate a one-time 24h password reset code"
                        >
                          <KeyRound size={12} />
                          Reset Code
                        </button>

                        {!isAdmin && (
                          confirmingDelete ? (
                            <>
                              <button
                                type="button"
                                className="btn"
                                style={{
                                  height: 28,
                                  padding: '0 0.6rem',
                                  fontSize: '0.72rem',
                                  background: 'var(--accent-crimson-soft)',
                                  borderColor: 'rgba(244,63,94,0.5)',
                                  color: 'var(--accent-crimson)',
                                }}
                                disabled={busy}
                                onClick={() => runAction(u.id, () => api.adminDeleteUser(u.id).then(() => {}))}
                              >
                                Confirm Wipe DB
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 28, padding: '0 0.5rem', fontSize: '0.72rem' }}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ height: 28, padding: '0 0.55rem', fontSize: '0.72rem', color: 'var(--accent-crimson)' }}
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(u.id)}
                              title="Delete user and wipe their isolated database"
                            >
                              <Trash2 size={12} />
                              Delete
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {users.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem' }}>
                    No registered users yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
