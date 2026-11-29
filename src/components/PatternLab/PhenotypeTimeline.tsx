import { useMemo } from 'react';
import { formatDateShort } from '../../lib/format';
import { TermTip } from './TermTip';
import type { PatternRunRow, PatternTargetKey, RunPhenotype } from '../../types/patterns';

interface PhenotypeTimelineProps {
  runs: PatternRunRow[];
  target: PatternTargetKey;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

export const PHENOTYPE_META: Record<
  RunPhenotype,
  { label: string; color: string; shortDesc: string }
> = {
  flow: {
    label: 'Flow State',
    color: '#2dd4a0',
    shortDesc: 'Low HR cost + crisp mechanical pace/stride',
  },
  forced: {
    label: 'Forced / High HR',
    color: '#f43f5e',
    shortDesc: 'Pace held, but elevated cardiovascular strain',
  },
  heavy_legs: {
    label: 'Heavy Legs',
    color: '#f5b041',
    shortDesc: 'Normal/blunted HR, suppressed stride & pace',
  },
  depleted: {
    label: 'Depleted',
    color: '#a78bfa',
    shortDesc: 'Both HR strain and depressed mechanical output',
  },
};

export function getRunTargetVal(r: PatternRunRow, target: PatternTargetKey): number {
  switch (target) {
    case 'flow':
      return r.flowScore;
    case 'cer':
      return r.cerZ;
    case 'ier':
      return r.ierZ;
    case 'ser':
      return r.serZ;
    case 'gap':
      return r.gapZ;
    case 'compliance':
      return r.compliance ?? 100;
  }
}

export function PhenotypeTimeline({
  runs,
  target,
  selectedRunId,
  onSelectRun,
}: PhenotypeTimelineProps) {
  const W = 760;
  const H = 225;
  const pad = { l: 38, r: 16, t: 18, b: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const timelineData = useMemo(() => {
    if (runs.length === 0) return null;
    const ys = runs.map((r) => getRunTargetVal(r, target));
    const minY = Math.min(-1.5, ...ys) - 0.25;
    const maxY = Math.max(1.5, ...ys) + 0.25;

    const toX = (i: number) => pad.l + (i / Math.max(1, runs.length - 1)) * plotW;
    const toY = (v: number) => pad.t + plotH - ((v - minY) / (maxY - minY || 1)) * plotH;

    // 7-run centered gaussian-weighted moving trend
    const trendPts = runs.map((_, i) => {
      let sw = 0;
      let sy = 0;
      for (let j = Math.max(0, i - 5); j <= Math.min(runs.length - 1, i + 5); j++) {
        const w = Math.exp(-0.5 * Math.pow((j - i) / 2.2, 2));
        sw += w;
        sy += w * ys[j];
      }
      return `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(sy / sw).toFixed(1)}`;
    });

    return { ys, minY, maxY, toX, toY, zeroY: toY(target === 'compliance' ? 100 : 0), trendPath: trendPts.join(' ') };
  }, [runs, target]);

  // 2D Phenotype Quadrant Plane (Cardiac Efficiency X vs Mechanical Output Y)
  const QW = 240;
  const QH = 225;
  const qPad = 24;
  const qToX = (c: number) => qPad + ((Math.max(-2.6, Math.min(2.6, c)) + 2.6) / 5.2) * (QW - 2 * qPad);
  const qToY = (m: number) => QH - qPad - ((Math.max(-2.6, Math.min(2.6, m)) + 2.6) / 5.2) * (QH - 2 * qPad);

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div className="card-title-group">
          <span className="card-eyebrow">Longitudinal Run States · Click Any Point to Diagnose</span>
          <h2 className="card-title">Performance Trajectory &amp; 4-State Phenotype Map</h2>
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          {(Object.entries(PHENOTYPE_META) as [RunPhenotype, typeof PHENOTYPE_META.flow][]).map(
            ([key, meta]) => {
              const cnt = runs.filter((r) => r.phenotype === key).length;
              return (
                <span key={key} className="mono" style={{ fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: meta.color, display: 'inline-block' }} />
                  <TermTip term={key}>{meta.label}</TermTip>
                  <span style={{ color: 'var(--text-muted)' }}>({cnt})</span>
                </span>
              );
            }
          )}
        </div>
      </div>

      <div className="card-body phenotype-body-wrap">
        <div className="phenotype-body-grid">
        {/* Chronological Trajectory */}
        <div>
          {timelineData ? (
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
              {/* Zero reference line */}
              <line
                x1={pad.l}
                x2={W - pad.r}
                y1={timelineData.zeroY}
                y2={timelineData.zeroY}
                stroke="rgba(244, 239, 230, 0.22)"
                strokeDasharray="4 4"
              />
              <text x={6} y={timelineData.zeroY + 3} fill="var(--text-muted)" fontSize="9.5" className="mono">
                {target === 'compliance' ? '100%' : '0.0σ'}
              </text>
              <text x={6} y={pad.t + 8} fill="var(--accent-mint)" fontSize="9" className="mono">
                +Flow
              </text>
              <text x={6} y={pad.t + plotH - 2} fill="var(--accent-crimson)" fontSize="9" className="mono">
                -Strain
              </text>

              {/* Rolling trend line */}
              <path
                d={timelineData.trendPath}
                fill="none"
                stroke="rgba(244, 239, 230, 0.55)"
                strokeWidth="2"
              />

              {/* Individual Run Dots */}
              {runs.map((r, i) => {
                const cx = timelineData.toX(i);
                const cy = timelineData.toY(timelineData.ys[i]);
                const isSel = r.id === selectedRunId;
                const color = PHENOTYPE_META[r.phenotype].color;
                return (
                  <g
                    key={r.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelectRun(r.id)}
                  >
                    <title>
                      {`${r.name} (${formatDateShort(r.date)})\nState: ${PHENOTYPE_META[r.phenotype].label}\nHR Residual: ${r.hrResidualBpm >= 0 ? '+' : ''}${r.hrResidualBpm} bpm vs expected\nFlow Score: ${r.flowScore >= 0 ? '+' : ''}${r.flowScore}σ`}
                    </title>
                    {isSel && (
                      <circle cx={cx} cy={cy} r={9} fill="none" stroke="#ffffff" strokeWidth={2} />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSel ? 5.5 : 4.2}
                      fill={color}
                      stroke="#0d1216"
                      strokeWidth={1.2}
                    />
                  </g>
                );
              })}

              {/* Date axis labels */}
              <text x={pad.l} y={H - 5} fill="var(--text-muted)" fontSize="10" className="mono">
                {formatDateShort(runs[0]?.date)}
              </text>
              {runs.length > 4 && (
                <text x={W / 2 - 28} y={H - 5} fill="var(--text-muted)" fontSize="10" className="mono">
                  {formatDateShort(runs[Math.floor(runs.length / 2)]?.date)}
                </text>
              )}
              <text x={W - pad.r - 72} y={H - 5} fill="var(--text-muted)" fontSize="10" className="mono">
                {formatDateShort(runs[runs.length - 1]?.date)}
              </text>
            </svg>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>No runs in selected filter.</div>
          )}
        </div>

        {/* 2D Phenotype Quadrant Plane */}
        <div
          className="phenotype-quadrant-box"
          style={{
            background: 'var(--bg-elevated)',
            borderRadius: 'var(--radius-md)',
            padding: '0.5rem',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <svg viewBox={`0 0 ${QW} ${QH}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
            <rect
              x={qPad}
              y={qPad}
              width={QW - 2 * qPad}
              height={QH - 2 * qPad}
              fill="rgba(13, 18, 22, 0.55)"
              rx={6}
            />
            <line x1={QW / 2} x2={QW / 2} y1={qPad} y2={QH - qPad} stroke="rgba(244,239,230,0.18)" strokeDasharray="3 3" />
            <line x1={qPad} x2={QW - qPad} y1={QH / 2} y2={QH / 2} stroke="rgba(244,239,230,0.18)" strokeDasharray="3 3" />

            <text x={QW - qPad - 34} y={qPad + 13} fill="#2dd4a0" fontSize="8.5" className="mono">
              FLOW
            </text>
            <text x={qPad + 5} y={qPad + 13} fill="#f43f5e" fontSize="8.5" className="mono">
              FORCED
            </text>
            <text x={QW - qPad - 58} y={QH - qPad - 6} fill="#f5b041" fontSize="8.5" className="mono">
              HEAVY LEGS
            </text>
            <text x={qPad + 5} y={QH - qPad - 6} fill="#a78bfa" fontSize="8.5" className="mono">
              DEPLETED
            </text>

            {runs.map((r) => {
              const cx = qToX(r.cardiacAxis);
              const cy = qToY(r.mechanicalAxis);
              const isSel = r.id === selectedRunId;
              return (
                <circle
                  key={r.id}
                  cx={cx}
                  cy={cy}
                  r={isSel ? 5.5 : 3.2}
                  fill={PHENOTYPE_META[r.phenotype].color}
                  stroke={isSel ? '#fff' : 'none'}
                  strokeWidth={1.8}
                  opacity={isSel ? 1 : 0.78}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectRun(r.id)}
                >
                  <title>{`${r.name}: Cardiac ${r.cardiacAxis}σ, Mechanical ${r.mechanicalAxis}σ`}</title>
                </circle>
              );
            })}

            <text x={QW / 2 - 48} y={QH - 6} fill="var(--text-muted)" fontSize="8.5" className="mono">
              Cardiac Efficiency →
            </text>
            <text
              x={10}
              y={QH / 2 + 38}
              fill="var(--text-muted)"
              fontSize="8.5"
              className="mono"
              transform={`rotate(-90, 10, ${QH / 2 + 38})`}
            >
              Mechanical Output →
            </text>
          </svg>
        </div>
        </div>
      </div>
    </div>
  );
}
