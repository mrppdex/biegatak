import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ExternalLink, Layers, RefreshCw, X } from 'lucide-react';
import {
  decideSnapshotPendingSztabPlan,
  getSnapshotOrchestratedPlan,
  getSnapshotPendingSztabPlan,
} from '../data/snapshotCoach';
import { cloudSync } from '../lib/cloudSync';
import type { SharedCalendarPayload, SharedCalendarSession } from '../types/coach';

interface CrossAppCalendarDrawerProps {
  open: boolean;
  onClose: () => void;
}

const SHARED_CALENDAR_KEY = 'paweldos.sharedCalendar.v1';

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate.slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function readSharedCalendar(): SharedCalendarSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHARED_CALENDAR_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SharedCalendarPayload | null;
    return Array.isArray(parsed?.sessions) ? parsed.sessions : [];
  } catch {
    return [];
  }
}

const SPORT_META: Record<
  SharedCalendarSession['sport'],
  { label: string; color: string; defaultLink: string }
> = {
  biegatak: { label: 'BiegaTak', color: 'var(--accent-cobalt, #38bdf8)', defaultLink: '/biegatak/?coach=1' },
  fieldwork: { label: 'Fieldwork', color: 'var(--accent-mint, #2dd4a0)', defaultLink: '/strength/' },
  cruxlab: { label: 'CruxLab', color: 'var(--accent-amber, #f59e0b)', defaultLink: '/cruxlab/' },
};

export function CrossAppCalendarDrawer({ open, onClose }: CrossAppCalendarDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [daysWindow, setDaysWindow] = useState<7 | 14>(7);
  const [sessions, setSessions] = useState<SharedCalendarSession[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const collectSessions = useCallback(async () => {
    const byKey = new Map<string, SharedCalendarSession>();
    const upsert = (item: SharedCalendarSession) => {
      if (!item || !item.date) return;
      const normalizedStatus = item.acceptanceStatus || item.status || 'active';
      const normalized: SharedCalendarSession = {
        ...item,
        acceptanceStatus: normalizedStatus,
        status: normalizedStatus,
      };
      const key = normalized.id || `${normalized.sport}-${normalized.date}-${normalized.title}`;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, normalized);
      } else {
        byKey.set(key, { ...prev, ...normalized });
      }
    };

    // 1. Local paweldos.sharedCalendar.v1
    for (const s of readSharedCalendar()) upsert(s);

    // 2. Local BiegaTak active & pending plans
    const activePlan = getSnapshotOrchestratedPlan();
    for (const s of activePlan?.sessions || []) {
      upsert({
        id: s.id,
        proposalId: activePlan?.directiveId || activePlan?.id,
        sport: 'biegatak',
        date: s.date,
        slot: s.slot,
        durationMin: s.durationMin,
        title: s.name,
        focusLabel: s.modality,
        intensity: s.intensity,
        specSummary: `${s.distanceKm} km · ${s.durationMin}m`,
        orchestratedBy: 'sztab',
        acceptanceStatus: 'accepted',
        completed: Boolean(s.committedToIntervals),
        deepLink: `/biegatak/?coach=1&planDate=${encodeURIComponent(s.date)}`,
      });
    }

    const pendingPlan = getSnapshotPendingSztabPlan();
    for (const s of pendingPlan?.sessions || []) {
      upsert({
        id: s.id,
        proposalId: pendingPlan?.proposalId,
        sport: 'biegatak',
        date: s.date,
        slot: s.slot,
        durationMin: s.durationMin,
        title: s.name,
        focusLabel: s.modality,
        intensity: s.intensity,
        specSummary: `${s.distanceKm} km · ${s.durationMin}m`,
        orchestratedBy: 'sztab',
        acceptanceStatus: pendingPlan?.decisions?.[s.id] || 'pending',
        deepLink: `/biegatak/?coach=1&planDate=${encodeURIComponent(s.date)}`,
      });
    }

    setSessions(Array.from(byKey.values()));

    // 3. When signed in, fetch /api/sync/state/{sztab,fieldwork,cruxlab}
    if (cloudSync.getStatus().user) {
      setLoadingRemote(true);
      try {
        const [sztabRes, fieldworkRes, cruxlabRes] = await Promise.all([
          fetch('/api/sync/state/sztab', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/sync/state/fieldwork', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/sync/state/cruxlab', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);

        const sztabCal = sztabRes?.state?.sharedCalendar?.sessions || sztabRes?.state?.calendar?.sessions;
        if (Array.isArray(sztabCal)) {
          for (const s of sztabCal) {
            if (s && s.date && s.sport) upsert(s);
          }
        }

        const fwPlanned = fieldworkRes?.state?.plannedSessions || fieldworkRes?.state?.schedule || [];
        if (Array.isArray(fwPlanned)) {
          for (const fw of fwPlanned) {
            if (!fw?.date) continue;
            upsert({
              id: fw.id || `fw-${fw.date}`,
              sport: 'fieldwork',
              date: String(fw.date).slice(0, 10),
              durationMin: Number(fw.durationMin || 55),
              title: fw.title || fw.name || 'Strength Session',
              focusLabel: fw.focusLabel || fw.focus || fw.dayFocus || 'Strength',
              intensity: fw.intensity || 'moderate',
              specSummary: fw.specSummary || fw.focus || '',
              orchestratedBy: fw.orchestratedBy,
              acceptanceStatus: fw.acceptanceStatus || 'active',
              completed: Boolean(fw.completed),
              deepLink: '/strength/',
            });
          }
        }

        const cxPlanned = cruxlabRes?.state?.plannedSessions || cruxlabRes?.state?.sessions || [];
        if (Array.isArray(cxPlanned)) {
          for (const cx of cxPlanned) {
            if (!cx?.date) continue;
            upsert({
              id: cx.id || `cx-${cx.date}`,
              sport: 'cruxlab',
              date: String(cx.date).slice(0, 10),
              durationMin: Number(cx.durationMin || 75),
              title: cx.title || cx.name || 'Climbing Session',
              focusLabel: cx.focusLabel || cx.style || 'Climbing',
              intensity: cx.intensity || 'moderate',
              specSummary: cx.specSummary || '',
              orchestratedBy: cx.orchestratedBy,
              acceptanceStatus: cx.acceptanceStatus || 'active',
              completed: Boolean(cx.completed),
              deepLink: '/cruxlab/',
            });
          }
        }

        setSessions(Array.from(byKey.values()));
      } finally {
        setLoadingRemote(false);
      }
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      void collectSessions();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, collectSessions]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const todayIso = getLocalTodayIso();
  const windowDates = useMemo(
    () => Array.from({ length: daysWindow }, (_, i) => addDaysIso(todayIso, i)),
    [todayIso, daysWindow],
  );
  const windowSet = useMemo(() => new Set(windowDates), [windowDates]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, SharedCalendarSession[]>();
    for (const d of windowDates) map.set(d, []);
    for (const s of sessions) {
      if (!windowSet.has(s.date)) continue;
      map.get(s.date)?.push(s);
    }
    return map;
  }, [sessions, windowDates, windowSet]);

  const handleInlineDecision = (session: SharedCalendarSession, accept: boolean) => {
    const pending = getSnapshotPendingSztabPlan();
    if (pending && pending.sessions.some((s) => s.id === session.id)) {
      if (accept) {
        decideSnapshotPendingSztabPlan({ mode: 'accept_selected', selectedIds: [session.id] });
      } else {
        const remainingIds = pending.sessions.filter((s) => s.id !== session.id).map((s) => s.id);
        if (remainingIds.length === 0) {
          decideSnapshotPendingSztabPlan({ mode: 'reject_all' });
        } else {
          // Mark this session rejected in sharedCalendar while keeping other pending items
          const nextCal = readSharedCalendar().map((c) =>
            c.id === session.id
              ? { ...c, acceptanceStatus: 'rejected' as const, status: 'rejected' as const }
              : c,
          );
          window.localStorage.setItem(
            SHARED_CALENDAR_KEY,
            JSON.stringify({ updatedAt: new Date().toISOString(), weekStartIso: pending.weekStart, sessions: nextCal }),
          );
        }
      }
    }
    void collectSessions();
  };

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-label="Cross-App Training Calendar"
      style={{ maxWidth: 760, width: '94vw' }}
    >
      <div className="dialog-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Calendar size={18} />
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Cross-App Training Calendar</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            type="button"
            className={`btn ${daysWindow === 7 ? 'btn-active' : 'btn-ghost'}`}
            style={{ height: 26, padding: '0 0.55rem', fontSize: '0.72rem' }}
            onClick={() => setDaysWindow(7)}
          >
            7 Days
          </button>
          <button
            type="button"
            className={`btn ${daysWindow === 14 ? 'btn-active' : 'btn-ghost'}`}
            style={{ height: 26, padding: '0 0.55rem', fontSize: '0.72rem' }}
            onClick={() => setDaysWindow(14)}
          >
            14 Days
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ height: 26, padding: '0 0.45rem' }}
            onClick={() => void collectSessions()}
            aria-label="Refresh calendar"
          >
            <RefreshCw size={13} className={loadingRemote ? 'spin' : ''} />
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close calendar">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '72vh', overflowY: 'auto' }}>
        {windowDates.map((date) => {
          const daySessions = groupedByDate.get(date) || [];
          const isToday = date === todayIso;
          return (
            <div
              key={date}
              style={{
                border: isToday ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid var(--border-subtle, rgba(148,163,184,0.2))',
                borderRadius: 10,
                padding: '0.55rem 0.7rem',
                background: isToday ? 'rgba(245, 158, 11, 0.06)' : 'rgba(15, 23, 42, 0.03)',
              }}
            >
              <div className="mono" style={{ fontSize: '0.74rem', fontWeight: 600, marginBottom: daySessions.length ? 6 : 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>{date}</span>
                {isToday && <span className="pill pill-warn" style={{ fontSize: '0.6rem' }}>TODAY</span>}
                {daySessions.length === 0 && (
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· Rest / No scheduled sessions</span>
                )}
              </div>

              {daySessions.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  {daySessions.map((s) => {
                    const meta = SPORT_META[s.sport] || SPORT_META.biegatak;
                    return (
                      <div
                        key={s.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '0.5rem',
                          padding: '0.45rem 0.6rem',
                          borderRadius: 8,
                          background: 'var(--surface-1, rgba(15,23,42,0.25))',
                          borderLeft: `3px solid ${meta.color}`,
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <span className="pill mono" style={{ fontSize: '0.62rem' }}>{meta.label}</span>
                            {s.orchestratedBy === 'sztab' && (
                              <span className="pill pill-sztab" style={{ fontSize: '0.6rem' }}>
                                <Layers size={10} /> SZTAB
                              </span>
                            )}
                            <span
                              className={`pill mono ${
                                s.acceptanceStatus === 'accepted' || s.acceptanceStatus === 'active'
                                  ? 'pill-hit'
                                  : s.acceptanceStatus === 'pending'
                                  ? 'pill-warn'
                                  : 'pill-hot'
                              }`}
                              style={{ fontSize: '0.6rem' }}
                            >
                              {s.completed ? 'completed' : s.acceptanceStatus}
                            </span>
                            <strong style={{ fontSize: '0.82rem' }}>{s.title}</strong>
                          </div>
                          <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                            {s.focusLabel ? `${s.focusLabel} · ` : ''}
                            {s.durationMin}m
                            {s.intensity ? ` · ${s.intensity.toUpperCase()}` : ''}
                            {s.specSummary ? ` · ${s.specSummary}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          {s.sport === 'biegatak' && s.acceptanceStatus === 'pending' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ height: 24, padding: '0 0.5rem', fontSize: '0.68rem' }}
                                onClick={() => handleInlineDecision(s, true)}
                              >
                                <Check size={11} /> Accept
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 24, padding: '0 0.5rem', fontSize: '0.68rem' }}
                                onClick={() => handleInlineDecision(s, false)}
                              >
                                Skip
                              </button>
                            </>
                          )}
                          <a
                            href={s.deepLink || meta.defaultLink}
                            className="btn btn-ghost mono"
                            style={{ height: 24, padding: '0 0.5rem', fontSize: '0.68rem', textDecoration: 'none' }}
                          >
                            Open <ExternalLink size={11} />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
