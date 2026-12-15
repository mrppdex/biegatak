import { useEffect, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronUp, Layers, Send } from 'lucide-react';
import {
  getSnapshotOrchestratedPlan,
  setSnapshotOrchestratedPlan,
} from '../data/snapshotCoach';
import { cloudSync } from '../lib/cloudSync';
import { getEffectiveBackendUrl, loadRuntimeConfig } from '../lib/runtimeConfig';
import { buildIntervalsUpsertPayloads } from '../lib/runningPlanUtils';
import type { OrchestratedPlan, OrchestratedRunningSession } from '../types/coach';

interface CoachPlanBannerProps {
  orchestratedPlan?: OrchestratedPlan | null;
  compact?: boolean;
  defaultCollapsed?: boolean;
}

const TIER_LABEL: Record<OrchestratedPlan['priorityTier'], string> = {
  primary_peak: 'Primary Peak',
  secondary_build: 'Secondary Build',
  maintenance: 'Maintenance',
  excluded: 'Excluded',
};

const MODALITY_LABEL: Record<string, string> = {
  run_easy: 'Easy Run',
  run_threshold: 'Threshold',
  run_intervals: 'Intervals',
  run_long: 'Long Run',
  trail_run: 'Trail Run',
  recovery: 'Recovery',
};

export function getPlanOriginBadgeLabel(
  origin?: OrchestratedPlan['origin'] | OrchestratedRunningSession['origin'],
  orchestratedBy?: OrchestratedPlan['orchestratedBy'],
): string {
  if (origin === 'athlete' || orchestratedBy === 'athlete') return 'Local Plan';
  if (origin === 'prior_plan') return 'Prior Plan';
  if (origin === 'coach' || orchestratedBy === 'running' || orchestratedBy === 'coach') return 'MCP Coach Plan';
  if (origin === 'sync') return 'Synced Plan';
  return 'MCP Coach Plan';
}

export function CoachPlanBanner({
  orchestratedPlan,
  compact = false,
  defaultCollapsed = true,
}: CoachPlanBannerProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [storedPlan, setStoredPlan] = useState<OrchestratedPlan | null>(() =>
    orchestratedPlan ?? getSnapshotOrchestratedPlan(),
  );
  const [pushStatus, setPushStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pushing, setPushing] = useState(false);

  useEffect(() => {
    const sync = () => {
      setStoredPlan(
        orchestratedPlan !== undefined
          ? (orchestratedPlan ?? getSnapshotOrchestratedPlan())
          : getSnapshotOrchestratedPlan(),
      );
    };
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('biegatak:coach-store-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('biegatak:coach-store-updated', sync);
    };
  }, [orchestratedPlan]);

  const plan = orchestratedPlan ?? storedPlan;

  if (!plan || !Array.isArray(plan.sessions) || plan.sessions.length === 0) {
    return null;
  }

  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const handlePushPlanToIntervals = async () => {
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
        let resolvedAthleteId: string | undefined;
        if (cfg.mode === 'live') {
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
        text: `Pushed ${plan.sessions.length} workout(s) to Intervals.icu.`,
      });
    } catch (err: any) {
      setPushStatus({
        kind: 'error',
        text: err?.message || 'Failed to push workouts to Intervals.icu.',
      });
    } finally {
      setPushing(false);
    }
  };

  const tierLabel = TIER_LABEL[plan.priorityTier] || plan.priorityTier;
  const planBadgeLabel = getPlanOriginBadgeLabel(plan.origin, plan.orchestratedBy);

  return (
    <section
      className="card coach-plan-banner"
      aria-label="Planned running microcycle"
      style={{
        borderColor: 'rgba(245, 158, 11, 0.35)',
        background:
          'linear-gradient(135deg, rgba(245, 158, 11, 0.08), rgba(15, 23, 42, 0.02))',
        marginBottom: compact ? '0.65rem' : 0,
      }}
    >
      <div
        className="card-body"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          padding: collapsed ? '0.55rem 0.9rem' : compact ? '0.65rem 0.85rem' : '0.85rem 1rem',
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
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-controls="coach-plan-banner-body"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
              flex: '1 1 auto',
              minBlockSize: 'var(--target-size)',
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: 'inherit',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span className="pill pill-coach">
              <Layers size={12} aria-hidden="true" />
              {planBadgeLabel}
            </span>
            <span className="pill mono" style={{ fontSize: '0.7rem' }}>
              {tierLabel}
            </span>
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              <CalendarClock size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-2px' }} />
              {plan.weekStart} – {plan.weekEnd}
            </span>
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary, var(--text-muted))' }}>
              · {plan.sessions.length} {plan.sessions.length === 1 ? 'session' : 'sessions'}
            </span>
            <span
              className="mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
              }}
            >
              {collapsed ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
              <span>{collapsed ? 'Show plan' : 'Hide plan'}</span>
            </span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              style={{ height: 28, padding: '0 0.65rem', fontSize: '0.72rem' }}
              onClick={handlePushPlanToIntervals}
              disabled={pushing}
            >
              <Send size={12} aria-hidden="true" />
              <span>{pushing ? 'Pushing…' : 'Push Plan to Intervals.icu'}</span>
            </button>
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

        {!collapsed && (
          <div id="coach-plan-banner-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {plan.rationale && (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary, var(--text-muted))' }}>
                {plan.rationale}
              </p>
            )}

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
                const sessionBadge = getPlanOriginBadgeLabel(s.origin ?? plan.origin, plan.orchestratedBy);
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
                      <span className="pill pill-coach" style={{ padding: '0.05rem 0.35rem', fontSize: '0.6rem' }}>
                        {sessionBadge}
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
          </div>
        )}
      </div>
    </section>
  );
}
