export type RunCohort = 'all' | 'easy' | 'workout' | 'long';

export type PatternTargetKey =
  | 'flow'
  | 'cer'
  | 'ier'
  | 'ser'
  | 'gap'
  | 'compliance';

export type RunPhenotype = 'flow' | 'forced' | 'heavy_legs' | 'depleted';

export type CovariateCategory =
  | 'sleep_autonomic'
  | 'run_microcycle'
  | 'crosstraining'
  | 'periodization'
  | 'environment';

export interface CovariateMeta {
  key: string;
  label: string;
  shortLabel: string;
  unit: string;
  category: CovariateCategory;
  description: string;
}

export interface PatternRunRow {
  id: string;
  date: string; // YYYY-MM-DD
  startDateLocal: string;
  name: string;
  cohort: 'easy' | 'workout' | 'long';
  distanceKm: number;
  durationMin: number;
  gapSpeed: number;
  avgHr: number;
  expectedHr: number;
  hrResidualBpm: number; // expected - actual (+ = more efficient / lower HR)
  flowScore: number; // standardized ~ -3..+3
  flowIndex: number; // 0..100
  cerZ: number;
  ierZ: number;
  serZ: number;
  gapZ: number;
  compliance: number | null;
  phenotype: RunPhenotype;
  cardiacAxis: number;
  mechanicalAxis: number;
  precedingContext: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
  covariates: Record<string, number | null>;
  predictedTarget: number;
  shapley: Record<string, number>; // exact additive contribution in target units
}

export interface LoessPoint {
  x: number;
  y: number;
  ciLow: number;
  ciHigh: number;
}

export interface CovariateImpact {
  key: string;
  label: string;
  shortLabel: string;
  unit: string;
  category: CovariateCategory;
  description: string;
  n: number;
  coveragePct: number;
  ridgeBeta: number;
  meanAbsShap: number;
  spearmanRho: number;
  partialRho: number;
  pValue: number;
  qValue: number; // Benjamini-Hochberg FDR
  significance: 'strong' | 'moderate' | 'suggestive' | 'noise';
  direction: 'positive' | 'negative' | 'nonlinear';
  sweetSpotText: string | null;
  loess: LoessPoint[];
  beeswarm: Array<{
    runId: string;
    runName: string;
    date: string;
    rawVal: number;
    normVal: number; // 0..1 for color scale
    shap: number;
    targetVal: number;
  }>;
}

export interface SubgroupRule {
  id: string;
  kind: 'flow_recipe' | 'forced_trap';
  conditions: string[];
  n: number;
  meanTarget: number;
  deltaTarget: number;
  cohenD: number;
  flowPct: number;
  forcedOrDepletedPct: number;
}

export interface LagCell {
  driverKey: string;
  driverLabel: string;
  lags: Array<{
    lagDays: number; // 0, -1, ..., -7
    rho: number;
    pValue: number;
    n: number;
  }>;
}

export interface PrecedingSequenceBucket {
  key: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
  label: string;
  subtitle: string;
  n: number;
  meanTarget: number;
  flowPct: number;
  forcedPct: number;
  heavyLegsPct: number;
  depletedPct: number;
}

export interface ForecastShapleyDriver {
  key: string;
  label: string;
  shortLabel: string;
  unit: string;
  category: CovariateCategory;
  value: number;
  baselineMean: number;
  shap: number;
  activeTargetShap: number;
}

export interface ForecastTwinRun {
  id: string;
  date: string;
  name: string;
  cohort: 'easy' | 'workout' | 'long';
  phenotype: RunPhenotype;
  flowIndex: number;
  flowScore: number;
  hrResidualBpm: number;
  similarityPct: number;
}

export interface ForecastMatchedRule {
  id: string;
  kind: 'flow_recipe' | 'forced_trap';
  conditions: string[];
  n: number;
  cohenD: number;
  flowPct: number;
  forcedOrDepletedPct: number;
}

export interface ForecastPlannedEvent {
  id: number;
  name: string;
  startDateLocal: string;
  description: string;
  plannedLoad: number | null;
  inferredCohort: 'easy' | 'workout' | 'long';
  pairedActivityId: string | null;
}

export interface ForecastObservedRun {
  id: string;
  name: string;
  startDateLocal: string;
  distanceKm: number;
  durationMin: number;
  avgHr: number;
  expectedHr: number;
  hrResidualBpm: number;
  flowScore: number;
  flowIndex: number;
  phenotype: RunPhenotype;
  cohort: 'easy' | 'workout' | 'long';
}

export interface TodayRunForecast {
  date: string;
  todayDate: string;
  isToday: boolean;
  status: 'upcoming' | 'completed_today';
  referenceStartLocal: string;
  startHour: number;
  cohortUsed: RunCohort;
  fallbackNote: string | null;
  plannedEvent: ForecastPlannedEvent | null;
  completedRunOnDate: ForecastObservedRun | null;
  outlook: 'prime' | 'favorable' | 'neutral' | 'caution' | 'strained';
  qualitySessionSuitability: 'green' | 'amber' | 'red';
  confidenceTier: 'high' | 'moderate' | 'low';
  trainingRunCount: number;
  flowModelLoocvR2: number;
  activeTargetLoocvR2: number;
  availableCovariatesCount: number;
  eligibleCovariatesCount: number;
  missingCovariates: string[];
  predictedFlowIndex: number;
  flowIndexCI80: [number, number];
  predictedFlowScore: number;
  flowScoreCI80: [number, number];
  predictedActiveTarget: number;
  activeTargetCI80: [number, number];
  predictedCerZ: number;
  predictedHrResidualBpm: number;
  predictedCardiacAxis: number;
  predictedMechanicalAxis: number;
  phenotypeProbabilities: Record<RunPhenotype, number>;
  mostLikelyPhenotype: RunPhenotype;
  precedingContext: {
    key: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
    label: string;
    subtitle: string;
    historicalN: number;
    historicalFlowPct: number;
    historicalForcedOrDepletedPct: number;
  };
  drivers: ForecastShapleyDriver[];
  topBoosters: ForecastShapleyDriver[];
  topDrags: ForecastShapleyDriver[];
  matchedRules: ForecastMatchedRule[];
  historicalTwins: ForecastTwinRun[];
  neighborSummary: {
    k: number;
    flowPct: number;
    forcedOrDepletedPct: number;
    meanFlowIndex: number;
  };
  weatherUsed: {
    source: 'live' | 'cache' | 'none';
    slotTime: string | null;
    tempC: number | null;
    windSpeedMs: number | null;
    windGustsKmh: number | null;
    precipMm: number | null;
  };
  availableHourOptions: Array<{
    hour: number;
    label: string;
    tempC: number | null;
    windSpeedMs: number | null;
    isPlanned?: boolean;
  }>;
  planningGuidance: string;
}

export interface PatternAnalysisResponse {
  meta: {
    totalRunsAvailable: number;
    filteredRunCount: number;
    fromDate: string;
    toDate: string;
    minAvailableDate: string;
    maxAvailableDate: string;
    cohort: RunCohort;
    target: PatternTargetKey;
    adjusted: boolean;
    includeCrossTraining: boolean;
    modelR2InSample: number;
    modelR2Loocv: number;
    optimalLambda: number;
    baselineMean: number;
    phenotypeCounts: Record<RunPhenotype, number>;
  };
  covariateCatalog: CovariateMeta[];
  runs: PatternRunRow[];
  impacts: CovariateImpact[];
  rules: SubgroupRule[];
  lagMatrix: LagCell[];
  sequenceBuckets: PrecedingSequenceBucket[];
  todayForecast: TodayRunForecast | null;
}
