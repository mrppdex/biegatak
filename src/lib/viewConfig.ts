import type { ViewConfig } from '../types/intervals';

const STORAGE_KEY = 'biegatak.viewConfig.v1';

export const PRESET_CONFIGS: Record<'scenic' | 'targets' | 'telemetry', Omit<ViewConfig, 'units' | 'basemap'>> = {
  scenic: {
    preset: 'scenic',
    terrainExaggeration: 1.5,
    pathChannel: 'pace',
    hud: {
      pace: true,
      gap: false,
      hr: true,
      elevation: true,
      grade: true,
      cadence: false,
      stride: false,
      watts: false,
      distanceTime: true,
      targetDelta: false,
      wind: false,
    },
    charts: {
      elevation: true,
      pace: true,
      gap: false,
      hr: true,
      cadence: false,
      watts: false,
      grade: false,
      wind: false,
    },
    overlays: {
      terrain3d: true,
      contours: true,
      splitPins: true,
      intervalPins: false,
      climbPins: true,
      prPins: true,
      ghostPacer: false,
      windCape: true,
    },
    showDeck: true,
  },
  targets: {
    preset: 'targets',
    terrainExaggeration: 1.3,
    pathChannel: 'gap',
    hud: {
      pace: true,
      gap: true,
      hr: true,
      elevation: false,
      grade: false,
      cadence: true,
      stride: false,
      watts: false,
      distanceTime: true,
      targetDelta: true,
      wind: true,
    },
    charts: {
      elevation: true,
      pace: true,
      gap: true,
      hr: true,
      cadence: false,
      watts: false,
      grade: false,
      wind: false,
    },
    overlays: {
      terrain3d: true,
      contours: true,
      splitPins: true,
      intervalPins: true,
      climbPins: false,
      prPins: true,
      ghostPacer: true,
      windCape: true,
    },
    showDeck: true,
  },
  telemetry: {
    preset: 'telemetry',
    terrainExaggeration: 1.4,
    pathChannel: 'hrZone',
    hud: {
      pace: true,
      gap: true,
      hr: true,
      elevation: true,
      grade: true,
      cadence: true,
      stride: true,
      watts: true,
      distanceTime: true,
      targetDelta: true,
      wind: true,
    },
    charts: {
      elevation: true,
      pace: true,
      gap: true,
      hr: true,
      cadence: true,
      watts: true,
      grade: true,
      wind: true,
    },
    overlays: {
      terrain3d: true,
      contours: true,
      splitPins: true,
      intervalPins: true,
      climbPins: true,
      prPins: true,
      ghostPacer: true,
      windCape: true,
    },
    showDeck: true,
  },
};

export const DEFAULT_VIEW_CONFIG: ViewConfig = {
  ...PRESET_CONFIGS.targets,
  units: 'metric',
  basemap: 'topo',
};

export function loadViewConfig(): ViewConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VIEW_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_VIEW_CONFIG,
      ...parsed,
      hud: { ...DEFAULT_VIEW_CONFIG.hud, ...(parsed.hud || {}) },
      charts: { ...DEFAULT_VIEW_CONFIG.charts, ...(parsed.charts || {}) },
      overlays: { ...DEFAULT_VIEW_CONFIG.overlays, ...(parsed.overlays || {}) },
    };
  } catch {
    return DEFAULT_VIEW_CONFIG;
  }
}

export function saveViewConfig(config: ViewConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}
