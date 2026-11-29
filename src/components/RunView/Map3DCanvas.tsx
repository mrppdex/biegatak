import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Mountain } from 'lucide-react';
import { createMapStyle } from '../../lib/mapStyle';
import { computeChannelRange, getPointColor } from '../../lib/colorScales';
import { formatDuration, formatElevation, formatPaceFromSpeed } from '../../lib/format';
import { evaluateGhostAtTime, type GhostSchedule } from '../../lib/ghostPacer';
import { WindCapeRenderer } from '../../lib/windCape';
import { isWebGLSupported } from '../MapErrorBoundary';
import type {
  ActivityBundle,
  CameraMode,
  StreamPoint,
  ViewConfig,
} from '../../types/intervals';

interface Map3DCanvasProps {
  bundle: ActivityBundle;
  config: ViewConfig;
  maptilerKey?: string;
  activeIndex: number;
  playing: boolean;
  playTimeRef: RefObject<number>;
  ghostSchedule: GhostSchedule | null;
  ghostIndex: number | null;
  cameraMode: CameraMode;
  highlightRange: [number, number] | null;
  onSelectIndex: (index: number) => void;
}

function computeBearing(a: StreamPoint, b: StreamPoint): number {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return 0;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLon = toRad(b.lng - a.lng);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function findNearestGpsPoint(points: StreamPoint[], idx: number): StreamPoint | null {
  if (points.length === 0) return null;
  const clamped = Math.max(0, Math.min(points.length - 1, idx));
  if (points[clamped].lat != null && points[clamped].lng != null) return points[clamped];
  for (let delta = 1; delta < 120; delta++) {
    if (clamped + delta < points.length && points[clamped + delta].lat != null) {
      return points[clamped + delta];
    }
    if (clamped - delta >= 0 && points[clamped - delta].lat != null) {
      return points[clamped - delta];
    }
  }
  return null;
}

function lerpNullable(a: number | null | undefined, b: number | null | undefined, f: number): number | null {
  if (a != null && b != null) return a + (b - a) * f;
  return a ?? b ?? null;
}

function lerpAngleDeg(a: number | null | undefined, b: number | null | undefined, f: number): number | null {
  if (a != null && b != null) {
    const delta = ((b - a + 540) % 360) - 180;
    return ((a + delta * f) % 360 + 360) % 360;
  }
  return a ?? b ?? null;
}

interface InterpolatedSample {
  lng: number;
  lat: number;
  index: number;
  windSpeed: number | null;
  windGust: number | null;
  windDeg: number | null;
  headwind: number | null;
}

function interpolatePointAtTime(points: StreamPoint[], t: number): InterpolatedSample | null {
  if (points.length === 0) return null;

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }

  let prevIdx = lo;
  while (prevIdx >= 0 && (points[prevIdx].lat == null || points[prevIdx].lng == null)) {
    prevIdx--;
  }
  if (prevIdx < 0) {
    const first = findNearestGpsPoint(points, lo);
    if (!first) return null;
    return {
      lng: first.lng!,
      lat: first.lat!,
      index: first.i,
      windSpeed: first.windSpeed ?? null,
      windGust: first.windGust ?? null,
      windDeg: first.windDeg ?? null,
      headwind: first.headwind ?? null,
    };
  }

  let nextIdx = prevIdx + 1;
  while (nextIdx < points.length && (points[nextIdx].lat == null || points[nextIdx].lng == null)) {
    nextIdx++;
  }

  const prev = points[prevIdx];
  const next = nextIdx < points.length ? points[nextIdx] : prev;
  const span = next.t - prev.t;
  const f = span > 0 ? Math.max(0, Math.min(1, (t - prev.t) / span)) : 0;

  const windSpeed = lerpNullable(prev.windSpeed, next.windSpeed, f);
  const windGust = lerpNullable(prev.windGust, next.windGust, f);
  const windDeg = lerpAngleDeg(prev.windDeg, next.windDeg, f);
  let headwind = lerpNullable(prev.headwind, next.headwind, f);
  if (headwind == null && windSpeed != null && windDeg != null && next !== prev) {
    const windToDeg = (windDeg + 180) % 360;
    const bearing = computeBearing(prev, next);
    headwind = -windSpeed * Math.cos(((windToDeg - bearing) * Math.PI) / 180);
  }

  return {
    lng: prev.lng! + (next.lng! - prev.lng!) * f,
    lat: prev.lat! + (next.lat! - prev.lat!) * f,
    index: f >= 0.5 ? next.i : prev.i,
    windSpeed,
    windGust,
    windDeg,
    headwind,
  };
}

function interpolateGpsAtDistance(points: StreamPoint[], distanceM: number): [number, number] | null {
  if (points.length === 0) return null;

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid].d <= distanceM) lo = mid;
    else hi = mid - 1;
  }

  let prevIdx = lo;
  while (prevIdx >= 0 && (points[prevIdx].lat == null || points[prevIdx].lng == null)) {
    prevIdx--;
  }
  if (prevIdx < 0) {
    const first = findNearestGpsPoint(points, lo);
    return first ? [first.lng!, first.lat!] : null;
  }

  let nextIdx = prevIdx + 1;
  while (nextIdx < points.length && (points[nextIdx].lat == null || points[nextIdx].lng == null)) {
    nextIdx++;
  }

  const prev = points[prevIdx];
  const next = nextIdx < points.length ? points[nextIdx] : prev;
  const span = next.d - prev.d;
  const f = span > 0 ? Math.max(0, Math.min(1, (distanceM - prev.d) / span)) : 0;

  return [
    prev.lng! + (next.lng! - prev.lng!) * f,
    prev.lat! + (next.lat! - prev.lat!) * f,
  ];
}

export function Map3DCanvas({
  bundle,
  config,
  maptilerKey,
  activeIndex,
  playing,
  playTimeRef,
  ghostSchedule,
  ghostIndex,
  cameraMode,
  highlightRange,
  onSelectIndex,
}: Map3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const runnerMarkerRef = useRef<maplibregl.Marker | null>(null);
  const capeRendererRef = useRef<WindCapeRenderer | null>(null);
  const ghostMarkerRef = useRef<maplibregl.Marker | null>(null);
  const pinMarkersRef = useRef<maplibregl.Marker[]>([]);
  const lastCamUpdateRef = useRef(0);
  const smoothBearingRef = useRef<number | null>(null);

  const points = bundle.points;

  const channelRange = useMemo(
    () => computeChannelRange(points, config.pathChannel, config.units),
    [points, config.pathChannel, config.units]
  );

  const windMaxAbs = useMemo(
    () => computeChannelRange(points, 'wind', config.units).max,
    [points, config.units]
  );

  const liveStateRef = useRef({
    points,
    cameraMode,
    overlays: config.overlays,
    ghostSchedule,
    windMaxAbs,
  });
  liveStateRef.current = {
    points,
    cameraMode,
    overlays: config.overlays,
    ghostSchedule,
    windMaxAbs,
  };

  // Build colored route segments GeoJSON (downsampled slightly for smooth 60fps rendering on very long runs)
  const routeSegmentsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    const gpsPoints = points.filter((p) => p.lat !== null && p.lng !== null);
    if (gpsPoints.length < 2) return { type: 'FeatureCollection', features: [] };

    const stride = gpsPoints.length > 1800 ? Math.ceil(gpsPoints.length / 1200) : 1;
    const features: GeoJSON.Feature[] = [];
    for (let i = 0; i < gpsPoints.length - stride; i += stride) {
      const a = gpsPoints[i];
      const b = gpsPoints[Math.min(gpsPoints.length - 1, i + stride)];
      features.push({
        type: 'Feature',
        properties: {
          color: getPointColor(a, config.pathChannel, channelRange),
          idx: a.i,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [a.lng!, a.lat!],
            [b.lng!, b.lat!],
          ],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [points, config.pathChannel, channelRange]);

  const fullTrackLine = useMemo<GeoJSON.FeatureCollection>(() => {
    const coords: [number, number][] = [];
    for (const p of points) {
      if (p.lng !== null && p.lat !== null) coords.push([p.lng, p.lat]);
    }
    if (coords.length < 2) return { type: 'FeatureCollection', features: [] };
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        },
      ],
    };
  }, [points]);

  const highlightGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!highlightRange) return { type: 'FeatureCollection', features: [] };
    const [s, e] = highlightRange;
    const coords: [number, number][] = [];
    for (let i = Math.max(0, s); i <= Math.min(points.length - 1, e); i++) {
      const p = points[i];
      if (p.lng !== null && p.lat !== null) coords.push([p.lng, p.lat]);
    }
    if (coords.length < 2) return { type: 'FeatureCollection', features: [] };
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        },
      ],
    };
  }, [highlightRange, points]);

  const attachRouteSources = (map: maplibregl.Map) => {
    if (!map.getSource('route-casing')) {
      map.addSource('route-casing', { type: 'geojson', data: fullTrackLine });
      map.addLayer({
        id: 'route-glow-layer',
        type: 'line',
        source: 'route-casing',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#090d11',
          'line-width': 11,
          'line-opacity': 0.72,
          'line-blur': 2,
        },
      });
    }

    if (!map.getSource('route-segments')) {
      map.addSource('route-segments', { type: 'geojson', data: routeSegmentsGeoJson });
      map.addLayer({
        id: 'route-hit-layer',
        type: 'line',
        source: 'route-segments',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 20,
          'line-opacity': 0,
        },
      });
      map.addLayer({
        id: 'route-colored-layer',
        type: 'line',
        source: 'route-segments',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 5.2,
          'line-opacity': 0.96,
        },
      });
    }

    if (!map.getSource('route-highlight')) {
      map.addSource('route-highlight', { type: 'geojson', data: highlightGeoJson });
      map.addLayer({
        id: 'route-highlight-layer',
        type: 'line',
        source: 'route-highlight',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 8.5,
          'line-opacity': 0.95,
        },
      });
    }
  };

  const getResponsivePadding = (showDeck: boolean) => {
    const w = containerRef.current?.clientWidth || window.innerWidth;
    const h = containerRef.current?.clientHeight || window.innerHeight;
    if (w < 768) {
      return {
        top: 110,
        bottom: showDeck ? Math.min(300, Math.round(h * 0.44)) : 140,
        left: 28,
        right: 28,
      };
    }
    if (w < 1024) {
      return {
        top: 100,
        bottom: showDeck ? 270 : 120,
        left: 170,
        right: 60,
      };
    }
    return {
      top: 110,
      bottom: showDeck ? 290 : 120,
      left: 260,
      right: 90,
    };
  };

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current) return;
    if (!isWebGLSupported()) {
      setMapError('WebGL is disabled or unavailable in this browser.');
      return;
    }

    const firstGps = findNearestGpsPoint(points, 0);
    const center: [number, number] = firstGps ? [firstGps.lng!, firstGps.lat!] : [6.8694, 45.9237];

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: createMapStyle(config.basemap, {
          showContours: config.overlays.contours,
          terrain3d: config.overlays.terrain3d,
          terrainExaggeration: config.terrainExaggeration,
          maptilerKey,
        }),
        center,
        zoom: 14,
        pitch: config.overlays.terrain3d ? 52 : 0,
        bearing: -18,
        maxPitch: 75,
      });
    } catch (err: any) {
      setMapError(err?.message || 'Failed to initialize 3D WebGL map.');
      return;
    }

    setMapError(null);
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    mapRef.current = map;

    map.on('error', (ev: any) => {
      const msg = String(ev?.error?.message || '');
      if (/webgl|context/i.test(msg)) {
        setMapError(msg);
      }
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(containerRef.current);

    map.on('load', () => {
      attachRouteSources(map);

      // Fit full track bounds initially
      const bounds = new maplibregl.LngLatBounds();
      for (const p of points) {
        if (p.lng !== null && p.lat !== null) bounds.extend([p.lng, p.lat]);
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: getResponsivePadding(config.showDeck),
          pitch: config.overlays.terrain3d ? 56 : 0,
          bearing: -18,
          maxZoom: 15.8,
          duration: 850,
        });
      }

      // Click directly on route to scrub to that point
      map.on('click', 'route-hit-layer', (e) => {
        const idx = e.features?.[0]?.properties?.idx;
        if (typeof idx === 'number') onSelectIndex(idx);
      });
      map.on('mouseenter', 'route-hit-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'route-hit-layer', () => {
        map.getCanvas().style.cursor = '';
      });
    });

    // Live Runner Marker + Physics Wind Cape Canvas
    const runnerAnchor = document.createElement('div');
    runnerAnchor.className = 'runner-anchor';

    const capeCanvas = document.createElement('canvas');
    capeCanvas.className = 'wind-cape-canvas';
    runnerAnchor.appendChild(capeCanvas);

    const runnerEl = document.createElement('div');
    runnerEl.className = 'runner-dot';
    runnerAnchor.appendChild(runnerEl);

    const capeRenderer = new WindCapeRenderer(capeCanvas);
    capeRenderer.setCamera(map.getBearing(), map.getPitch());
    capeRenderer.setEnabled(config.overlays.windCape);
    capeRendererRef.current = capeRenderer;

    const syncCam = () => {
      capeRenderer.setCamera(map.getBearing(), map.getPitch());
    };
    map.on('move', syncCam);
    map.on('rotate', syncCam);
    map.on('pitch', syncCam);

    runnerMarkerRef.current = new maplibregl.Marker({ element: runnerAnchor })
      .setLngLat(center)
      .addTo(map);

    // Ghost Pacer Marker
    const ghostEl = document.createElement('div');
    ghostEl.className = 'ghost-dot';
    ghostEl.title = 'Ghost Pacer';
    ghostMarkerRef.current = new maplibregl.Marker({ element: ghostEl })
      .setLngLat(center)
      .addTo(map);

    return () => {
      ro.disconnect();
      map.off('move', syncCam);
      map.off('rotate', syncCam);
      map.off('pitch', syncCam);
      capeRenderer.destroy();
      capeRendererRef.current = null;
      pinMarkersRef.current.forEach((m) => m.remove());
      pinMarkersRef.current = [];
      runnerMarkerRef.current?.remove();
      ghostMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [
    bundle.activity.id,
    config.basemap,
    config.overlays.contours,
    config.overlays.terrain3d,
    config.terrainExaggeration,
    maptilerKey,
  ]);

  // Update route colors when pathChannel changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource('route-segments') as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(routeSegmentsGeoJson);
  }, [routeSegmentsGeoJson]);

  // Update highlighted sub-segment
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource('route-highlight') as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(highlightGeoJson);

    if (highlightRange) {
      const [s, e] = highlightRange;
      const b = new maplibregl.LngLatBounds();
      for (let i = Math.max(0, s); i <= Math.min(points.length - 1, e); i++) {
        if (points[i].lng !== null && points[i].lat !== null) {
          b.extend([points[i].lng!, points[i].lat!]);
        }
      }
      if (!b.isEmpty()) {
        map.fitBounds(b, {
          padding: getResponsivePadding(config.showDeck),
          maxZoom: 16.5,
          duration: 600,
        });
      }
    }
  }, [highlightGeoJson, highlightRange, points]);

  // Sync 3D route pins (Splits, Intervals, Climbs, Best Segments)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    pinMarkersRef.current.forEach((m) => m.remove());
    pinMarkersRef.current = [];

    const addPin = (
      coord: [number, number] | null,
      text: string,
      className: string,
      popupHtml: string,
      jumpIndex: number
    ) => {
      if (!coord) return;
      const el = document.createElement('div');
      el.className = `pin-marker ${className}`;
      el.textContent = text;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectIndex(jumpIndex);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat(coord)
        .setPopup(new maplibregl.Popup({ offset: 16, closeButton: false }).setHTML(popupHtml))
        .addTo(map);
      pinMarkersRef.current.push(marker);
    };

    if (config.overlays.splitPins) {
      const splits = config.units === 'imperial' ? bundle.splitsMi : bundle.splitsKm;
      const unitTag = config.units === 'imperial' ? 'mi' : 'k';
      // Avoid clutter on marathons: show every 2nd split if > 22 splits
      const step = splits.length > 22 ? 2 : 1;
      splits.forEach((sp, i) => {
        if (i % step !== 0 && i !== splits.length - 1) return;
        addPin(
          sp.pinCoord,
          `${sp.label}${unitTag}`,
          'pin-split',
          `<strong>Split ${sp.label}${unitTag}</strong><br/>Pace: ${formatPaceFromSpeed(sp.avgSpeed, config.units)}<br/>GAP: ${formatPaceFromSpeed(sp.gapSpeed, config.units)}<br/>HR: ${sp.avgHr ?? '—'} bpm · Elev: ${formatElevation(sp.elevGain, config.units, true)}`,
          sp.endIndex
        );
      });
    }

    if (config.overlays.climbPins) {
      bundle.climbs.forEach((cl) => {
        addPin(
          cl.summitCoord,
          `▲ +${formatElevation(cl.elevGain, config.units)}`,
          'pin-climb',
          `<strong>${cl.name}</strong><br/>Gain: ${formatElevation(cl.elevGain, config.units, true)} (${cl.avgGrade}% avg / ${cl.maxGrade}% max)<br/>VAM: ${cl.vam} m/h`,
          cl.summitIndex
        );
      });
    }

    if (config.overlays.intervalPins) {
      const works =
        bundle.plannedTargets.length > 0
          ? bundle.plannedTargets.filter((t) => t.kind === 'WORK' || t.targetType !== 'open')
          : bundle.intervals.filter((iv) => iv.type === 'WORK');
      works.slice(0, 12).forEach((w: any, idx: number) => {
        const label = w.label ? `T${idx + 1}` : `W${idx + 1}`;
        const html = w.targetText
          ? `<strong>${w.label}</strong><br/>Target: ${w.targetText}<br/>Status: ${w.status}`
          : `<strong>Work Interval ${idx + 1}</strong><br/>Pace: ${formatPaceFromSpeed(w.average_speed, config.units)}<br/>HR: ${w.average_heartrate ?? '—'} bpm`;
        addPin(w.startCoord, label, 'pin-interval', html, w.startIndex ?? w.start_index ?? 0);
      });
    }

    if (config.overlays.prPins) {
      bundle.badges.bestRunSegments.slice(0, 3).forEach((seg) => {
        addPin(
          seg.midCoord,
          `★ ${seg.label}`,
          'pin-pr',
          `<strong>Fastest ${seg.label} in Run</strong><br/>Time: ${formatDuration(seg.timeSec)}`,
          seg.startIndex
        );
      });
    }
  }, [
    bundle,
    config.units,
    config.overlays.splitPins,
    config.overlays.climbPins,
    config.overlays.intervalPins,
    config.overlays.prPins,
    config.basemap,
    config.overlays.terrain3d,
  ]);

  const updateMarkersAtTime = (t: number) => {
    const {
      points: pts,
      cameraMode: camMode,
      overlays,
      ghostSchedule: gSched,
      windMaxAbs: wMaxAbs,
    } = liveStateRef.current;
    const map = mapRef.current;
    const sample = interpolatePointAtTime(pts, t);

    if (sample && runnerMarkerRef.current) {
      runnerMarkerRef.current.setLngLat([sample.lng, sample.lat]);
    }

    if (capeRendererRef.current) {
      capeRendererRef.current.setEnabled(overlays.windCape);
      capeRendererRef.current.setWind(
        sample?.windSpeed,
        sample?.windGust,
        sample?.windDeg,
        sample?.headwind,
        wMaxAbs
      );
    }

    if (ghostMarkerRef.current) {
      const ghostEl = ghostMarkerRef.current.getElement();
      if (overlays.ghostPacer && gSched) {
        const gEval = evaluateGhostAtTime(gSched, pts, t);
        const gCoord = gEval ? interpolateGpsAtDistance(pts, gEval.distanceM) : null;
        if (gCoord) {
          ghostEl.style.display = 'block';
          ghostMarkerRef.current.setLngLat(gCoord);
        } else {
          ghostEl.style.display = 'none';
        }
      } else {
        ghostEl.style.display = 'none';
      }
    }

    if (!map || !sample || camMode === 'free') return;

    const now = performance.now();
    if (now - lastCamUpdateRef.current < 50) return;
    lastCamUpdateRef.current = now;

    const activePt = findNearestGpsPoint(pts, sample.index);
    const aheadPt = findNearestGpsPoint(pts, Math.min(pts.length - 1, sample.index + 12));
    let targetBearing = smoothBearingRef.current ?? map.getBearing();
    if (activePt && aheadPt && aheadPt !== activePt) {
      const rawBearing = computeBearing(activePt, aheadPt);
      if (smoothBearingRef.current === null) {
        smoothBearingRef.current = rawBearing;
      } else {
        // Shortest angular interpolation
        const diff = ((rawBearing - smoothBearingRef.current + 540) % 360) - 180;
        smoothBearingRef.current = (smoothBearingRef.current + diff * 0.14 + 360) % 360;
      }
      targetBearing = smoothBearingRef.current;
    }

    if (camMode === 'godseye') {
      map.easeTo({
        center: [sample.lng, sample.lat],
        zoom: 15.2,
        pitch: 58,
        bearing: targetBearing * 0.35 - 15,
        duration: 140,
        easing: (u) => u,
      });
    } else if (camMode === 'chase') {
      map.easeTo({
        center: [sample.lng, sample.lat],
        zoom: 16.7,
        pitch: 70,
        bearing: targetBearing,
        duration: 140,
        easing: (u) => u,
      });
    } else if (camMode === 'topdown') {
      map.easeTo({
        center: [sample.lng, sample.lat],
        zoom: 15.4,
        pitch: 0,
        bearing: 0,
        duration: 140,
        easing: (u) => u,
      });
    }
  };

  // Continuous 60fps linear-interpolated marker loop while playing
  useEffect(() => {
    if (!playing || points.length === 0) return;
    let rafId = 0;
    const tick = () => {
      updateMarkersAtTime(playTimeRef.current);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, points, playTimeRef]);

  // Immediate sync when paused/scrubbed or overlays change
  useEffect(() => {
    const t = playing ? playTimeRef.current : (points[activeIndex]?.t ?? 0);
    updateMarkersAtTime(t);
  }, [
    activeIndex,
    ghostIndex,
    playing,
    cameraMode,
    config.overlays.ghostPacer,
    config.overlays.windCape,
    points,
    ghostSchedule,
    windMaxAbs,
  ]);

  if (mapError) {
    return (
      <div
        className="run-map-canvas"
        role="region"
        aria-label="3D replay map fallback"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'grid',
          placeItems: 'center',
          padding: '1.5rem',
          background: 'var(--bg-elevated)',
          textAlign: 'center',
        }}
      >
        <div style={{ maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <Mountain size={28} color="var(--accent-amber)" aria-hidden="true" />
          <div className="card-title">3D Run Map Unavailable</div>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            3D terrain requires WebGL ({mapError}). Live HUD metrics, telemetry charts, and timeline scrubbing remain active.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="run-map-canvas"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
    />
  );
}
