import { useMemo } from 'react';
import { Compass, Flame, Sparkles, TrendingDown } from 'lucide-react';
import {
  formatCovariateForUnits,
  formatDateShort,
  formatDistance,
  formatPaceFromSpeed,
} from '../../lib/format';
import { PHENOTYPE_META } from './PhenotypeTimeline';
import { TermTip } from './TermTip';
import type { CovariateMeta, PatternRunRow } from '../../types/patterns';
import type { UnitSystem } from '../../types/intervals';

interface RunWaterfallInspectorProps {
  runs: PatternRunRow[];
  catalog: CovariateMeta[];
  baselineMean: number;
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
  onOpen3DRun: (id: string) => void;
  units: UnitSystem;
}

export function RunWaterfallInspector({
  runs,
  catalog,
  baselineMean,
  selectedRunId,
  onSelectRun,
  onOpen3DRun,
  units,
}: RunWaterfallInspectorProps) {
  const run = useMemo(() => {
    if (runs.length === 0) return null;
    return runs.find((r) => r.id === selectedRunId) || runs[runs.length - 1];
  }, [runs, selectedRunId]);

  const metaByKey = useMemo(() => {
    const m = new Map<string, CovariateMeta>();
    for (const c of catalog) m.set(c.key, c);
    return m;
  }, [catalog]);

  const extremes = useMemo(() => {
    if (runs.length === 0) return null;
    const latest = runs[runs.length - 1];
    const best = runs.toSorted((a, b) => b.flowScore - a.flowScore)[0];
    const mostForced = runs.toSorted((a, b) => a.cerZ - b.cerZ)[0];
    const heaviestLegs = runs.toSorted((a, b) => a.mechanicalAxis - b.mechanicalAxis)[0];
    return { latest, best, mostForced, heaviestLegs };
  }, [runs]);

  const topFactors = useMemo(() => {
    if (!run) return [];
    return Object.entries(run.shapley)
      .map(([key, shap]) => ({
        key,
        shap,
        meta: metaByKey.get(key),
        val: run.covariates[key],
      }))
      .filter((x) => x.meta && Math.abs(x.shap) >= 0.015)
      .sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap))
      .slice(0, 8);
  }, [run, metaByKey]);

  if (!run) return null;

  const pheno = PHENOTYPE_META[run.phenotype];
  const maxBar = Math.max(0.25, ...topFactors.map((f) => Math.abs(f.shap)));

  return (
    <section className="card" aria-label="Single-run diagnostic attribution">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div className="card-title-group">
          <span className="card-eyebrow">
            <TermTip term="shapley">Exact Additive Shapley Attribution</TermTip> · Single-Session Diagnosis
          </span>
          <h2 className="card-title">&ldquo;Why Did This Run Feel Like That?&rdquo;</h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          {extremes && (
            <>
              <button
                type="button"
                className={`btn ${run.id === extremes.latest.id ? 'btn-active' : ''}`}
                onClick={() => onSelectRun(extremes.latest.id)}
              >
                Latest
              </button>
              <button
                type="button"
                className={`btn ${run.id === extremes.best.id ? 'btn-active' : ''}`}
                onClick={() => onSelectRun(extremes.best.id)}
              >
                <Sparkles size={13} color="var(--accent-mint)" /> Peak Flow
              </button>
              <button
                type="button"
                className={`btn ${run.id === extremes.mostForced.id ? 'btn-active' : ''}`}
                onClick={() => onSelectRun(extremes.mostForced.id)}
              >
                <Flame size={13} color="var(--accent-crimson)" /> Most Forced
              </button>
              <button
                type="button"
                className={`btn ${run.id === extremes.heaviestLegs.id ? 'btn-active' : ''}`}
                onClick={() => onSelectRun(extremes.heaviestLegs.id)}
              >
                <TrendingDown size={13} color="var(--accent-amber)" /> Heaviest Legs
              </button>
            </>
          )}

          <select
            aria-label="Choose session to diagnose"
            value={run.id}
            onChange={(e) => onSelectRun(e.target.value)}
            style={{
              minBlockSize: 'max(34px, var(--target-size))',
              maxWidth: '100%',
              minWidth: 0,
              flex: '1 1 200px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-canvas)',
              padding: '0 0.55rem',
              fontSize: '0.77rem',
            }}
          >
            {runs.toReversed().map((r) => (
              <option key={r.id} value={r.id}>
                {r.date} · {r.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onOpen3DRun(run.id)}
          >
            <Compass size={14} /> Open 3D God&apos;s Eye
          </button>
        </div>
      </div>

      <div className="card-body waterfall-body-wrap">
        <div className="waterfall-body-grid">
        {/* Left Vitals Summary Card */}
        <div
          style={{
            padding: '0.9rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-elevated)',
            border: `1px solid ${pheno.color}55`,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.7rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <div style={{ fontSize: '1.02rem', fontWeight: 700 }}>{run.name}</div>
              <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {formatDateShort(run.date)} · {formatDistance(run.distanceKm * 1000, units)} · {Math.round(run.durationMin)} min · {run.cohort.toUpperCase()}
              </div>
            </div>
            <span
              className="pill"
              style={{
                background: `${pheno.color}22`,
                color: pheno.color,
                borderColor: `${pheno.color}66`,
              }}
            >
              <TermTip term={run.phenotype}>{pheno.label}</TermTip>
            </span>
          </div>

          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{pheno.shortDesc}</div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: 8 }}>
            <div style={{ padding: '0.5rem 0.65rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
              <div className="kpi-label">
                <TermTip term="flow_index">Flow Index</TermTip>
              </div>
              <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: pheno.color }}>
                {run.flowIndex} <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>/ 100</span>
              </div>
              <div className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                {run.flowScore >= 0 ? `+${run.flowScore}` : run.flowScore}σ overall
              </div>
            </div>

            <div style={{ padding: '0.5rem 0.65rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
              <div className="kpi-label">
                <TermTip term="hr_vs_expected">HR vs Expected</TermTip>
              </div>
              <div
                className="mono"
                style={{
                  fontSize: '1.25rem',
                  fontWeight: 700,
                  color: run.hrResidualBpm >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                }}
              >
                {run.avgHr} <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>bpm</span>
              </div>
              <div className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                Exp {run.expectedHr} bpm ({run.hrResidualBpm >= 0 ? `-${run.hrResidualBpm} cooler` : `+${Math.abs(run.hrResidualBpm)} hotter`})
              </div>
            </div>

            <div style={{ padding: '0.5rem 0.65rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
              <div className="kpi-label">
                <TermTip term="gap">Grade-Adj Pace</TermTip>
              </div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
                {formatPaceFromSpeed(run.gapSpeed, units)}
              </div>
              <div className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                Stride z: {run.serZ >= 0 ? `+${run.serZ}` : run.serZ}σ
              </div>
            </div>

            <div style={{ padding: '0.5rem 0.65rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
              <div className="kpi-label">Model Prediction</div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--accent-cobalt)' }}>
                {run.predictedTarget >= 0 ? `+${run.predictedTarget.toFixed(2)}` : run.predictedTarget.toFixed(2)}
              </div>
              <div className="mono" style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                Base {baselineMean >= 0 ? `+${baselineMean.toFixed(2)}` : baselineMean.toFixed(2)}
              </div>
            </div>
          </div>
        </div>

        {/* Right Shapley Force / Waterfall Bars */}
        <div className="shap-driver-list">
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
            <span>Covariate State Entering Session</span>
            <span>Additive Shapley Contribution (← Drag / Boost →)</span>
          </div>

          {topFactors.length === 0 ? (
            <div style={{ padding: '1.2rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
              All recorded covariates on this run sat near your personal baseline average.
            </div>
          ) : (
            topFactors.map((f) => {
              const pct = Math.min(48, (Math.abs(f.shap) / maxBar) * 46);
              const isPos = f.shap >= 0;
              const conv = formatCovariateForUnits(f.meta!.unit, units, f.val, f.meta!.shortLabel);
              return (
                <div key={f.key} className="shap-driver-row">
                  <div className="shap-driver-label">
                    <div style={{ fontSize: '0.77rem', fontWeight: 600 }}>
                      <TermTip term={f.key}>{conv.shortLabel}</TermTip>
                    </div>
                    <div className="mono" style={{ fontSize: '0.64rem', color: 'var(--accent-sand)' }}>
                      {conv.value ?? '—'} {conv.unit}
                    </div>
                  </div>

                  <div className="shap-driver-bar">
                    <div
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: 0,
                        bottom: 0,
                        width: 1,
                        background: 'rgba(244,239,230,0.24)',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        height: 10,
                        borderRadius: 4,
                        left: isPos ? '50%' : `${50 - pct}%`,
                        width: `${pct}%`,
                        background: isPos ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                      }}
                    />
                  </div>

                  <span
                    className="mono shap-driver-val"
                    style={{
                      color: isPos ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                    }}
                  >
                    {isPos ? `+${f.shap.toFixed(2)}` : f.shap.toFixed(2)}
                  </span>
                </div>
              );
            })
          )}
        </div>
        </div>
      </div>
    </section>
  );
}
