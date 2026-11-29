import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { formatCovariateForUnits, formatDateShort, formatPatternTextForUnits } from '../../lib/format';
import { getRunTargetVal, PHENOTYPE_META } from './PhenotypeTimeline';
import { TermTip } from './TermTip';
import type { UnitSystem } from '../../types/intervals';
import type {
  CovariateImpact,
  CovariateMeta,
  PatternRunRow,
  PatternTargetKey,
} from '../../types/patterns';

interface DoseResponseExplorerProps {
  runs: PatternRunRow[];
  impacts: CovariateImpact[];
  catalog: CovariateMeta[];
  units?: UnitSystem;
  selectedKey: string;
  onSelectKey: (key: string) => void;
  target: PatternTargetKey;
  targetLabel: string;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

export function DoseResponseExplorer({
  runs,
  impacts,
  catalog,
  units = 'metric',
  selectedKey,
  onSelectKey,
  target,
  targetLabel,
  selectedRunId,
  onSelectRun,
}: DoseResponseExplorerProps) {
  const [colorByKey, setColorByKey] = useState<string>('phenotype');

  const activeImpact = useMemo(
    () => impacts.find((i) => i.key === selectedKey) || impacts[0] || null,
    [impacts, selectedKey]
  );

  const W = 540;
  const H = 260;
  const pad = { l: 42, r: 18, t: 18, b: 32 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const plot = useMemo(() => {
    if (!activeImpact) return null;
    const pts = runs
      .map((r) => ({
        r,
        x: r.covariates[activeImpact.key],
        y: getRunTargetVal(r, target),
        c: colorByKey === 'phenotype' ? null : r.covariates[colorByKey],
      }))
      .filter((p): p is typeof p & { x: number } => p.x !== null && Number.isFinite(p.x));

    if (pts.length < 4) return null;

    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const loess = activeImpact.loess;

    const xMin = Math.min(...xs, ...(loess.length ? loess.map((l) => l.x) : xs));
    const xMax = Math.max(...xs, ...(loess.length ? loess.map((l) => l.x) : xs));
    const yMin = Math.min(-1.2, ...ys, ...(loess.length ? loess.map((l) => l.ciLow) : ys)) - 0.15;
    const yMax = Math.max(1.2, ...ys, ...(loess.length ? loess.map((l) => l.ciHigh) : ys)) + 0.15;

    const toX = (v: number) => pad.l + ((v - xMin) / (xMax - xMin || 1)) * plotW;
    const toY = (v: number) => pad.t + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

    let loessLine = '';
    let ciArea = '';
    if (loess.length >= 2) {
      loessLine = loess
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(pt.x).toFixed(1)},${toY(pt.y).toFixed(1)}`)
        .join(' ');
      const upper = loess.map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(pt.x).toFixed(1)},${toY(pt.ciHigh).toFixed(1)}`).join(' ');
      const lower = loess
        .toReversed()
        .map((pt) => `L${toX(pt.x).toFixed(1)},${toY(pt.ciLow).toFixed(1)}`)
        .join(' ');
      ciArea = `${upper} ${lower} Z`;
    }

    const cVals = pts.map((p) => p.c).filter((v): v is number => v !== null && Number.isFinite(v));
    const cMin = cVals.length ? Math.min(...cVals) : 0;
    const cMax = cVals.length ? Math.max(cMin + 1e-6, ...cVals) : 1;

    // Compute Low / Mid / High tertile summaries for clear binned comparison
    const sortedByX = pts.toSorted((a, b) => a.x - b.x);
    const t1 = Math.floor(sortedByX.length / 3);
    const t2 = Math.floor((sortedByX.length * 2) / 3);
    const makeBin = (label: string, slice: typeof pts) => {
      if (slice.length === 0) return null;
      const avgY = slice.reduce((s, p) => s + p.y, 0) / slice.length;
      const flowCnt = slice.filter((p) => p.r.phenotype === 'flow').length;
      const lo = slice[0].x;
      const hi = slice[slice.length - 1].x;
      const fmt = (v: number) => (Math.abs(v) >= 20 ? v.toFixed(0) : v.toFixed(1));
      return {
        label,
        range: `${fmt(lo)}–${fmt(hi)}`,
        n: slice.length,
        avgY: Number(avgY.toFixed(2)),
        flowPct: Math.round((flowCnt / slice.length) * 100),
      };
    };
    const tertiles = [
      makeBin('Bottom Third', sortedByX.slice(0, t1)),
      makeBin('Middle Third', sortedByX.slice(t1, t2)),
      makeBin('Top Third', sortedByX.slice(t2)),
    ].filter((b): b is NonNullable<typeof b> => b !== null);

    return {
      pts,
      xMin,
      xMax,
      yMin,
      yMax,
      toX,
      toY,
      zeroY: toY(target === 'compliance' ? 100 : 0),
      loessLine,
      ciArea,
      cMin,
      cMax,
      tertiles,
    };
  }, [activeImpact, runs, target, colorByKey]);

  const interactionColor = (val: number | null) => {
    if (val === null || !plot) return '#64748b';
    const t = Math.max(0, Math.min(1, (val - plot.cMin) / (plot.cMax - plot.cMin || 1)));
    const r = Math.round(56 + (255 - 56) * t);
    const g = Math.round(189 + (90 - 189) * t);
    const b = Math.round(248 + (38 - 248) * t);
    return `rgb(${r},${g},${b})`;
  };

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div className="card-title-group">
          <span className="card-eyebrow">
            <TermTip term="loess">Tricube LOESS + 90% Bootstrap CI</TermTip>
          </span>
          <h2 className="card-title">Non-Linear Dose–Response Curve</h2>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', width: '100%' }}>
          <select
            aria-label="X-axis covariate"
            value={activeImpact?.key || ''}
            onChange={(e) => onSelectKey(e.target.value)}
            style={{
              minBlockSize: 'max(30px, var(--target-size))',
              maxWidth: '100%',
              minWidth: 0,
              flex: '1 1 160px',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-canvas)',
              padding: '0 0.5rem',
              fontSize: '0.75rem',
            }}
          >
            {catalog.map((c) => {
              const conv = formatCovariateForUnits(c.unit, units, null, c.shortLabel, c.label);
              return (
                <option key={c.key} value={c.key}>
                  X: {conv.label} ({conv.unit})
                </option>
              );
            })}
          </select>

          <select
            aria-label="Color interaction covariate"
            value={colorByKey}
            onChange={(e) => setColorByKey(e.target.value)}
            style={{
              minBlockSize: 'max(30px, var(--target-size))',
              maxWidth: '100%',
              minWidth: 0,
              flex: '1 1 160px',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-canvas)',
              padding: '0 0.5rem',
              fontSize: '0.75rem',
            }}
          >
            <option value="phenotype">Color: 4-State Phenotype</option>
            {catalog.map((c) => {
              const conv = formatCovariateForUnits(c.unit, units, null, c.shortLabel, c.label);
              return (
                <option key={c.key} value={c.key}>
                  Color: {conv.shortLabel}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {activeImpact && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '0.5rem 0.7rem',
              borderRadius: 8,
              background: 'var(--bg-elevated)',
              fontSize: '0.77rem',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {activeImpact.description}
              <TermTip term={activeImpact.key} variant="badge">i</TermTip>
            </span>
            {activeImpact.sweetSpotText && (
              <span className="pill pill-hit">
                <Sparkles size={11} /> Sweet Spot: {formatPatternTextForUnits(activeImpact.sweetSpotText, units)}
              </span>
            )}
          </div>
        )}

        {plot && activeImpact ? (
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
            {/* Zero horizontal reference */}
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={plot.zeroY}
              y2={plot.zeroY}
              stroke="rgba(244, 239, 230, 0.22)"
              strokeDasharray="4 4"
            />

            {/* 90% Bootstrap CI Ribbon */}
            {plot.ciArea && (
              <path d={plot.ciArea} fill="rgba(56, 189, 248, 0.16)" stroke="none" />
            )}

            {/* Smooth Tricube LOESS Curve */}
            {plot.loessLine && (
              <path d={plot.loessLine} fill="none" stroke="#38bdf8" strokeWidth="2.6" />
            )}

            {/* Run Scatter Points */}
            {plot.pts.map((p) => {
              const cx = plot.toX(p.x);
              const cy = plot.toY(p.y);
              const isSel = p.r.id === selectedRunId;
              const fill =
                colorByKey === 'phenotype'
                  ? PHENOTYPE_META[p.r.phenotype].color
                  : interactionColor(p.c);

              return (
                <circle
                  key={p.r.id}
                  cx={cx}
                  cy={cy}
                  r={isSel ? 6 : 4}
                  fill={fill}
                  stroke={isSel ? '#ffffff' : '#0d1216'}
                  strokeWidth={isSel ? 2 : 1.1}
                  opacity={0.9}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectRun(p.r.id)}
                >
                  <title>{(() => {
                    const conv = formatCovariateForUnits(activeImpact.unit, units, p.x, activeImpact.shortLabel, activeImpact.label);
                    return `${p.r.name} (${formatDateShort(p.r.date)})\n${conv.label}: ${conv.value} ${conv.unit}\n${targetLabel}: ${p.y.toFixed(2)}`;
                  })()}</title>
                </circle>
              );
            })}

            {/* Axes Ticks */}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const xv = plot.xMin + f * (plot.xMax - plot.xMin);
              const conv = formatCovariateForUnits(activeImpact.unit, units, xv);
              const displayX = conv.value ?? xv;
              return (
                <text
                  key={f}
                  x={pad.l + f * plotW}
                  y={H - 8}
                  textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}
                  fill="var(--text-muted)"
                  fontSize="9.5"
                  className="mono"
                >
                  {Math.abs(displayX) >= 20 ? displayX.toFixed(0) : displayX.toFixed(1)} {f === 1 ? conv.unit : ''}
                </text>
              );
            })}

            <text x={6} y={pad.t + 8} fill="var(--text-muted)" fontSize="9.5" className="mono">
              {plot.yMax.toFixed(1)}
            </text>
            <text x={6} y={plot.zeroY + 3} fill="var(--text-secondary)" fontSize="9.5" className="mono">
              {target === 'compliance' ? '100' : '0.0'}
            </text>
            <text x={6} y={pad.t + plotH} fill="var(--text-muted)" fontSize="9.5" className="mono">
              {plot.yMin.toFixed(1)}
            </text>
          </svg>
        ) : (
          <div style={{ padding: '2rem 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            Insufficient recorded values for this covariate in the active time window.
          </div>
        )}

        {plot && activeImpact && plot.tertiles.length === 3 && (
          <div className="tertiles-grid">
            {plot.tertiles.map((bin) => {
              const [loStr, hiStr] = bin.range.split('–');
              const loConv = formatCovariateForUnits(activeImpact.unit, units, Number(loStr));
              const hiConv = formatCovariateForUnits(activeImpact.unit, units, Number(hiStr));
              const fmt = (v: number) => (Math.abs(v) >= 20 ? v.toFixed(0) : v.toFixed(1));
              const rangeStr =
                loConv.value != null && hiConv.value != null
                  ? `${fmt(loConv.value)}–${fmt(hiConv.value)}`
                  : bin.range;
              return (
              <div
                key={bin.label}
                style={{
                  padding: '0.55rem 0.65rem',
                  borderRadius: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span className="kpi-label">{bin.label}</span>
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--accent-sand)' }}>
                  {rangeStr} {loConv.unit}
                </span>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    color: bin.avgY >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                  }}
                >
                  {bin.avgY >= 0 ? `+${bin.avgY}` : bin.avgY}
                </span>
                <span className="mono" style={{ fontSize: '0.63rem', color: 'var(--text-muted)' }}>
                  {bin.flowPct}% Flow · n={bin.n}
                </span>
              </div>
              );
            })}
          </div>
        )}

        <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 10px', fontSize: '0.67rem', color: 'var(--text-muted)' }}>
          <span>Shaded band: 90% bootstrap confidence interval</span>
          <span>
            Partial Spearman ρ = <strong>{activeImpact?.partialRho.toFixed(2) ?? '0.00'}</strong> · Ridge β ={' '}
            <strong>{activeImpact?.ridgeBeta.toFixed(2) ?? '0.00'}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}
