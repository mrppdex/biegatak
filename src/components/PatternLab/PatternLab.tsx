import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { api } from '../../lib/api';
import { formatCovariateForUnits } from '../../lib/format';
import type { UnitSystem } from '../../types/intervals';
import type {
  PatternAnalysisResponse,
  PatternTargetKey,
  RunCohort,
  TodayRunForecast,
} from '../../types/patterns';
import { TodayForecastPanel } from './TodayForecastPanel';
import { SubgroupRulesBanner } from './SubgroupRulesBanner';
import { PhenotypeTimeline } from './PhenotypeTimeline';
import { CovariateImpactChart } from './CovariateImpactChart';
import { DoseResponseExplorer } from './DoseResponseExplorer';
import { LagAndSequencePanel } from './LagAndSequencePanel';
import { RunWaterfallInspector } from './RunWaterfallInspector';
import { TermTip } from './TermTip';

interface PatternLabProps {
  units: UnitSystem;
  configVersion?: number;
  onSelectRun3D: (activityId: string) => void;
  onPlanWithCoach: (date: string) => void;
}

type WindowPreset = '30d' | '60d' | '90d' | '180d' | '365d' | 'all' | 'custom';

const TARGET_OPTIONS: { key: PatternTargetKey; label: string }[] = [
  { key: 'flow', label: 'Composite Flow Score' },
  { key: 'cer', label: 'Cardiac Efficiency (HR-at-GAP)' },
  { key: 'ier', label: 'Internal/External Load Ratio' },
  { key: 'ser', label: 'Stride Mechanics Efficiency' },
  { key: 'gap', label: 'Grade-Adjusted Pace (GAP)' },
  { key: 'compliance', label: 'Planned Workout Compliance' },
];

export function PatternLab({ units, configVersion = 0, onSelectRun3D, onPlanWithCoach }: PatternLabProps) {
  const [windowPreset, setWindowPreset] = useState<WindowPreset>('180d');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [cohort, setCohort] = useState<RunCohort>('all');
  const [target, setTarget] = useState<PatternTargetKey>('flow');
  const [adjusted, setAdjusted] = useState(true);
  const [crossTraining, setCrossTraining] = useState(true);

  const [data, setData] = useState<PatternAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCovariateKey, setSelectedCovariateKey] = useState<string>('rhr_delta_28d');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const [forecastDayMode, setForecastDayMode] = useState<'today' | 'tomorrow'>('today');
  const [forecastHour, setForecastHour] = useState<number | null>(null);
  const [forecastOverride, setForecastOverride] = useState<TodayRunForecast | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const toolbarRef = useRef<HTMLDivElement>(null);

  // Roving tabindex fallback for role="toolbar" when native focusgroup is unsupported (`toolbar` guide)
  useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar || 'focusGroup' in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLElement>('button, select, input'));

    const items = getItems();
    items.forEach((el, i) => {
      el.tabIndex = i === 0 ? 0 : -1;
    });

    const onFocusIn = (ev: FocusEvent) => {
      const current = getItems();
      if (ev.target instanceof HTMLElement && current.includes(ev.target)) {
        current.forEach((el) => {
          el.tabIndex = el === ev.target ? 0 : -1;
        });
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLSelectElement || ev.target instanceof HTMLInputElement) return;
      const current = getItems();
      const idx = current.indexOf(ev.target as HTMLElement);
      if (idx < 0) return;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + current.length) % current.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + current.length) % current.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = current.length - 1;

      if (nextIdx >= 0) {
        ev.preventDefault();
        current[nextIdx].focus();
      }
    };

    bar.addEventListener('focusin', onFocusIn);
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const applyPresetWindow = useCallback(
    (preset: Exclude<WindowPreset, 'custom'>, maxDateStr?: string) => {
      setWindowPreset(preset);
      if (preset === 'all') {
        setFromDate('');
        setToDate('');
        return;
      }
      const days = Number(preset.replace('d', ''));
      const anchor = maxDateStr ? new Date(`${maxDateStr}T12:00:00Z`) : new Date();
      const start = new Date(anchor);
      start.setUTCDate(start.getUTCDate() - days);
      setFromDate(start.toISOString().slice(0, 10));
      setToDate(anchor.toISOString().slice(0, 10));
    },
    []
  );

  // Set initial 180d window once on mount
  useEffect(() => {
    applyPresetWindow('180d');
  }, [applyPresetWindow]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getPatterns({
        from: fromDate || undefined,
        to: toDate || undefined,
        cohort,
        target,
        adjusted,
        crossTraining,
      })
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setForecastOverride(res.todayForecast);
        if (res.impacts.length > 0) {
          const exists = res.impacts.some((i) => i.key === selectedCovariateKey && i.n >= 6);
          if (!exists) setSelectedCovariateKey(res.impacts[0].key);
        }
        if (res.runs.length > 0) {
          setSelectedRunId((prev) =>
            prev && res.runs.some((r) => r.id === prev) ? prev : res.runs[res.runs.length - 1].id
          );
        }
        setLoading(false);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || 'Unable to compute Pattern Lab diagnostics.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [fromDate, toDate, cohort, target, adjusted, crossTraining, configVersion]);

  useEffect(() => {
    const baseToday = data?.todayForecast?.todayDate;
    if (!baseToday) return;
    if (forecastDayMode === 'today' && forecastHour === null) {
      setForecastOverride(data.todayForecast);
      return;
    }
    let cancelled = false;
    setLoadingForecast(true);
    let targetDate = baseToday;
    if (forecastDayMode === 'tomorrow') {
      const dt = new Date(`${baseToday}T12:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + 1);
      targetDate = dt.toISOString().slice(0, 10);
    }
    api
      .getPatternForecast({
        date: targetDate,
        hour: forecastHour ?? undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        cohort,
        target,
        adjusted,
        crossTraining,
      })
      .then((res) => {
        if (!cancelled) {
          setForecastOverride(res.forecast);
          setLoadingForecast(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingForecast(false);
      });
    return () => {
      cancelled = true;
    };
  }, [forecastDayMode, forecastHour, data?.todayForecast, fromDate, toDate, cohort, target, adjusted, crossTraining]);

  const targetLabel = TARGET_OPTIONS.find((t) => t.key === target)?.label || 'Flow Score';

  const topDriver = data?.impacts[0] || null;
  const flowPct =
    data && data.meta.filteredRunCount > 0
      ? Math.round((data.meta.phenotypeCounts.flow / data.meta.filteredRunCount) * 100)
      : 0;
  const forcedPct =
    data && data.meta.filteredRunCount > 0
      ? Math.round(
          ((data.meta.phenotypeCounts.forced + data.meta.phenotypeCounts.depleted) /
            data.meta.filteredRunCount) *
            100
        )
      : 0;

  return (
    <main className="pattern-lab" id="pattern-lab-canvas">
      {/* Accessible Hypothesis & Window Toolbar (`toolbar` guide) */}
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Pattern Lab hypothesis and window filters"
        aria-controls="pattern-lab-results"
        className="pattern-toolbar"
        {...({ focusgroup: 'toolbar wrap' } as any)}
      >
        <div className="pattern-toolbar-mobile-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {windowPreset === 'all' ? 'All' : windowPreset} · {cohort} · {target}
            </span>
            {loading && <RefreshCw size={13} className="spin" color="var(--accent-blaze)" aria-hidden="true" />}
          </div>
          <button
            type="button"
            className={`btn ${filtersOpen ? 'btn-active' : ''}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{filtersOpen ? 'Hide Filters' : 'Filters'}</span>
          </button>
        </div>

        <div className="pattern-toolbar-controls" data-collapsed={!filtersOpen ? 'true' : 'false'}>
          {/* Time Window Presets */}
          <div role="group" aria-label="Time window" className="toolbar-group">
            {(['30d', '60d', '90d', '180d', '365d', 'all'] as const).map((w) => (
              <button
                key={w}
                type="button"
                className="toolbar-btn"
                aria-pressed={windowPreset === w}
                onClick={() => applyPresetWindow(w, data?.meta.maxAvailableDate)}
              >
                {w === '365d' ? '1y' : w === 'all' ? 'All' : w}
              </button>
            ))}
          </div>

          {/* Custom Date Range Inputs */}
          <div role="group" aria-label="Custom date bounds" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <input
              type="date"
              aria-label="Window start date"
              value={fromDate || data?.meta.fromDate || ''}
              onChange={(e) => {
                setWindowPreset('custom');
                setFromDate(e.target.value);
              }}
              className="mono"
              style={{
                minBlockSize: 'max(28px, var(--target-size))',
                padding: '0 6px',
                borderRadius: 5,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-canvas)',
                fontSize: '0.68rem',
              }}
            />
            <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>→</span>
            <input
              type="date"
              aria-label="Window end date"
              value={toDate || data?.meta.toDate || ''}
              onChange={(e) => {
                setWindowPreset('custom');
                setToDate(e.target.value);
              }}
              className="mono"
              style={{
                minBlockSize: 'max(28px, var(--target-size))',
                padding: '0 6px',
                borderRadius: 5,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-canvas)',
                fontSize: '0.68rem',
              }}
            />
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          {/* Session Cohort */}
          <div role="group" aria-label="Session cohort" className="toolbar-group">
            {(
              [
                ['all', 'All Runs'],
                ['easy', 'Easy'],
                ['workout', 'Workouts'],
                ['long', 'Long'],
              ] as [RunCohort, string][]
            ).map(([c, label]) => (
              <button
                key={c}
                type="button"
                className="toolbar-btn"
                aria-pressed={cohort === c}
                onClick={() => setCohort(c)}
              >
                {label}
              </button>
            ))}
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          {/* Target Outcome */}
          <select
            aria-label="Performance target metric"
            value={target}
            onChange={(e) => setTarget(e.target.value as PatternTargetKey)}
            style={{
              minBlockSize: 'max(30px, var(--target-size))',
              maxWidth: '100%',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-canvas)',
              padding: '0 0.5rem',
              fontSize: '0.73rem',
              fontWeight: 600,
            }}
          >
            {TARGET_OPTIONS.map((t) => (
              <option key={t.key} value={t.key}>
                Target: {t.label}
              </option>
            ))}
          </select>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          {/* Confounder & Cross-Training Toggles */}
          <div role="group" aria-label="Model controls" className="toolbar-group">
            <button
              type="button"
              className="toolbar-btn"
              aria-pressed={adjusted}
              onClick={() => setAdjusted((v) => !v)}
            >
              De-Confounded
            </button>
            <TermTip term="de_confounded" variant="badge">?</TermTip>
            <button
              type="button"
              className="toolbar-btn"
              aria-pressed={crossTraining}
              onClick={() => setCrossTraining((v) => !v)}
            >
              +Cross-Training
            </button>
            <TermTip term="cross_training" variant="badge">?</TermTip>
          </div>

          {loading && <RefreshCw size={14} className="spin" color="var(--accent-blaze)" aria-hidden="true" />}
        </div>
      </div>

      <div id="pattern-lab-results" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
        {error && (
          <div
            role="alert"
            className="card"
            style={{
              padding: '0.9rem 1.1rem',
              borderColor: 'rgba(244,63,94,0.4)',
              background: 'var(--accent-crimson-soft)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <span style={{ fontSize: '0.84rem' }}>{error}</span>
            <button
              type="button"
              className="btn"
              onClick={() => applyPresetWindow(windowPreset === 'custom' ? '180d' : windowPreset)}
            >
              Retry
            </button>
          </div>
        )}

        {data && (
          <>
            {/* Diagnostic KPI Strip */}
            <section className="kpi-strip" aria-label="Pattern model diagnostics">
              <div className="kpi-tile">
                <span className="kpi-label">Active Cohort</span>
                <span className="kpi-value">{data.meta.filteredRunCount} runs</span>
                <span className="kpi-sub">
                  {data.meta.fromDate} → {data.meta.toDate}
                </span>
              </div>
              <div className="kpi-tile">
                <span className="kpi-label">
                  <TermTip term="flow">Flow State Share</TermTip>
                </span>
                <span className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
                  {flowPct}%
                </span>
                <span className="kpi-sub">
                  {data.meta.phenotypeCounts.flow} effortless sessions
                </span>
              </div>
              <div className="kpi-tile">
                <span className="kpi-label">
                  <TermTip term="forced">Forced / Depleted</TermTip>
                </span>
                <span className="kpi-value" style={{ color: 'var(--accent-crimson)' }}>
                  {forcedPct}%
                </span>
                <span className="kpi-sub">
                  {data.meta.phenotypeCounts.forced} forced · {data.meta.phenotypeCounts.depleted} depleted · {data.meta.phenotypeCounts.heavy_legs} heavy
                </span>
              </div>
              <div className="kpi-tile">
                <span className="kpi-label">
                  <TermTip term="loocv_r2">Explained Variance</TermTip>
                </span>
                <span className="kpi-value" style={{ color: 'var(--accent-cobalt)' }}>
                  {Math.round(data.meta.modelR2InSample * 100)}%
                </span>
                <span className="kpi-sub">
                  Out-of-sample <TermTip term="loocv_r2">LOOCV R²</TermTip> {Math.round(data.meta.modelR2Loocv * 100)}% (λ={data.meta.optimalLambda})
                </span>
              </div>
              <div className="kpi-tile">
                <span className="kpi-label">#1 Covariate Driver</span>
                <span className="kpi-value" style={{ fontSize: '1.12rem' }}>
                  {topDriver ? (
                    <TermTip term={topDriver.key}>
                      {formatCovariateForUnits(topDriver.unit, units, null, topDriver.shortLabel).shortLabel}
                    </TermTip>
                  ) : (
                    '—'
                  )}
                </span>
                <span className="kpi-sub">
                  {topDriver
                    ? <>
                        <TermTip term="partial_rho">Partial ρ</TermTip> = {topDriver.partialRho >= 0 ? '+' : ''}{topDriver.partialRho} (n={topDriver.n})
                      </>
                    : '—'}
                </span>
              </div>
            </section>

            {/* Module 0: Out-of-Sample Current / Upcoming Day Run Forecast */}
            <TodayForecastPanel
              forecast={forecastOverride ?? data.todayForecast}
              units={units}
              dayMode={forecastDayMode}
              onChangeDayMode={(m) => {
                setForecastDayMode(m);
                setForecastHour(null);
              }}
              selectedHour={forecastHour}
              onChangeHour={setForecastHour}
              loadingForecast={loadingForecast}
              onSelectRun={setSelectedRunId}
              onOpen3DRun={onSelectRun3D}
              onPlanWithCoach={onPlanWithCoach}
            />

            {/* Module 1: CART Discovered Flow Recipes & Forced Traps */}
            <SubgroupRulesBanner rules={data.rules} targetLabel={targetLabel} units={units} />

            {/* Module 2: Run Phenotype Timeline + 2D Quadrant Map */}
            <PhenotypeTimeline
              runs={data.runs}
              target={target}
              selectedRunId={selectedRunId}
              onSelectRun={setSelectedRunId}
            />

            {/* Module 3 & 4: Global Covariate Impact (SHAP Beeswarm) + Non-Linear LOESS Explorer */}
            <section className="cc-grid-2">
              <CovariateImpactChart
                impacts={data.impacts}
                units={units}
                selectedCovariateKey={selectedCovariateKey}
                onSelectCovariate={setSelectedCovariateKey}
                onSelectRun={setSelectedRunId}
              />
              <DoseResponseExplorer
                runs={data.runs}
                impacts={data.impacts}
                catalog={data.covariateCatalog}
                units={units}
                selectedKey={selectedCovariateKey}
                onSelectKey={setSelectedCovariateKey}
                target={target}
                targetLabel={targetLabel}
                selectedRunId={selectedRunId}
                onSelectRun={setSelectedRunId}
              />
            </section>

            {/* Module 5: 0-7d Lag Heatmap + Preceding Micro-Cycle Sequence */}
            <LagAndSequencePanel
              lagMatrix={data.lagMatrix}
              sequenceBuckets={data.sequenceBuckets}
            />

            {/* Module 6: Single-Run Shapley Waterfall Inspector */}
            <RunWaterfallInspector
              runs={data.runs}
              catalog={data.covariateCatalog}
              baselineMean={data.meta.baselineMean}
              selectedRunId={selectedRunId}
              onSelectRun={setSelectedRunId}
              onOpen3DRun={onSelectRun3D}
              units={units}
            />
          </>
        )}
      </div>
    </main>
  );
}
