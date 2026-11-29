import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Download, Mountain, Play, X } from 'lucide-react';
import { createMapStyle } from '../../lib/mapStyle';
import { formatDateShort, formatDistance, formatElevation, formatPaceFromSpeed } from '../../lib/format';
import type { BasemapStyle, RoutePolyline, UnitSystem } from '../../types/intervals';
import { isWebGLSupported } from '../MapErrorBoundary';

interface GlobalMapProps {
  routes: RoutePolyline[];
  totalGpsRuns: number;
  units: UnitSystem;
  basemap: BasemapStyle;
  maptilerKey?: string;
  onChangeBasemap: (b: BasemapStyle) => void;
  onSelectRun: (activityId: string) => void;
  onLoadMoreRoutes: () => Promise<void>;
  loadingMoreRoutes: boolean;
}

export function GlobalMap({
  routes,
  totalGpsRuns,
  units,
  basemap,
  maptilerKey,
  onChangeBasemap,
  onSelectRun,
  onLoadMoreRoutes,
  loadingMoreRoutes,
}: GlobalMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [hovered, setHovered] = useState<RoutePolyline | null>(null);
  const [pitch3d, setPitch3d] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const routesRef = useRef(routes);
  routesRef.current = routes;

  const buildGeoJson = (list: RoutePolyline[]): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: list
      .filter((r) => r.coords && r.coords.length >= 2)
      .map((r, idx) => ({
        type: 'Feature',
        id: idx,
        properties: {
          activityId: r.activityId,
          name: r.name,
          recency: Math.max(0.25, 1 - idx / Math.max(20, list.length)),
        },
        geometry: {
          type: 'LineString',
          coordinates: r.coords,
        },
      })),
  });

  const attachRouteLayers = (map: maplibregl.Map, list: RoutePolyline[]) => {
    const fc = buildGeoJson(list);
    const existing = map.getSource('global-routes') as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(fc);
      return;
    }

    map.addSource('global-routes', {
      type: 'geojson',
      data: fc,
    });

    // Subtle outer glow
    map.addLayer({
      id: 'routes-glow',
      type: 'line',
      source: 'global-routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ff5a26',
        'line-width': 6.5,
        'line-blur': 4,
        'line-opacity': ['*', ['get', 'recency'], 0.38],
      },
    });

    // Invisible wide hit-target layer for touchscreens
    map.addLayer({
      id: 'routes-hit',
      type: 'line',
      source: 'global-routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ff5a26',
        'line-width': 20,
        'line-opacity': 0,
      },
    });

    // Crisp trail line
    map.addLayer({
      id: 'routes-line',
      type: 'line',
      source: 'global-routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          '#ffffff',
          '#ff6e3b',
        ],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          4.2,
          2.2,
        ],
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          1,
          ['*', ['get', 'recency'], 0.85],
        ],
      },
    });
  };

  useEffect(() => {
    if (!containerRef.current) return;
    if (!isWebGLSupported()) {
      setMapError('WebGL is disabled or unavailable in this browser.');
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: createMapStyle(basemap, {
          showContours: true,
          terrain3d: true,
          terrainExaggeration: 1.4,
          maptilerKey,
        }),
        center: [6.8694, 45.9237],
        zoom: 12,
        pitch: 40,
        bearing: -12,
        maxPitch: 68,
      });
    } catch (err: any) {
      setMapError(err?.message || 'Failed to initialize WebGL map.');
      return;
    }

    setMapError(null);
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    mapRef.current = map;

    map.on('error', (ev: any) => {
      const msg = String(ev?.error?.message || '');
      if (/webgl|context/i.test(msg)) {
        setMapError(msg);
      }
    });

    let hoveredId: string | number | null = null;

    map.on('load', () => {
      attachRouteLayers(map, routesRef.current);
      if (routesRef.current.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        // Focus bounds on the most recent 15 routes so distant travel runs don't zoom out to whole world
        const focusSet = routesRef.current.slice(0, 15);
        for (const r of focusSet) {
          for (const c of r.coords) bounds.extend(c);
        }
        if (!bounds.isEmpty()) {
          map.fitBounds(bounds, { padding: 48, maxZoom: 13.8, pitch: 40, duration: 700 });
        }
      }
    });

    map.on('mousemove', 'routes-hit', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      if (!feat) return;
      if (hoveredId !== null) {
        map.setFeatureState({ source: 'global-routes', id: hoveredId }, { hover: false });
      }
      hoveredId = feat.id ?? null;
      if (hoveredId !== null) {
        map.setFeatureState({ source: 'global-routes', id: hoveredId }, { hover: true });
      }
      const actId = feat.properties?.activityId;
      const found = routesRef.current.find((r) => r.activityId === actId) || null;
      setHovered(found);
    });

    map.on('mouseleave', 'routes-hit', () => {
      map.getCanvas().style.cursor = '';
      if (hoveredId !== null) {
        map.setFeatureState({ source: 'global-routes', id: hoveredId }, { hover: false });
        hoveredId = null;
      }
      setHovered(null);
    });

    map.on('click', 'routes-hit', (e) => {
      const feat = e.features?.[0];
      const actId = feat?.properties?.activityId;
      if (!actId) return;
      const isTouch = window.matchMedia('(pointer: coarse)').matches;
      if (isTouch) {
        if (hoveredId !== null) {
          map.setFeatureState({ source: 'global-routes', id: hoveredId }, { hover: false });
        }
        hoveredId = feat.id ?? null;
        if (hoveredId !== null) {
          map.setFeatureState({ source: 'global-routes', id: hoveredId }, { hover: true });
        }
        const found = routesRef.current.find((r) => r.activityId === actId) || null;
        setHovered(found);
      } else {
        onSelectRun(actId);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [basemap, maptilerKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    attachRouteLayers(map, routes);
  }, [routes]);

  const toggleTilt = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !pitch3d;
    setPitch3d(next);
    map.easeTo({ pitch: next ? 52 : 0, bearing: next ? -14 : 0, duration: 500 });
  };

  return (
    <div className="card global-map-card">
      <div className="global-map-wrap">
        {mapError ? (
          <div
            role="region"
            aria-label="Global map fallback"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              padding: '1.5rem',
              background: 'var(--bg-elevated)',
              textAlign: 'center',
            }}
          >
            <div style={{ maxWidth: 400, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <Mountain size={28} color="var(--accent-amber)" aria-hidden="true" />
              <div className="card-title">3D Route Map Unavailable</div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                3D terrain requires WebGL support ({mapError}). Select any run from the activity log below to inspect its telemetry.
              </p>
            </div>
          </div>
        ) : (
          <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
        )}

        <div className="global-map-overlay-top">
          <div className="map-chip-group" role="group" aria-label="Basemap style">
            {(['topo', 'satellite', 'slate'] as BasemapStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                className={`map-chip ${basemap === style ? 'active' : ''}`}
                onClick={() => onChangeBasemap(style)}
              >
                {style === 'topo' ? 'Topo 3D' : style === 'satellite' ? 'Satellite' : 'Dark Slate'}
              </button>
            ))}
            <button
              type="button"
              className={`map-chip ${pitch3d ? 'active' : ''}`}
              onClick={toggleTilt}
              title="Toggle 3D Terrain Tilt"
            >
              <Mountain size={12} style={{ marginRight: 3, verticalAlign: '-1px' }} />
              {pitch3d ? '3D' : '2D'}
            </button>
          </div>

          <div className="map-chip-group">
            <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', padding: '0 0.45rem' }}>
              {routes.length} / {totalGpsRuns} routes mapped
            </span>
            {routes.length < totalGpsRuns && (
              <button
                type="button"
                className="map-chip active"
                disabled={loadingMoreRoutes}
                onClick={onLoadMoreRoutes}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Download size={11} />
                {loadingMoreRoutes ? 'Loading…' : '+40 Routes'}
              </button>
            )}
          </div>
        </div>

        {hovered ? (
          <div className="map-hover-banner">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span style={{ fontWeight: 600, fontSize: '0.86rem', minWidth: 0 }}>{hovered.name}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="pill pill-hit"
                  style={{ cursor: 'pointer', minBlockSize: 28 }}
                  onClick={() => onSelectRun(hovered.activityId)}
                >
                  <Play size={10} aria-hidden="true" /> Open 3D
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label="Clear selected route"
                  style={{ minBlockSize: 28, minInlineSize: 28, padding: 0 }}
                  onClick={() => setHovered(null)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              {formatDateShort(hovered.startDateLocal)} · {formatDistance(hovered.distance, units)} ·{' '}
              {formatPaceFromSpeed(hovered.averageSpeed, units)} · {formatElevation(hovered.elevationGain, units, true)}
            </div>
          </div>
        ) : (
          <div className="map-hover-banner" style={{ opacity: 0.9 }}>
            <span className="card-eyebrow">Global Territory · God&apos;s Eye</span>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Tap or hover a glowing route to inspect and launch 3D topographic replay.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
