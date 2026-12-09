import { useEffect, useState } from 'react';
import { CalendarClock, ExternalLink, Layers } from 'lucide-react';
import { getSnapshotOrchestratedPlan } from '../data/snapshotCoach';
import type { OrchestratedPlan } from '../types/coach';

interface SztabOrchestratedBannerProps {
  orchestratedPlan?: OrchestratedPlan | null;
  compact?: boolean;
}

const TIER_LABEL: Record<OrchestratedPlan['priorityTier'], string> = {
  primary_peak: 'Primary Peak',
  secondary_build: 'Secondary Build',
  maintenance: 'Maintenance',
  excluded: 'Excluded',
};

export function SztabOrchestratedBanner({
  orchestratedPlan,
  compact = false,
}: SztabOrchestratedBannerProps) {
  const [storedPlan, setStoredPlan] = useState<OrchestratedPlan | null>(() =>
    orchestratedPlan ?? getSnapshotOrchestratedPlan(),
  );

  useEffect(() => {
    if (orchestratedPlan !== undefined) {
      setStoredPlan(orchestratedPlan ?? getSnapshotOrchestratedPlan());
      return;
    }
    const sync = () => setStoredPlan(getSnapshotOrchestratedPlan());
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('biegatak:coach-store-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('biegatak:coach-store-updated', sync);
    };
  }, [orchestratedPlan]);

  const plan = orchestratedPlan ?? storedPlan;
  if (!plan || plan.orchestratedBy !== 'sztab') return null;

  const tierLabel = TIER_LABEL[plan.priorityTier] || plan.priorityTier;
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

  return (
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

          <a
            href="/sztab/"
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
  );
}
