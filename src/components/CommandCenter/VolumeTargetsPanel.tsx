import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Target } from 'lucide-react';
import { formatDateDay, formatDistance, formatDistanceValue, formatElevation } from '../../lib/format';
import type { ActivitySummary, CalendarEvent, RollupBucket, UnitSystem } from '../../types/intervals';

interface VolumeTargetsPanelProps {
  weekly: RollupBucket[];
  monthly: RollupBucket[];
  events: CalendarEvent[];
  activities: ActivitySummary[];
  units: UnitSystem;
  onSelectRun: (id: string) => void;
}

export function VolumeTargetsPanel({
  weekly,
  monthly,
  events,
  activities,
  units,
  onSelectRun,
}: VolumeTargetsPanelProps) {
  const [period, setPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [metric, setMetric] = useState<'distance' | 'elevation' | 'load'>('distance');

  const buckets = period === 'weekly' ? weekly : monthly;

  const actById = useMemo(() => {
    const m = new Map<string, ActivitySummary>();
    for (const a of activities) m.set(a.id, a);
    return m;
  }, [activities]);

  const maxVal = useMemo(() => {
    const vals = buckets.map((b) =>
      metric === 'distance' ? b.distance : metric === 'elevation' ? b.elevation : b.load
    );
    return Math.max(1, ...vals);
  }, [buckets, metric]);

  const workoutEvents = useMemo(
    () =>
      events
        .filter((e) => ['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C', 'TARGET'].includes(e.category))
        .slice(0, 8),
    [events]
  );

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title-group">
          <span className="card-eyebrow">Volume &amp; Intervals.icu Calendar</span>
          <h2 className="card-title">Load Rollups &amp; Planned Targets</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <div className="map-chip-group" style={{ background: 'var(--bg-canvas)' }}>
            <button
              type="button"
              className={`map-chip ${period === 'weekly' ? 'active' : ''}`}
              onClick={() => setPeriod('weekly')}
            >
              Weekly
            </button>
            <button
              type="button"
              className={`map-chip ${period === 'monthly' ? 'active' : ''}`}
              onClick={() => setPeriod('monthly')}
            >
              Monthly
            </button>
          </div>
          <div className="map-chip-group" style={{ background: 'var(--bg-canvas)' }}>
            {(['distance', 'elevation', 'load'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`map-chip ${metric === m ? 'active' : ''}`}
                onClick={() => setMetric(m)}
              >
                {m === 'distance' ? (units === 'metric' ? 'km' : 'mi') : m === 'elevation' ? 'Elev' : 'Load'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Bar Chart */}
        <div className="volume-bars-scroll" tabIndex={0} role="region" aria-label="Training volume bar chart">
          <div
            className="volume-bars-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, buckets.length)}, minmax(22px, 1fr))`,
            }}
          >
          {buckets.map((b, i) => {
            const raw = metric === 'distance' ? b.distance : metric === 'elevation' ? b.elevation : b.load;
            const pct = Math.max(4, Math.round((raw / maxVal) * 100));
            const label = b.week ? b.week.slice(5) : b.month ? b.month.slice(2) : '';
            const valText =
              metric === 'distance'
                ? `${formatDistanceValue(b.distance, units, 0)}`
                : metric === 'elevation'
                ? formatElevation(b.elevation, units)
                : `${Math.round(b.load)}`;
            const isLatest = i === buckets.length - 1;

            return (
              <div
                key={b.week || b.month || i}
                title={`${label}: ${valText} (${b.runs} runs)`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  height: '100%',
                  gap: 4,
                }}
              >
                <span className="mono" style={{ fontSize: '0.58rem', color: 'var(--text-muted)' }}>
                  {isLatest || i % 3 === 0 ? valText : ''}
                </span>
                <div
                  style={{
                    width: '100%',
                    height: `${pct}%`,
                    minHeight: 4,
                    borderRadius: '4px 4px 2px 2px',
                    background: isLatest
                      ? 'linear-gradient(180deg, var(--accent-blaze), #b53a14)'
                      : 'linear-gradient(180deg, rgba(56,189,248,0.72), rgba(56,189,248,0.28))',
                  }}
                />
                <span className="mono" style={{ fontSize: '0.56rem', color: 'var(--text-muted)' }}>
                  {i % 2 === 0 ? label : ''}
                </span>
              </div>
            );
          })}
          </div>
        </div>

        {/* Planned Workouts & Targets from Intervals.icu */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '0.5rem',
            }}
          >
            <span className="card-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Target size={12} /> Intervals.icu Planned Workouts &amp; Compliance
            </span>
            <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
              {events.filter((e) => e.category === 'WORKOUT').length} scheduled
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: 205, overflowY: 'auto' }}>
            {workoutEvents.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                No planned workouts or races found in your Intervals.icu calendar window.
              </div>
            ) : (
              workoutEvents.map((ev) => {
                const paired = ev.paired_activity_id ? actById.get(ev.paired_activity_id) : null;
                const comp = paired?.compliance != null ? Math.round(paired.compliance) : null;
                const isHit = comp != null && comp >= 88 && comp <= 115;

                return (
                  <button
                    key={ev.id}
                    type="button"
                    disabled={!ev.paired_activity_id}
                    onClick={() => ev.paired_activity_id && onSelectRun(ev.paired_activity_id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.65rem',
                      width: '100%',
                      minBlockSize: 'var(--target-size)',
                      textAlign: 'left',
                      padding: '0.5rem 0.65rem',
                      borderRadius: 8,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      cursor: ev.paired_activity_id ? 'pointer' : 'default',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {ev.name || ev.category}
                      </div>
                      <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-muted)', display: 'flex', gap: 8 }}>
                        <span>
                          <Calendar size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                          {formatDateDay(ev.start_date_local)}
                        </span>
                        {ev.workout_doc?.distance ? (
                          <span>Plan {formatDistance(ev.workout_doc.distance, units, 1)}</span>
                        ) : null}
                      </div>
                    </div>

                    {comp != null ? (
                      <span className={`pill ${isHit ? 'pill-hit' : 'pill-warn'}`}>
                        <CheckCircle2 size={11} /> {comp}%
                      </span>
                    ) : ev.paired_activity_id ? (
                      <span className="pill pill-cool">Completed</span>
                    ) : (
                      <span className="pill pill-neutral">Planned</span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
