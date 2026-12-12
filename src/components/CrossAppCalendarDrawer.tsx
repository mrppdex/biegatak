import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ExternalLink, Layers, RefreshCw, X } from 'lucide-react';
import {
  decideSnapshotPendingSztabPlan,
  getSnapshotOrchestratedPlan,
  getSnapshotPendingSztabPlan,
  setSnapshotPendingSztabPlan,
} from '../data/snapshotCoach';
import { cloudSync } from '../lib/cloudSync';
import type { SharedCalendarPayload, SharedCalendarSession } from '../types/coach';

interface CrossAppCalendarDrawerProps {
  open: boolean;
  onClose: () => void;
}

const SHARED_CALENDAR_KEY = 'paweldos.sharedCalendar.v1';
const SZTAB_LEDGER_KEY = 'sztab_acceptance_ledger_v1';

export function addDaysIso(isoDate: string, days: number): string {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(isoDate || '').slice(0, 10);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  if (Number.isNaN(dt.getTime())) return String(isoDate || '').slice(0, 10);
  return dt.toISOString().slice(0, 10);
}

export function getLocalTodayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function normalizeIsoDate(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const dt = new Date(raw);
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10);
  }
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  return '';
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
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

export const SPORT_META: Record<
  SharedCalendarSession['sport'],
  { label: string; color: string; defaultLink: string }
> = {
  biegatak: {
    label: 'BiegaTak',
    color: 'var(--accent-cobalt, #38bdf8)',
    defaultLink: '/biegatak/dist/index.html#/coach',
  },
  fieldwork: {
    label: 'Fieldwork',
    color: 'var(--accent-mint, #2dd4a0)',
    defaultLink: '/strength/index.html',
  },
  cruxlab: {
    label: 'CruxLab',
    color: 'var(--accent-amber, #f59e0b)',
    defaultLink: '/cruxlab/dist/index.html#plan',
  },
};

export function normalizeDeepLink(
  rawLink: string | undefined,
  sport: SharedCalendarSession['sport'],
  planDate?: string,
): string {
  const fallback =
    sport === 'biegatak' && planDate
      ? `/biegatak/dist/index.html#/coach?plan=${encodeURIComponent(planDate)}`
      : SPORT_META[sport]?.defaultLink || '/biegatak/dist/index.html';
  if (!rawLink || typeof rawLink !== 'string') return fallback;
  const trimmed = rawLink.trim();
  if (!trimmed) return fallback;

  if (/^\/biegatak\/?(?:\?|$|#)/.test(trimmed)) {
    const qIdx = trimmed.indexOf('?');
    if (qIdx >= 0) {
      const qs = new URLSearchParams(trimmed.slice(qIdx + 1).split('#')[0]);
      const pDate = qs.get('planDate') || qs.get('plan') || planDate;
      if (pDate) return `/biegatak/dist/index.html#/coach?plan=${encodeURIComponent(pDate)}`;
      if (qs.get('coach')) return '/biegatak/dist/index.html#/coach';
    }
    if (trimmed.includes('#')) return `/biegatak/dist/index.html#${trimmed.split('#').slice(1).join('#')}`;
    return fallback;
  }
  if (/^\/strength\/?$/.test(trimmed)) return '/strength/index.html';
  if (/^\/cruxlab\/?$/.test(trimmed)) return '/cruxlab/dist/index.html#plan';
  if (/^\/cruxlab\/#/.test(trimmed)) return `/cruxlab/dist/index.html#${trimmed.split('#').slice(1).join('#')}`;
  if (/^\/sztab\/?$/.test(trimmed)) return '/sztab/dist/index.html';
  return trimmed;
}

export function extractRemoteCalendarSessions(remoteStates: {
  sztab?: any;
  fieldwork?: any;
  cruxlab?: any;
}): SharedCalendarSession[] {
  const out: SharedCalendarSession[] = [];

  // 1. SZTAB synced state: state.activePlan?.sessions / state.sessions (with sharedCalendar/calendar fallback)
  const szState = remoteStates.sztab?.state ?? remoteStates.sztab;
  if (isPlainObject(szState)) {
    const szLedger = isPlainObject(szState.acceptanceLedger) ? szState.acceptanceLedger : {};
    const szCal = Array.isArray(szState.activePlan?.sessions)
      ? szState.activePlan.sessions
      : Array.isArray(szState.sessions)
      ? szState.sessions
      : Array.isArray(szState.sharedCalendar?.sessions)
      ? szState.sharedCalendar.sessions
      : Array.isArray(szState.calendar?.sessions)
      ? szState.calendar.sessions
      : [];
    for (const s of szCal) {
      if (!isPlainObject(s)) continue;
      const dateIso = normalizeIsoDate(s.date);
      if (!dateIso || (s.sport !== 'biegatak' && s.sport !== 'fieldwork' && s.sport !== 'cruxlab')) continue;
      const sport = s.sport as SharedCalendarSession['sport'];
      const status = s.acceptanceStatus || s.status || szLedger[s.id]?.status || 'active';
      out.push({
        id: String(s.id || `${sport}-${dateIso}-${s.title || s.name || 'session'}`),
        proposalId: s.proposalId || szState.activeProposalId,
        sport,
        trackId: s.trackId,
        date: dateIso,
        slot: s.slot,
        startTime: s.startTime,
        durationMin: Number(s.durationMin || s.targetDurationMin || s.minutes || 45),
        title: String(s.title || s.name || SPORT_META[sport].label),
        focusLabel: s.focusLabel || s.subtitle || s.category || s.focus,
        intensity: s.intensity,
        specSummary: s.specSummary || s.rationale,
        orchestratedBy: s.orchestratedBy || 'sztab',
        acceptanceStatus: status,
        status,
        completed: Boolean(s.completed),
        deepLink: normalizeDeepLink(s.deepLink, sport, dateIso),
      });
    }
  }

  // 2. Fieldwork synced state:
  // adaptive.pendingSztabProposal.sessions, adaptive.orchestratedPlan.sessions,
  // adaptive.pendingSztabProposal.schedule (+ scheduleSessions), adaptive.orchestratedSchedule,
  // state.schedule, adaptive.sessions
  const fwState = remoteStates.fieldwork?.state ?? remoteStates.fieldwork;
  if (isPlainObject(fwState)) {
    const fwAdaptive = isPlainObject(fwState.adaptive) ? fwState.adaptive : {};
    const fwPending = isPlainObject(fwAdaptive.pendingSztabProposal) ? fwAdaptive.pendingSztabProposal : null;
    const fwDecisions = isPlainObject(fwPending?.decisions) ? fwPending.decisions : {};

    const pushFw = (fw: any, defaultStatus: SharedCalendarSession['acceptanceStatus'], completedOverride?: boolean) => {
      if (!isPlainObject(fw)) return;
      const dateIso = normalizeIsoDate(fw.date ?? fw.occurredAt);
      if (!dateIso) return;
      const id = String(fw.id || `fw-${dateIso}${fw.trackId ? `-${fw.trackId}` : ''}`);
      const status =
        fw.acceptanceStatus ||
        fw.status ||
        (fw.id ? fwDecisions[fw.id] : undefined) ||
        (fw.trackId ? fwDecisions[`${dateIso}|${fw.trackId}`] : undefined) ||
        fwDecisions[dateIso] ||
        defaultStatus;
      out.push({
        id,
        proposalId: fw.proposalId || fwPending?.proposalId,
        sport: 'fieldwork',
        trackId: fw.trackId,
        date: dateIso,
        slot: fw.slot,
        startTime: fw.startTime,
        durationMin: Number(fw.durationMin || fw.minutes || (fw.seconds ? Math.round(Number(fw.seconds) / 60) : 55)),
        title: String(
          fw.title ||
            fw.name ||
            (fw.planId ? `Fieldwork: ${fw.planId}` : fw.plan ? `Fieldwork: ${fw.plan}` : 'Strength Session'),
        ),
        focusLabel: fw.focusLabel || fw.focus || fw.dayFocus || fw.climbFocus || fw.planId || fw.plan || 'Strength',
        intensity: fw.intensity || fw.effortId || 'moderate',
        specSummary: fw.specSummary || fw.focus || fw.rationale || '',
        orchestratedBy: fw.orchestratedBy || (fwPending ? 'sztab' : undefined),
        acceptanceStatus: status,
        status,
        completed: completedOverride ?? Boolean(fw.completed),
        deepLink: '/strength/index.html',
      });
    };

    const pendingDefaultStatus: SharedCalendarSession['acceptanceStatus'] =
      fwPending?.acceptanceStatus || fwPending?.status || 'pending';
    if (Array.isArray(fwPending?.sessions)) {
      for (const fw of fwPending.sessions) pushFw(fw, pendingDefaultStatus);
    }
    if (Array.isArray(fwPending?.scheduleSessions)) {
      for (const fw of fwPending.scheduleSessions) pushFw(fw, pendingDefaultStatus);
    }
    if (isPlainObject(fwPending?.schedule)) {
      for (const fw of Object.values(fwPending.schedule)) pushFw(fw, pendingDefaultStatus);
    } else if (Array.isArray(fwPending?.schedule)) {
      for (const fw of fwPending.schedule) pushFw(fw, pendingDefaultStatus);
    }

    if (Array.isArray(fwAdaptive.orchestratedPlan?.sessions)) {
      for (const fw of fwAdaptive.orchestratedPlan.sessions) pushFw(fw, 'accepted');
    }
    if (isPlainObject(fwAdaptive.orchestratedSchedule)) {
      for (const fw of Object.values(fwAdaptive.orchestratedSchedule)) pushFw(fw, 'accepted');
    } else if (Array.isArray(fwAdaptive.orchestratedSchedule)) {
      for (const fw of fwAdaptive.orchestratedSchedule) pushFw(fw, 'accepted');
    }

    const rawSchedule = fwState.schedule;
    if (Array.isArray(rawSchedule)) {
      for (const fw of rawSchedule) pushFw(fw, 'active');
    } else if (isPlainObject(rawSchedule)) {
      for (const fw of Object.values(rawSchedule)) pushFw(fw, 'active');
    }
    if (Array.isArray(fwState.plannedSessions)) {
      for (const fw of fwState.plannedSessions) pushFw(fw, 'active');
    }
    if (Array.isArray(fwAdaptive.sessions)) {
      for (const fw of fwAdaptive.sessions) pushFw(fw, 'active', true);
    }
  }

  // 3. CruxLab synced state:
  // state.pendingSztabProposal.sessions, state.activePlan.weeks[].sessions
  const cxState = remoteStates.cruxlab?.state ?? remoteStates.cruxlab;
  if (isPlainObject(cxState)) {
    const pushCx = (
      cx: any,
      weekStartDate: string | undefined,
      defaultStatus: SharedCalendarSession['acceptanceStatus'],
      defaultOrchestratedBy?: string,
    ) => {
      if (!isPlainObject(cx)) return;
      const computedWeekDate =
        weekStartDate && typeof cx.dayOfWeek === 'number'
          ? addDaysIso(weekStartDate, cx.dayOfWeek)
          : '';
      const dateIso = normalizeIsoDate(
        cx.sessionDate || cx.orchestratedMeta?.sessionDate || cx.date || computedWeekDate,
      );
      if (!dateIso) return;
      const durationMin = Number(cx.durationMin || cx.targetDurationMin || 75);
      const status = cx.acceptanceStatus || cx.status || defaultStatus;
      out.push({
        id: String(cx.id || `cx-${dateIso}-${cx.title || cx.name || 'session'}`),
        proposalId: cx.proposalId || cx.orchestratedMeta?.proposalId || cxState.pendingSztabProposal?.proposalId,
        sport: 'cruxlab',
        trackId: cx.trackId || 'wall_climbing',
        date: dateIso,
        durationMin,
        title: String(cx.title || cx.name || 'Climbing Session'),
        focusLabel: cx.focusLabel || cx.focus || cx.style || cx.discipline || 'Climbing',
        intensity: cx.intensity || (cx.targetRpe ? `RPE ${cx.targetRpe}` : 'moderate'),
        specSummary:
          cx.specSummary ||
          (cx.targetRpe
            ? `${durationMin}m · RPE ${cx.targetRpe}${cx.estimatedFingerLoad ? ` · Finger ${cx.estimatedFingerLoad}` : ''}`
            : ''),
        orchestratedBy: cx.orchestratedBy || cx.orchestratedMeta?.orchestratedBy || defaultOrchestratedBy,
        acceptanceStatus: status,
        status,
        completed: Boolean(cx.completed),
        deepLink: '/cruxlab/dist/index.html#plan',
      });
    };

    if (Array.isArray(cxState.pendingSztabProposal?.sessions)) {
      for (const cx of cxState.pendingSztabProposal.sessions) {
        pushCx(cx, cxState.pendingSztabProposal.weekStartDate || cxState.pendingSztabProposal.weekStartIso, 'pending', 'sztab');
      }
    }
    if (Array.isArray(cxState.activePlan?.weeks)) {
      for (const week of cxState.activePlan.weeks) {
        if (!isPlainObject(week) || !Array.isArray(week.sessions)) continue;
        for (const cx of week.sessions) {
          const isSztab = cx?.orchestratedMeta?.orchestratedBy === 'sztab';
          pushCx(cx, week.startDate, isSztab ? 'accepted' : 'active');
        }
      }
    }
    const cxFallback = cxState.plannedSessions || cxState.sessions;
    if (Array.isArray(cxFallback)) {
      for (const cx of cxFallback) pushCx(cx, undefined, 'active');
    }
  }

  return out;
}

export function CrossAppCalendarDrawer({ open, onClose }: CrossAppCalendarDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [daysWindow, setDaysWindow] = useState<7 | 14>(7);
  const [sessions, setSessions] = useState<SharedCalendarSession[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const collectSessions = useCallback(async () => {
    const byKey = new Map<string, SharedCalendarSession>();
    const upsert = (item: SharedCalendarSession) => {
      const dateIso = normalizeIsoDate(item?.date);
      if (!item || !dateIso) return;
      const normalizedStatus = item.acceptanceStatus || item.status || 'active';
      const normalized: SharedCalendarSession = {
        ...item,
        date: dateIso,
        acceptanceStatus: normalizedStatus,
        status: normalizedStatus,
        deepLink: normalizeDeepLink(item.deepLink, item.sport, dateIso),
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
        deepLink: `/biegatak/dist/index.html#/coach?plan=${encodeURIComponent(s.date)}`,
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
        deepLink: `/biegatak/dist/index.html#/coach?plan=${encodeURIComponent(s.date)}`,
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

        const remoteSessions = extractRemoteCalendarSessions({
          sztab: sztabRes,
          fieldwork: fieldworkRes,
          cruxlab: cruxlabRes,
        });
        for (const rs of remoteSessions) {
          upsert(rs);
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

  const todayIso = useMemo(() => getLocalTodayIso(), [open]);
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
      const nextStatus = accept ? ('accepted' as const) : ('rejected' as const);
      const nextDecisions = { ...(pending.decisions || {}), [session.id]: nextStatus };
      const stillPending = pending.sessions.filter((s) => (nextDecisions[s.id] ?? 'pending') === 'pending');

      if (stillPending.length === 0) {
        const acceptedIds = pending.sessions
          .filter((s) => nextDecisions[s.id] === 'accepted')
          .map((s) => s.id);
        if (acceptedIds.length === 0) {
          decideSnapshotPendingSztabPlan({ mode: 'reject_all' });
        } else {
          decideSnapshotPendingSztabPlan({ mode: 'accept_selected', selectedIds: acceptedIds });
        }
      } else {
        setSnapshotPendingSztabPlan({ ...pending, decisions: nextDecisions });
        const nowIso = new Date().toISOString();
        try {
          const rawLedger = window.localStorage.getItem(SZTAB_LEDGER_KEY);
          const ledger = rawLedger ? JSON.parse(rawLedger) : {};
          ledger[session.id] = {
            sessionId: session.id,
            proposalId: pending.proposalId,
            sport: 'biegatak',
            date: session.date,
            status: nextStatus,
            decidedAt: nowIso,
          };
          window.localStorage.setItem(SZTAB_LEDGER_KEY, JSON.stringify(ledger));
        } catch {
          // ignore storage errors
        }
        try {
          const existing = readSharedCalendar();
          const hasItem = existing.some((c) => c.id === session.id);
          const updatedSession: SharedCalendarSession = {
            ...session,
            acceptanceStatus: nextStatus,
            status: nextStatus,
          };
          const nextCal = hasItem
            ? existing.map((c) => (c.id === session.id ? { ...c, ...updatedSession } : c))
            : [...existing, updatedSession];
          window.localStorage.setItem(
            SHARED_CALENDAR_KEY,
            JSON.stringify({ updatedAt: nowIso, weekStartIso: pending.weekStart, sessions: nextCal }),
          );
        } catch {
          // ignore storage errors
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
