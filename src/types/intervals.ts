export type UnitSystem = 'metric' | 'imperial';

export type BasemapStyle = 'topo' | 'satellite' | 'slate';

export type CameraMode = 'free' | 'godseye' | 'chase' | 'topdown';

export type PathColorChannel =
  | 'pace'
  | 'gap'
  | 'hr'
  | 'hrZone'
  | 'altitude'
  | 'grade'
  | 'cadence'
  | 'watts'
  | 'wind';

export interface AthleteSummary {
  id: string;
  name: string;
  city?: string;
  country?: string;
  restingHr?: number;
  weight?: number;
  profileMedium?: string;
}

export interface RunSettings {
  lthr?: number;
  max_hr?: number;
  hr_zones?: number[];
  hr_zone_names?: string[];
  threshold_pace?: number;
  pace_zones?: number[];
  pace_zone_names?: string[];
  best_effort_distances?: number[];
}

export interface ActivitySummary {
  id: string;
  start_date_local: string;
  type: string;
  name: string;
  description?: string | null;
  distance?: number | null;
  moving_time?: number | null;
  elapsed_time?: number | null;
  total_elevation_gain?: number | null;
  total_elevation_loss?: number | null;
  average_speed?: number | null;
  max_speed?: number | null;
  gap?: number | null;
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  average_cadence?: number | null;
  average_stride?: number | null;
  icu_average_watts?: number | null;
  icu_weighted_avg_watts?: number | null;
  icu_training_load?: number | null;
  icu_ctl?: number | null;
  icu_atl?: number | null;
  decoupling?: number | null;
  compliance?: number | null;
  paired_event_id?: number | null;
  perceived_exertion?: number | null;
  feel?: number | null;
  calories?: number | null;
  carbs_used?: number | null;
  average_temp?: number | null;
  device_name?: string | null;
  gear?: { id?: string; name?: string } | null;
  tags?: string[] | null;
  race?: boolean | null;
  stream_types?: string[] | null;
  icu_hr_zone_times?: number[] | null;
  gap_zone_times?: number[] | null;
  icu_zone_times?: number[] | null;
  icu_hr_zones?: number[] | null;
  pace_zones?: number[] | null;
  lthr?: number | null;
  threshold_pace?: number | null;
}

export interface WellnessDay {
  id: string;
  ctl?: number | null;
  atl?: number | null;
  rampRate?: number | null;
  restingHR?: number | null;
  hrv?: number | null;
  sleepSecs?: number | null;
  sleepScore?: number | null;
  weight?: number | null;
  steps?: number | null;
  vo2max?: number | null;
}

export interface CalendarEvent {
  id: number;
  start_date_local: string;
  category: string;
  type?: string | null;
  name?: string | null;
  description?: string | null;
  paired_activity_id?: string | null;
  target?: string | null;
  workout_doc?: {
    steps?: any[];
    distance?: number;
    duration?: number;
    description?: string;
  } | null;
}

export interface RoutePolyline {
  activityId: string;
  startDateLocal: string;
  type: string;
  name: string;
  distance: number | null;
  movingTime: number | null;
  averageSpeed: number | null;
  averageHeartrate: number | null;
  elevationGain: number | null;
  coords: [number, number][];
  bounds: [[number, number], [number, number]] | null;
}

export interface RollupBucket {
  week?: string;
  month?: string;
  distance: number;
  elevation: number;
  time: number;
  load: number;
  runs: number;
}

export interface BestEffort {
  label: string;
  distance: number;
  timeSec: number;
  paceSecKm: number;
  activityId: string | null;
  activityName: string | null;
  date: string | null;
}

export interface OverviewResponse {
  athlete: AthleteSummary | null;
  runSettings: RunSettings | null;
  lastSyncAt: string | null;
  sportCounts: Record<string, number>;
  activities: ActivitySummary[];
  wellness: WellnessDay[];
  events: CalendarEvent[];
  routes: RoutePolyline[];
  rollups: {
    weekly: RollupBucket[];
    monthly: RollupBucket[];
  };
  bestEfforts: BestEffort[];
  gear: any[];
  mapConfig: {
    maptilerKey: string;
    mapboxKey: string;
  };
}

export interface StreamPoint {
  i: number;
  t: number;
  d: number;
  lat: number | null;
  lng: number | null;
  alt: number | null;
  speed: number | null;
  gapSpeed: number | null;
  hr: number | null;
  hrZone: number | null;
  paceZone: number | null;
  cadence: number | null;
  stride: number | null;
  watts: number | null;
  grade: number | null;
  windSpeed?: number | null;
  windGust?: number | null;
  windDeg?: number | null;
  headwind?: number | null;
}

export interface SplitRow {
  index: number;
  label: string;
  startIndex: number;
  endIndex: number;
  distance: number;
  duration: number;
  avgSpeed: number;
  gapSpeed: number;
  avgHr: number | null;
  maxHr: number | null;
  elevGain: number;
  elevLoss: number;
  avgCadence: number | null;
  avgWatts: number | null;
  avgGrade: number;
  pinCoord: [number, number] | null;
}

export interface ClimbSegment {
  id: string;
  name: string;
  startIndex: number;
  endIndex: number;
  summitIndex: number;
  distance: number;
  elevGain: number;
  avgGrade: number;
  maxGrade: number;
  duration: number;
  vam: number;
  startCoord: [number, number] | null;
  summitCoord: [number, number] | null;
}

export interface PlannedStepComparison {
  index: number;
  label: string;
  kind: 'WARMUP' | 'WORK' | 'RECOVERY' | 'COOLDOWN' | 'STEP';
  targetType: 'pace' | 'hr' | 'power' | 'open';
  targetMin: number | null;
  targetMax: number | null;
  targetText: string;
  plannedDuration: number | null;
  plannedDistance: number | null;
  actualDuration: number;
  actualDistance: number;
  actualSpeed: number | null;
  actualPaceSecsKm: number | null;
  actualHr: number | null;
  actualWatts: number | null;
  status: 'HIT' | 'FAST' | 'SLOW' | 'OVER' | 'UNDER' | 'INFO';
  startIndex: number;
  endIndex: number;
  startCoord: [number, number] | null;
}

export interface RunBadges {
  negativeSplit: {
    achieved: boolean;
    firstHalfPaceSec: number | null;
    secondHalfPaceSec: number | null;
    deltaSec: number | null;
  };
  aerobicDecoupling: {
    percent: number | null;
    status: 'EXCELLENT' | 'GOOD' | 'DRIFT' | 'UNKNOWN';
  };
  bestRunSegments: Array<{
    label: string;
    distance: number;
    timeSec: number;
    paceSecKm: number;
    startIndex: number;
    endIndex: number;
    midCoord: [number, number] | null;
  }>;
  compliance: number | null;
  elevationPerKm: number;
}

export interface ActivityBundle {
  activity: ActivitySummary & { icu_intervals?: any[]; icu_groups?: any[] };
  pairedEvent: CalendarEvent | null;
  runSettings: RunSettings | null;
  points: StreamPoint[];
  splitsKm: SplitRow[];
  splitsMi: SplitRow[];
  climbs: ClimbSegment[];
  intervals: any[];
  plannedTargets: PlannedStepComparison[];
  badges: RunBadges;
  bounds: [[number, number], [number, number]] | null;
  weather: any;
  windMeta?: {
    source: string;
    avgWindMs: number | null;
    maxGustMs: number | null;
    prevailingDeg: number | null;
    sampleCount: number;
  };
}

export interface HudVisibility {
  pace: boolean;
  gap: boolean;
  hr: boolean;
  elevation: boolean;
  grade: boolean;
  cadence: boolean;
  stride: boolean;
  watts: boolean;
  distanceTime: boolean;
  targetDelta: boolean;
  wind: boolean;
}

export interface ChartStreamVisibility {
  elevation: boolean;
  pace: boolean;
  gap: boolean;
  hr: boolean;
  cadence: boolean;
  watts: boolean;
  grade: boolean;
  wind: boolean;
}

export interface MapOverlayVisibility {
  terrain3d: boolean;
  contours: boolean;
  splitPins: boolean;
  intervalPins: boolean;
  climbPins: boolean;
  prPins: boolean;
  ghostPacer: boolean;
  windCape: boolean;
}

export interface ViewConfig {
  preset: 'scenic' | 'targets' | 'telemetry' | 'custom';
  units: UnitSystem;
  basemap: BasemapStyle;
  terrainExaggeration: number;
  pathChannel: PathColorChannel;
  hud: HudVisibility;
  charts: ChartStreamVisibility;
  overlays: MapOverlayVisibility;
  showDeck: boolean;
}
