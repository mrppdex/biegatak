import { useMemo, useState } from 'react';
import { Activity, HeartPulse, Moon } from 'lucide-react';
import { formatHoursMins } from '../../lib/format';
import type { WellnessDay } from '../../types/intervals';

interface FitnessWellnessPanelProps {
  wellness: WellnessDay[];
}

export function FitnessWellnessPanel({ wellness }: FitnessWellnessPanelProps) {
  const [mode, setMode] = useState<'fitness' | 'readiness'>('fitness');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const recent = useMemo(() => wellness.slice(-90), [wellness]);
  const latest = recent[recent.length - 1] || null;
  const latestReady = useMemo(() => {
    for (let i = recent.length - 1; i >= 0; i--) {
      if (recent[i].hrv || recent[i].restingHR || recent[i].sleepSecs) return recent[i];
    }
    return latest;
  }, [recent, latest]);

  const tsb =
    latest?.ctl != null && latest?.atl != null ? Number((latest.ctl - latest.atl).toFixed(1)) : null;

  const tsbStatus =
    tsb == null
      ? { label: 'Unknown', cls: 'pill-neutral' }
      : tsb >= 5
      ? { label: 'Fresh', cls: 'pill-hit' }
      : tsb >= -10
      ? { label: 'Optimal', cls: 'pill-cool' }
      : tsb >= -25
      ? { label: 'Productive', cls: 'pill-warn' }
      : { label: 'High Fatigue', cls: 'pill-hot' };

  const W = 520;
  const H = 190;
  const pad = { l: 30, r: 12, t: 14, b: 22 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const chartData = useMemo(() => {
    if (recent.length === 0) return null;
    if (mode === 'fitness') {
      const vals = recent.flatMap((d) => [d.ctl ?? 0, d.atl ?? 0]);
      const maxV = Math.max(30, ...vals) * 1.1;
      const toX = (i: number) => pad.l + (i / Math.max(1, recent.length - 1)) * plotW;
      const toY = (v: number) => pad.t + plotH - (v / maxV) * plotH;

      const ctlPath = recent
        .map((d, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(d.ctl ?? 0).toFixed(1)}`)
        .join(' ');
      const atlPath = recent
        .map((d, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(d.atl ?? 0).toFixed(1)}`)
        .join(' ');
      const ctlArea = `${ctlPath} L${toX(recent.length - 1).toFixed(1)},${(pad.t + plotH).toFixed(1)} L${pad.l},${(pad.t + plotH).toFixed(1)} Z`;

      return { maxV, ctlPath, atlPath, ctlArea, toX };
    } else {
      const hrvs = recent.map((d) => d.hrv).filter((v): v is number => v != null && v > 0);
      const rhrs = recent.map((d) => d.restingHR).filter((v): v is number => v != null && v > 0);
      const hrvMin = Math.min(30, ...(hrvs.length ? hrvs : [40]));
      const hrvMax = Math.max(95, ...(hrvs.length ? hrvs : [90]));
      const rhrMin = Math.min(38, ...(rhrs.length ? rhrs : [42]));
      const rhrMax = Math.max(70, ...(rhrs.length ? rhrs : [65]));

      const toX = (i: number) => pad.l + (i / Math.max(1, recent.length - 1)) * plotW;
      const toYHrv = (v: number) => pad.t + plotH - ((v - hrvMin) / (hrvMax - hrvMin || 1)) * plotH;
      const toYRhr = (v: number) => pad.t + plotH - ((v - rhrMin) / (rhrMax - rhrMin || 1)) * plotH;

      const buildLine = (getter: (d: WellnessDay) => number | null | undefined, toY: (v: number) => number) => {
        let path = '';
        let started = false;
        recent.forEach((d, i) => {
          const v = getter(d);
          if (v != null && v > 0) {
            path += `${started ? 'L' : 'M'}${toX(i).toFixed(1)},${toY(v).toFixed(1)} `;
            started = true;
          }
        });
        return path;
      };

      return {
        hrvPath: buildLine((d) => d.hrv, toYHrv),
        rhrPath: buildLine((d) => d.restingHR, toYRhr),
        hrvMin,
        hrvMax,
        toX,
      };
    }
  }, [recent, mode]);

  const activeDay = hoverIdx !== null ? recent[hoverIdx] : latest;

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title-group">
          <span className="card-eyebrow">Intervals.icu Wellness · 90 Days</span>
          <h2 className="card-title">Fitness &amp; Readiness</h2>
        </div>
        <div className="map-chip-group" style={{ background: 'var(--bg-canvas)' }}>
          <button
            type="button"
            className={`map-chip ${mode === 'fitness' ? 'active' : ''}`}
            onClick={() => setMode('fitness')}
          >
            CTL / ATL
          </button>
          <button
            type="button"
            className={`map-chip ${mode === 'readiness' ? 'active' : ''}`}
            onClick={() => setMode('readiness')}
          >
            HRV / Sleep
          </button>
        </div>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div className="wellness-kpi-grid">
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 8, padding: '0.6rem 0.7rem' }}>
            <div className="kpi-label">Fitness (CTL)</div>
            <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--accent-cobalt)' }}>
              {latest?.ctl != null ? latest.ctl.toFixed(1) : '—'}
            </div>
            <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
              Ramp {latest?.rampRate != null ? `${latest.rampRate >= 0 ? '+' : ''}${latest.rampRate.toFixed(1)}` : '—'}
            </div>
          </div>
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 8, padding: '0.6rem 0.7rem' }}>
            <div className="kpi-label">Fatigue (ATL)</div>
            <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--accent-crimson)' }}>
              {latest?.atl != null ? latest.atl.toFixed(1) : '—'}
            </div>
            <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
              Form {tsb != null ? `${tsb >= 0 ? '+' : ''}${tsb}` : '—'}
            </div>
          </div>
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 8, padding: '0.6rem 0.7rem' }}>
            <div className="kpi-label">Status</div>
            <div style={{ marginTop: 4 }}>
              <span className={`pill ${tsbStatus.cls}`}>{tsbStatus.label}</span>
            </div>
            <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              HRV {latestReady?.hrv ? `${Math.round(latestReady.hrv)}ms` : '—'}
            </div>
          </div>
        </div>

        <div style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'pan-y' }}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const xRatio = (e.clientX - rect.left) / rect.width;
              const idx = Math.round(xRatio * (recent.length - 1));
              setHoverIdx(Math.max(0, Math.min(recent.length - 1, idx)));
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const xRatio = (e.clientX - rect.left) / rect.width;
              const idx = Math.round(xRatio * (recent.length - 1));
              setHoverIdx(Math.max(0, Math.min(recent.length - 1, idx)));
            }}
            onPointerLeave={() => setHoverIdx(null)}
            onPointerCancel={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="ctlGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0.25, 0.5, 0.75, 1].map((f) => (
              <line
                key={f}
                x1={pad.l}
                x2={W - pad.r}
                y1={pad.t + plotH * (1 - f)}
                y2={pad.t + plotH * (1 - f)}
                stroke="rgba(244,239,230,0.08)"
                strokeDasharray="3 4"
              />
            ))}

            {mode === 'fitness' && chartData && 'ctlPath' in chartData && (
              <>
                <path d={chartData.ctlArea} fill="url(#ctlGrad)" />
                <path d={chartData.ctlPath} fill="none" stroke="#38bdf8" strokeWidth="2.2" />
                <path d={chartData.atlPath} fill="none" stroke="#f43f5e" strokeWidth="1.8" strokeDasharray="4 3" />
              </>
            )}

            {mode === 'readiness' && chartData && 'hrvPath' in chartData && (
              <>
                <path d={chartData.hrvPath} fill="none" stroke="#2dd4a0" strokeWidth="2.2" />
                <path d={chartData.rhrPath} fill="none" stroke="#f5b041" strokeWidth="1.8" />
              </>
            )}

            {hoverIdx !== null && chartData && (
              <line
                x1={chartData.toX(hoverIdx)}
                x2={chartData.toX(hoverIdx)}
                y1={pad.t}
                y2={pad.t + plotH}
                stroke="rgba(255,90,38,0.8)"
                strokeWidth="1.2"
              />
            )}
          </svg>

          <div
            className="mono"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.68rem',
              color: 'var(--text-secondary)',
              marginTop: 4,
            }}
          >
            <span>{activeDay?.id || '—'}</span>
            {mode === 'fitness' ? (
              <span>
                <span style={{ color: '#38bdf8' }}>● CTL {activeDay?.ctl?.toFixed(1) ?? '—'}</span>
                {'  '}
                <span style={{ color: '#f43f5e' }}>● ATL {activeDay?.atl?.toFixed(1) ?? '—'}</span>
              </span>
            ) : (
              <span>
                <span style={{ color: '#2dd4a0' }}>● HRV {activeDay?.hrv ? Math.round(activeDay.hrv) : '—'}</span>
                {'  '}
                <span style={{ color: '#f5b041' }}>● RHR {activeDay?.restingHR ?? '—'}</span>
              </span>
            )}
          </div>
        </div>

        <div className="wellness-vitals-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <HeartPulse size={14} color="var(--accent-mint)" />
            <span className="mono">
              RHR <strong>{latestReady?.restingHR ?? '—'}</strong> bpm
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Activity size={14} color="var(--accent-cobalt)" />
            <span className="mono">
              HRV <strong>{latestReady?.hrv ? Math.round(latestReady.hrv) : '—'}</strong> ms
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Moon size={14} color="var(--accent-amber)" />
            <span className="mono">
              Sleep <strong>{formatHoursMins(latestReady?.sleepSecs)}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
