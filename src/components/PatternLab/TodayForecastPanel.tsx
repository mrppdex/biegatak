import {
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  CloudRain,
  Compass,
  Flame,
  Info,
  Sparkles,
  TrendingDown,
  Wind,
} from 'lucide-react';
import {
  formatCovariateForUnits,
  formatDateShort,
  formatDistance,
  formatPatternTextForUnits,
  formatTemperature,
  formatWindSpeed,
} from '../../lib/format';
import type { UnitSystem } from '../../types/intervals';
import type { RunPhenotype, TodayRunForecast } from '../../types/patterns';
import { PHENOTYPE_META } from './PhenotypeTimeline';
import { TermTip } from './TermTip';

interface TodayForecastPanelProps {
  forecast: TodayRunForecast | null;
  units?: UnitSystem;
  dayMode: 'today' | 'tomorrow';
  onChangeDayMode: (mode: 'today' | 'tomorrow') => void;
  selectedHour: number | null;
  onChangeHour: (hour: number | null) => void;
  loadingForecast?: boolean;
  onSelectRun: (id: string) => void;
  onOpen3DRun: (id: string) => void;
  onPlanWithCoach: (date: string) => void;
}

const OUTLOOK_META: Record<
  TodayRunForecast['outlook'],
  { label: string; pillClass: string; color: string }
> = {
  prime: { label: 'Prime Flow Window', pillClass: 'pill-hit', color: 'var(--accent-mint)' },
  favorable: { label: 'Favorable', pillClass: 'pill-hit', color: 'var(--accent-mint)' },
  neutral: { label: 'Baseline / Steady', pillClass: 'pill-cool', color: 'var(--accent-cobalt)' },
  caution: { label: 'Caution · Elevated Cost', pillClass: 'pill-warn', color: 'var(--accent-amber)' },
  strained: { label: 'Strained · Keep Easy', pillClass: 'pill-hot', color: 'var(--accent-crimson)' },
};

const SUITABILITY_META: Record<
  TodayRunForecast['qualitySessionSuitability'],
  { label: string; pillClass: string }
> = {
  green: { label: 'Quality Ready: GREEN', pillClass: 'pill-hit' },
  amber: { label: 'Quality: AMBER (Cap Effort)', pillClass: 'pill-warn' },
  red: { label: 'Quality: RED (Easy / Rest)', pillClass: 'pill-hot' },
};

const PHENOTYPE_ORDER: RunPhenotype[] = ['flow', 'heavy_legs', 'forced', 'depleted'];

export function TodayForecastPanel({
  forecast,
  units = 'metric',
  dayMode,
  onChangeDayMode,
  selectedHour,
  onChangeHour,
  loadingForecast = false,
  onSelectRun,
  onOpen3DRun,
  onPlanWithCoach,
}: TodayForecastPanelProps) {
  if (!forecast) {
    return (
      <section className="card" aria-label="Current-day run forecast">
        <div className="card-header">
          <div className="card-title-group">
            <span className="card-eyebrow">
              <TermTip term="run_forecast">Out-of-Sample Run Forecast</TermTip>
            </span>
            <h2 className="card-title">Today&apos;s Run Prediction</h2>
          </div>
        </div>
        <div className="card-body" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          Need at least 10 prior runs in the database to generate an out-of-sample pre-run forecast.
        </div>
      </section>
    );
  }

  const outlook = OUTLOOK_META[forecast.outlook];
  const suit = SUITABILITY_META[forecast.qualitySessionSuitability];
  const mostLikely = PHENOTYPE_META[forecast.mostLikelyPhenotype];
  const topDrivers = forecast.drivers.slice(0, 7);
  const maxBar = Math.max(0.22, ...topDrivers.map((d) => Math.abs(d.shap)));

  return (
    <section
      className="card"
      aria-label="Current-day run forecast"
      style={{
        borderColor: `${outlook.color}44`,
        opacity: loadingForecast ? 0.8 : 1,
        transition: 'opacity 0.15s',
      }}
    >
      <div className="card-header" style={{ flexWrap: 'wrap', background: 'rgba(255, 255, 255, 0.015)' }}>
        <div className="card-title-group">
          <span className="card-eyebrow">
            <TermTip term="run_forecast">Out-of-Sample Pre-Run Forecast</TermTip> ·{' '}
            <TermTip term="loocv_r2">LOOCV R² {Math.round(forecast.flowModelLoocvR2 * 100)}%</TermTip> (n=
            {forecast.trainingRunCount})
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h2 className="card-title">
              {dayMode === 'tomorrow' ? "Tomorrow's Run Forecast" : "Today's Run Forecast"} ·{' '}
              <span className="mono" style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
                {formatDateShort(forecast.date)}
              </span>
            </h2>
            {forecast.plannedEvent && (
              <span className="pill pill-cool" style={{ fontSize: '0.7rem' }}>
                <Calendar size={11} />
                {forecast.plannedEvent.name}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <div role="group" aria-label="Forecast day" className="toolbar-group">
            <button
              type="button"
              className="toolbar-btn"
              aria-pressed={dayMode === 'today'}
              onClick={() => onChangeDayMode('today')}
            >
              Today
            </button>
            <button
              type="button"
              className="toolbar-btn"
              aria-pressed={dayMode === 'tomorrow'}
              onClick={() => onChangeDayMode('tomorrow')}
            >
              Tomorrow
            </button>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem' }}>
            <Clock size={13} color="var(--text-muted)" />
            <select
              aria-label="Simulated run start hour"
              value={selectedHour === null ? '' : String(selectedHour)}
              onChange={(e) => {
                const v = e.target.value;
                onChangeHour(v === '' ? null : Number(v));
              }}
              style={{
                minBlockSize: 'max(30px, var(--target-size))',
                maxWidth: '100%',
                borderRadius: 6,
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-canvas)',
                padding: '0 0.45rem',
                fontSize: '0.72rem',
              }}
            >
              <option value="">Default ({String(Math.floor(forecast.startHour)).padStart(2, '0')}:{String(Math.round((forecast.startHour % 1) * 60)).padStart(2, '0')})</option>
              {forecast.availableHourOptions.map((opt) => (
                <option key={`${opt.hour}-${opt.label}`} value={String(opt.hour)}>
                  {opt.label}
                  {opt.tempC !== null ? ` · ${formatTemperature(opt.tempC, units)}` : ''}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onPlanWithCoach(forecast.date)}
          >
            <Bot size={14} />
            Plan with AI Coach
          </button>
        </div>
      </div>

      <div className="card-body forecast-grid">
        {/* Left Column: Predicted Flow, Phenotype Probabilities, Guidance & Observed Check */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          {/* Hero Metrics Row */}
          <div
            style={{
              padding: '0.85rem 0.95rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: `1px solid ${outlook.color}44`,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span className={`pill ${outlook.pillClass}`}>{outlook.label}</span>
              <span className={`pill ${suit.pillClass}`}>{suit.label}</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <div style={{ padding: '0.55rem 0.7rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
                <div className="kpi-label">
                  <TermTip term="flow_index">Predicted Flow</TermTip>
                </div>
                <div className="mono" style={{ fontSize: '1.45rem', fontWeight: 700, color: outlook.color }}>
                  {forecast.predictedFlowIndex}{' '}
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 500 }}>/ 100</span>
                </div>
                <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                  <TermTip term="prediction_interval">80% CI</TermTip>: {forecast.flowIndexCI80[0]}–{forecast.flowIndexCI80[1]} ({forecast.predictedFlowScore >= 0 ? '+' : ''}
                  {forecast.predictedFlowScore.toFixed(2)}σ)
                </div>
              </div>

              <div style={{ padding: '0.55rem 0.7rem', borderRadius: 6, background: 'var(--bg-canvas)' }}>
                <div className="kpi-label">
                  <TermTip term="hr_vs_expected">Expected HR Shift</TermTip>
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 700,
                    color:
                      forecast.predictedHrResidualBpm >= 0.3
                        ? 'var(--accent-mint)'
                        : forecast.predictedHrResidualBpm <= -0.3
                        ? 'var(--accent-crimson)'
                        : 'var(--text-primary)',
                  }}
                >
                  {forecast.predictedHrResidualBpm >= 0
                    ? `-${forecast.predictedHrResidualBpm.toFixed(1)}`
                    : `+${Math.abs(forecast.predictedHrResidualBpm).toFixed(1)}`}{' '}
                  <span style={{ fontSize: '0.72rem', fontWeight: 500 }}>bpm</span>
                </div>
                <div className="mono" style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                  {forecast.predictedHrResidualBpm >= 0.3
                    ? 'Cooler / easier than normal'
                    : forecast.predictedHrResidualBpm <= -0.3
                    ? 'Higher cardiac cost expected'
                    : 'Near baseline HR cost'}
                </div>
              </div>
            </div>

            {/* 4-State Phenotype Probability Distribution */}
            <div>
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.66rem',
                  color: 'var(--text-muted)',
                  marginBottom: 4,
                }}
              >
                <span>4-State Outcome Odds</span>
                <span style={{ color: mostLikely.color, fontWeight: 700 }}>
                  Most Likely: {mostLikely.label} ({forecast.phenotypeProbabilities[forecast.mostLikelyPhenotype]}%)
                </span>
              </div>
              <div className="forecast-prob-bar" role="img" aria-label="Phenotype probability breakdown">
                {PHENOTYPE_ORDER.map((ph) => (
                  <div
                    key={ph}
                    style={{
                      width: `${forecast.phenotypeProbabilities[ph]}%`,
                      background: PHENOTYPE_META[ph].color,
                    }}
                    title={`${PHENOTYPE_META[ph].label}: ${forecast.phenotypeProbabilities[ph]}%`}
                  />
                ))}
              </div>
              <div className="forecast-pheno-grid">
                {PHENOTYPE_ORDER.map((ph) => {
                  const meta = PHENOTYPE_META[ph];
                  const pct = forecast.phenotypeProbabilities[ph];
                  const isTop = ph === forecast.mostLikelyPhenotype;
                  return (
                    <div
                      key={ph}
                      className="mono"
                      style={{
                        fontSize: '0.65rem',
                        padding: '0.25rem 0.35rem',
                        borderRadius: 5,
                        background: isTop ? `${meta.color}1e` : 'rgba(244,239,230,0.03)',
                        border: `1px solid ${isTop ? `${meta.color}55` : 'transparent'}`,
                      }}
                    >
                      <div style={{ color: meta.color, fontWeight: 700 }}>{pct}%</div>
                      <div style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {meta.label.split(' ')[0]}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Completed Today Comparison (when user already ran today) */}
          {forecast.status === 'completed_today' && forecast.completedRunOnDate && (
            <div
              style={{
                padding: '0.7rem 0.85rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.32)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--accent-cobalt)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <CheckCircle2 size={13} />
                  OBSERVED TODAY (HELD OUT OF MODEL)
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 26, fontSize: '0.68rem', padding: '0 0.5rem' }}
                    onClick={() => onSelectRun(forecast.completedRunOnDate!.id)}
                  >
                    Inspect Waterfall
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 26, fontSize: '0.68rem', padding: '0 0.5rem' }}
                    onClick={() => onOpen3DRun(forecast.completedRunOnDate!.id)}
                  >
                    <Compass size={11} /> 3D
                  </button>
                </div>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-primary)' }}>
                <strong>{forecast.completedRunOnDate.name}</strong> ({formatDistance(forecast.completedRunOnDate.distanceKm * 1000, units)} ·{' '}
                {forecast.completedRunOnDate.avgHr} bpm)
              </div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                Actual Flow: <strong>{forecast.completedRunOnDate.flowIndex}/100</strong> (
                {PHENOTYPE_META[forecast.completedRunOnDate.phenotype].label}) vs Pre-Run Prediction:{' '}
                <strong>{forecast.predictedFlowIndex}/100</strong> (80% CI {forecast.flowIndexCI80[0]}–
                {forecast.flowIndexCI80[1]})
              </div>
            </div>
          )}

          {/* Planning Guidance + Context Metadata */}
          <div
            style={{
              padding: '0.75rem 0.85rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
            }}
          >
            <div style={{ fontSize: '0.8rem', lineHeight: 1.48, color: 'var(--text-primary)' }}>
              {formatPatternTextForUnits(forecast.planningGuidance, units)}
            </div>

            <div className="mono" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.67rem', color: 'var(--text-secondary)' }}>
              <span className="pill pill-neutral" style={{ fontSize: '0.65rem' }}>
                Context: {forecast.precedingContext.label} ({forecast.precedingContext.historicalFlowPct}% Flow, n=
                {forecast.precedingContext.historicalN})
              </span>
              {forecast.weatherUsed.tempC !== null && (
                <span className="pill pill-neutral" style={{ fontSize: '0.65rem' }}>
                  <CloudRain size={10} />
                  {formatTemperature(forecast.weatherUsed.tempC, units, 1)}
                  {forecast.weatherUsed.windSpeedMs !== null && (
                    <>
                      {' · '}
                      <Wind size={10} /> {formatWindSpeed(forecast.weatherUsed.windSpeedMs, units)}
                    </>
                  )}
                </span>
              )}
              <span className="pill pill-neutral" style={{ fontSize: '0.65rem' }}>
                <Info size={10} />
                {forecast.availableCovariatesCount}/{forecast.eligibleCovariatesCount} covariates ({forecast.confidenceTier} conf)
              </span>
            </div>

            {forecast.missingCovariates.length > 0 && (
              <div className="mono" style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                Not yet recorded for {forecast.date}: {forecast.missingCovariates.slice(0, 5).join(', ')}
                {forecast.missingCovariates.length > 5 ? ` +${forecast.missingCovariates.length - 5} more` : ''}
              </div>
            )}
            {forecast.fallbackNote && (
              <div className="mono" style={{ fontSize: '0.64rem', color: 'var(--accent-amber)' }}>
                {forecast.fallbackNote}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Shapley Drivers + Active CART Rules + Nearest Historical Twins */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {/* Shapley Force Bars */}
          <div className="shap-driver-list">
            <div
              className="mono"
              style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.67rem', color: 'var(--text-muted)' }}
            >
              <span>
                <TermTip term="shapley">Pre-Run Shapley Drivers</TermTip>
              </span>
              <span>Expected Shift (← Drag / Boost →)</span>
            </div>

            {topDrivers.length === 0 ? (
              <div style={{ padding: '0.75rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                No active covariates recorded yet for this date.
              </div>
            ) : (
              topDrivers.map((d) => {
                const pct = Math.min(48, (Math.abs(d.shap) / maxBar) * 46);
                const isPos = d.shap >= 0;
                const convVal = formatCovariateForUnits(d.unit, units, d.value, d.shortLabel);
                const convAvg = formatCovariateForUnits(d.unit, units, d.baselineMean, d.shortLabel);
                return (
                  <div key={d.key} className="shap-driver-row">
                    <div className="shap-driver-label">
                      <div style={{ fontSize: '0.74rem', fontWeight: 600 }}>
                        <TermTip term={d.key}>{convVal.shortLabel}</TermTip>
                      </div>
                      <div className="mono" style={{ fontSize: '0.63rem', color: 'var(--accent-sand)' }}>
                        {convVal.value} {convVal.unit}{' '}
                        <span style={{ color: 'var(--text-muted)' }}>(avg {convAvg.value})</span>
                      </div>
                    </div>

                    <div className="shap-driver-bar">
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: 0,
                          bottom: 0,
                          width: 1,
                          background: 'rgba(244,239,230,0.24)',
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          height: 9,
                          borderRadius: 4,
                          left: isPos ? '50%' : `${50 - pct}%`,
                          width: `${pct}%`,
                          background: isPos ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                        }}
                      />
                    </div>

                    <span
                      className="mono shap-driver-val"
                      style={{
                        color: isPos ? 'var(--accent-mint)' : 'var(--accent-crimson)',
                      }}
                    >
                      {isPos ? `+${d.shap.toFixed(2)}` : d.shap.toFixed(2)}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {/* Active CART Rules */}
          {forecast.matchedRules.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div className="mono" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                Active CART Subgroup Rules Today
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {forecast.matchedRules.map((r) => (
                  <span
                    key={r.id}
                    className={`pill ${r.kind === 'flow_recipe' ? 'pill-hit' : 'pill-hot'}`}
                    style={{ fontSize: '0.68rem' }}
                  >
                    {r.kind === 'flow_recipe' ? <Sparkles size={11} /> : <Flame size={11} />}
                    {r.conditions.map((c) => formatPatternTextForUnits(c, units)).join(' & ')} ({r.kind === 'flow_recipe' ? `${r.flowPct}% Flow` : `${r.forcedOrDepletedPct}% Strain`}, d={r.cohenD})
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Nearest Historical Twins */}
          {forecast.historicalTwins.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div
                className="mono"
                style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.67rem', color: 'var(--text-muted)' }}
              >
                <span>
                  <TermTip term="historical_twins">Nearest Historical Twins</TermTip>
                </span>
                <span>
                  Top-{forecast.neighborSummary.k}: {forecast.neighborSummary.flowPct}% Flow · avg {forecast.neighborSummary.meanFlowIndex}/100
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                {forecast.historicalTwins.map((tw) => {
                  const pMeta = PHENOTYPE_META[tw.phenotype];
                  return (
                    <button
                      key={tw.id}
                      type="button"
                      className="forecast-twin-row"
                      onClick={() => onSelectRun(tw.id)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: pMeta.color,
                            flexShrink: 0,
                          }}
                        />
                        <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                          {formatDateShort(tw.date)}
                        </span>
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {tw.name}
                        </span>
                      </span>
                      <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.68rem', flexShrink: 0 }}>
                        <span style={{ color: 'var(--accent-cobalt)' }}>{tw.similarityPct}% match</span>
                        <span style={{ color: pMeta.color, fontWeight: 700 }}>Flow {tw.flowIndex}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
