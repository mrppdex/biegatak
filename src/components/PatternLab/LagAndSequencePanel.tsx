import { PHENOTYPE_META } from './PhenotypeTimeline';
import { TermTip } from './TermTip';
import type { LagCell, PrecedingSequenceBucket } from '../../types/patterns';

interface LagAndSequencePanelProps {
  lagMatrix: LagCell[];
  sequenceBuckets: PrecedingSequenceBucket[];
}

function rhoBg(rho: number, n: number): string {
  if (n < 8) return 'rgba(255,255,255,0.03)';
  const a = Math.min(0.68, Math.abs(rho) * 1.45);
  return rho >= 0
    ? `rgba(45, 212, 160, ${a.toFixed(2)})`
    : `rgba(244, 63, 94, ${a.toFixed(2)})`;
}

export function LagAndSequencePanel({
  lagMatrix,
  sequenceBuckets,
}: LagAndSequencePanelProps) {
  return (
    <section className="cc-grid-2" aria-label="Lag response and preceding micro-cycle">
      {/* 0 to -7d Distributed Lag Impulse Heatmap */}
      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="card-eyebrow">
              <TermTip term="lag_heatmap">Distributed Lag Cross-Correlation (0d to -7d)</TermTip>
            </span>
            <h2 className="card-title">Multi-Day Recovery &amp; Fatigue Ripple</h2>
          </div>
        </div>
        <div className="card-body" style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Distributed lag correlation heatmap">
          <table
            style={{
              width: '100%',
              borderCollapse: 'separate',
              borderSpacing: 4,
              fontSize: '0.73rem',
            }}
          >
            <thead>
              <tr className="mono" style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>
                <th className="lag-sticky-col" style={{ textAlign: 'left', padding: '4px 6px' }}>Covariate Shock</th>
                {[0, -1, -2, -3, -4, -5, -6, -7].map((l) => (
                  <th key={l} style={{ textAlign: 'center', padding: '4px 2px' }}>
                    {l === 0 ? 'Run Day' : `${l}d`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lagMatrix.map((row) => (
                <tr key={row.driverKey}>
                  <td className="lag-sticky-col" style={{ fontWeight: 600, padding: '4px 6px', whiteSpace: 'nowrap' }}>
                    <TermTip term={row.driverLabel}>{row.driverLabel}</TermTip>
                  </td>
                  {row.lags.map((cell) => {
                    const isNa = cell.n < 8;
                    const sig = cell.pValue <= 0.05;
                    return (
                      <td
                        key={cell.lagDays}
                        title={
                          isNa
                            ? 'Same-day load excluded or insufficient N'
                            : `${row.driverLabel} at ${cell.lagDays}d: ρ=${cell.rho >= 0 ? '+' : ''}${cell.rho} (p=${cell.pValue}, n=${cell.n})`
                        }
                        className="mono"
                        style={{
                          textAlign: 'center',
                          padding: '7px 4px',
                          borderRadius: 6,
                          background: rhoBg(cell.rho, cell.n),
                          border: sig ? '1px solid rgba(255,255,255,0.45)' : '1px solid transparent',
                          fontSize: '0.66rem',
                          color: isNa ? 'var(--text-muted)' : '#f4efe6',
                          fontWeight: sig ? 700 : 500,
                        }}
                      >
                        {isNa ? '—' : `${cell.rho >= 0 ? '+' : ''}${cell.rho.toFixed(2)}${sig ? '*' : ''}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 8 }}>
            Green = boosts run efficiency · Red = increases strain · <strong>*</strong> p ≤ 0.05
          </div>
        </div>
      </div>

      {/* Preceding Micro-Cycle Sequence Breakdown */}
      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="card-eyebrow">What Happened in the Prior 24–36h?</span>
            <h2 className="card-title">Preceding-Day Sequence Breakdown</h2>
          </div>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {sequenceBuckets.map((b) => (
            <div
              key={b.key}
              style={{
                padding: '0.55rem 0.7rem',
                borderRadius: 8,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 8px' }}>
                <div>
                  <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>{b.label}</span>
                  <span className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginLeft: 8 }}>
                    {b.subtitle} (n={b.n})
                  </span>
                </div>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: b.meanTarget >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                  }}
                >
                  Mean {b.meanTarget >= 0 ? `+${b.meanTarget}` : b.meanTarget}
                </span>
              </div>

              {b.n > 0 ? (
                <>
                  <div style={{ display: 'flex', height: 11, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
                    {b.flowPct > 0 && (
                      <div style={{ width: `${b.flowPct}%`, background: PHENOTYPE_META.flow.color }} title={`Flow: ${b.flowPct}%`} />
                    )}
                    {b.heavyLegsPct > 0 && (
                      <div style={{ width: `${b.heavyLegsPct}%`, background: PHENOTYPE_META.heavy_legs.color }} title={`Heavy Legs: ${b.heavyLegsPct}%`} />
                    )}
                    {b.forcedPct > 0 && (
                      <div style={{ width: `${b.forcedPct}%`, background: PHENOTYPE_META.forced.color }} title={`Forced: ${b.forcedPct}%`} />
                    )}
                    {b.depletedPct > 0 && (
                      <div style={{ width: `${b.depletedPct}%`, background: PHENOTYPE_META.depleted.color }} title={`Depleted: ${b.depletedPct}%`} />
                    )}
                  </div>
                  <div className="mono" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: '0.64rem', color: 'var(--text-secondary)' }}>
                    <span style={{ color: PHENOTYPE_META.flow.color }}>Flow {b.flowPct}%</span>
                    <span style={{ color: PHENOTYPE_META.forced.color }}>Forced {b.forcedPct}%</span>
                    <span style={{ color: PHENOTYPE_META.heavy_legs.color }}>Heavy Legs {b.heavyLegsPct}%</span>
                    <span style={{ color: PHENOTYPE_META.depleted.color }}>Depleted {b.depletedPct}%</span>
                  </div>
                </>
              ) : (
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  No sessions in this state within active window.
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
