import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Maximize2,
  Minimize2,
  Mountain,
  Target,
} from 'lucide-react';
import { HR_ZONE_COLORS } from '../../lib/colorScales';
import {
  formatCadence,
  formatDistance,
  formatDuration,
  formatElevation,
  formatPaceFromSecKm,
  formatPaceFromSpeed,
  formatSplitDelta,
  formatStride,
} from '../../lib/format';
import type { ActivityBundle, ViewConfig } from '../../types/intervals';

interface TelemetryDeckProps {
  bundle: ActivityBundle;
  config: ViewConfig;
  activeIndex: number;
  onScrub: (idx: number) => void;
  onHighlightRange: (range: [number, number] | null) => void;
}

type DeckTab = 'chart' | 'targets' | 'splits' | 'zones';

export function TelemetryDeck({
  bundle,
  config,
  activeIndex,
  onScrub,
  onHighlightRange,
}: TelemetryDeckProps) {
  const [activeTab, setActiveTab] = useState<DeckTab>('chart');
  const [expanded, setExpanded] = useState(false);
  const draggingRef = useRef(false);
  const panelStackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stack = panelStackRef.current;
    if (!stack) return;
    const onBeforeMatch = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      const panel = target?.closest<HTMLElement>('[role="tabpanel"][data-tab]');
      const tabId = panel?.dataset.tab as DeckTab | undefined;
      if (tabId) {
        setActiveTab(tabId);
      }
    };
    stack.addEventListener('beforematch', onBeforeMatch);
    return () => stack.removeEventListener('beforematch', onBeforeMatch);
  }, []);
  const points = bundle.points;
  const units = config.units;

  // Downsample chart points to ~320 for crisp fast SVG rendering
  const sampled = useMemo(() => {
    if (points.length <= 320) return points;
    const step = (points.length - 1) / 319;
    const arr = [];
    for (let i = 0; i < 320; i++) arr.push(points[Math.round(i * step)]);
    return arr;
  }, [points]);

  const W = 1080;
  const H = 165;
  const pad = { l: 8, r: 8, t: 12, b: 18 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const chartSvg = useMemo(() => {
    if (sampled.length < 2) return null;
    const maxI = Math.max(1, points.length - 1);
    const xOf = (idx: number) => pad.l + (idx / maxI) * plotW;

    const makeNorm = (getter: (p: typeof sampled[number]) => number | null, fallbackMin: number, fallbackMax: number) => {
      const vals = sampled.map(getter).filter((v): v is number => v !== null && Number.isFinite(v));
      if (vals.length === 0) return { min: fallbackMin, max: fallbackMax, path: '', area: '' };
      const min = Math.min(...vals);
      const max = Math.max(min + 0.01, ...vals);
      const padSpan = (max - min) * 0.08;
      const lo = min - padSpan;
      const hi = max + padSpan;
      let path = '';
      let started = false;
      let firstX = pad.l;
      let lastX = pad.l;
      for (const p of sampled) {
        const v = getter(p);
        if (v !== null && Number.isFinite(v)) {
          const x = xOf(p.i);
          const y = pad.t + plotH - ((v - lo) / (hi - lo)) * plotH;
          if (!started) {
            firstX = x;
            path += `M${x.toFixed(1)},${y.toFixed(1)}`;
            started = true;
          } else {
            path += ` L${x.toFixed(1)},${y.toFixed(1)}`;
          }
          lastX = x;
        }
      }
      const area = started
        ? `${path} L${lastX.toFixed(1)},${(pad.t + plotH).toFixed(1)} L${firstX.toFixed(1)},${(pad.t + plotH).toFixed(1)} Z`
        : '';
      return { min, max, path, area };
    };

    const alt = makeNorm((p) => p.alt, 0, 100);
    const pace = makeNorm((p) => (p.speed && p.speed > 0.5 ? p.speed : null), 2, 5);
    const gap = makeNorm((p) => (p.gapSpeed && p.gapSpeed > 0.5 ? p.gapSpeed : null), 2, 5);
    const hr = makeNorm((p) => p.hr, 100, 190);
    const cad = makeNorm((p) => p.cadence, 150, 195);
    const watts = makeNorm((p) => (p.watts && p.watts > 0 ? p.watts : null), 100, 400);
    const grade = makeNorm((p) => p.grade, -10, 10);
    const wind = makeNorm((p) => p.headwind ?? p.windSpeed ?? null, -8, 8);

    return { xOf, alt, pace, gap, hr, cad, watts, grade, wind };
  }, [sampled, points.length]);

  const scrubFromPointer = (clientX: number, rect: DOMRect) => {
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - pad.l) / (rect.width - pad.l - pad.r)));
    onScrub(Math.round(ratio * Math.max(0, points.length - 1)));
  };

  const splits = units === 'imperial' ? bundle.splitsMi : bundle.splitsKm;

  const statusPill = (status: string) => {
    switch (status) {
      case 'HIT':
        return 'pill-hit';
      case 'FAST':
        return 'pill-cool';
      case 'SLOW':
      case 'UNDER':
        return 'pill-warn';
      case 'OVER':
        return 'pill-hot';
      default:
        return 'pill-neutral';
    }
  };

  const tabs: { id: DeckTab; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: 'chart', label: 'Telemetry Streams', icon: <Activity size={13} /> },
    {
      id: 'targets',
      label: 'Targets & Intervals',
      icon: <Target size={13} />,
      badge: bundle.badges.compliance != null ? `${bundle.badges.compliance}%` : undefined,
    },
    {
      id: 'splits',
      label: `Splits & Climbs`,
      icon: <Mountain size={13} />,
      badge: bundle.climbs.length > 0 ? `${bundle.climbs.length}▲` : undefined,
    },
    { id: 'zones', label: 'Zones, Badges & Dynamics', icon: <BarChart3 size={13} /> },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(tabs[(idx + 1) % tabs.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    }
  };

  const hrZoneTimes = bundle.activity.icu_hr_zone_times || [];
  const totalHrTime = hrZoneTimes.reduce((a, b) => a + b, 0) || 1;
  const gapZoneTimes = bundle.activity.gap_zone_times || [];
  const totalGapTime = gapZoneTimes.reduce((a, b) => a + b, 0) || 1;

  return (
    <section className={`deck-panel ${expanded ? 'deck-expanded' : ''}`} aria-label="Telemetry analysis deck">
      <div className="tabs-header">
        <div
          className="tablist-scroller"
          role="tablist"
          aria-label="Run analysis sections"
          {...({ focusgroup: 'tablist nomemory' } as any)}
        >
          {tabs.map((t, idx) => (
            <button
              key={t.id}
              id={`deck-tab-${t.id}`}
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={activeTab === t.id}
              tabIndex={activeTab === t.id ? 0 : -1}
              {...(activeTab === t.id ? ({ focusgroupstart: '' } as any) : {})}
              onClick={() => {
                setActiveTab(t.id);
                if (t.id === 'chart') onHighlightRange(null);
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge && <span className="pill pill-hit" style={{ padding: '1px 6px', fontSize: '0.62rem' }}>{t.badge}</span>}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {activeTab === 'chart' && (
            <div className="mono" style={{ display: 'flex', gap: 8, fontSize: '0.66rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
              {config.charts.elevation && <span style={{ color: '#d8c8ae' }}>■ Elev</span>}
              {config.charts.pace && <span style={{ color: '#ff5a26' }}>— Pace</span>}
              {config.charts.gap && <span style={{ color: '#38bdf8' }}>-- GAP</span>}
              {config.charts.hr && <span style={{ color: '#f43f5e' }}>— HR</span>}
              {config.charts.cadence && <span style={{ color: '#2dd4a0' }}>— Cad</span>}
              {config.charts.watts && <span style={{ color: '#fbbf24' }}>— W</span>}
              {config.charts.grade && <span style={{ color: '#a78bfa' }}>— Grade</span>}
              {config.charts.wind && <span style={{ color: '#22d3ee' }}>— Wind</span>}
            </div>
          )}
          <button
            type="button"
            className="btn btn-ghost deck-expand-btn"
            aria-label={expanded ? 'Collapse telemetry deck' : 'Expand telemetry deck'}
            aria-expanded={expanded}
            style={{ minBlockSize: 28, minInlineSize: 28, padding: '0 6px' }}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div ref={panelStackRef} className="tab-panels-stack">
        {/* TAB 1: Multi-stream Synced Chart */}
        <div
          role="tabpanel"
          data-tab="chart"
          aria-labelledby="deck-tab-chart"
          className="tab-panel"
          hidden={activeTab !== 'chart' ? ('until-found' as any) : undefined}
        >
          <div className="tab-panel-inner" style={{ padding: '0.35rem 0.75rem 0.5rem' }}>
            {chartSvg ? (
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="deck-chart-svg"
                onPointerDown={(e) => {
                  draggingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scrubFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onPointerMove={(e) => {
                  if (draggingRef.current) {
                    scrubFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                  }
                }}
                onPointerUp={() => {
                  draggingRef.current = false;
                }}
              >
                <defs>
                  <linearGradient id="elevFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d8c8ae" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#d8c8ae" stopOpacity="0.03" />
                  </linearGradient>
                </defs>

                {/* Shaded WORK intervals */}
                {(bundle.plannedTargets.length > 0
                  ? bundle.plannedTargets.filter((t) => t.kind === 'WORK')
                  : bundle.intervals.filter((iv) => iv.type === 'WORK')
                ).map((seg: any, i: number) => {
                  const x1 = chartSvg.xOf(seg.startIndex ?? seg.start_index ?? 0);
                  const x2 = chartSvg.xOf(seg.endIndex ?? seg.end_index ?? 0);
                  return (
                    <rect
                      key={i}
                      x={x1}
                      y={pad.t}
                      width={Math.max(2, x2 - x1)}
                      height={plotH}
                      fill="rgba(255, 90, 38, 0.10)"
                    />
                  );
                })}

                {config.charts.elevation && chartSvg.alt.area && (
                  <>
                    <path d={chartSvg.alt.area} fill="url(#elevFill)" />
                    <path d={chartSvg.alt.path} fill="none" stroke="rgba(216,200,174,0.65)" strokeWidth="1.3" />
                  </>
                )}
                {config.charts.grade && chartSvg.grade.path && (
                  <path d={chartSvg.grade.path} fill="none" stroke="#a78bfa" strokeWidth="1.2" opacity="0.7" />
                )}
                {config.charts.wind && chartSvg.wind.path && (
                  <path d={chartSvg.wind.path} fill="none" stroke="#22d3ee" strokeWidth="1.4" strokeDasharray="3 2" opacity="0.88" />
                )}
                {config.charts.cadence && chartSvg.cad.path && (
                  <path d={chartSvg.cad.path} fill="none" stroke="#2dd4a0" strokeWidth="1.3" opacity="0.8" />
                )}
                {config.charts.watts && chartSvg.watts.path && (
                  <path d={chartSvg.watts.path} fill="none" stroke="#fbbf24" strokeWidth="1.3" opacity="0.82" />
                )}
                {config.charts.gap && chartSvg.gap.path && (
                  <path d={chartSvg.gap.path} fill="none" stroke="#38bdf8" strokeWidth="1.6" strokeDasharray="4 3" />
                )}
                {config.charts.pace && chartSvg.pace.path && (
                  <path d={chartSvg.pace.path} fill="none" stroke="#ff5a26" strokeWidth="1.8" />
                )}
                {config.charts.hr && chartSvg.hr.path && (
                  <path d={chartSvg.hr.path} fill="none" stroke="#f43f5e" strokeWidth="1.7" />
                )}

                {/* Playhead line */}
                <line
                  x1={chartSvg.xOf(activeIndex)}
                  x2={chartSvg.xOf(activeIndex)}
                  y1={pad.t}
                  y2={pad.t + plotH}
                  stroke="#ffffff"
                  strokeWidth="1.6"
                />
                <circle
                  cx={chartSvg.xOf(activeIndex)}
                  cy={pad.t + 4}
                  r="4"
                  fill="#ff5a26"
                  stroke="#fff"
                  strokeWidth="1.5"
                />
              </svg>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                No stream points available for this activity.
              </div>
            )}
          </div>
        </div>

        {/* TAB 2: Planned Targets & Intervals Compliance */}
        <div
          role="tabpanel"
          data-tab="targets"
          aria-labelledby="deck-tab-targets"
          className="tab-panel"
          hidden={activeTab !== 'targets' ? ('until-found' as any) : undefined}
        >
          <div className="tab-panel-inner" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {bundle.pairedEvent && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  padding: '0.5rem 0.7rem',
                  borderRadius: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span className="card-eyebrow">Intervals.icu Paired Workout</span>
                  <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{bundle.pairedEvent.name}</div>
                </div>
                {bundle.badges.compliance != null && (
                  <span
                    className={`pill ${
                      bundle.badges.compliance >= 88 && bundle.badges.compliance <= 115
                        ? 'pill-hit'
                        : 'pill-warn'
                    }`}
                  >
                    Compliance {bundle.badges.compliance}%
                  </span>
                )}
              </div>
            )}

            {bundle.plannedTargets.length > 0 ? (
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Planned workout step targets">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Step</th>
                      <th>Target</th>
                      <th>Actual Pace</th>
                      <th>Actual HR</th>
                      <th>Dist / Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.plannedTargets.map((t) => (
                      <tr
                        key={t.index}
                        className="clickable"
                        onClick={() => {
                          onScrub(t.startIndex);
                          onHighlightRange([t.startIndex, t.endIndex]);
                        }}
                      >
                        <th scope="row">{t.label}</th>
                        <td data-label="Target" className="mono" style={{ color: 'var(--accent-sand)' }}>
                          {t.targetText}
                        </td>
                        <td data-label="Actual Pace" className="mono" style={{ fontWeight: 600 }}>
                          {formatPaceFromSecKm(t.actualPaceSecsKm, units)}
                        </td>
                        <td data-label="Actual HR" className="mono">
                          {t.actualHr != null ? `${t.actualHr} bpm` : '—'}
                        </td>
                        <td data-label="Dist / Time" className="mono" style={{ color: 'var(--text-secondary)' }}>
                          {formatDistance(t.actualDistance, units)} · {formatDuration(t.actualDuration)}
                        </td>
                        <td data-label="Status">
                          <span className={`pill ${statusPill(t.status)}`}>{t.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : bundle.intervals.length > 0 ? (
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Detected intervals">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Interval</th>
                      <th>Type</th>
                      <th>Distance</th>
                      <th>Time</th>
                      <th>Pace / GAP</th>
                      <th>Avg HR</th>
                      <th>Cadence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.intervals.map((iv, idx) => (
                      <tr
                        key={iv.id || idx}
                        className="clickable"
                        onClick={() => {
                          onScrub(iv.start_index ?? 0);
                          onHighlightRange([iv.start_index ?? 0, iv.end_index ?? 0]);
                        }}
                      >
                        <th scope="row">{iv.label || `Interval ${idx + 1}`}</th>
                        <td data-label="Type">
                          <span className={`pill ${iv.type === 'WORK' ? 'pill-hot' : 'pill-neutral'}`}>
                            {iv.type || 'LAP'}
                          </span>
                        </td>
                        <td data-label="Distance" className="mono">{formatDistance(iv.distance, units)}</td>
                        <td data-label="Time" className="mono">{formatDuration(iv.moving_time)}</td>
                        <td data-label="Pace" className="mono">
                          {formatPaceFromSpeed(iv.average_speed, units, false)} /{' '}
                          <span style={{ color: 'var(--accent-cobalt)' }}>
                            {formatPaceFromSpeed(iv.gap, units, false)}
                          </span>
                        </td>
                        <td data-label="HR" className="mono">{iv.average_heartrate ?? '—'} bpm</td>
                        <td data-label="Cadence" className="mono">{formatCadence(iv.average_cadence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                No paired workout or structured intervals found on Intervals.icu for this session.
              </div>
            )}
          </div>
        </div>

        {/* TAB 3: Splits & Climbs */}
        <div
          role="tabpanel"
          data-tab="splits"
          aria-labelledby="deck-tab-splits"
          className="tab-panel"
          hidden={activeTab !== 'splits' ? ('until-found' as any) : undefined}
        >
          <div className="tab-panel-inner" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {bundle.climbs.length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {bundle.climbs.map((cl) => (
                  <button
                    key={cl.id}
                    type="button"
                    className="btn"
                    onClick={() => {
                      onScrub(cl.startIndex);
                      onHighlightRange([cl.startIndex, cl.endIndex]);
                    }}
                    style={{ height: 'auto', padding: '0.4rem 0.65rem' }}
                  >
                    <Mountain size={13} color="var(--accent-amber)" />
                    <span className="mono" style={{ fontSize: '0.72rem' }}>
                      {cl.name}: <strong>{formatElevation(cl.elevGain, units, true)}</strong> · {cl.avgGrade}% avg · VAM {cl.vam}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="table-wrapper" tabIndex={0} role="region" aria-label="Distance splits">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{units === 'imperial' ? 'Mile' : 'Km'}</th>
                    <th>Pace</th>
                    <th>GAP</th>
                    <th>Avg / Max HR</th>
                    <th>Elev +/-</th>
                    <th>Grade</th>
                    <th>Cadence</th>
                  </tr>
                </thead>
                <tbody>
                  {splits.map((sp) => (
                    <tr
                      key={sp.index}
                      className="clickable"
                      onClick={() => {
                        onScrub(sp.startIndex);
                        onHighlightRange([sp.startIndex, sp.endIndex]);
                      }}
                    >
                      <th scope="row" className="mono">{sp.label}</th>
                      <td data-label="Pace" className="mono" style={{ fontWeight: 600 }}>
                        {formatPaceFromSpeed(sp.avgSpeed, units)}
                      </td>
                      <td data-label="GAP" className="mono" style={{ color: 'var(--accent-cobalt)' }}>
                        {formatPaceFromSpeed(sp.gapSpeed, units)}
                      </td>
                      <td data-label="HR" className="mono">
                        {sp.avgHr ?? '—'}/{sp.maxHr ?? '—'}
                      </td>
                      <td data-label="Elev" className="mono">
                        <span style={{ color: 'var(--accent-amber)' }}>+{formatElevation(sp.elevGain, units)}</span>{' '}
                        <span style={{ color: 'var(--text-muted)' }}>-{formatElevation(sp.elevLoss, units)}</span>
                      </td>
                      <td data-label="Grade" className="mono">{sp.avgGrade > 0 ? `+${sp.avgGrade}%` : `${sp.avgGrade}%`}</td>
                      <td data-label="Cadence" className="mono">{sp.avgCadence ? `${sp.avgCadence} spm` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* TAB 4: Zones, Achievements & Running Dynamics */}
        <div
          role="tabpanel"
          data-tab="zones"
          aria-labelledby="deck-tab-zones"
          className="tab-panel"
          hidden={activeTab !== 'zones' ? ('until-found' as any) : undefined}
        >
          <div
            className="tab-panel-inner"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: '0.85rem' }}
          >
            {/* Badges & Best Run Segments */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <span className="card-eyebrow">Run Achievements &amp; Efficiency</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <span className={`pill ${bundle.badges.negativeSplit.achieved ? 'pill-hit' : 'pill-neutral'}`}>
                  <Award size={11} />
                  {bundle.badges.negativeSplit.achieved
                    ? `Negative Split (${formatSplitDelta(bundle.badges.negativeSplit.deltaSec, units)})`
                    : bundle.badges.negativeSplit.deltaSec != null
                    ? `Split Delta +${formatSplitDelta(bundle.badges.negativeSplit.deltaSec, units)}`
                    : 'Split N/A'}
                </span>
                <span
                  className={`pill ${
                    bundle.badges.aerobicDecoupling.status === 'EXCELLENT'
                      ? 'pill-hit'
                      : bundle.badges.aerobicDecoupling.status === 'GOOD'
                      ? 'pill-cool'
                      : bundle.badges.aerobicDecoupling.status === 'DRIFT'
                      ? 'pill-warn'
                      : 'pill-neutral'
                  }`}
                >
                  Decoupling:{' '}
                  {bundle.badges.aerobicDecoupling.percent != null
                    ? `${bundle.badges.aerobicDecoupling.percent}%`
                    : '—'}
                </span>
              </div>
              {bundle.badges.bestRunSegments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {bundle.badges.bestRunSegments.map((seg) => (
                    <button
                      key={seg.label}
                      type="button"
                      className="btn"
                      style={{ height: 28, fontSize: '0.7rem', padding: '0 0.55rem' }}
                      onClick={() => {
                        onScrub(seg.startIndex);
                        onHighlightRange([seg.startIndex, seg.endIndex]);
                      }}
                    >
                      <span className="mono">
                        ★ {seg.label}: <strong>{formatDuration(seg.timeSec)}</strong>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* HR & GAP Zone Bars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <span className="card-eyebrow">Time in HR Zones</span>
              {hrZoneTimes.length > 0 ? (
                <>
                  <div style={{ display: 'flex', height: 14, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
                    {hrZoneTimes.map((secs, i) =>
                      secs > 0 ? (
                        <div
                          key={i}
                          title={`Z${i + 1}: ${formatDuration(secs)} (${Math.round((secs / totalHrTime) * 100)}%)`}
                          style={{
                            width: `${(secs / totalHrTime) * 100}%`,
                            background: HR_ZONE_COLORS[i] || '#94a3b8',
                          }}
                        />
                      ) : null
                    )}
                  </div>
                  <div className="mono" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                    {hrZoneTimes.map((secs, i) =>
                      secs > 15 ? (
                        <span key={i}>
                          <span style={{ color: HR_ZONE_COLORS[i] }}>●</span> Z{i + 1} {Math.round((secs / totalHrTime) * 100)}%
                        </span>
                      ) : null
                    )}
                  </div>
                </>
              ) : (
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>No HR zone data.</span>
              )}

              {gapZoneTimes.length > 0 && (
                <>
                  <span className="card-eyebrow" style={{ marginTop: 4 }}>Time in GAP Pace Zones</span>
                  <div style={{ display: 'flex', height: 10, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
                    {gapZoneTimes.map((secs, i) =>
                      secs > 0 ? (
                        <div
                          key={i}
                          title={`Pace Z${i + 1}: ${formatDuration(secs)}`}
                          style={{
                            width: `${(secs / totalGapTime) * 100}%`,
                            background: HR_ZONE_COLORS[i] || '#38bdf8',
                          }}
                        />
                      ) : null
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Dynamics & Metadata */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span className="card-eyebrow">Running Dynamics &amp; Notes</span>
              <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 4, fontSize: '0.72rem' }}>
                <span>Cadence: <strong>{formatCadence(bundle.activity.average_cadence)}</strong></span>
                <span>Stride: <strong>{bundle.activity.average_stride ? formatStride(bundle.activity.average_stride, units) : '—'}</strong></span>
                <span>Load: <strong>{bundle.activity.icu_training_load ?? '—'}</strong></span>
                <span>Calories: <strong>{bundle.activity.calories ?? '—'} kcal</strong></span>
                <span>Carbs: <strong>{bundle.activity.carbs_used ?? '—'} g</strong></span>
                <span>Device: <strong>{bundle.activity.device_name || '—'}</strong></span>
              </div>
              {bundle.activity.description && (
                <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {bundle.activity.description}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
