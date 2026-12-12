import type { TodayRunForecast } from './patterns';

export type CoachProvider = 'agy' | 'aistudio' | 'deepseek';

export type CoachRoutineKey =
  | 'briefing'
  | 'debrief'
  | 'weekly'
  | 'interference'
  | 'block3';

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  description: string;
}

export interface CoachGoal {
  distance: string;
  distanceKm: number;
  targetTimeSec: number;
  targetLabel: string;
  targetPaceSecKm: number;
  horizon: string;
  targetDate?: string;
  priority?: 'A' | 'B' | 'C';
}

export interface CoachAbilitiesProfile {
  recentRaceDistanceKm?: number;
  recentRaceTimeSec?: number;
  recentRaceDate?: string;
  weeklyKmCap?: number;
  maxLongRunKm?: number;
  maxLongRunMin?: number;
  updatedAt?: string;
}

export interface CoachProfile {
  athleteName: string;
  location: {
    name: string;
    lat: number;
    lon: number;
    timezone: string;
  };
  goals: CoachGoal[];
  abilities?: CoachAbilitiesProfile;
  schedule: {
    weekdayRunTime: string;
    weekendRunTime: string;
    weekdayQualityMaxMin: number;
    restDays: string[];
    runsPerWeek: number;
    flexibleFridayRest: boolean;
  };
  physiology: {
    vdotEstimate: number;
    thresholdPaceMps: number;
    lthr: number;
    maxHr: number;
    easyHrCapBpm: number;
    easyHrCapPctLthr: number;
    hrZones: number[];
  };
  standingRules: string[];
}

export interface CoachMemoryItem {
  id: number;
  category: string;
  fact: string;
  source: string;
  createdAt: string;
}

export interface ShoeStatusItem {
  key: string;
  name: string;
  use: string;
  baselineKm: number;
  limitKm: number;
  warnKm: number;
  urgentKm: number;
  addedKm: number;
  totalKm: number;
  remainingKm: number;
  pctUsed: number;
  alertLevel: 'ok' | 'warn' | 'urgent' | 'retire';
  runCount: number;
}

export interface ShoeLedgerReport {
  baselineCutoffDate: string;
  shoes: ShoeStatusItem[];
  recentAssignments: Array<{
    activityId: string;
    date: string;
    name: string;
    distanceKm: number;
    shoeKey: string;
    shoeName: string;
    reason: string;
    isOverride: boolean;
  }>;
  dateOverrides: Record<string, { shoeKey: string; reason: string }>;
  activityOverrides: Record<string, { shoeKey: string; reason: string }>;
}

export interface ReadinessSnapshot {
  asOfDate: string;
  verdict: 'GREEN' | 'AMBER' | 'RED';
  reasons: string[];
  recommendation: string;
  hrv: {
    todayMs: number | null;
    mean60Ms: number | null;
    sd60Ms: number | null;
    lowBoundMs: number | null;
    highBoundMs: number | null;
    n60: number;
    legacyLowDaysInLast3: number;
    legacyRuleTriggered: boolean;
    todayZ: number | null;
    lnMean60: number | null;
    lnSd60: number | null;
    swcLowLn: number | null;
    swcHighLn: number | null;
    lnMean7: number | null;
    lnCv7Pct: number | null;
    rawCv7Pct: number | null;
    lnStatus: 'suppressed' | 'normal' | 'elevated' | 'unknown';
    recent7Days: Array<{ date: string; hrv: number | null; rhr: number | null; sleepH: number | null }>;
  };
  rhr: {
    todayBpm: number | null;
    mean60Bpm: number | null;
    sd60Bpm: number | null;
    todayZ: number | null;
  };
  sleep: {
    lastNightH: number | null;
    median60H: number | null;
    balance3dH: number | null;
  };
  load: {
    ctl: number | null;
    atl: number | null;
    tsb: number | null;
    ewmaAcuteRun: number;
    ewmaChronicRun: number;
    ewmaAcwrRun: number | null;
    ewmaAcwrStatus: 'underloaded' | 'sweet_spot' | 'caution' | 'high_risk' | 'unknown';
    ewmaAcuteAll: number;
    ewmaChronicAll: number;
    ewmaAcwrAll: number | null;
    monotony7dRun: number | null;
    strain7dRun: number | null;
    monotony7dAll: number | null;
    strain7dAll: number | null;
    runLoad7d: number;
    allLoad7d: number;
  };
  recentCrossTraining48h: Array<{
    id: string;
    date: string;
    type: string;
    name: string;
    hoursAgo: number;
    load: number;
  }>;
}

export interface EfficiencyAndVdotReport {
  vdot: {
    current: number;
    source: string;
    thresholdPaceSecKm: number;
    predictions: Array<{ distance: string; distanceKm: number; timeSec: number; paceSecKm: number }>;
    goalGaps: Array<{
      distance: string;
      targetLabel: string;
      targetTimeSec: number;
      predictedTimeSec: number;
      deltaSec: number;
      targetVdot: number;
      vdotGap: number;
    }>;
  };
  paceAt145: {
    samples: Array<{
      activityId: string;
      date: string;
      name: string;
      secsInBand: number;
      rawPaceSecKm: number;
      gapPaceSecKm: number | null;
    }>;
    recentMeanSecKm: number | null;
    priorMeanSecKm: number | null;
    deltaSecKm: number | null;
  };
  zoneDistribution28d: {
    totalMinutes: number;
    easyPct: number;
    greyPct: number;
    hardPct: number;
    polarizedCompliant: boolean;
  };
  patternLab: {
    filteredRunCount: number;
    recent30dCerZ: number | null;
    prior30dCerZ: number | null;
    recent30dHrResidualBpm: number | null;
    phenotypeCounts: Record<string, number>;
    topDrivers: Array<{
      key: string;
      label: string;
      partialRho: number;
      qValue: number;
      significance: string;
      sweetSpotText: string | null;
    }>;
    topFlowRecipe: string | null;
    topForcedTrap: string | null;
    strengthLagHighlight: string | null;
  };
}

export interface WeatherDaySlot {
  date: string;
  dayName: string;
  targetTime: string;
  tempC: number | null;
  apparentTempC: number | null;
  precipMm: number | null;
  windKmh: number | null;
  windGustsKmh: number | null;
  windDirDeg: number | null;
  gustAlert: boolean;
  sunrise: string | null;
  sunset: string | null;
  nearbySlots: Array<{
    time: string;
    tempC: number | null;
    precipMm: number | null;
    windKmh: number | null;
    windGustsKmh: number | null;
  }>;
}

export interface WeatherForecastResult {
  available: boolean;
  locationName: string;
  timezone: string;
  fetchedAt: string;
  days: WeatherDaySlot[];
  error?: string;
}

export interface CoachActionRecord {
  id: string;
  threadId: string | null;
  kind: 'upsert_workouts' | 'move_workout' | 'delete_workout';
  title: string;
  rationale: string;
  payload: any;
  warnings: string[];
  status: 'pending' | 'approved' | 'rejected';
  result: any;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CoachToolTraceItem {
  name: string;
  args: Record<string, any>;
  summary: string;
  actionId?: string;
}

export interface CoachThread {
  id: string;
  title: string;
  kind: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoachMessage {
  id: number;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  toolTrace: CoachToolTraceItem[];
  actionIds: string[];
  model: string | null;
  createdAt: string;
}

export interface CoachDashboardResponse {
  configured: boolean;
  activeProvider: CoachProvider;
  activeModel: string;
  agyInstalled: boolean;
  hasGeminiKey: boolean;
  hasDeepseekKey: boolean;
  profile: CoachProfile;
  readiness: ReadinessSnapshot;
  efficiency: EfficiencyAndVdotReport;
  shoes: ShoeLedgerReport;
  upcomingEvents: Array<{
    id: number;
    startDateLocal: string;
    category: string;
    type: string | null;
    name: string | null;
    description: string;
    pairedActivityId: string | null;
  }>;
  weather: WeatherForecastResult;
  memories: CoachMemoryItem[];
  pendingActions: CoachActionRecord[];
  todayForecast: TodayRunForecast | null;
  latestRun: {
    id: string;
    date: string;
    name: string;
    distanceKm: number;
    movingMin: number;
    avgPaceSecKm: number | null;
    avgHr: number | null;
  } | null;
  crossApp?: CrossAppContextSummary | null;
  orchestratedPlan?: OrchestratedPlan | null;
  pendingSztabPlan?: PendingSztabPlan | null;
}

export interface OrchestratedWorkoutStep {
  label: string;
  durationMin?: number;
  distanceKm?: number;
  targetType: 'pace' | 'hr' | 'free';
  targetValue: string;
  notes?: string;
}

export interface OrchestratedRunningSession {
  id: string;
  date: string;
  slot?: 'AM' | 'PM';
  name: string;
  modality: 'run_easy' | 'run_threshold' | 'run_intervals' | 'run_long' | 'trail_run' | 'recovery';
  durationMin: number;
  distanceKm: number;
  elevationGainM?: number;
  intensity: 'low' | 'moderate' | 'high';
  description: string;
  steps: OrchestratedWorkoutStep[];
  warnings?: string[];
  rationale?: string;
  externalId?: string;
  committedToIntervals?: boolean;
}

export interface OrchestratedPlan {
  id: string;
  orchestratedBy: 'sztab';
  directiveId?: string;
  priorityTier: 'primary_peak' | 'secondary_build' | 'maintenance' | 'excluded';
  weekStart: string;
  weekEnd: string;
  syncedAt: string;
  updatedAt: string;
  rationale: string;
  mode: 'live' | 'snapshot' | 'byok';
  sessions: OrchestratedRunningSession[];
  toolTrace?: CoachToolTraceItem[];
  committedEventIds?: number[];
}

export type CrossAppPeerApp = 'fieldwork' | 'biegatak' | 'cruxlab' | 'sztab';

export interface FieldworkLoadEventMetadata {
  muscleSets?: Record<string, number>;
  eccentricLoad?: number;
  cnsLoad?: number;
  tendonLoad?: number;
  difficultyScalePct?: number;
  averageDifficulty?: number;
  concurrentRunCautionHours?: number;
  methodsCited?: string[];
  [key: string]: unknown;
}

export interface SztabStrengthPlanSummary {
  planId?: string;
  directiveId?: string;
  weekStart?: string;
  weekEnd?: string;
  priorityTier?: 'primary_peak' | 'secondary_build' | 'maintenance' | 'excluded';
  plannedSessions?: number;
  heavyLegDates?: string[];
  cautionHours?: number;
  focusMuscles?: string[];
  difficultyScalePct?: number;
  rationale?: string;
  updatedAt?: string;
}

export type SztabSessionDecision = 'pending' | 'accepted' | 'rejected';

export interface PendingSztabPlan extends OrchestratedPlan {
  proposalId: string;
  pushedAt: string;
  decisions?: Record<string, SztabSessionDecision>;
}

export interface SharedCalendarSession {
  id: string;
  proposalId?: string;
  sport: 'biegatak' | 'fieldwork' | 'cruxlab';
  trackId?: string;
  date: string;
  slot?: string;
  startTime?: string;
  durationMin: number;
  title: string;
  focusLabel?: string;
  intensity?: string;
  specSummary?: string;
  orchestratedBy?: string;
  acceptanceStatus: 'pending' | 'accepted' | 'rejected' | 'active';
  status?: 'pending' | 'accepted' | 'rejected' | 'active';
  completed?: boolean;
  deepLink: string;
}

export interface SharedCalendarPayload {
  updatedAt: string;
  weekStartIso: string;
  proposalId?: string;
  sessions: SharedCalendarSession[];
}

export interface SztabAcceptanceLedgerEntry {
  sessionId: string;
  proposalId: string;
  sport: string;
  date: string;
  status: 'pending' | 'accepted' | 'rejected';
  decidedAt: string;
}

export interface SharedMemoryItem {
  id: string;
  source: string;
  category: string;
  fact: string;
  createdAt: string;
  updatedAt: string;
}
export interface CrossAppLoadEvent {
  id?: string;
  sourceApp?: CrossAppPeerApp;
  source_app?: CrossAppPeerApp;
  externalEventId?: string;
  external_event_id?: string;
  occurredAt?: string;
  occurred_at?: string;
  localDate?: string;
  local_date?: string;
  durationMin?: number;
  duration_min?: number;
  modality: string;
  rpe: number | null;
  loadScore?: number;
  load_score?: number;
  lowerBodyLoad?: number;
  lower_body_load?: number;
  upperBodyLoad?: number;
  upper_body_load?: number;
  fingerLoad?: number;
  finger_load?: number;
  cardioLoad?: number;
  cardio_load?: number;
  distanceKm?: number | null;
  distance_km?: number | null;
  elevationGainM?: number | null;
  elevation_gain_m?: number | null;
  soreness?: Record<string, number>;
  summary?: string;
  metadata?: FieldworkLoadEventMetadata | Record<string, unknown>;
}

export interface CrossAppPeerNote {
  id: string;
  from_app: CrossAppPeerApp;
  to_app: CrossAppPeerApp;
  category:
    | 'fatigue_warning'
    | 'volume_adjustment'
    | 'injury_caution'
    | 'schedule_conflict'
    | 'recovery_clear'
    | 'goal_alignment';
  priority: 'low' | 'medium' | 'high';
  message: string;
  context?: Record<string, unknown> | string | null;
  context_json?: Record<string, unknown> | string | null;
  dedupe_key?: string | null;
  created_at: string;
  expires_at: string;
  acknowledged_at?: string | null;
}

export interface CrossAppContextSummary {
  app: CrossAppPeerApp;
  peerApp?: CrossAppPeerApp;
  peerApps?: CrossAppPeerApp[];
  days?: number;
  generatedAt?: string;
  recentLoad: CrossAppLoadEvent[];
  peerLoad?: CrossAppLoadEvent[];
  rollups?: {
    window48h: {
      lowerBodyLoad: number;
      upperBodyLoad: number;
      fingerLoad: number;
      cardioLoad: number;
      totalLoadScore: number;
      sessionCount: number;
    };
    window7d: {
      lowerBodyLoad: number;
      upperBodyLoad: number;
      fingerLoad: number;
      cardioLoad: number;
      totalLoadScore: number;
      sessionCount: number;
    };
    hardRunWithin48h: boolean;
    heavyLegsWithin48h: boolean;
    fingerLoadWithin48h: boolean;
    highlights: string[];
  };
  activePeerNotes: CrossAppPeerNote[];
  recentSentNotes?: CrossAppPeerNote[];
  strengthPlanSummary?: SztabStrengthPlanSummary | null;
}
