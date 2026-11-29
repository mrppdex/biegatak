import { Award, Footprints, Gauge } from 'lucide-react';
import { formatDateShort, formatDistance, formatDuration, formatPaceFromSecKm, formatPaceFromSpeed } from '../../lib/format';
import { HR_ZONE_COLORS } from '../../lib/colorScales';
import type { BestEffort, RunSettings, UnitSystem } from '../../types/intervals';

interface BestEffortsPanelProps {
  bestEfforts: BestEffort[];
  runSettings: RunSettings | null;
  gear: any[];
  units: UnitSystem;
  onSelectRun: (id: string) => void;
}

export function BestEffortsPanel({
  bestEfforts,
  runSettings,
  gear,
  units,
  onSelectRun,
}: BestEffortsPanelProps) {
  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title-group">
          <span className="card-eyebrow">All-Time Pace Curve &amp; Physiology</span>
          <h2 className="card-title">Best Efforts, Zones &amp; Gear</h2>
        </div>
        {runSettings?.threshold_pace && (
          <span className="pill pill-cool">
            <Gauge size={12} /> LT {formatPaceFromSpeed(runSettings.threshold_pace, units)}
          </span>
        )}
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* PR Grid */}
        <div className="best-efforts-grid">
          {bestEfforts.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              No pace curve best efforts cached yet.
            </div>
          ) : (
            bestEfforts.map((pr) => (
              <button
                key={pr.label}
                type="button"
                disabled={!pr.activityId}
                onClick={() => pr.activityId && onSelectRun(pr.activityId)}
                style={{
                  textAlign: 'left',
                  padding: '0.55rem 0.65rem',
                  borderRadius: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="kpi-label" style={{ color: 'var(--accent-sand)' }}>
                    {pr.label}
                  </span>
                  <Award size={12} color="var(--accent-amber)" />
                </div>
                <span className="mono" style={{ fontSize: '1.08rem', fontWeight: 700 }}>
                  {formatDuration(pr.timeSec)}
                </span>
                <span className="mono" style={{ fontSize: '0.67rem', color: 'var(--accent-mint)' }}>
                  {formatPaceFromSecKm(pr.paceSecKm, units)}
                </span>
                {pr.date && (
                  <span className="mono" style={{ fontSize: '0.61rem', color: 'var(--text-muted)' }}>
                    {formatDateShort(pr.date)}
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        {/* HR Zones Bar */}
        {runSettings?.hr_zones && runSettings.hr_zones.length > 0 && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.7rem' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.45rem',
              }}
            >
              <span className="card-eyebrow">Heart Rate Zones (LTHR {runSettings.lthr ?? '—'} · Max {runSettings.max_hr ?? '—'})</span>
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {runSettings.hr_zones.map((upper, idx) => {
                const lower = idx === 0 ? 0 : runSettings.hr_zones![idx - 1] + 1;
                const rawName = runSettings.hr_zone_names?.[idx] || `Z${idx + 1}`;
                const shortName = rawName
                  .replace('SubThreshold', 'Sub-LT')
                  .replace('SuperThreshold', 'Super-LT')
                  .replace('Aerobic Capacity', 'VO2max');
                return (
                  <div
                    key={idx}
                    title={`Z${idx + 1} ${rawName}`}
                    style={{
                      flex: '1 1 78px',
                      minWidth: 0,
                      padding: '0.35rem 0.45rem',
                      borderRadius: 6,
                      background: 'var(--bg-elevated)',
                      borderTop: `2.5px solid ${HR_ZONE_COLORS[idx] || '#94a3b8'}`,
                    }}
                  >
                    <div
                      className="mono"
                      style={{
                        fontSize: '0.6rem',
                        color: 'var(--text-muted)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      Z{idx + 1} · {shortName}
                    </div>
                    <div className="mono" style={{ fontSize: '0.7rem', fontWeight: 600 }}>
                      {idx === 0 ? `≤${upper}` : `${lower}–${upper}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Gear / Shoes */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.65rem' }}>
          <span className="card-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
            <Footprints size={12} /> Gear &amp; Shoes (Intervals.icu)
          </span>
          {gear.length === 0 ? (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              No shoes or gear configured on your Intervals.icu profile yet — add shoes in Intervals.icu Settings to track mileage automatically here.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {gear.map((g, idx) => (
                <div
                  key={g.id || idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.35rem 0.65rem',
                    padding: '0.45rem 0.65rem',
                    borderRadius: 6,
                    background: 'var(--bg-elevated)',
                    fontSize: '0.78rem',
                  }}
                >
                  <span>{g.name || g.model_name || 'Shoe'}</span>
                  <span className="mono" style={{ color: 'var(--accent-cobalt)' }}>
                    {formatDistance(g.distance || 0, units, 0)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
