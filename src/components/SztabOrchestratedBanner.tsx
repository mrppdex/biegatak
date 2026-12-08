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
    return () => window.removeEventListener('storage', sync);
  }, [orchestratedPlan]);

  const plan = orchestratedPlan ?? storedPlan;
  if (!plan || plan.orchestratedBy !== 'sztab') return null;

  const tierLabel = TIER_LABEL[plan.priorityTier] || plan.priorityTier;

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
            <span
              className="pill"
              style={{
                background: 'rgba(245, 158, 11, 0.16)',
                color: 'var(--accent-amber)',
                borderColor: 'rgba(245, 158, 11, 0.4)',
                fontWeight: 600,
              }}
            >
              <Layers size={12} aria-hidden="true" style={{ marginRight: 4 }} />
              Orchestrated by SZTAB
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
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
              gap: '0.45rem',
            }}
          >
            {plan.sessions.map((s) => (
              <div
                key={s.id}
                style={{
                  border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
                  borderRadius: 8,
                  padding: '0.45rem 0.6rem',
                  background: 'rgba(15, 23, 42, 0.04)',
                }}
              >
                <div
                  className="mono"
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>{s.date}</span>
                  <span>{s.intensity.toUpperCase()}</span>
                </div>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, marginTop: 2 }}>{s.name}</div>
                <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  {s.durationMin}m · {s.distanceKm} km
                </div>
              </div>
            ))}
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
