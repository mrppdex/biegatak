import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Bot, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { getRunRpeOverrides, saveRunRpeOverride } from '../../lib/cloudSync';
import { computeChannelRange } from '../../lib/colorScales';
import { buildGhostSchedule, evaluateGhostAtTime } from '../../lib/ghostPacer';
import {
  formatDateShort,
  formatDistance,
  formatDuration,
  formatElevation,
  formatPaceFromSpeed,
} from '../../lib/format';
import type { ActivityBundle, CameraMode, ViewConfig } from '../../types/intervals';
import { MapErrorBoundary } from '../MapErrorBoundary';
import { Map3DCanvas } from './Map3DCanvas';
import { TelemetryHUD } from './TelemetryHUD';
import { PlaybackBar } from './PlaybackBar';
import { TelemetryDeck } from './TelemetryDeck';
import { LayersDrawer } from './LayersDrawer';

interface RunViewProps {
  activityId: string;
  config: ViewConfig;
  maptilerKey?: string;
  onChangeConfig: (next: ViewConfig) => void;
  onTitleLoaded: (name: string) => void;
  layersOpen: boolean;
  onCloseLayers: () => void;
  onOpenLayers: () => void;
  onDebriefWithCoach?: (activityId: string) => void;
}

export function RunView({
  activityId,
  config,
  maptilerKey,
  onChangeConfig,
  onTitleLoaded,
  layersOpen,
  onCloseLayers,
  onOpenLayers,
  onDebriefWithCoach,
}: RunViewProps) {
  const [bundle, setBundle] = useState<ActivityBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(15);
  const [cameraMode, setCameraMode] = useState<CameraMode>('free');
  const [highlightRange, setHighlightRange] = useState<[number, number] | null>(null);
  const [baseGhostPaceSecKm, setBaseGhostPaceSecKm] = useState(300);
  const [ghostOffsetSecKm, setGhostOffsetSecKm] = useState(0);
  const [rpeOpen, setRpeOpen] = useState(false);
  const [rpeInput, setRpeInput] = useState('7');
  const [durationInput, setDurationInput] = useState('45');
  const [rpeSaving, setRpeSaving] = useState(false);
  const [savedRpeLabel, setSavedRpeLabel] = useState<number | null>(null);

  const playTimeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const runViewRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewEl = runViewRef.current;
    const barEl = topBarRef.current;
    if (!viewEl || !barEl) return;

    const updateTopBarHeight = () => {
      const h = Math.round(barEl.getBoundingClientRect().height);
      if (h > 0) viewEl.style.setProperty('--run-topbar-h', `${h}px`);
    };
    updateTopBarHeight();

    const ro = new ResizeObserver(updateTopBarHeight);
    ro.observe(barEl);
    return () => ro.disconnect();
  }, [bundle]);

  const seekToIndex = (idx: number) => {
    const pts = bundle?.points;
    if (!pts || pts.length === 0) {
      playTimeRef.current = 0;
      setActiveIndex(0);
      return;
    }
    const clamped = Math.max(0, Math.min(pts.length - 1, idx));
    playTimeRef.current = pts[clamped]?.t ?? 0;
    setActiveIndex(clamped);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPlaying(false);
    playTimeRef.current = 0;
    setActiveIndex(0);
    setHighlightRange(null);
    setGhostOffsetSecKm(0);

    api
      .getActivity(activityId)
      .then((data) => {
        if (cancelled) return;
        setBundle(data);
        onTitleLoaded(data.activity.name);
        if (data.activity.average_speed && data.activity.average_speed > 0.5) {
          setBaseGhostPaceSecKm(Math.round(1000 / data.activity.average_speed));
        }
        const existingOv = getRunRpeOverrides()[String(data.activity.id)];
        const initRpe = existingOv?.rpe ?? data.activity.perceived_exertion;
        setSavedRpeLabel(initRpe != null ? Number(initRpe) : null);
        setRpeInput(String(initRpe ?? 7));
        setDurationInput(
          String(
            existingOv?.durationMin ??
              Math.max(1, Math.round((data.activity.moving_time ?? 2700) / 60)),
          ),
        );
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || 'Failed to load run telemetry');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activityId]);

  // Smooth requestAnimationFrame replay loop
  useEffect(() => {
    if (!playing || !bundle || bundle.points.length < 2) return;
    const pts = bundle.points;
    const activeT = pts[activeIndex]?.t ?? 0;
    if (Math.abs(playTimeRef.current - activeT) > 1.5) {
      playTimeRef.current = activeT;
    }
    lastFrameRef.current = performance.now();
    let lastReportedIndex = activeIndex;

    let rafId = 0;
    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastFrameRef.current) / 1000)) * speed;
      lastFrameRef.current = now;
      playTimeRef.current += dtSec;

      const maxT = pts[pts.length - 1].t;
      if (playTimeRef.current >= maxT) {
        playTimeRef.current = maxT;
        setActiveIndex(pts.length - 1);
        setPlaying(false);
        return;
      }

      // Binary search for index at playTimeRef.current
      let lo = 0;
      let hi = pts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (pts[mid].t < playTimeRef.current) lo = mid + 1;
        else hi = mid;
      }
      if (lo !== lastReportedIndex) {
        lastReportedIndex = lo;
        setActiveIndex(lo);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed, bundle]);

  // Space to play/pause, Left/Right arrows to step
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (e.code === 'Space') {
        if (target instanceof Element && target.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === 'ArrowRight' && bundle) {
        seekToIndex(activeIndex + 10);
      } else if (e.code === 'ArrowLeft') {
        seekToIndex(activeIndex - 10);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bundle, activeIndex]);

  const currentPoint = bundle?.points[activeIndex] ?? null;

  const ghostSchedule = useMemo(() => {
    if (!bundle) return null;
    return buildGhostSchedule(bundle, baseGhostPaceSecKm, ghostOffsetSecKm);
  }, [bundle, baseGhostPaceSecKm, ghostOffsetSecKm]);

  const ghostEval = useMemo(() => {
    if (!bundle || !currentPoint || !ghostSchedule || !config.overlays.ghostPacer) return null;
    return evaluateGhostAtTime(ghostSchedule, bundle.points, currentPoint.t);
  }, [bundle, currentPoint, ghostSchedule, config.overlays.ghostPacer]);

  const ghostIndex = ghostEval?.index ?? null;
  const ghostPoint = ghostEval?.point ?? null;
  const liveGhostPaceSecKm =
    ghostEval?.paceSecKm ??
    ghostSchedule?.segments[0]?.paceSecKm ??
    Math.max(150, Math.min(720, baseGhostPaceSecKm + ghostOffsetSecKm));

  const channelRange = useMemo(
    () => (bundle ? computeChannelRange(bundle.points, config.pathChannel, config.units) : null),
    [bundle, config.pathChannel, config.units]
  );

  if (loading) {
    return (
      <div
        className="run-view"
        style={{ display: 'grid', placeItems: 'center', gap: 12 }}
      >
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <RefreshCw size={28} className="spin" color="var(--accent-blaze)" />
          <div className="serif" style={{ fontSize: '1.5rem' }}>Loading 3D Topographic Telemetry…</div>
          <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Fetching per-second streams, intervals &amp; terrain relief
          </div>
        </div>
      </div>
    );
  }

  if (error || !bundle) {
    return (
      <div className="run-view" style={{ display: 'grid', placeItems: 'center', padding: '2rem' }}>
        <div className="card" style={{ padding: '1.5rem', maxWidth: 460 }}>
          <h2 className="card-title">Unable to Load Run</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{error || 'No data returned.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={runViewRef} className="run-view">
      {/* Full-bleed 3D Map Canvas */}
      <MapErrorBoundary title="3D Run Map Unavailable">
        <Map3DCanvas
          bundle={bundle}
          config={config}
          maptilerKey={maptilerKey}
          activeIndex={activeIndex}
          playing={playing}
          playTimeRef={playTimeRef}
          ghostSchedule={ghostSchedule}
          ghostIndex={ghostIndex}
          cameraMode={cameraMode}
          highlightRange={highlightRange}
          onSelectIndex={(idx) => {
            setPlaying(false);
            seekToIndex(idx);
          }}
        />
      </MapErrorBoundary>

      {/* Top Floating Title + HUD + Legend Stack (prevents overlap at any viewport/text scale) */}
      <div className="run-top-stack">
        <div ref={topBarRef} className="run-top-bar">
          <div className="run-title-card">
            <div className="run-title-meta" style={{ minWidth: 0 }}>
              <h1>{bundle.activity.name}</h1>
              <div className="run-title-sub">
                <span>{formatDateShort(bundle.activity.start_date_local)}</span>
                <span>· {formatDistance(bundle.activity.distance, config.units)}</span>
                <span>· {formatDuration(bundle.activity.moving_time)}</span>
                <span>· {formatPaceFromSpeed(bundle.activity.average_speed, config.units)}</span>
                <span style={{ color: 'var(--accent-amber)' }}>
                  · {formatElevation(bundle.activity.total_elevation_gain, config.units, true)}
                </span>
              </div>
            </div>
          </div>

          <div className="run-actions">
            {bundle.badges.compliance != null && (
              <span
                className={`pill ${
                  bundle.badges.compliance >= 88 && bundle.badges.compliance <= 115
                    ? 'pill-hit'
                    : 'pill-warn'
                }`}
                style={{ backdropFilter: 'blur(12px)' }}
              >
                <CheckCircle2 size={12} aria-hidden="true" /> Target {bundle.badges.compliance}%
              </span>
            )}
            {bundle.badges.negativeSplit.achieved && (
              <span className="pill pill-hit" style={{ backdropFilter: 'blur(12px)' }}>
                <Award size={12} aria-hidden="true" /> Negative Split
              </span>
            )}
            {highlightRange && (
              <button
                type="button"
                className="btn btn-active"
                onClick={() => setHighlightRange(null)}
              >
                Clear Highlight
              </button>
            )}
            {onDebriefWithCoach && (
              <button
                type="button"
                className="btn btn-primary"
                aria-label="Debrief with Coach"
                onClick={() => onDebriefWithCoach(activityId)}
              >
                <Bot size={14} aria-hidden="true" />
                <span className="run-coach-btn-full">Debrief with Coach</span>
                <span className="run-coach-btn-short">Coach</span>
              </button>
            )}
            {rpeOpen ? (
              <form
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: 'var(--bg-surface)',
                  padding: '4px 8px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const rpeVal = Number(rpeInput);
                  const durVal = Number(durationInput);
                  if (!Number.isFinite(rpeVal) || rpeVal < 1 || rpeVal > 10) return;
                  setRpeSaving(true);
                  try {
                    const saved = await saveRunRpeOverride(bundle.activity, {
                      rpe: rpeVal,
                      ...(Number.isFinite(durVal) && durVal >= 1 ? { durationMin: durVal } : {}),
                    });
                    setSavedRpeLabel(saved.rpe ?? rpeVal);
                    setRpeOpen(false);
                  } finally {
                    setRpeSaving(false);
                  }
                }}
              >
                <label className="mono" style={{ fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                  RPE
                  <input
                    type="number"
                    min={1}
                    max={10}
                    step={0.5}
                    value={rpeInput}
                    onChange={(e) => setRpeInput(e.target.value)}
                    style={{ width: 52, padding: '2px 4px', fontSize: '0.74rem' }}
                  />
                </label>
                <label className="mono" style={{ fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                  Min
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                    style={{ width: 52, padding: '2px 4px', fontSize: '0.74rem' }}
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={rpeSaving}>
                  {rpeSaving ? '…' : 'Save'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setRpeOpen(false)}>
                  ×
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() => setRpeOpen(true)}
                aria-label="Log Run RPE"
              >
                {savedRpeLabel != null ? `RPE ${savedRpeLabel}` : 'Log RPE'}
              </button>
            )}
          </div>
        </div>

        <div className="run-middle-overlay">
          {/* Live HUD Telemetry Cards */}
          <TelemetryHUD
            point={currentPoint}
            ghostPoint={ghostPoint}
            ghostDistanceM={ghostEval?.distanceM ?? null}
            ghostPaceSecKm={ghostEval?.paceSecKm ?? null}
            ghostIsWorkoutPlan={ghostSchedule?.mode === 'workout'}
            bundle={bundle}
            config={config}
          />

          {/* Color Channel Legend */}
          {channelRange && (
            <div className="legend-pill" aria-label="Route color scale">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="kpi-label">Track Color</span>
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-primary)' }}>
                  {channelRange.label}
                </span>
              </div>
              <div className="legend-bar" style={{ background: channelRange.gradientCss }} />
              <div className="legend-ticks">
                <span>{channelRange.lowLabel}</span>
                <span>{channelRange.highLabel}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Playback Bar + Synchronized Telemetry Deck */}
      <div className="run-bottom-stack">
        <PlaybackBar
          playing={playing}
          onTogglePlay={() => {
            if (activeIndex >= bundle.points.length - 1) seekToIndex(0);
            setPlaying((p) => !p);
          }}
          onReset={() => {
            setPlaying(false);
            seekToIndex(0);
          }}
          speed={speed}
          onChangeSpeed={setSpeed}
          activeIndex={activeIndex}
          maxIndex={Math.max(0, bundle.points.length - 1)}
          currentPoint={currentPoint}
          onScrub={(idx) => {
            setPlaying(false);
            seekToIndex(idx);
          }}
          cameraMode={cameraMode}
          onChangeCameraMode={setCameraMode}
          config={config}
          onChangeBasemap={(basemap) => onChangeConfig({ ...config, basemap })}
          onToggleGhost={() =>
            onChangeConfig({
              ...config,
              preset: 'custom',
              overlays: { ...config.overlays, ghostPacer: !config.overlays.ghostPacer },
            })
          }
          onToggleWindCape={() =>
            onChangeConfig({
              ...config,
              preset: 'custom',
              overlays: { ...config.overlays, windCape: !config.overlays.windCape },
            })
          }
          ghostPaceSecKm={liveGhostPaceSecKm}
          ghostIsWorkoutPlan={ghostSchedule?.mode === 'workout'}
          ghostOffsetSecKm={ghostOffsetSecKm}
          onAdjustGhostPace={(delta) =>
            setGhostOffsetSecKm((o) => Math.max(-90, Math.min(90, o + delta)))
          }
          onToggleDeck={() => onChangeConfig({ ...config, showDeck: !config.showDeck })}
        />

        {config.showDeck && (
          <TelemetryDeck
            bundle={bundle}
            config={config}
            activeIndex={activeIndex}
            onScrub={(idx) => {
              setPlaying(false);
              seekToIndex(idx);
            }}
            onHighlightRange={setHighlightRange}
          />
        )}
      </div>

      {/* Slide-out Modular Layers & Telemetry Selector Drawer */}
      <LayersDrawer
        open={layersOpen}
        onClose={onCloseLayers}
        config={config}
        onChangeConfig={onChangeConfig}
      />
    </div>
  );
}
