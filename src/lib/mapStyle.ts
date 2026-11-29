import maplibregl from 'maplibre-gl';
import mlcontour from 'maplibre-contour';
import type { BasemapStyle } from '../types/intervals';

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

let contourSourceInstance: InstanceType<typeof mlcontour.DemSource> | null = null;

export function ensureContourProtocol(): InstanceType<typeof mlcontour.DemSource> {
  if (!contourSourceInstance) {
    contourSourceInstance = new mlcontour.DemSource({
      url: TERRARIUM_URL,
      encoding: 'terrarium',
      maxzoom: 14,
      worker: true,
      cacheSize: 100,
      timeoutMs: 12000,
    });
    contourSourceInstance.setupMaplibre(maplibregl);
  }
  return contourSourceInstance;
}

export function createMapStyle(
  basemap: BasemapStyle,
  options: {
    showContours?: boolean;
    terrain3d?: boolean;
    terrainExaggeration?: number;
    maptilerKey?: string;
  } = {}
): maplibregl.StyleSpecification {
  const {
    showContours = true,
    terrain3d = true,
    terrainExaggeration = 1.4,
    maptilerKey = '',
  } = options;

  const demSource = ensureContourProtocol();

  let rasterTiles: string[];
  let referenceTiles: string[] | null = null;
  let attribution: string;
  let rasterPaint: Record<string, any> = {};

  if (basemap === 'satellite') {
    rasterTiles = [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ];
    attribution = 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics';
    rasterPaint = { 'raster-brightness-max': 0.92, 'raster-contrast': 0.08 };
  } else if (basemap === 'slate') {
    rasterTiles = [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ];
    referenceTiles = [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    ];
    attribution = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors';
    rasterPaint = { 'raster-brightness-min': 0.04, 'raster-contrast': 0.16 };
  } else {
    // High-contrast outdoor topographic
    if (maptilerKey) {
      rasterTiles = [
        `https://api.maptiler.com/maps/outdoor-v2/{z}/{x}/{y}.png?key=${encodeURIComponent(maptilerKey)}`,
      ];
      attribution = '&copy; MapTiler &copy; OpenStreetMap contributors';
    } else {
      rasterTiles = [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      ];
      attribution = 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, USGS, NASA, NGA';
    }
    rasterPaint = {
      'raster-brightness-max': 0.88,
      'raster-saturation': -0.18,
      'raster-contrast': 0.14,
    };
  }

  const sources: Record<string, any> = {
    basemap: {
      type: 'raster',
      tiles: rasterTiles,
      tileSize: 256,
      maxzoom: 18,
      attribution,
    },
    terrainDem: {
      type: 'raster-dem',
      tiles: [TERRARIUM_URL],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
    },
    hillshadeDem: {
      type: 'raster-dem',
      tiles: [TERRARIUM_URL],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
    },
    contours: {
      type: 'vector',
      tiles: [
        demSource.contourProtocolUrl({
          multiplier: 1,
          thresholds: {
            11: [50, 200],
            12: [20, 100],
            13: [10, 50],
            14: [10, 50],
            15: [5, 25],
          },
          elevationKey: 'ele',
          levelKey: 'level',
          contourLayer: 'contours',
        }),
      ],
      maxzoom: 15,
    },
  };

  if (referenceTiles) {
    sources.basemapRef = {
      type: 'raster',
      tiles: referenceTiles,
      tileSize: 256,
      maxzoom: 16,
    };
  }

  const contourColor =
    basemap === 'slate'
      ? 'rgba(216, 200, 174, 0.28)'
      : basemap === 'satellite'
      ? 'rgba(244, 239, 230, 0.34)'
      : 'rgba(110, 74, 42, 0.38)';

  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'basemap-layer',
      type: 'raster',
      source: 'basemap',
      paint: rasterPaint,
    },
    ...(referenceTiles
      ? [
          {
            id: 'basemap-ref-layer',
            type: 'raster' as const,
            source: 'basemapRef',
            paint: { 'raster-opacity': 0.85 },
          },
        ]
      : []),
    {
      id: 'terrain-hillshade',
      type: 'hillshade',
      source: 'hillshadeDem',
      paint: {
        'hillshade-exaggeration': basemap === 'slate' ? 0.55 : 0.42,
        'hillshade-shadow-color': basemap === 'slate' ? '#04070a' : '#1b242c',
        'hillshade-highlight-color': basemap === 'slate' ? '#334155' : '#fff8eb',
        'hillshade-accent-color': '#2b3640',
      },
    },
  ];

  if (showContours) {
    layers.push({
      id: 'contour-lines',
      type: 'line',
      source: 'contours',
      'source-layer': 'contours',
      paint: {
        'line-color': contourColor,
        'line-width': ['match', ['get', 'level'], 1, 1.35, 0.65],
      },
    });
  }

  const skySpec =
    basemap === 'slate'
      ? {
          'sky-color': '#0b1117',
          'sky-horizon-blend': 0.5,
          'horizon-color': '#18232e',
          'horizon-fog-blend': 0.7,
          'fog-color': '#10171f',
          'fog-ground-blend': 0.55,
        }
      : {
          'sky-color': '#1d2d3d',
          'sky-horizon-blend': 0.55,
          'horizon-color': '#556878',
          'horizon-fog-blend': 0.65,
          'fog-color': '#253340',
          'fog-ground-blend': 0.45,
        };

  return {
    version: 8,
    sources,
    layers,
    sky: skySpec,
    ...(terrain3d
      ? {
          terrain: {
            source: 'terrainDem',
            exaggeration: terrainExaggeration,
          },
        }
      : {}),
  } as maplibregl.StyleSpecification;
}
