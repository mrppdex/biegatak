import { memo, useState } from 'react';
import {
  Activity,
  CloudRain,
  Footprints,
  HeartPulse,
  Plus,
  Target,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  formatCovariateForUnits,
  formatDistance,
  formatDistanceValue,
  formatPaceFromSecKm,
  formatTemperature,
  formatWindSpeedKmh,
} from '../../lib/format';
import type { CoachDashboardResponse } from '../../types/coach';
import type { UnitSystem } from '../../types/intervals';

interface CoachBriefingRailProps {
  className?: string;
  units?: UnitSystem;
  dashboard: CoachDashboardResponse | null;
  onAskPrompt: (prompt: string) => void;
  onAddMemory: (category: string, fact: string) => Promise<void>;
  onDeleteMemory: (id: number) => Promise<void>;
  onAckPeerNote?: (noteId: string) => Promise<void>;
}

type RailTab = 'readiness' | 'weather' | 'aerobic' | 'shoes' | 'memory';

function fmtPace(secKm: number | null | undefined, units: UnitSystem): string {
  return formatPaceFromSecKm(secKm, units);
}

function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const CoachBriefingRail = memo(function CoachBriefingRail({
  className = '',
  units = 'metric',
  dashboard,
  onAskPrompt,
  onAddMemory,
  onDeleteMemory,
  onAckPeerNote,
}: CoachBriefingRailProps) {
  const [tab, setTab] = useState<RailTab>('readiness');
  const [memCat, setMemCat] = useState('finding');
  const [memFact, setMemFact] = useState('');
  const [savingMem, setSavingMem] = useState(false);

  if (!dashboard) {
    return (
      <aside className={`coach-rail card ${className}`}>
        <div className="card-body mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
          Loading physiological telemetry…
        </div>
      </aside>
    );
  }

  const { readiness, efficiency, shoes, weather, upcomingEvents, memories, todayForecast, crossApp } = dashboard;
  const activeFieldworkNotes = crossApp?.activePeerNotes || [];
  const verdictPill =
    readiness.verdict === 'GREEN'
      ? 'pill-hit'
      : readiness.verdict === 'AMBER'
      ? 'pill-warn'
      : 'pill-hot';

  const handleMemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memFact.trim()) return;
    setSavingMem(true);
    try {
      await onAddMemory(memCat, memFact.trim());
      setMemFact('');
    } finally {
      setSavingMem(false);
    }
  };

  return (
    <aside className={`coach-rail card ${className}`} aria-label="Scientific Telemetry Briefing">
      <div className="coach-rail-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'readiness'}
          className={`coach-rail-tab ${tab === 'readiness' ? 'active' : ''}`}
          onClick={() => setTab('readiness')}
        >
          <HeartPulse size={13} />
          <span>Readiness</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'weather'}
          className={`coach-rail-tab ${tab === 'weather' ? 'active' : ''}`}
          onClick={() => setTab('weather')}
        >
          <CloudRain size={13} />
          <span>Plan &amp; Sky</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'aerobic'}
          className={`coach-rail-tab ${tab === 'aerobic' ? 'active' : ''}`}
          onClick={() => setTab('aerobic')}
        >
          <Target size={13} />
          <span>VDOT &amp; Lab</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'shoes'}
          className={`coach-rail-tab ${tab === 'shoes' ? 'active' : ''}`}
          onClick={() => setTab('shoes')}
        >
          <Footprints size={13} />
          <span>Shoes</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'memory'}
          className={`coach-rail-tab ${tab === 'memory' ? 'active' : ''}`}
          onClick={() => setTab('memory')}
        >
          <Activity size={13} />
          <span>Memory</span>
        </button>
      </div>

      <div className="coach-rail-body">
        {tab === 'readiness' && (
          <div className="coach-rail-stack">
            <div className="coach-rail-verdict-row">
              <div>
                <div className="card-eyebrow">As of {readiness.asOfDate}</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 600, marginTop: 2 }}>
                  Autonomic &amp; Load Status
                </div>
              </div>
              <span className={`pill ${verdictPill}`}>{readiness.verdict}</span>
            </div>

            <div className="coach-mini-grid">
              <div className="coach-mini-tile">
                <span className="kpi-label">HRV Today</span>
                <span className="coach-mini-val mono">
                  {readiness.hrv.todayMs ?? '—'} <small>ms</small>
                </span>
                <span className="coach-mini-sub">
                  60d: {readiness.hrv.mean60Ms ?? '—'} ± {readiness.hrv.sd60Ms ?? '—'} (n={readiness.hrv.n60})
                </span>
              </div>
              <div className="coach-mini-tile">
                <span className="kpi-label">7d ln(rMSSD)</span>
                <span className="coach-mini-val mono">
                  {readiness.hrv.lnMean7?.toFixed(2) ?? '—'}
                </span>
                <span className="coach-mini-sub">
                  SWC ≥ {readiness.hrv.swcLowLn?.toFixed(2) ?? '—'} · CV {readiness.hrv.lnCv7Pct ?? '—'}%
                </span>
              </div>
              <div className="coach-mini-tile">
                <span className="kpi-label">EWMA ACWR</span>
                <span className="coach-mini-val mono">{readiness.load.ewmaAcwrRun ?? '—'}</span>
                <span className="coach-mini-sub">
                  {readiness.load.ewmaAcwrStatus.replace('_', ' ')} · CTL {readiness.load.ctl ?? '—'}
                </span>
              </div>
              <div className="coach-mini-tile">
                <span className="kpi-label">Foster Monotony</span>
                <span className="coach-mini-val mono">{readiness.load.monotony7dRun ?? '—'}</span>
                <span className="coach-mini-sub">
                  Strain {readiness.load.strain7dRun ?? '—'} · RHR {readiness.rhr.todayBpm ?? '—'} bpm
                </span>
              </div>
            </div>

            <div className="coach-rail-note">
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {readiness.hrv.legacyRuleTriggered
                  ? `HRV Rule Triggered (${readiness.hrv.legacyLowDaysInLast3}/3 low days)`
                  : `HRV Rule Clear (${readiness.hrv.legacyLowDaysInLast3}/3 low days)`}
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', lineHeight: 1.45 }}>
                {readiness.recommendation}
              </div>
              {readiness.reasons.length > 0 && (
                <ul className="coach-rail-bullets">
                  {readiness.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
            </div>

            {activeFieldworkNotes.length > 0 && (
              <div className="coach-rail-section">
                <div className="card-eyebrow">Cross-Lab Coach Notes</div>
                {activeFieldworkNotes.map((note) => (
                  <div key={note.id} className="coach-rail-note" style={{ marginBottom: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className={`pill ${note.priority === 'high' ? 'pill-hot' : 'pill-warn'}`} style={{ fontSize: '0.62rem' }}>
                        {note.from_app.toUpperCase()} · {note.priority.toUpperCase()} · {note.category.replace('_', ' ')}
                      </span>
                      {onAckPeerNote && (
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: '0.66rem', padding: '0.15rem 0.45rem' }}
                          onClick={() => void onAckPeerNote(note.id)}
                        >
                          Acknowledge
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: '0.78rem', marginTop: 4, lineHeight: 1.4 }}>{note.message}</div>
                  </div>
                ))}
              </div>
            )}

            {todayForecast && (
              <div className="coach-rail-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="card-eyebrow">Pattern Lab Run Forecast ({todayForecast.date})</div>
                  <span
                    className={`pill ${
                      todayForecast.qualitySessionSuitability === 'green'
                        ? 'pill-hit'
                        : todayForecast.qualitySessionSuitability === 'amber'
                        ? 'pill-warn'
                        : 'pill-hot'
                    }`}
                    style={{ fontSize: '0.62rem' }}
                  >
                    Flow {todayForecast.predictedFlowIndex}/100
                  </span>
                </div>
                <div className="coach-rail-note" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <div className="mono" style={{ fontSize: '0.72rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      80% CI: {todayForecast.flowIndexCI80[0]}–{todayForecast.flowIndexCI80[1]}
                    </span>
                    <span>
                      HR:{' '}
                      {todayForecast.predictedHrResidualBpm >= 0
                        ? `-${todayForecast.predictedHrResidualBpm.toFixed(1)}`
                        : `+${Math.abs(todayForecast.predictedHrResidualBpm).toFixed(1)}`}{' '}
                      bpm
                    </span>
                  </div>
                  <div className="forecast-prob-bar" style={{ height: 7 }}>
                    <div
                      style={{ width: `${todayForecast.phenotypeProbabilities.flow}%`, background: '#2dd4a0' }}
                      title={`Flow: ${todayForecast.phenotypeProbabilities.flow}%`}
                    />
                    <div
                      style={{ width: `${todayForecast.phenotypeProbabilities.heavy_legs}%`, background: '#f5b041' }}
                      title={`Heavy Legs: ${todayForecast.phenotypeProbabilities.heavy_legs}%`}
                    />
                    <div
                      style={{ width: `${todayForecast.phenotypeProbabilities.forced}%`, background: '#f43f5e' }}
                      title={`Forced: ${todayForecast.phenotypeProbabilities.forced}%`}
                    />
                    <div
                      style={{ width: `${todayForecast.phenotypeProbabilities.depleted}%`, background: '#a78bfa' }}
                      title={`Depleted: ${todayForecast.phenotypeProbabilities.depleted}%`}
                    />
                  </div>
                  <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                    Most likely: <strong>{todayForecast.mostLikelyPhenotype.replace('_', ' ')}</strong> (
                    {todayForecast.phenotypeProbabilities[todayForecast.mostLikelyPhenotype]}%)
                    {todayForecast.topBoosters[0] && (
                      <span style={{ color: 'var(--accent-mint)' }}>
                        {' · '}+
                        {
                          formatCovariateForUnits(
                            todayForecast.topBoosters[0].unit,
                            units,
                            null,
                            todayForecast.topBoosters[0].shortLabel
                          ).shortLabel
                        }
                      </span>
                    )}
                    {todayForecast.topDrags[0] && (
                      <span style={{ color: 'var(--accent-crimson)' }}>
                        {' · '}-
                        {
                          formatCovariateForUnits(
                            todayForecast.topDrags[0].unit,
                            units,
                            null,
                            todayForecast.topDrags[0].shortLabel
                          ).shortLabel
                        }
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {readiness.recentCrossTraining48h.length > 0 && (
              <div className="coach-rail-section">
                <div className="card-eyebrow">Prior 48h Cross-Training</div>
                {readiness.recentCrossTraining48h.map((c) => (
                  <div key={c.id} className="coach-list-row">
                    <span>{c.name}</span>
                    <span className="mono" style={{ color: 'var(--accent-amber)' }}>
                      {c.type} · load {c.load}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="btn"
              onClick={() =>
                onAskPrompt(
                  `Evaluate today's readiness (${readiness.asOfDate}, HRV ${readiness.hrv.todayMs} ms, ACWR ${readiness.load.ewmaAcwrRun}) alongside my Pattern Lab Run Forecast (call get_today_run_forecast) and advise on my next planned workout.`
                )
              }
            >
              Plan Today with Readiness + Pattern Forecast
            </button>
          </div>
        )}

        {tab === 'weather' && (
          <div className="coach-rail-stack">
            <div className="coach-rail-section">
              <div className="card-eyebrow">
                {weather.locationName || dashboard.profile.location.name} Forecast (Open-Meteo)
              </div>
              {!weather.available ? (
                <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  {weather.error || 'Weather unavailable offline.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {weather.days.map((d) => (
                    <div key={d.date} className="coach-weather-row">
                      <div>
                        <strong>
                          {d.dayName} {d.date.slice(5)}
                        </strong>
                        <span className="mono" style={{ marginLeft: 6, fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          @{d.targetTime}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: '0.74rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <span>{d.tempC != null ? formatTemperature(d.tempC, units) : '—'}</span>
                        <span>
                          {d.precipMm != null && d.precipMm > 0
                            ? units === 'imperial'
                              ? `${(d.precipMm / 25.4).toFixed(2)}in`
                              : `${d.precipMm}mm`
                            : 'dry'}
                        </span>
                        <span style={{ color: d.gustAlert ? 'var(--accent-amber)' : 'var(--text-secondary)' }}>
                          <Wind size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                          {d.windGustsKmh != null ? formatWindSpeedKmh(d.windGustsKmh, units) : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="coach-rail-section">
              <div className="card-eyebrow">Upcoming Planned Workouts</div>
              {upcomingEvents.length === 0 && !(dashboard.orchestratedPlan?.sessions?.length) ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  No upcoming workouts cached. Click Sync to refresh.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: 260, overflowY: 'auto' }}>
                  {(dashboard.orchestratedPlan?.sessions ?? []).map((s) => (
                    <div key={`sz-${s.id}`} className="coach-event-row">
                      <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--accent-amber)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{s.date}</span>
                        <span className="pill pill-sztab" style={{ padding: '0.05rem 0.35rem', fontSize: '0.6rem' }}>
                          SZTAB
                        </span>
                      </div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{s.name}</div>
                      <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                        {s.distanceKm} km · {s.durationMin}m · {s.intensity.toUpperCase()}
                        {s.steps?.[0]?.targetValue ? ` · ${s.steps[0].targetValue}` : ''}
                      </div>
                    </div>
                  ))}
                  {upcomingEvents.map((ev) => (
                    <div key={ev.id} className="coach-event-row">
                      <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--accent-cobalt)' }}>
                        {ev.startDateLocal.slice(0, 16).replace('T', ' ')}
                      </div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{ev.name}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'aerobic' && (
          <div className="coach-rail-stack">
            <div className="coach-mini-grid">
              <div className="coach-mini-tile">
                <span className="kpi-label">Est. VDOT</span>
                <span className="coach-mini-val mono">{efficiency.vdot.current}</span>
                <span className="coach-mini-sub">
                  T-pace {fmtPace(efficiency.vdot.thresholdPaceSecKm, units)}
                </span>
              </div>
              <div className="coach-mini-tile">
                <span className="kpi-label">Pace @ ~145 bpm</span>
                <span className="coach-mini-val mono">
                  {fmtPace(efficiency.paceAt145.recentMeanSecKm, units)}
                </span>
                <span className="coach-mini-sub">
                  {efficiency.paceAt145.samples.length} qualifying runs
                </span>
              </div>
            </div>

            <div className="coach-rail-section">
              <div className="card-eyebrow">Goal Gap Analysis (Daniels VDOT)</div>
              {efficiency.vdot.goalGaps.map((g) => (
                <div key={g.distance} className="coach-list-row">
                  <div>
                    <strong>{g.distance}</strong>{' '}
                    <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      ({g.targetLabel})
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: '0.74rem', textAlign: 'right' }}>
                    <div>Pred {fmtTime(g.predictedTimeSec)}</div>
                    <div style={{ color: g.vdotGap > 3 ? 'var(--accent-amber)' : 'var(--accent-mint)' }}>
                      +{g.vdotGap} VDOT needed
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="coach-rail-section">
              <div className="card-eyebrow">28-Day 80/20 Polarization</div>
              <div className="coach-zone-bar">
                <div
                  style={{ width: `${efficiency.zoneDistribution28d.easyPct}%`, background: 'var(--accent-mint)' }}
                  title={`Easy Z1-Z2: ${efficiency.zoneDistribution28d.easyPct}%`}
                />
                <div
                  style={{ width: `${efficiency.zoneDistribution28d.greyPct}%`, background: 'var(--accent-amber)' }}
                  title={`Grey Z3: ${efficiency.zoneDistribution28d.greyPct}%`}
                />
                <div
                  style={{ width: `${efficiency.zoneDistribution28d.hardPct}%`, background: 'var(--accent-crimson)' }}
                  title={`Hard Z4+: ${efficiency.zoneDistribution28d.hardPct}%`}
                />
              </div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                Easy {efficiency.zoneDistribution28d.easyPct}% · Grey {efficiency.zoneDistribution28d.greyPct}% · Hard{' '}
                {efficiency.zoneDistribution28d.hardPct}%
              </div>
            </div>

            <div className="coach-rail-section">
              <div className="card-eyebrow">
                Pattern Lab Drivers (n={efficiency.patternLab.filteredRunCount})
              </div>
              {efficiency.patternLab.topDrivers.slice(0, 4).map((d) => {
                const rawUnit =
                  d.key === 'prev_48h_max_km' || /\bkm\b/i.test(d.label)
                    ? 'km'
                    : d.key === 'weather_temp' || /°C/.test(d.label)
                    ? '°C'
                    : d.key === 'wind_speed' || /\bm\/s\b/i.test(d.label)
                    ? 'm/s'
                    : '';
                const convLabel = formatCovariateForUnits(rawUnit, units, null, undefined, d.label).label;
                return (
                  <div key={d.key} className="coach-list-row">
                    <span style={{ fontSize: '0.76rem' }}>{convLabel}</span>
                    <span className="mono" style={{ fontSize: '0.72rem', color: d.partialRho >= 0 ? 'var(--accent-mint)' : 'var(--accent-crimson)' }}>
                      ρ={d.partialRho} (q={d.qValue})
                    </span>
                  </div>
                );
              })}
              {efficiency.patternLab.strengthLagHighlight && (
                <div style={{ fontSize: '0.74rem', color: 'var(--accent-amber)', marginTop: 4 }}>
                  {efficiency.patternLab.strengthLagHighlight}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'shoes' && (
          <div className="coach-rail-stack">
            <div className="card-eyebrow">Rotation Ledger (Baseline {shoes.baselineCutoffDate})</div>
            {shoes.shoes.map((s) => {
              const barColor =
                s.alertLevel === 'retire' || s.alertLevel === 'urgent'
                  ? 'var(--accent-crimson)'
                  : s.alertLevel === 'warn'
                  ? 'var(--accent-amber)'
                  : 'var(--accent-mint)';
              return (
                <div key={s.key} className="coach-shoe-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <strong style={{ fontSize: '0.82rem' }}>{s.name}</strong>
                    <span className="mono" style={{ fontSize: '0.74rem' }}>
                      {units === 'imperial'
                        ? `${formatDistanceValue(s.totalKm * 1000, units, 0)} / ${formatDistanceValue(s.limitKm * 1000, units, 0)} mi`
                        : `${s.totalKm} / ${s.limitKm} km`}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', margin: '2px 0 6px' }}>
                    {s.use}
                  </div>
                  <div className="coach-shoe-bar">
                    <div
                      style={{
                        width: `${Math.min(100, s.pctUsed)}%`,
                        background: barColor,
                      }}
                    />
                  </div>
                  <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    +{units === 'imperial' ? formatDistance(s.addedKm * 1000, units, 1) : `${s.addedKm} km`} since {shoes.baselineCutoffDate} ({s.runCount} runs) ·{' '}
                    {units === 'imperial' ? formatDistance(s.remainingKm * 1000, units, 0) : `${s.remainingKm} km`} left
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'memory' && (
          <div className="coach-rail-stack">
            <div className="card-eyebrow">Persistent Coach Memory</div>
            <form onSubmit={handleMemSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <select
                  aria-label="Memory category"
                  value={memCat}
                  onChange={(e) => setMemCat(e.target.value)}
                  className="coach-select-sm"
                >
                  <option value="finding">Finding</option>
                  <option value="constraint">Constraint</option>
                  <option value="goal">Goal</option>
                  <option value="injury">Injury</option>
                  <option value="preference">Preference</option>
                </select>
                <input
                  type="text"
                  aria-label="Memory fact"
                  value={memFact}
                  onChange={(e) => setMemFact(e.target.value)}
                  placeholder="Add fact for coach to remember…"
                  className="coach-input-sm"
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingMem}
                  aria-label="Save memory"
                  title="Save memory"
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              </div>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {memories.map((m) => (
                <div key={m.id} className="coach-memory-item">
                  <div>
                    <span className="pill pill-neutral" style={{ marginRight: 6, fontSize: '0.62rem' }}>
                      {m.category}
                    </span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{m.fact}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ height: 24, padding: '0 4px' }}
                    onClick={() => onDeleteMemory(m.id)}
                    aria-label="Delete memory"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
