import {
  ChevronDown,
  ChevronUp,
  Eye,
  Ghost,
  Pause,
  Play,
  RotateCcw,
  Wind,
} from 'lucide-react';
import { formatDistance, formatDuration, formatPaceFromSecKm, formatSplitDelta } from '../../lib/format';
import type { BasemapStyle, CameraMode, StreamPoint, ViewConfig } from '../../types/intervals';

interface PlaybackBarProps {
  playing: boolean;
  onTogglePlay: () => void;
  onReset: () => void;
  speed: number;
  onChangeSpeed: (s: number) => void;
  activeIndex: number;
  maxIndex: number;
  currentPoint: StreamPoint | null;
  onScrub: (idx: number) => void;
  cameraMode: CameraMode;
  onChangeCameraMode: (m: CameraMode) => void;
  config: ViewConfig;
  onChangeBasemap: (b: BasemapStyle) => void;
  onToggleGhost: () => void;
  onToggleWindCape: () => void;
  ghostPaceSecKm: number;
  ghostIsWorkoutPlan?: boolean;
  ghostOffsetSecKm?: number;
  onAdjustGhostPace: (deltaSec: number) => void;
  onToggleDeck: () => void;
}

const SPEEDS = [1, 5, 15, 30, 60, 100];

export function PlaybackBar({
  playing,
  onTogglePlay,
  onReset,
  speed,
  onChangeSpeed,
  activeIndex,
  maxIndex,
  currentPoint,
  onScrub,
  cameraMode,
  onChangeCameraMode,
  config,
  onChangeBasemap,
  onToggleGhost,
  onToggleWindCape,
  ghostPaceSecKm,
  ghostIsWorkoutPlan = false,
  ghostOffsetSecKm = 0,
  onAdjustGhostPace,
  onToggleDeck,
}: PlaybackBarProps) {
  const stepSecDisplay = config.units === 'imperial' ? Math.round(5 * 1.609344) : 5;
  const offsetDisplaySec =
    config.units === 'imperial' ? Math.round(ghostOffsetSecKm * 1.609344) : ghostOffsetSecKm;

  return (
    <div className="playback-bar" role="region" aria-label="3D replay controls">
      <div className="playback-primary">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onTogglePlay}
            aria-label={playing ? 'Pause replay' : 'Play 3D replay'}
            style={{ minInlineSize: 'max(38px, var(--target-size))', justifyContent: 'center', padding: 0 }}
          >
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onReset}
            aria-label="Restart from beginning"
            title="Restart (0:00)"
            style={{ minInlineSize: 'max(32px, var(--target-size))', justifyContent: 'center', padding: 0 }}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>

          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            className="mono"
            style={{
              minBlockSize: 'max(32px, var(--target-size))',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-elevated)',
              padding: '0 0.45rem',
              fontSize: '0.72rem',
            }}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </div>

        {/* Scrubber */}
        <div className="scrubber-wrap">
          <span className="mono" style={{ fontSize: '0.72rem', minWidth: 46, color: 'var(--text-primary)' }}>
            {formatDuration(currentPoint?.t ?? 0)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, maxIndex)}
            value={activeIndex}
            onChange={(e) => onScrub(Number(e.target.value))}
            className="scrubber-range"
            aria-label="Scrub through run timeline"
          />
          <span className="mono" style={{ fontSize: '0.72rem', minWidth: 54, textAlign: 'right', color: 'var(--text-secondary)' }}>
            {formatDistance(currentPoint?.d ?? 0, config.units)}
          </span>
        </div>
      </div>

      <div className="playback-secondary">
        {/* Camera Modes */}
        <div className="map-chip-group" role="group" aria-label="Camera mode">
          <Eye size={13} aria-hidden="true" style={{ margin: '0 4px', color: 'var(--accent-sand)', flexShrink: 0 }} />
          {(
            [
              ['free', 'Free'],
              ['godseye', "God's Eye"],
              ['chase', 'Chase'],
              ['topdown', 'Top'],
            ] as [CameraMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`map-chip ${cameraMode === mode ? 'active' : ''}`}
              onClick={() => onChangeCameraMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Ghost Pacer Controls */}
        <div className="map-chip-group">
          <button
            type="button"
            className={`map-chip ${config.overlays.ghostPacer ? 'active' : ''}`}
            onClick={onToggleGhost}
            title={
              ghostIsWorkoutPlan
                ? 'Toggle step-by-step planned workout Ghost Pacer'
                : 'Toggle constant-pace Ghost Pacer on 3D route'
            }
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Ghost size={12} aria-hidden="true" />
            {ghostIsWorkoutPlan ? 'Plan Ghost' : 'Ghost'}
          </button>
          {config.overlays.ghostPacer && (
            <>
                <button
                  type="button"
                  className="map-chip"
                  onClick={() => onAdjustGhostPace(-5)}
                  title={
                    ghostIsWorkoutPlan
                      ? `Shift all planned steps ${formatSplitDelta(5, config.units)} faster`
                      : `Faster by ${formatSplitDelta(5, config.units)}`
                  }
                >
                  -{stepSecDisplay}s
                </button>
                <span
                  className="mono"
                  title={
                    ghostIsWorkoutPlan
                      ? `Active step ghost pace${
                          ghostOffsetSecKm
                            ? ` (offset ${ghostOffsetSecKm > 0 ? '+' : ''}${formatSplitDelta(ghostOffsetSecKm, config.units)})`
                            : ''
                        }`
                      : 'Ghost pace'
                  }
                  style={{ fontSize: '0.68rem', color: 'var(--accent-cobalt)', padding: '0 3px', whiteSpace: 'nowrap' }}
                >
                  {formatPaceFromSecKm(ghostPaceSecKm, config.units, false)}
                  {ghostIsWorkoutPlan && offsetDisplaySec !== 0
                    ? ` (${offsetDisplaySec > 0 ? '+' : ''}${offsetDisplaySec}s)`
                    : ''}
                </span>
                <button
                  type="button"
                  className="map-chip"
                  onClick={() => onAdjustGhostPace(5)}
                  title={
                    ghostIsWorkoutPlan
                      ? `Shift all planned steps ${formatSplitDelta(5, config.units)} slower`
                      : `Slower by ${formatSplitDelta(5, config.units)}`
                  }
                >
                  +{stepSecDisplay}s
                </button>
            </>
          )}
        </div>

        {/* Wind Cape Toggle */}
        <div className="map-chip-group">
          <button
            type="button"
            className={`map-chip ${config.overlays.windCape ? 'active' : ''}`}
            onClick={onToggleWindCape}
            title="Toggle 3D Wind Cape on runner marker"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Wind size={12} aria-hidden="true" />
            Wind
          </button>
        </div>

        {/* Basemap Switch */}
        <div className="map-chip-group" role="group" aria-label="Basemap">
          {(['topo', 'satellite', 'slate'] as BasemapStyle[]).map((b) => (
            <button
              key={b}
              type="button"
              className={`map-chip ${config.basemap === b ? 'active' : ''}`}
              onClick={() => onChangeBasemap(b)}
            >
              {b === 'topo' ? 'Topo' : b === 'satellite' ? 'Sat' : 'Slate'}
            </button>
          ))}
        </div>

        {/* Show/Hide Deck */}
        <button
          type="button"
          className="btn"
          style={{ flexShrink: 0 }}
          onClick={onToggleDeck}
          aria-expanded={config.showDeck}
          title={config.showDeck ? 'Hide telemetry deck for scenic view' : 'Show telemetry deck'}
        >
          {config.showDeck ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
          {config.showDeck ? 'Deck' : 'Show Deck'}
        </button>
      </div>
    </div>
  );
}
