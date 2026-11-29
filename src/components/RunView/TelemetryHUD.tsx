import { HR_ZONE_COLORS } from '../../lib/colorScales';
import {
  formatClimbDensity,
  formatCompassDir,
  formatDistance,
  formatDuration,
  formatElevation,
  formatPaceFromSecKm,
  formatPaceFromSpeed,
  formatStride,
  formatWindSpeed,
} from '../../lib/format';
import type { ActivityBundle, StreamPoint, ViewConfig } from '../../types/intervals';

interface TelemetryHUDProps {
  point: StreamPoint | null;
  ghostPoint: StreamPoint | null;
  ghostDistanceM?: number | null;
  ghostPaceSecKm?: number | null;
  ghostIsWorkoutPlan?: boolean;
  bundle: ActivityBundle;
  config: ViewConfig;
}

export function TelemetryHUD({
  point,
  ghostPoint,
  ghostDistanceM,
  ghostPaceSecKm,
  ghostIsWorkoutPlan = false,
  bundle,
  config,
}: TelemetryHUDProps) {
  if (!point) return null;
  const { hud, units } = config;
  const zoneColor =
    point.hrZone != null ? HR_ZONE_COLORS[Math.min(6, Math.max(0, point.hrZone - 1))] : '#38bdf8';

  const zoneName =
    point.hrZone != null
      ? bundle.runSettings?.hr_zone_names?.[point.hrZone - 1] || `Zone ${point.hrZone}`
      : null;

  const ghostDeltaM =
    ghostDistanceM != null
      ? Math.round(point.d - ghostDistanceM)
      : ghostPoint != null
      ? Math.round(point.d - ghostPoint.d)
      : null;

  const activeTarget = bundle.plannedTargets.find(
    (t) => point.i >= t.startIndex && point.i <= t.endIndex
  );

  return (
    <aside className="hud-stack" aria-label="Live run telemetry HUD">
      {hud.pace && (
        <div className="hud-pill" style={{ '--hud-accent': 'var(--accent-blaze)' } as any}>
          <span className="hud-pill-label">Live Pace</span>
          <span className="hud-pill-val">{formatPaceFromSpeed(point.speed, units, false)}</span>
          <span className="hud-pill-sub">
            /{units === 'imperial' ? 'mi' : 'km'} · Avg {formatPaceFromSpeed(bundle.activity.average_speed, units, false)}
          </span>
        </div>
      )}

      {hud.gap && (
        <div className="hud-pill" style={{ '--hud-accent': 'var(--accent-cobalt)' } as any}>
          <span className="hud-pill-label">Grade-Adj Pace</span>
          <span className="hud-pill-val">{formatPaceFromSpeed(point.gapSpeed, units, false)}</span>
          <span className="hud-pill-sub">
            Avg GAP {formatPaceFromSpeed(bundle.activity.gap, units, false)}
          </span>
        </div>
      )}

      {hud.hr && (
        <div className="hud-pill" style={{ '--hud-accent': zoneColor } as any}>
          <span className="hud-pill-label">Heart Rate</span>
          <span className="hud-pill-val">
            {point.hr != null ? `${point.hr}` : '—'} <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>bpm</span>
          </span>
          <span className="hud-pill-sub" style={{ color: zoneColor }}>
            {point.hrZone ? `Z${point.hrZone} · ${zoneName}` : 'No HR zone'}
          </span>
        </div>
      )}

      {hud.elevation && (
        <div className="hud-pill" style={{ '--hud-accent': 'var(--accent-amber)' } as any}>
          <span className="hud-pill-label">Elevation</span>
          <span className="hud-pill-val">{formatElevation(point.alt, units)}</span>
          <span className="hud-pill-sub">
            Total {formatElevation(bundle.activity.total_elevation_gain, units, true)}
          </span>
        </div>
      )}

      {hud.grade && (
        <div
          className="hud-pill"
          style={{
            '--hud-accent':
              (point.grade ?? 0) > 2
                ? 'var(--accent-crimson)'
                : (point.grade ?? 0) < -2
                ? 'var(--accent-cobalt)'
                : 'var(--accent-sand)',
          } as any}
        >
          <span className="hud-pill-label">Gradient</span>
          <span className="hud-pill-val">
            {point.grade != null ? `${point.grade > 0 ? '+' : ''}${point.grade.toFixed(1)}%` : '—'}
          </span>
          <span className="hud-pill-sub">
            {formatClimbDensity(bundle.badges.elevationPerKm, units)} climb density
          </span>
        </div>
      )}

      {hud.cadence && (
        <div className="hud-pill" style={{ '--hud-accent': 'var(--accent-mint)' } as any}>
          <span className="hud-pill-label">Cadence</span>
          <span className="hud-pill-val">
            {point.cadence != null ? `${point.cadence}` : '—'}{' '}
            <span style={{ fontSize: '0.7rem', fontWeight: 500 }}>spm</span>
          </span>
          <span className="hud-pill-sub">Full-cycle steps/min</span>
        </div>
      )}

      {hud.stride && (
        <div className="hud-pill" style={{ '--hud-accent': '#a78bfa' } as any}>
          <span className="hud-pill-label">Stride Length</span>
          <span className="hud-pill-val">
            {point.stride != null ? formatStride(point.stride, units) : '—'}
          </span>
          <span className="hud-pill-sub">
            Avg {bundle.activity.average_stride ? formatStride(bundle.activity.average_stride, units) : '—'}
          </span>
        </div>
      )}

      {hud.watts && (
        <div className="hud-pill" style={{ '--hud-accent': '#fb7185' } as any}>
          <span className="hud-pill-label">Power</span>
          <span className="hud-pill-val">
            {point.watts != null ? `${point.watts} W` : '—'}
          </span>
          <span className="hud-pill-sub">Instant output</span>
        </div>
      )}

      {hud.wind && (
        <div
          className="hud-pill"
          style={{
            '--hud-accent':
              point.headwind == null
                ? 'var(--accent-sand)'
                : point.headwind >= 1.5
                ? 'var(--accent-crimson)'
                : point.headwind <= -1.5
                ? 'var(--accent-mint)'
                : 'var(--accent-cobalt)',
          } as any}
        >
          <span className="hud-pill-label">Wind</span>
          <span className="hud-pill-val" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span>{formatWindSpeed(point.windSpeed, units, false)}</span>
            <span style={{ fontSize: '0.68rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
              {units === 'imperial' ? 'mph' : 'km/h'} {formatCompassDir(point.windDeg)}
            </span>
            {point.windDeg != null && (
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  fontSize: '0.82rem',
                  transform: `rotate(${(point.windDeg + 180) % 360}deg)`,
                  color: 'var(--accent-sand)',
                }}
                title={`Blowing toward ${formatCompassDir((point.windDeg + 180) % 360)}`}
              >
                ↑
              </span>
            )}
          </span>
          <span className="hud-pill-sub">
            {point.headwind != null
              ? point.headwind >= 0.8
                ? `Headwind +${formatWindSpeed(point.headwind, units)}`
                : point.headwind <= -0.8
                ? `Tailwind ${formatWindSpeed(Math.abs(point.headwind), units)}`
                : 'Crosswind / Calm'
              : 'No wind data'}
            {point.windGust != null && point.windSpeed != null && point.windGust > point.windSpeed + 1.5
              ? ` · Gust ${formatWindSpeed(point.windGust, units, false)}`
              : ''}
          </span>
        </div>
      )}

      {hud.distanceTime && (
        <div className="hud-pill" style={{ '--hud-accent': 'var(--text-primary)' } as any}>
          <span className="hud-pill-label">Progress</span>
          <span className="hud-pill-val">{formatDistance(point.d, units)}</span>
          <span className="hud-pill-sub">
            {formatDuration(point.t)} / {formatDuration(bundle.activity.moving_time)}
          </span>
        </div>
      )}

      {hud.targetDelta && (
        <div
          className="hud-pill"
          style={{
            '--hud-accent':
              ghostDeltaM != null
                ? ghostDeltaM >= 0
                  ? 'var(--accent-mint)'
                  : 'var(--accent-crimson)'
                : 'var(--accent-amber)',
          } as any}
        >
          <span className="hud-pill-label">
            {activeTarget ? activeTarget.label.slice(0, 18) : 'Target / Ghost'}
          </span>
          <span className="hud-pill-val">
            {ghostDeltaM != null
              ? `${ghostDeltaM >= 0 ? '+' : ''}${
                  units === 'imperial' ? `${Math.round(ghostDeltaM * 3.28084)} ft` : `${ghostDeltaM} m`
                }`
              : activeTarget
              ? activeTarget.status
              : '—'}
          </span>
          <span className="hud-pill-sub">
            {activeTarget
              ? `${activeTarget.targetText}${
                  ghostIsWorkoutPlan && ghostPaceSecKm
                    ? ` · Ghost ${formatPaceFromSecKm(ghostPaceSecKm, units, false)}`
                    : ''
                }`
              : config.overlays.ghostPacer
              ? 'vs Ghost Pacer'
              : 'Enable Ghost Pacer'}
          </span>
        </div>
      )}
    </aside>
  );
}
