import { useState } from 'react';
import { formatCovariateForUnits } from '../../lib/format';
import { TermTip } from './TermTip';
import type { UnitSystem } from '../../types/intervals';
import type { CovariateImpact } from '../../types/patterns';

interface CovariateImpactChartProps {
  impacts: CovariateImpact[];
  units?: UnitSystem;
  selectedCovariateKey: string;
  onSelectCovariate: (key: string) => void;
  onSelectRun: (runId: string) => void;
}

function dotValueColor(norm01: number): string {
  // Cobalt (#38bdf8) -> Slate (#cbd5e1) -> Blaze Orange (#ff5a26)
  if (norm01 < 0.5) {
    const t = norm01 * 2;
    const r = Math.round(56 + (203 - 56) * t);
    const g = Math.round(189 + (213 - 189) * t);
    const b = Math.round(248 + (225 - 248) * t);
    return `rgb(${r},${g},${b})`;
  }
  const t = (norm01 - 0.5) * 2;
  const r = Math.round(203 + (255 - 203) * t);
  const g = Math.round(213 + (90 - 213) * t);
  const b = Math.round(225 + (38 - 225) * t);
  return `rgb(${r},${g},${b})`;
}

export function CovariateImpactChart({
  impacts,
  units = 'metric',
  selectedCovariateKey,
  onSelectCovariate,
  onSelectRun,
}: CovariateImpactChartProps) {
  const [viewMode, setViewMode] = useState<'beeswarm' | 'tornado'>('beeswarm');

  const visible = impacts.filter((imp) => imp.n >= 6).slice(0, 14);
  const maxShap = Math.max(
    0.25,
    ...visible.flatMap((imp) => imp.beeswarm.map((b) => Math.abs(b.shap)))
  );

  const sigBadge = (imp: CovariateImpact) => {
    if (imp.significance === 'strong') return { text: `FDR q=${imp.qValue.toFixed(2)}`, cls: 'pill-hit' };
    if (imp.significance === 'moderate') return { text: `p=${imp.pValue.toFixed(2)}`, cls: 'pill-cool' };
    if (imp.significance === 'suggestive') return { text: 'Trend', cls: 'pill-warn' };
    return { text: 'Noise', cls: 'pill-neutral' };
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title-group">
          <span className="card-eyebrow">
            <TermTip term="shapley">LOOCV Ridge + Shapley</TermTip> &amp;{' '}
            <TermTip term="partial_rho">Partial Spearman</TermTip>
          </span>
          <h2 className="card-title">Covariate Impact Ranking</h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="map-chip-group" style={{ background: 'var(--bg-canvas)' }}>
            <button
              type="button"
              className={`map-chip ${viewMode === 'beeswarm' ? 'active' : ''}`}
              onClick={() => setViewMode('beeswarm')}
            >
              SHAP Beeswarm
            </button>
            <button
              type="button"
              className={`map-chip ${viewMode === 'tornado' ? 'active' : ''}`}
              onClick={() => setViewMode('tornado')}
            >
              Partial ρ
            </button>
          </div>
        </div>
      </div>

      <div className="card-body covariate-list">
        <div
          className="mono"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '4px 8px',
            fontSize: '0.66rem',
            color: 'var(--text-muted)',
            paddingBottom: 4,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <span>Click any covariate to inspect its non-linear LOESS curve →</span>
          {viewMode === 'beeswarm' ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ color: '#38bdf8' }}>● Low</span>
              <span>→</span>
              <span style={{ color: '#ff5a26' }}>● High feature value</span>
            </span>
          ) : (
            <span>Rank Partial Correlation (controlling CTL &amp; distance)</span>
          )}
        </div>

        {visible.map((imp) => {
          const isSelected = imp.key === selectedCovariateKey;
          const badge = sigBadge(imp);
          const convMeta = formatCovariateForUnits(imp.unit, units, null, imp.shortLabel, imp.label);

          return (
            <div
              key={imp.key}
              className="covariate-impact-row"
              style={{
                background: isSelected ? 'rgba(255, 90, 38, 0.12)' : 'var(--bg-elevated)',
                border: `1px solid ${isSelected ? 'rgba(255, 90, 38, 0.5)' : 'transparent'}`,
              }}
            >
              <button
                type="button"
                className="covariate-row-hit"
                aria-pressed={isSelected}
                aria-label={`Select ${convMeta.shortLabel} (n=${imp.n}, partial rho ${imp.partialRho.toFixed(2)})`}
                onClick={() => onSelectCovariate(imp.key)}
              />

              <div style={{ minWidth: 0, pointerEvents: 'none' }}>
                <div
                  style={{
                    fontSize: '0.77rem',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    pointerEvents: 'auto',
                    position: 'relative',
                    zIndex: 1,
                    display: 'inline-block',
                    maxWidth: '100%',
                  }}
                >
                  <TermTip term={imp.key}>
                    {convMeta.shortLabel}
                  </TermTip>
                </div>
                <div className="mono" style={{ fontSize: '0.6rem', color: 'var(--text-muted)' }}>
                  n={imp.n} ({imp.coveragePct}%)
                </div>
              </div>

              {/* Beeswarm or Tornado Bar */}
              <div className="covariate-impact-visual" style={{ pointerEvents: 'none' }}>
              {viewMode === 'beeswarm' ? (
                <svg viewBox="0 0 260 24" style={{ width: '100%', height: 24, display: 'block' }}>
                  <line x1={130} x2={130} y1={1} y2={23} stroke="rgba(244,239,230,0.22)" strokeDasharray="2 2" />
                  {imp.beeswarm.map((pt, idx) => {
                    const x = 130 + (pt.shap / maxShap) * 118;
                    // Deterministic vertical jitter based on index
                    const jitter = ((idx * 7) % 13) - 6;
                    const y = 12 + jitter;
                    const ptConv = formatCovariateForUnits(imp.unit, units, pt.rawVal, imp.shortLabel);
                    return (
                      <circle
                        key={pt.runId}
                        cx={Math.max(5, Math.min(255, x))}
                        cy={y}
                        r={2.7}
                        fill={dotValueColor(pt.normVal)}
                        opacity={0.85}
                        style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onSelectCovariate(imp.key);
                          onSelectRun(pt.runId);
                        }}
                      >
                        <title>{`${pt.runName} (${pt.date}): ${ptConv.shortLabel}=${ptConv.value}${ptConv.unit}, SHAP=${pt.shap >= 0 ? '+' : ''}${pt.shap}`}</title>
                      </circle>
                    );
                  })}
                </svg>
              ) : (
                <div style={{ position: 'relative', height: 18, display: 'flex', alignItems: 'center' }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: 0,
                      bottom: 0,
                      width: 1,
                      background: 'rgba(244,239,230,0.22)',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      height: 10,
                      borderRadius: 4,
                      left: imp.partialRho >= 0 ? '50%' : `${50 - Math.min(50, Math.abs(imp.partialRho) * 90)}%`,
                      width: `${Math.min(50, Math.abs(imp.partialRho) * 90)}%`,
                      background: imp.partialRho >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                    }}
                  />
                </div>
              )}
              </div>

              <div className="covariate-impact-meta" style={{ pointerEvents: 'none' }}>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    color: imp.partialRho >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                  }}
                >
                  {imp.partialRho >= 0 ? '+' : ''}
                  {imp.partialRho.toFixed(2)}
                </span>
                <span
                  className={`pill ${badge.cls}`}
                  style={{ padding: '1px 5px', fontSize: '0.58rem', pointerEvents: 'auto', position: 'relative', zIndex: 1 }}
                >
                  <TermTip term="partial_rho">
                    {badge.text}
                  </TermTip>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
