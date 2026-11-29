import { useState } from 'react';
import { AlertTriangle, CalendarCheck2, Check, Loader2, X } from 'lucide-react';
import type { CoachActionRecord } from '../../types/coach';

interface CoachActionCardProps {
  action: CoachActionRecord;
  onApprove: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

export function CoachActionCard({ action, onApprove, onReject }: CoachActionCardProps) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleApprove = async () => {
    setBusy('approve');
    setErr(null);
    try {
      await onApprove(action.id);
    } catch (e: any) {
      setErr(e?.message || 'Failed to push to Intervals.icu');
    } finally {
      setBusy(null);
    }
  };

  const handleReject = async () => {
    setBusy('reject');
    setErr(null);
    try {
      await onReject(action.id);
    } catch (e: any) {
      setErr(e?.message || 'Failed to dismiss');
    } finally {
      setBusy(null);
    }
  };

  const isSnapshotPreview = action.result?.mode === 'snapshot';

  const statusPill =
    action.status === 'approved' ? (
      <span className="pill pill-hit">
        {isSnapshotPreview ? 'PREVIEW APPROVED (LOCAL)' : 'PUSHED TO INTERVALS.ICU'}
      </span>
    ) : action.status === 'rejected' ? (
      <span className="pill pill-neutral">DISMISSED</span>
    ) : (
      <span className="pill pill-warn">PENDING APPROVAL</span>
    );

  const workouts: Array<{
    start_date_local: string;
    name: string;
    description: string;
    external_id?: string;
  }> = Array.isArray(action.payload?.workouts) ? action.payload.workouts : [];

  return (
    <div className={`coach-action-card coach-action-${action.status}`}>
      <div className="coach-action-head" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <CalendarCheck2 size={15} color="var(--accent-amber)" />
          <strong style={{ fontSize: '0.88rem' }}>{action.title}</strong>
        </div>
        {statusPill}
      </div>

      {action.rationale && (
        <p className="coach-action-rationale">{action.rationale}</p>
      )}

      {action.kind === 'upsert_workouts' && workouts.length > 0 && (
        <div className="coach-action-workouts">
          {workouts.map((w, idx) => (
            <div key={idx} className="coach-action-workout-item">
              <div className="coach-action-workout-meta" style={{ flexWrap: 'wrap' }}>
                <span className="mono" style={{ color: 'var(--accent-cobalt)' }}>
                  {w.start_date_local.replace('T', ' ').slice(0, 16)}
                </span>
                <strong>{w.name}</strong>
              </div>
              <pre className="coach-action-syntax">{w.description}</pre>
            </div>
          ))}
        </div>
      )}

      {action.kind === 'move_workout' && (
        <div className="coach-action-workouts">
          <div className="coach-action-workout-item">
            <div className="coach-action-workout-meta">
              <span className="mono">Event #{action.payload?.eventId}</span>
              {action.payload?.patch?.start_date_local && (
                <span className="mono" style={{ color: 'var(--accent-cobalt)' }}>
                  → {String(action.payload.patch.start_date_local).replace('T', ' ').slice(0, 16)}
                </span>
              )}
              {action.payload?.patch?.name && <strong>{action.payload.patch.name}</strong>}
            </div>
            {action.payload?.patch?.description && (
              <pre className="coach-action-syntax">{action.payload.patch.description}</pre>
            )}
          </div>
        </div>
      )}

      {action.kind === 'delete_workout' && (
        <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--accent-crimson)' }}>
          Delete planned Intervals.icu event #{action.payload?.eventId}
        </div>
      )}

      {action.warnings.length > 0 && (
        <div className="coach-action-warnings">
          {action.warnings.map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {err && (
        <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-crimson)' }}>
          {err}
        </div>
      )}

      {action.status === 'pending' && (
        <div className="coach-action-buttons">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== null}
            onClick={handleApprove}
          >
            {busy === 'approve' ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
            Approve &amp; Push to Intervals.icu
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={handleReject}
          >
            {busy === 'reject' ? <Loader2 size={14} className="spin" /> : <X size={14} />}
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
