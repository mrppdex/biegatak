import { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ChevronDown, ChevronUp, Target } from 'lucide-react';
import { getSnapshotOrchestratedPlan } from '../../data/snapshotCoach';
import { formatDateDay, formatDistance, formatDistanceValue, formatElevation } from '../../lib/format';
import type { ActivitySummary, CalendarEvent, RollupBucket, UnitSystem } from '../../types/intervals';

interface PlannedWorkoutStepView {
  label: string;
  durationText?: string;
  targetText?: string;
}

interface PlannedWorkoutItem {
  id: string;
  date: string;
  name: string;
  typeLabel: string;
  distanceMeters?: number | null;
  durationMin?: number | null;
  targetSummary?: string | null;
  description?: string | null;
  pairedActivityId?: string | null;
  compliance: number | null;
  isSztab: boolean;
  steps: PlannedWorkoutStepView[];
}

const MODALITY_LABELS: Record<string, string> = {
  run_easy: 'Easy Run',
  run_threshold: 'Threshold',
  run_intervals: 'Intervals',
  run_long: 'Long Run',
  trail_run: 'Trail Run',
  recovery: 'Recovery',
};

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function extractPaceOrHrFromText(text?: string | null): string | null {
  if (!text) return null;
  const paceMatch = text.match(/\b\d:\d{2}(?:-\d:\d{2})?\s*\/km\b/i);
  const hrMatch = text.match(/\b\d{2,3}(?:-\d{2,3})?\s*%\s*LTHR\b/i);
  const parts = [paceMatch?.[0], hrMatch?.[0]].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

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
  const [workoutFilter, setWorkoutFilter] = useState<'upcoming' | 'all' | 'completed'>('upcoming');
  const [expandedWorkoutId, setExpandedWorkoutId] = useState<string | null>(null);
  const [orchestratedPlan, setOrchestratedPlan] = useState(() => getSnapshotOrchestratedPlan());

  useEffect(() => {
    const sync = () => setOrchestratedPlan(getSnapshotOrchestratedPlan());
    window.addEventListener('storage', sync);
    window.addEventListener('biegatak:coach-store-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('biegatak:coach-store-updated', sync);
    };
  }, []);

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

  const todayIso = getLocalTodayIso();

  const plannedWorkouts = useMemo<PlannedWorkoutItem[]>(() => {
    const byDate = new Map<string, PlannedWorkoutItem[]>();

    for (const ev of events) {
      if (!['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C', 'TARGET'].includes(ev.category)) continue;
      const date = String(ev.start_date_local || '').slice(0, 10);
      const paired = ev.paired_activity_id ? actById.get(ev.paired_activity_id) : null;
      const comp = paired?.compliance != null ? Math.round(paired.compliance) : null;
      const doc = ev.workout_doc;
      const rawSteps = Array.isArray(doc?.steps) ? doc.steps : [];
      const steps: PlannedWorkoutStepView[] = rawSteps.map((st: any) => {
        const durSec = Number(st?.duration ?? 0);
        const distM = Number(st?.distance ?? 0);
        const durationText =
          durSec > 0
            ? durSec < 60
              ? `${Math.round(durSec)}s`
              : `${Math.round(durSec / 60)}m`
            : distM > 0
              ? `${(distM / 1000).toFixed(2)} km`
              : undefined;
        const targetText = [st?.pace, st?.hr, st?.target].filter(Boolean).join(' · ') || undefined;
        return {
          label: String(st?.text || st?.name || st?.description || 'Workout step').trim(),
          durationText,
          targetText,
        };
      });

      const durMin = doc?.duration && Number(doc.duration) > 0 ? Math.round(Number(doc.duration) / 60) : null;
      const targetSummary =
        ev.target ||
        steps.find((s) => Boolean(s.targetText))?.targetText ||
        extractPaceOrHrFromText(ev.description || doc?.description);

      const item: PlannedWorkoutItem = {
        id: String(ev.id),
        date,
        name: ev.name || ev.category,
        typeLabel: ev.type || ev.category,
        distanceMeters: doc?.distance ?? null,
        durationMin: durMin,
        targetSummary,
        description: ev.description || doc?.description || null,
        pairedActivityId: ev.paired_activity_id ?? null,
        compliance: comp,
        isSztab: false,
        steps,
      };
      const arr = byDate.get(date) ?? [];
      arr.push(item);
      byDate.set(date, arr);
    }

    if (orchestratedPlan?.orchestratedBy === 'sztab' && Array.isArray(orchestratedPlan.sessions)) {
      for (const s of orchestratedPlan.sessions) {
        const steps: PlannedWorkoutStepView[] = (s.steps ?? []).map((st) => ({
          label: st.label,
          durationText: st.durationMin ? `${st.durationMin}m` : st.distanceKm ? `${st.distanceKm} km` : undefined,
          targetText: st.targetValue,
        }));
        const targetSummary =
          steps.find((st) => Boolean(st.targetText))?.targetText ||
          (s.intensity === 'high' ? '94-100% LTHR' : '72-88% LTHR');
        const szItem: PlannedWorkoutItem = {
          id: `sztab-${s.id}`,
          date: s.date,
          name: s.name,
          typeLabel: MODALITY_LABELS[s.modality] ?? s.modality,
          distanceMeters: Math.round(s.distanceKm * 1000),
          durationMin: s.durationMin,
          targetSummary,
          description: s.rationale || s.description,
          pairedActivityId: null,
          compliance: null,
          isSztab: true,
          steps,
        };
        const existing = byDate.get(s.date);
        if (existing && existing.length > 0 && !existing[0].pairedActivityId) {
          existing[0] = {
            ...existing[0],
            name: szItem.name,
            typeLabel: szItem.typeLabel,
            distanceMeters: szItem.distanceMeters ?? existing[0].distanceMeters,
            durationMin: szItem.durationMin ?? existing[0].durationMin,
            targetSummary: szItem.targetSummary || existing[0].targetSummary,
            description: szItem.description || existing[0].description,
            isSztab: true,
            steps: szItem.steps.length > 0 ? szItem.steps : existing[0].steps,
          };
        } else {
          byDate.set(s.date, [...(existing ?? []), szItem]);
        }
      }
    }

    return Array.from(byDate.values())
      .flat()
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [events, actById, orchestratedPlan]);

  const todayWorkouts = useMemo(
    () => plannedWorkouts.filter((w) => w.date === todayIso),
    [plannedWorkouts, todayIso],
  );

  const upcomingWorkouts = useMemo(
    () => plannedWorkouts.filter((w) => w.date >= todayIso && !w.pairedActivityId),
    [plannedWorkouts, todayIso],
  );

  const completedWorkouts = useMemo(
    () =>
      plannedWorkouts
        .filter((w) => Boolean(w.pairedActivityId) || w.compliance != null)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [plannedWorkouts],
  );

  const visibleWorkouts = useMemo(() => {
    if (workoutFilter === 'upcoming') return upcomingWorkouts;
    if (workoutFilter === 'completed') return completedWorkouts;
    return plannedWorkouts;
  }, [workoutFilter, upcomingWorkouts, completedWorkouts, plannedWorkouts]);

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
              flexWrap: 'wrap',
              gap: '0.5rem',
              marginBottom: '0.6rem',
            }}
          >
            <span className="card-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Target size={12} /> Intervals.icu Planned Workouts &amp; Compliance
            </span>
            <div className="map-chip-group" style={{ background: 'var(--bg-canvas)' }}>
              <button
                type="button"
                className={`map-chip ${workoutFilter === 'upcoming' ? 'active' : ''}`}
                onClick={() => setWorkoutFilter('upcoming')}
              >
                Today &amp; Upcoming ({upcomingWorkouts.length})
              </button>
              <button
                type="button"
                className={`map-chip ${workoutFilter === 'all' ? 'active' : ''}`}
                onClick={() => setWorkoutFilter('all')}
              >
                All ({plannedWorkouts.length})
              </button>
              <button
                type="button"
                className={`map-chip ${workoutFilter === 'completed' ? 'active' : ''}`}
                onClick={() => setWorkoutFilter('completed')}
              >
                Completed ({completedWorkouts.length})
              </button>
            </div>
          </div>

          {/* Pinned Today's Workout Card */}
          <div
            style={{
              marginBottom: '0.65rem',
              padding: '0.65rem 0.8rem',
              borderRadius: 10,
              border: '1px solid rgba(245, 158, 11, 0.42)',
              background: 'rgba(245, 158, 11, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--accent-amber)' }}>
                PLANNED TODAY · {todayIso}
              </span>
              {todayWorkouts[0]?.isSztab && (
                <span className="pill pill-sztab" style={{ padding: '0.08rem 0.45rem', fontSize: '0.62rem' }}>
                  SZTAB
                </span>
              )}
            </div>
            {todayWorkouts.length > 0 ? (
              todayWorkouts.map((tw) => (
                <div key={`pinned-${tw.id}`} style={{ marginTop: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.84rem' }}>{tw.name}</strong>
                    <span className="pill pill-neutral" style={{ padding: '0.06rem 0.4rem', fontSize: '0.64rem' }}>
                      {tw.typeLabel}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {tw.distanceMeters ? <span>{formatDistance(tw.distanceMeters, units, 1)}</span> : null}
                    {tw.durationMin ? <span>{tw.durationMin}m</span> : null}
                    {tw.targetSummary ? <span>Target: {tw.targetSummary}</span> : null}
                  </div>
                  {tw.steps.length > 0 && (
                    <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      {tw.steps.slice(0, 4).map((st, idx) => `${idx + 1}. ${st.label}${st.durationText ? ` (${st.durationText})` : ''}${st.targetText ? ` @ ${st.targetText}` : ''}`).join(' → ')}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div style={{ marginTop: 4, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                No run scheduled today.
                {upcomingWorkouts[0] ? (
                  <span className="mono" style={{ marginLeft: 6, color: 'var(--text-muted)' }}>
                    Next: {upcomingWorkouts[0].date} — {upcomingWorkouts[0].name}
                    {upcomingWorkouts[0].distanceMeters
                      ? ` (${formatDistance(upcomingWorkouts[0].distanceMeters, units, 1)})`
                      : ''}
                  </span>
                ) : null}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: 340, overflowY: 'auto' }}>
            {visibleWorkouts.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                No planned workouts or races found for this filter.
              </div>
            ) : (
              visibleWorkouts.map((w) => {
                const isHit = w.compliance != null && w.compliance >= 88 && w.compliance <= 115;
                const isExpanded = expandedWorkoutId === w.id;
                const isToday = w.date === todayIso;

                return (
                  <div
                    key={`${w.id}-${w.date}`}
                    style={{
                      borderRadius: 8,
                      background: isToday ? 'rgba(245, 158, 11, 0.06)' : 'var(--bg-elevated)',
                      border: isToday ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid var(--border-subtle)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedWorkoutId(isExpanded ? null : w.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.65rem',
                        width: '100%',
                        minBlockSize: 'var(--target-size)',
                        textAlign: 'left',
                        padding: '0.5rem 0.65rem',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {w.isSztab && (
                            <span className="pill pill-sztab" style={{ padding: '0.06rem 0.4rem', fontSize: '0.6rem' }}>
                              SZTAB
                            </span>
                          )}
                          {isToday && (
                            <span className="pill pill-warn" style={{ padding: '0.06rem 0.4rem', fontSize: '0.6rem' }}>
                              TODAY
                            </span>
                          )}
                          <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                            {w.name}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-muted)', display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                          <span>
                            <Calendar size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                            {formatDateDay(w.date)}
                          </span>
                          <span>{w.typeLabel}</span>
                          {w.distanceMeters ? <span>{formatDistance(w.distanceMeters, units, 1)}</span> : null}
                          {w.durationMin ? <span>{w.durationMin}m</span> : null}
                          {w.targetSummary ? <span>{w.targetSummary}</span> : null}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {w.compliance != null ? (
                          <span className={`pill ${isHit ? 'pill-hit' : 'pill-warn'}`}>
                            <CheckCircle2 size={11} /> {w.compliance}%
                          </span>
                        ) : w.pairedActivityId ? (
                          <span className="pill pill-cool">Completed</span>
                        ) : (
                          <span className="pill pill-neutral">Planned</span>
                        )}
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </div>
                    </button>

                    {isExpanded && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          padding: '0.55rem 0.65rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.4rem',
                          fontSize: '0.75rem',
                        }}
                      >
                        {w.description && (
                          <div style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                            {w.description}
                          </div>
                        )}
                        {w.steps.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {w.steps.map((st, idx) => (
                              <div
                                key={idx}
                                className="mono"
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  fontSize: '0.68rem',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                <span>
                                  {idx + 1}. {st.label}
                                </span>
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {[st.durationText, st.targetText].filter(Boolean).join(' · ')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {w.pairedActivityId && (
                          <div>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ height: 26, padding: '0 0.55rem', fontSize: '0.7rem' }}
                              onClick={() => onSelectRun(w.pairedActivityId!)}
                            >
                              Open Completed Run
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
