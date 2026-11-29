import { useMemo, useState } from 'react';
import { CheckCircle2, Compass, Search } from 'lucide-react';
import {
  formatCadence,
  formatDateShort,
  formatDistance,
  formatDuration,
  formatElevation,
  formatPaceFromSpeed,
} from '../../lib/format';
import type { ActivitySummary, UnitSystem } from '../../types/intervals';

interface ActivityTableProps {
  activities: ActivitySummary[];
  units: UnitSystem;
  onSelectRun: (id: string) => void;
}

export function ActivityTable({ activities, units, onSelectRun }: ActivityTableProps) {
  const [query, setQuery] = useState('');
  const [onlyTargets, setOnlyTargets] = useState(false);
  const [limit, setLimit] = useState(40);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activities.filter((a) => {
      if (onlyTargets && a.paired_event_id == null && a.compliance == null) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        a.start_date_local.toLowerCase().includes(q)
      );
    });
  }, [activities, query, onlyTargets]);

  const visible = filtered.slice(0, limit);

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div className="card-title-group">
          <span className="card-eyebrow">Activity Log · Click Any Session for 3D God&apos;s Eye</span>
          <h2 className="card-title" id="activity-log-heading">
            Sessions ({filtered.length})
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: '1 1 260px', justifyContent: 'flex-end' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 180px', maxWidth: 280, minWidth: 0 }}>
            <Search
              size={14}
              aria-hidden="true"
              style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', pointerEvents: 'none' }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search runs, workouts, dates…"
              aria-label="Search activities"
              style={{
                minBlockSize: 'max(34px, var(--target-size))',
                padding: '0 0.75rem 0 2rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-canvas)',
                fontSize: '0.8rem',
                width: '100%',
              }}
            />
          </div>

          <button
            type="button"
            className={`btn ${onlyTargets ? 'btn-active' : ''}`}
            onClick={() => setOnlyTargets((v) => !v)}
          >
            <CheckCircle2 size={13} /> Planned Workouts Only
          </button>
        </div>
      </div>

      <div className="card-body" style={{ padding: 0 }}>
        {/* Responsive Table following modern-web-guidance `responsive-table` */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="activity-log-heading"
          className="table-wrapper"
        >
          <table className="data-table">
            <caption>Intervals.icu activity sessions</caption>
            <thead>
              <tr>
                <th>Session</th>
                <th>Date</th>
                <th>Distance</th>
                <th>Time</th>
                <th>Pace / GAP</th>
                <th>Elev Gain</th>
                <th>Avg / Max HR</th>
                <th>Cadence</th>
                <th>Load</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((act) => {
                const hasGps = act.stream_types?.includes('latlng');
                const comp = act.compliance != null ? Math.round(act.compliance) : null;
                return (
                  <tr
                    key={act.id}
                    className="clickable"
                    onClick={() => onSelectRun(act.id)}
                  >
                    <th scope="row">
                      <div className="activity-session-cell">
                        <Compass
                          size={13}
                          color={hasGps ? 'var(--accent-blaze)' : 'var(--text-muted)'}
                          style={{ flexShrink: 0 }}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {act.name}
                        </span>
                      </div>
                    </th>
                    <td data-label="Date" className="mono" style={{ color: 'var(--text-secondary)' }}>
                      {formatDateShort(act.start_date_local)}
                    </td>
                    <td data-label="Distance" className="mono" style={{ fontWeight: 600 }}>
                      {formatDistance(act.distance, units)}
                    </td>
                    <td data-label="Time" className="mono">
                      {formatDuration(act.moving_time)}
                    </td>
                    <td data-label="Pace / GAP" className="mono">
                      <span>{formatPaceFromSpeed(act.average_speed, units, false)}</span>
                      {act.gap ? (
                        <span style={{ color: 'var(--accent-cobalt)', marginLeft: 6, fontSize: '0.72rem' }}>
                          ({formatPaceFromSpeed(act.gap, units, false)})
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Elev Gain" className="mono" style={{ color: 'var(--accent-amber)' }}>
                      {formatElevation(act.total_elevation_gain, units, true)}
                    </td>
                    <td data-label="Avg / Max HR" className="mono">
                      {act.average_heartrate ? (
                        <>
                          <span>{Math.round(act.average_heartrate)}</span>
                          <span style={{ color: 'var(--text-muted)' }}>
                            /{act.max_heartrate ? Math.round(act.max_heartrate) : '—'}
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label="Cadence" className="mono" style={{ color: 'var(--text-secondary)' }}>
                      {formatCadence(act.average_cadence)}
                    </td>
                    <td data-label="Load" className="mono">
                      {act.icu_training_load != null ? Math.round(act.icu_training_load) : '—'}
                    </td>
                    <td data-label="Target">
                      {comp != null ? (
                        <span className={`pill ${comp >= 88 && comp <= 115 ? 'pill-hit' : 'pill-warn'}`}>
                          {comp}%
                        </span>
                      ) : act.race ? (
                        <span className="pill pill-hot">RACE</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtered.length > limit && (
          <div style={{ padding: '0.75rem', display: 'flex', justifyContent: 'center', borderTop: '1px solid var(--border-subtle)' }}>
            <button type="button" className="btn" onClick={() => setLimit((n) => n + 50)}>
              Load More Sessions ({filtered.length - limit} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
