import { Suspense, lazy, useMemo } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDistance, formatElevation, formatHoursMins } from '../../lib/format';
import type { BasemapStyle, OverviewResponse, UnitSystem } from '../../types/intervals';
import { MapErrorBoundary } from '../MapErrorBoundary';
import { FitnessWellnessPanel } from './FitnessWellnessPanel';
import { VolumeTargetsPanel } from './VolumeTargetsPanel';
import { BestEffortsPanel } from './BestEffortsPanel';
import { ActivityTable } from './ActivityTable';
import { SztabOrchestratedBanner } from '../SztabOrchestratedBanner';

const GlobalMap = lazy(() => import('./GlobalMap').then((m) => ({ default: m.GlobalMap })));

function GlobalMapPlaceholder() {
  return (
    <div className="card global-map-card" style={{ display: 'grid', placeItems: 'center', minHeight: 360 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
        <RefreshCw size={18} className="spin" aria-hidden="true" />
        <span className="mono" style={{ fontSize: '0.76rem' }}>
          Loading 3D Route Map…
        </span>
      </div>
    </div>
  );
}

interface CommandCenterProps {
  overview: OverviewResponse;
  units: UnitSystem;
  basemap: BasemapStyle;
  onChangeBasemap: (b: BasemapStyle) => void;
  onSelectRun: (activityId: string) => void;
  onLoadMoreRoutes: () => Promise<void>;
  loadingMoreRoutes: boolean;
}

export function CommandCenter({
  overview,
  units,
  basemap,
  onChangeBasemap,
  onSelectRun,
  onLoadMoreRoutes,
  loadingMoreRoutes,
}: CommandCenterProps) {
  const kpis = useMemo(() => {
    const now = Date.now();
    const day30 = now - 30 * 86400 * 1000;
    let dist30 = 0,
      elev30 = 0,
      time30 = 0,
      runs30 = 0;
    let totalDist = 0,
      totalElev = 0,
      gpsRuns = 0;

    for (const a of overview.activities) {
      totalDist += a.distance || 0;
      totalElev += a.total_elevation_gain || 0;
      if (a.stream_types?.includes('latlng')) gpsRuns++;
      const ts = new Date(a.start_date_local).getTime();
      if (ts >= day30) {
        dist30 += a.distance || 0;
        elev30 += a.total_elevation_gain || 0;
        time30 += a.moving_time || 0;
        runs30++;
      }
    }

    const latestWell = overview.wellness[overview.wellness.length - 1];
    const recentComp = overview.activities
      .filter((a) => a.compliance != null)
      .slice(0, 10);
    const avgComp =
      recentComp.length > 0
        ? Math.round(recentComp.reduce((s, a) => s + (a.compliance || 0), 0) / recentComp.length)
        : null;

    return {
      dist30,
      elev30,
      time30,
      runs30,
      totalDist,
      totalElev,
      gpsRuns,
      ctl: latestWell?.ctl ?? null,
      atl: latestWell?.atl ?? null,
      avgComp,
    };
  }, [overview]);

  return (
    <main className="command-center">
      {/* KPI Overview Strip */}
      <section className="kpi-strip" aria-label="Running summary KPIs">
        <div className="kpi-tile">
          <span className="kpi-label">Last 30 Days</span>
          <span className="kpi-value">{formatDistance(kpis.dist30, units, 1)}</span>
          <span className="kpi-sub">
            {kpis.runs30} sessions · {formatHoursMins(kpis.time30)}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">30d Elevation Gain</span>
          <span className="kpi-value" style={{ color: 'var(--accent-amber)' }}>
            {formatElevation(kpis.elev30, units, true)}
          </span>
          <span className="kpi-sub">All-time {formatElevation(kpis.totalElev, units, true)}</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">All-Time Distance</span>
          <span className="kpi-value">{formatDistance(kpis.totalDist, units, 0)}</span>
          <span className="kpi-sub">{overview.activities.length} logged sessions</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">Workout Compliance</span>
          <span className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
            {kpis.avgComp != null ? `${kpis.avgComp}%` : '—'}
          </span>
          <span className="kpi-sub">Last 10 planned workouts</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">Fitness / Form</span>
          <span className="kpi-value" style={{ color: 'var(--accent-cobalt)' }}>
            {kpis.ctl != null ? kpis.ctl.toFixed(1) : '—'}
          </span>
          <span className="kpi-sub">
            TSB{' '}
            {kpis.ctl != null && kpis.atl != null
              ? `${kpis.ctl - kpis.atl >= 0 ? '+' : ''}${(kpis.ctl - kpis.atl).toFixed(1)}`
              : '—'}
          </span>
        </div>
      </section>

      <SztabOrchestratedBanner />

      {/* Hero: Global 3D Route Map + Fitness & Readiness */}
      <section className="cc-hero">
        <MapErrorBoundary compact title="Global 3D Route Map Unavailable">
          <Suspense fallback={<GlobalMapPlaceholder />}>
            <GlobalMap
              routes={overview.routes}
              totalGpsRuns={kpis.gpsRuns}
              units={units}
              basemap={basemap}
              maptilerKey={overview.mapConfig.maptilerKey}
              onChangeBasemap={onChangeBasemap}
              onSelectRun={onSelectRun}
              onLoadMoreRoutes={onLoadMoreRoutes}
              loadingMoreRoutes={loadingMoreRoutes}
            />
          </Suspense>
        </MapErrorBoundary>
        <FitnessWellnessPanel wellness={overview.wellness} />
      </section>

      {/* Secondary Grid: Volume/Targets + PRs/Zones/Gear */}
      <section className="cc-grid-2">
        <VolumeTargetsPanel
          weekly={overview.rollups.weekly}
          monthly={overview.rollups.monthly}
          events={overview.events}
          activities={overview.activities}
          runSettings={overview.runSettings}
          units={units}
          onSelectRun={onSelectRun}
        />
        <BestEffortsPanel
          bestEfforts={overview.bestEfforts}
          runSettings={overview.runSettings}
          gear={overview.gear}
          units={units}
          onSelectRun={onSelectRun}
        />
      </section>

      {/* Full Activity Log */}
      <section>
        <ActivityTable
          activities={overview.activities}
          units={units}
          onSelectRun={onSelectRun}
        />
      </section>
    </main>
  );
}
