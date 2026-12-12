import { useEffect, useState } from 'react';
import { CalendarClock, Check, ExternalLink, Layers, Send, X } from 'lucide-react';
import {
  decideSnapshotPendingSztabPlan,
  getSnapshotOrchestratedPlan,
  getSnapshotPendingSztabPlan,
  setSnapshotOrchestratedPlan,
} from '../data/snapshotCoach';
import { cloudSync } from '../lib/cloudSync';
import { getEffectiveBackendUrl, loadRuntimeConfig } from '../lib/runtimeConfig';
import { buildIntervalsUpsertPayloads } from '../lib/sztabOrchestrator';
import type { OrchestratedPlan, PendingSztabPlan } from '../types/coach';

interface SztabOrchestratedBannerProps {
  orchestratedPlan?: OrchestratedPlan | null;
  pendingSztabPlan?: PendingSztabPlan | null;
  compact?: boolean;
}

const TIER_LABEL: Record<OrchestratedPlan['priorityTier'], string> = {
  primary_peak: 'Primary Peak',
  secondary_build: 'Secondary Build',
  maintenance: 'Maintenance',
  excluded: 'Excluded',
};

function readSameOriginIntervalsCredentials(): { apiKey?: string; athleteId?: string } {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem('sztab_state_v1');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const apiKey =
      typeof parsed?.localApiKeys?.intervalsApiKey === 'string'
        ? parsed.localApiKeys.intervalsApiKey.trim() || undefined
        : undefined;
    const athleteId =
      typeof parsed?.localApiKeys?.intervalsAthleteId === 'string'
        ? parsed.localApiKeys.intervalsAthleteId.trim() || undefined
        : undefined;
    return { apiKey, athleteId };
  } catch {
    return {};
  }
}

export function SztabOrchestratedBanner({
  orchestratedPlan,
  pendingSztabPlan,
  compact = false,
}: SztabOrchestratedBannerProps) {
  const [storedPlan, setStoredPlan] = useState<OrchestratedPlan | null>(() =>
    orchestratedPlan ?? getSnapshotOrchestratedPlan(),
  );
  const [storedPending, setStoredPending] = useState<PendingSztabPlan | null>(() =>
    pendingSztabPlan ?? getSnapshotPendingSztabPlan(),
  );
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [pushStatus, setPushStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pushing, setPushing] = useState(false);

  useEffect(() => {
    const sync = () => {
      setStoredPlan(orchestratedPlan !== undefined ? (orchestratedPlan ?? getSnapshotOrchestratedPlan()) : getSnapshotOrchestratedPlan());
      setStoredPending(pendingSztabPlan !== undefined ? (pendingSztabPlan ?? getSnapshotPendingSztabPlan()) : getSnapshotPendingSztabPlan());
    };
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('biegatak:coach-store-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('biegatak:coach-store-updated', sync);
    };
  }, [orchestratedPlan, pendingSztabPlan]);

  const pending = pendingSztabPlan ?? storedPending;
  const plan = orchestratedPlan ?? storedPlan;

  useEffect(() => {
    if (!pending) return;
    const init: Record<string, boolean> = {};
    for (const s of pending.sessions) init[s.id] = true;
    setSelectedIds(init);
  }, [pending?.id, pending?.proposalId]);

  if ((!plan || plan.orchestratedBy !== 'sztab') && (!pending || pending.orchestratedBy !== 'sztab')) {
    return null;
  }

  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const MODALITY_LABEL: Record<string, string> = {
    run_easy: 'Easy Run',
    run_threshold: 'Threshold',
    run_intervals: 'Intervals',
    run_long: 'Long Run',
    trail_run: 'Trail Run',
    recovery: 'Recovery',
  };

  const handlePendingDecision = (mode: 'accept_all' | 'accept_selected' | 'reject_all') => {
    const chosen = Object.entries(selectedIds)
      .filter(([, v]) => v)
      .map(([k]) => k);
    const res = decideSnapshotPendingSztabPlan({ mode, selectedIds: chosen });
    setStoredPending(null);
    setStoredPlan(res.orchestratedPlan);
    setPushStatus({
      kind: 'ok',
      text:
        mode === 'reject_all'
          ? 'Pending SZTAB proposal rejected.'
          : `Accepted ${res.acceptedSessions.length} session(s) into active plan.`,
    });
  };

  const handlePushAcceptedToIntervals = async () => {
    if (!plan || plan.sessions.length === 0) return;
    setPushing(true);
    setPushStatus(null);
    const cfg = loadRuntimeConfig();
    const workouts = buildIntervalsUpsertPayloads(plan.sessions);
    try {
      let uploadedViaNetlify = false;
      let shouldFallbackToNetlify = cfg.mode !== 'live';

      if (cfg.mode === 'live') {
        const baseUrl = getEffectiveBackendUrl(cfg);
        const endpoint = baseUrl ? `${baseUrl}/api/coach/actions/upsert` : '/api/coach/actions/upsert';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cfg.backendToken ? { Authorization: `Bearer ${cfg.backendToken}` } : {}),
          },
          body: JSON.stringify({ workouts }),
        });
        if (res.status === 404) {
          shouldFallbackToNetlify = true;
        } else if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.error || `HTTP ${res.status}`);
        }
      }

      if (shouldFallbackToNetlify) {
        const creds = readSameOriginIntervalsCredentials();
        let resolvedAthleteId = creds.athleteId;
        if (cfg.mode === 'live' && !resolvedAthleteId) {
          try {
            const baseUrl = getEffectiveBackendUrl(cfg);
            const cfgEndpoint = baseUrl ? `${baseUrl}/api/config` : '/api/config';
            const cfgRes = await fetch(cfgEndpoint, {
              headers: cfg.backendToken ? { Authorization: `Bearer ${cfg.backendToken}` } : undefined,
            });
            if (cfgRes.ok) {
              const cfgData = await cfgRes.json().catch(() => null);
              if (typeof cfgData?.athleteId === 'string' && cfgData.athleteId.trim()) {
                resolvedAthleteId = cfgData.athleteId.trim();
              }
            }
          } catch {
            // silent catch
          }
        }
        const postToNetlify = () =>
          fetch('/api/intervals/workouts/upsert', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workouts,
              ...(creds.apiKey ? { apiKey: creds.apiKey } : {}),
              ...(resolvedAthleteId ? { athleteId: resolvedAthleteId } : {}),
            }),
          });

        let netRes = await postToNetlify();
        if (netRes.status === 401) {
          await cloudSync.refreshSession();
          netRes = await postToNetlify();
        }
        if (!netRes.ok) {
          if (netRes.status === 401) {
            throw new Error(
              'Your PAWEL-DOS Cloud Sync session expired (401). Sign in again via Account / Cloud Sync, then retry pushing to Intervals.icu.',
            );
          }
          const errBody = await netRes.json().catch(() => null);
          throw new Error(errBody?.error || `Intervals.icu upload failed (HTTP ${netRes.status})`);
        }
        uploadedViaNetlify = true;
      }

      if (uploadedViaNetlify && cfg.mode === 'live') {
        const baseUrl = getEffectiveBackendUrl(cfg);
        const syncEndpoint = baseUrl ? `${baseUrl}/api/sync` : '/api/sync';
        void fetch(syncEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cfg.backendToken ? { Authorization: `Bearer ${cfg.backendToken}` } : {}),
          },
        }).catch(() => {});
      }

      const nextPlan: OrchestratedPlan = {
        ...plan,
        updatedAt: new Date().toISOString(),
        sessions: plan.sessions.map((s) => ({ ...s, committedToIntervals: true })),
      };
      setSnapshotOrchestratedPlan(nextPlan);
      setStoredPlan(nextPlan);
      setPushStatus({
        kind: 'ok',
        text: `Pushed ${plan.sessions.length} accepted workout(s) to Intervals.icu.`,
      });
    } catch (err: any) {
      setPushStatus({
        kind: 'error',
        text: err?.message || 'Failed to push accepted workouts to Intervals.icu.',
      });
    } finally {
      setPushing(false);
    }
  };

  const tierLabel = plan ? (TIER_LABEL[plan.priorityTier] || plan.priorityTier) : '';
  const pendingTierLabel = pending ? (TIER_LABEL[pending.priorityTier] || pending.priorityTier) : '';
  const checkedCount = pending ? pending.sessions.filter((s) => selectedIds[s.id]).length : 0;

  return (
    <>
      {pending && pending.orchestratedBy === 'sztab' && (
        <section
          className="card sztab-pending-inbox"
          aria-label="Pending SZTAB Plan Inbox"
          style={{
            borderColor: 'rgba(56, 189, 248, 0.45)',
            background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.08), rgba(15, 23, 42, 0.03))',
            marginBottom: compact ? '0.65rem' : '1rem',
          }}
        >
          <div
            className="card-body"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem',
              padding: compact ? '0.65rem 0.85rem' : '0.85rem 1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className="pill pill-cool">
                  <Layers size={12} aria-hidden="true" />
                  Pending SZTAB Plan
                </span>
                <span className="pill mono" style={{ fontSize: '0.7rem' }}>
                  {pendingTierLabel}
                </span>
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  {pending.weekStart} – {pending.weekEnd}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 26, padding: '0 0.6rem', fontSize: '0.72rem' }}
                  onClick={() => handlePendingDecision('accept_all')}
                >
                  <Check size={12} />
                  Accept All
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 0.6rem', fontSize: '0.72rem' }}
                  disabled={checkedCount === 0}
                  onClick={() => handlePendingDecision('accept_selected')}
                >
                  Accept Selected ({checkedCount})
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 26, padding: '0 0.6rem', fontSize: '0.72rem', color: 'var(--accent-crimson, #f87171)' }}
                  onClick={() => handlePendingDecision('reject_all')}
                >
                  <X size={12} />
                  Reject All
                </button>
              </div>
            </div>

            {pending.rationale && (
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary, var(--text-muted))' }}>
                {pending.rationale}
              </p>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '0.5rem',
              }}
            >
              {pending.sessions.map((s) => (
                <label
                  key={s.id}
                  style={{
                    border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.22))',
                    borderRadius: 8,
                    padding: '0.5rem 0.6rem',
                    background: selectedIds[s.id] ? 'rgba(56, 189, 248, 0.08)' : 'rgba(15, 23, 42, 0.04)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.5rem',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(selectedIds[s.id])}
                    onChange={(e) =>
                      setSelectedIds((prev) => ({ ...prev, [s.id]: e.target.checked }))
                    }
                    style={{ marginTop: 3 }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      {s.date}
                    </span>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{s.name}</span>
                    <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                      {MODALITY_LABEL[s.modality] ?? s.modality} · {s.distanceKm} km · {s.durationMin}m
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      {plan && plan.orchestratedBy === 'sztab' && (
    <section
      className="card sztab-orchestrated-banner"
      aria-label="Orchestrated by SZTAB planned workouts"
      style={{
        borderColor: 'rgba(245, 158, 11, 0.35)',
        background:
          'linear-gradient(135deg, rgba(245, 158, 11, 0.08), rgba(15, 23, 42, 0.02))',
        marginBottom: compact ? '0.65rem' : '1rem',
      }}
    >
      <div
        className="card-body"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          padding: compact ? '0.65rem 0.85rem' : '0.85rem 1rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="pill pill-sztab">
              <Layers size={12} aria-hidden="true" />
              SZTAB
            </span>
            <span className="pill mono" style={{ fontSize: '0.7rem' }}>
              {tierLabel}
            </span>
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              <CalendarClock size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-2px' }} />
              {plan.weekStart} – {plan.weekEnd}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {plan.sessions.length > 0 && (
              <button
                type="button"
                className="btn"
                style={{ height: 28, padding: '0 0.65rem', fontSize: '0.72rem' }}
                onClick={handlePushAcceptedToIntervals}
                disabled={pushing}
              >
                <Send size={12} aria-hidden="true" />
                <span>{pushing ? 'Pushing…' : 'Push Accepted Workouts to Intervals.icu'}</span>
              </button>
            )}
            <a
              href="/sztab/dist/index.html"
              className="btn btn-ghost"
              style={{
                height: 28,
                padding: '0 0.65rem',
                fontSize: '0.74rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                textDecoration: 'none',
              }}
            >
              <span>Open SZTAB</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        </div>

        {pushStatus && (
          <div
            className="mono"
            style={{
              fontSize: '0.72rem',
              color: pushStatus.kind === 'error' ? 'var(--accent-crimson, #f87171)' : 'var(--accent-mint)',
            }}
          >
            {pushStatus.text}
          </div>
        )}

        {plan.rationale && (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary, var(--text-muted))' }}>
            {plan.rationale}
          </p>
        )}

        {plan.sessions.length > 0 ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '0.55rem',
            }}
          >
            {plan.sessions.map((s) => {
              const isToday = s.date === todayIso;
              const workStep = s.steps?.find((st) => st.targetType === 'pace') ?? s.steps?.[0];
              const hrStep = s.steps?.find((st) => st.targetType === 'hr');
              return (
                <div
                  key={s.id}
                  style={{
                    border: isToday
                      ? '1px solid rgba(245, 158, 11, 0.55)'
                      : '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
                    borderRadius: 8,
                    padding: '0.55rem 0.65rem',
                    background: isToday ? 'rgba(245, 158, 11, 0.08)' : 'rgba(15, 23, 42, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.3rem',
                  }}
                >
                  <div
                    className="mono"
                    style={{
                      fontSize: '0.68rem',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {s.date}
                      {isToday && (
                        <span className="pill pill-warn" style={{ padding: '0.05rem 0.35rem', fontSize: '0.6rem' }}>
                          TODAY
                        </span>
                      )}
                    </span>
                    <span className="pill pill-sztab" style={{ padding: '0.05rem 0.35rem', fontSize: '0.6rem' }}>
                      SZTAB
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{s.name}</div>
                  <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-secondary, var(--text-muted))' }}>
                    {MODALITY_LABEL[s.modality] ?? s.modality} · {s.distanceKm} km · {s.durationMin}m · {s.intensity.toUpperCase()}
                    {workStep?.targetValue ? ` · ${workStep.targetValue}` : ''}
                    {hrStep?.targetValue && hrStep.targetValue !== workStep?.targetValue
                      ? ` (${hrStep.targetValue})`
                      : ''}
                  </div>
                  {s.steps && s.steps.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2 }}>
                      {s.steps.slice(0, 4).map((st, idx) => (
                        <div
                          key={idx}
                          className="mono"
                          style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}
                        >
                          {idx + 1}. {st.label}
                          {st.durationMin ? ` (${st.durationMin}m)` : ''}
                          {st.targetValue ? ` · ${st.targetValue}` : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            No running sessions scheduled for this microcycle.
          </div>
        )}
      </div>
    </section>
      )}
    </>
  );
}
