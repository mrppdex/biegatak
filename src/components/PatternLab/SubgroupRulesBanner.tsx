import { AlertTriangle, Sparkles } from 'lucide-react';
import { formatPatternTextForUnits } from '../../lib/format';
import { TermTip } from './TermTip';
import type { UnitSystem } from '../../types/intervals';
import type { SubgroupRule } from '../../types/patterns';

interface SubgroupRulesBannerProps {
  rules: SubgroupRule[];
  targetLabel: string;
  units?: UnitSystem;
}

export function SubgroupRulesBanner({ rules, targetLabel, units = 'metric' }: SubgroupRulesBannerProps) {
  const flowRecipes = rules.filter((r) => r.kind === 'flow_recipe');
  const forcedTraps = rules.filter((r) => r.kind === 'forced_trap');

  return (
    <section className="rules-grid" aria-label="Automated subgroup pattern discovery">
      {/* Peak Flow Recipes */}
      <div className="card" style={{ borderColor: 'rgba(45, 212, 160, 0.26)' }}>
        <div className="card-header" style={{ background: 'rgba(45, 212, 160, 0.05)' }}>
          <div className="card-title-group">
            <span className="card-eyebrow" style={{ color: 'var(--accent-mint)', opacity: 1 }}>
              <TermTip term="cart_rules">CART Subgroup Discovery</TermTip> · High Performance
            </span>
            <h2 className="card-title">
              <TermTip term="flow">Peak Flow Recipes</TermTip>
            </h2>
          </div>
          <Sparkles size={18} color="var(--accent-mint)" />
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {flowRecipes.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Widen the time window or include more runs to mine multi-factor Flow conditions.
            </p>
          ) : (
            flowRecipes.map((r) => (
              <div key={r.id} className="rule-card" style={{ borderLeft: '3px solid var(--accent-mint)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  {r.conditions.map((cond, idx) => (
                    <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {idx > 0 && (
                        <span className="mono" style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                          AND
                        </span>
                      )}
                      <span className="pill pill-hit" style={{ fontSize: '0.72rem' }}>
                        <TermTip term={cond}>{formatPatternTextForUnits(cond, units)}</TermTip>
                      </span>
                    </span>
                  ))}
                </div>
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: '0.7rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    Effect: <strong style={{ color: 'var(--accent-mint)' }}>+{r.cohenD.toFixed(2)}σ</strong> ({targetLabel}{' '}
                    {r.deltaTarget >= 0 ? `+${r.deltaTarget}` : r.deltaTarget})
                  </span>
                  <span>
                    <strong>{r.flowPct}%</strong> Flow runs · n={r.n}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Forced-Effort Traps */}
      <div className="card" style={{ borderColor: 'rgba(244, 63, 94, 0.26)' }}>
        <div className="card-header" style={{ background: 'rgba(244, 63, 94, 0.05)' }}>
          <div className="card-title-group">
            <span className="card-eyebrow" style={{ color: 'var(--accent-crimson)', opacity: 1 }}>
              <TermTip term="cart_rules">CART Subgroup Discovery</TermTip> · High Internal Strain
            </span>
            <h2 className="card-title">
              <TermTip term="forced">&ldquo;Forcing Yourself&rdquo; Triggers</TermTip>
            </h2>
          </div>
          <AlertTriangle size={18} color="var(--accent-crimson)" />
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {forcedTraps.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              No strong strain traps detected in this slice — widen the date range to inspect larger blocks.
            </p>
          ) : (
            forcedTraps.map((r) => (
              <div key={r.id} className="rule-card" style={{ borderLeft: '3px solid var(--accent-crimson)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  {r.conditions.map((cond, idx) => (
                    <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {idx > 0 && (
                        <span className="mono" style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                          AND
                        </span>
                      )}
                      <span className="pill pill-hot" style={{ fontSize: '0.72rem' }}>
                        <TermTip term={cond}>{formatPatternTextForUnits(cond, units)}</TermTip>
                      </span>
                    </span>
                  ))}
                </div>
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: '0.7rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    Strain Impact: <strong style={{ color: 'var(--accent-crimson)' }}>{r.cohenD.toFixed(2)}σ</strong> ({targetLabel}{' '}
                    {r.deltaTarget})
                  </span>
                  <span>
                    <strong>{r.forcedOrDepletedPct}%</strong> Forced/Depleted · n={r.n}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
