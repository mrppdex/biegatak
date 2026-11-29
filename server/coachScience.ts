import { db, getConfig, setConfig } from './db.js';
import { getActivityBundle } from './intervals.js';
import { buildPatternAnalysis } from './patternEngine.js';

export interface CoachGoal {
  distance: string;
  distanceKm: number;
  targetTimeSec: number;
  targetLabel: string;
  targetPaceSecKm: number;
  horizon: string;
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

export interface ShoeDefinition {
  key: string;
  name: string;
  use: string;
  baselineKm: number;
  limitKm: number;
  warnKm: number;
  urgentKm: number;
}

export interface ShoeLedgerState {
  shoes: Record<string, ShoeDefinition>;
  baselineCutoffDate: string;
  baselineCutoffActivityId: string;
  dateOverrides: Record<string, { shoeKey: string; reason: string }>;
  activityOverrides: Record<string, { shoeKey: string; reason: string }>;
}

export interface ShoeStatusItem extends ShoeDefinition {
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

const DEFAULT_PROFILE: CoachProfile = {
  athleteName: 'Runner',
  location: {
    name: 'Chamonix, France',
    lat: 45.9237,
    lon: 6.8694,
    timezone: 'UTC',
  },
  goals: [
    {
      distance: 'Marathon',
      distanceKm: 42.195,
      targetTimeSec: 12600,
      targetLabel: '≤ 3:30:00',
      targetPaceSecKm: 298,
      horizon: '1–2 years',
    },
    {
      distance: 'Half Marathon',
      distanceKm: 21.0975,
      targetTimeSec: 5700,
      targetLabel: '≤ 1:35:00',
      targetPaceSecKm: 270,
      horizon: '1–2 years',
    },
    {
      distance: '5 km',
      distanceKm: 5,
      targetTimeSec: 1200,
      targetLabel: '< 20:00',
      targetPaceSecKm: 240,
      horizon: '1–2 years',
    },
  ],
  schedule: {
    weekdayRunTime: '18:00',
    weekendRunTime: '14:00',
    weekdayQualityMaxMin: 50,
    restDays: ['Mon', 'Fri'],
    runsPerWeek: 5,
    flexibleFridayRest: true,
  },
  physiology: {
    vdotEstimate: 43,
    thresholdPaceMps: 3.597,
    lthr: 168,
    maxHr: 200,
    easyHrCapBpm: 151,
    easyHrCapPctLthr: 90,
    hrZones: [142, 151, 159, 167, 173, 178, 200],
  },
  standingRules: [
    'Easy, long, and warm-up runs are HR-capped at 90% LTHR (76-90% LTHR).',
    'Never mutate Intervals.icu without explicit user approval; present block plans and schedule edits as approval cards first.',
    'Never use raw bpm targets or combined pace+HR targets in Intervals.icu workout text.',
    'Account for natural distance overshoot on easy and long runs when prescribing weekly volume.',
    'Keep heavy lower-body strength and hard cross-training at least 24 hours away from key quality sessions and long runs.',
    'Treat isolated optical HR spikes with caution (apply 60s smoothing; cool-down after quality reps is exempt from HR cap).',
  ],
};

const SEED_MEMORIES: Array<{ category: string; fact: string }> = [
  {
    category: 'preference',
    fact: 'Prefer quantitative precision: state sample sizes, confounders, effect sizes, and concise evidence-based reasoning.',
  },
  {
    category: 'equipment',
    fact: 'Intervals.icu workout syntax: write easy/warm-up HR caps as % LTHR (e.g. 76-90% LTHR) rather than raw bpm or combined pace+HR targets.',
  },
];

const DEFAULT_SHOE_LEDGER: ShoeLedgerState = {
  shoes: {
    long: {
      key: 'long',
      name: 'Long-Run / Marathon Shoe',
      use: 'Any run > 13 km, including long runs',
      baselineKm: 0,
      limitKm: 800,
      warnKm: 650,
      urgentKm: 750,
    },
    tempo: {
      key: 'tempo',
      name: 'Tempo / Speed Trainer',
      use: 'Fast sessions <= 13 km (intervals, threshold, hills) & easy + strides',
      baselineKm: 0,
      limitKm: 800,
      warnKm: 650,
      urgentKm: 750,
    },
    easy: {
      key: 'easy',
      name: 'Daily Easy Trainer',
      use: 'Plain easy runs <= 13 km, no strides',
      baselineKm: 0,
      limitKm: 800,
      warnKm: 650,
      urgentKm: 750,
    },
  },
  baselineCutoffDate: '2026-01-01',
  baselineCutoffActivityId: '',
  dateOverrides: {},
  activityOverrides: {},
};

const RUNNING_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Track']);
const CROSS_TRAINING_TYPES = new Set([
  'WeightTraining',
  'RockClimbing',
  'HighIntensityIntervalTraining',
  'Swim',
]);

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function sampleSd(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const v = arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1);
  return Math.sqrt(v);
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function addDaysStr(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function getCoachProfile(): CoachProfile {
  const raw = getConfig('coach_profile_json');
  let profile: CoachProfile;
  if (raw) {
    try {
      profile = { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
    } catch {
      profile = structuredClone(DEFAULT_PROFILE);
    }
  } else {
    profile = structuredClone(DEFAULT_PROFILE);
    setConfig('coach_profile_json', JSON.stringify(profile));
  }

  // Overlay live Intervals.icu runSettings when available
  const athleteRaw = getConfig('athlete_json');
  if (athleteRaw) {
    try {
      const athlete = JSON.parse(athleteRaw);
      const runSettings = athlete?.sportSettings?.find((s: any) => s.types?.includes('Run'));
      if (athlete?.name && (profile.athleteName === 'Runner' || profile.athleteName === 'Athlete')) {
        profile.athleteName = athlete.name;
      }
      if (runSettings) {
        if (typeof runSettings.lthr === 'number' && runSettings.lthr > 100) {
          profile.physiology.lthr = runSettings.lthr;
          profile.physiology.easyHrCapBpm = Math.round(
            (runSettings.lthr * profile.physiology.easyHrCapPctLthr) / 100
          );
        }
        if (typeof runSettings.max_hr === 'number' && runSettings.max_hr > 120) {
          profile.physiology.maxHr = runSettings.max_hr;
        }
        if (typeof runSettings.threshold_pace === 'number' && runSettings.threshold_pace > 1) {
          profile.physiology.thresholdPaceMps = runSettings.threshold_pace;
        }
        if (Array.isArray(runSettings.hr_zones) && runSettings.hr_zones.length >= 5) {
          profile.physiology.hrZones = runSettings.hr_zones;
        }
      }
    } catch {
      // Ignore malformed athlete_json
    }
  }

  return profile;
}

export function saveCoachProfile(next: Partial<CoachProfile>): CoachProfile {
  const current = getCoachProfile();
  const merged: CoachProfile = {
    ...current,
    ...next,
    location: { ...current.location, ...(next.location || {}) },
    schedule: { ...current.schedule, ...(next.schedule || {}) },
    physiology: { ...current.physiology, ...(next.physiology || {}) },
    goals: Array.isArray(next.goals) ? next.goals : current.goals,
    standingRules: Array.isArray(next.standingRules) ? next.standingRules : current.standingRules,
  };
  setConfig('coach_profile_json', JSON.stringify(merged));
  return merged;
}

function ensureSeedMemories(): void {
  const cnt = (db.prepare('SELECT COUNT(*) as c FROM coach_memory').get() as { c: number }).c;
  if (cnt > 0) return;
  const now = new Date().toISOString();
  const stmt = db.prepare(
    'INSERT INTO coach_memory (category, fact, source, active, created_at) VALUES (?, ?, ?, 1, ?)'
  );
  for (const m of SEED_MEMORIES) {
    stmt.run(m.category, m.fact, 'seed', now);
  }
}

export function getCoachMemories(): CoachMemoryItem[] {
  ensureSeedMemories();
  const rows = db
    .prepare(
      'SELECT id, category, fact, source, created_at FROM coach_memory WHERE active = 1 ORDER BY id DESC'
    )
    .all() as any[];
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    fact: r.fact,
    source: r.source,
    createdAt: r.created_at,
  }));
}

export function addCoachMemory(
  category: string,
  fact: string,
  source: 'seed' | 'user' | 'agent' = 'user'
): CoachMemoryItem {
  ensureSeedMemories();
  const cleanFact = fact.trim();
  const existing = db
    .prepare('SELECT id, category, fact, source, created_at FROM coach_memory WHERE active = 1 AND lower(fact) = lower(?)')
    .get(cleanFact) as any;
  if (existing) {
    return {
      id: existing.id,
      category: existing.category,
      fact: existing.fact,
      source: existing.source,
      createdAt: existing.created_at,
    };
  }
  const now = new Date().toISOString();
  const res = db
    .prepare('INSERT INTO coach_memory (category, fact, source, active, created_at) VALUES (?, ?, ?, 1, ?)')
    .run(category.trim() || 'finding', cleanFact, source, now);
  return {
    id: Number(res.lastInsertRowid),
    category: category.trim() || 'finding',
    fact: cleanFact,
    source,
    createdAt: now,
  };
}

export function deleteCoachMemory(id: number): void {
  db.prepare('UPDATE coach_memory SET active = 0 WHERE id = ?').run(id);
}

function loadShoeLedgerState(): ShoeLedgerState {
  const raw = getConfig('shoe_ledger_json');
  if (raw) {
    try {
      return JSON.parse(raw) as ShoeLedgerState;
    } catch {
      // fall through to seed
    }
  }
  const seeded = structuredClone(DEFAULT_SHOE_LEDGER);
  setConfig('shoe_ledger_json', JSON.stringify(seeded));
  return seeded;
}

export function classifyShoeForRun(
  act: { id: string; start_date_local: string; name: string; distance: number | null },
  state: ShoeLedgerState
): { shoeKey: string; reason: string; isOverride: boolean } {
  const dateStr = (act.start_date_local || '').slice(0, 10);
  if (state.activityOverrides[act.id]) {
    const ov = state.activityOverrides[act.id];
    return { shoeKey: ov.shoeKey, reason: ov.reason, isOverride: true };
  }
  if (state.dateOverrides[dateStr]) {
    const ov = state.dateOverrides[dateStr];
    return { shoeKey: ov.shoeKey, reason: ov.reason, isOverride: true };
  }
  const distKm = (act.distance || 0) / 1000;
  const fallbackKey = Object.keys(state.shoes)[0] || 'easy';
  const longKey = state.shoes.long ? 'long' : state.shoes.adidas ? 'adidas' : fallbackKey;
  const tempoKey = state.shoes.tempo ? 'tempo' : state.shoes.kipstorm ? 'kipstorm' : fallbackKey;
  const easyKey = state.shoes.easy ? 'easy' : state.shoes.kipride ? 'kipride' : fallbackKey;
  if (distKm > 13) {
    return { shoeKey: longKey, reason: `Distance ${distKm.toFixed(2)} km > 13 km`, isOverride: false };
  }
  if (/stride|interval|threshold|tempo|hill|vo2|race|time trial|\btt\b|400|800|1km|\bmp\b/i.test(act.name || '')) {
    return { shoeKey: tempoKey, reason: 'Quality / strides session <= 13 km', isOverride: false };
  }
  return { shoeKey: easyKey, reason: 'Plain easy run <= 13 km', isOverride: false };
}

export function getShoeLedger(): ShoeLedgerReport {
  const state = loadShoeLedgerState();
  const runs = db
    .prepare(
      `SELECT id, start_date_local, name, distance
       FROM activities
       WHERE type IN ('Run','TrailRun','VirtualRun','Track')
         AND substr(start_date_local, 1, 10) > ?
       ORDER BY start_date_local ASC`
    )
    .all(state.baselineCutoffDate) as Array<{
    id: string;
    start_date_local: string;
    name: string;
    distance: number | null;
  }>;

  const addedByKey: Record<string, number> = {};
  const countByKey: Record<string, number> = {};
  for (const k of Object.keys(state.shoes)) {
    addedByKey[k] = 0;
    countByKey[k] = 0;
  }

  const assignments: ShoeLedgerReport['recentAssignments'] = [];
  for (const r of runs) {
    const distKm = Number(((r.distance || 0) / 1000).toFixed(2));
    const cls = classifyShoeForRun(r, state);
    const key = state.shoes[cls.shoeKey]
      ? cls.shoeKey
      : state.shoes.easy
        ? 'easy'
        : Object.keys(state.shoes)[0] || 'easy';
    addedByKey[key] = (addedByKey[key] || 0) + distKm;
    countByKey[key] = (countByKey[key] || 0) + 1;
    assignments.push({
      activityId: r.id,
      date: (r.start_date_local || '').slice(0, 10),
      name: r.name,
      distanceKm: distKm,
      shoeKey: key,
      shoeName: state.shoes[key]?.name || key,
      reason: cls.reason,
      isOverride: cls.isOverride,
    });
  }

  const shoes: ShoeStatusItem[] = Object.values(state.shoes).map((def) => {
    const addedKm = Number((addedByKey[def.key] || 0).toFixed(2));
    const totalKm = Number((def.baselineKm + addedKm).toFixed(2));
    const remainingKm = Number(Math.max(0, def.limitKm - totalKm).toFixed(1));
    const pctUsed = Number(((totalKm / def.limitKm) * 100).toFixed(1));
    const alertLevel: ShoeStatusItem['alertLevel'] =
      totalKm >= def.limitKm
        ? 'retire'
        : totalKm >= def.urgentKm
        ? 'urgent'
        : totalKm >= def.warnKm
        ? 'warn'
        : 'ok';
    return {
      ...def,
      addedKm,
      totalKm,
      remainingKm,
      pctUsed,
      alertLevel,
      runCount: countByKey[def.key] || 0,
    };
  });

  return {
    baselineCutoffDate: state.baselineCutoffDate,
    shoes,
    recentAssignments: assignments.slice(-25).reverse(),
    dateOverrides: state.dateOverrides,
    activityOverrides: state.activityOverrides,
  };
}

export function setShoeOverride(params: {
  activityId?: string;
  date?: string;
  shoeKey: string;
  reason?: string;
}): ShoeLedgerReport {
  const state = loadShoeLedgerState();
  if (!state.shoes[params.shoeKey]) {
    throw new Error(`Unknown shoeKey: ${params.shoeKey}`);
  }
  const reason = params.reason?.trim() || 'User override';
  if (params.activityId) {
    state.activityOverrides[params.activityId] = { shoeKey: params.shoeKey, reason };
  } else if (params.date) {
    state.dateOverrides[params.date] = { shoeKey: params.shoeKey, reason };
  } else {
    throw new Error('Provide either activityId or date for shoe override');
  }
  setConfig('shoe_ledger_json', JSON.stringify(state));
  return getShoeLedger();
}

export function deleteShoeOverride(key: string): ShoeLedgerReport {
  const state = loadShoeLedgerState();
  delete state.activityOverrides[key];
  delete state.dateOverrides[key];
  setConfig('shoe_ledger_json', JSON.stringify(state));
  return getShoeLedger();
}

export function computeReadinessSnapshot(requestedAsOfDate?: string): ReadinessSnapshot {
  const todayStr = new Date().toISOString().slice(0, 10);
  const wellnessRows = db
    .prepare(
      `SELECT id, ctl, atl, ramp_rate, resting_hr, hrv, sleep_secs, sleep_score
       FROM wellness
       WHERE id <= ?
       ORDER BY id ASC`
    )
    .all(requestedAsOfDate || todayStr) as Array<{
    id: string;
    ctl: number | null;
    atl: number | null;
    ramp_rate: number | null;
    resting_hr: number | null;
    hrv: number | null;
    sleep_secs: number | null;
    sleep_score: number | null;
  }>;

  // Pick the latest date that actually has wellness telemetry (or todayStr)
  let asOfRow = wellnessRows[wellnessRows.length - 1];
  for (let i = wellnessRows.length - 1; i >= 0; i--) {
    const w = wellnessRows[i];
    if (w.hrv != null || w.resting_hr != null || w.ctl != null) {
      asOfRow = w;
      break;
    }
  }
  const asOfDate = requestedAsOfDate || asOfRow?.id || todayStr;
  const byDate = new Map(wellnessRows.map((w) => [w.id, w]));

  // Strictly preceding 60-day baseline (d-60 .. d-1)
  const baselineHrvs: number[] = [];
  const baselineRhrs: number[] = [];
  const baselineSleeps: number[] = [];
  for (let offset = -60; offset <= -1; offset++) {
    const d = addDaysStr(asOfDate, offset);
    const w = byDate.get(d);
    if (!w) continue;
    if (typeof w.hrv === 'number' && w.hrv > 0) baselineHrvs.push(w.hrv);
    if (typeof w.resting_hr === 'number' && w.resting_hr > 25) baselineRhrs.push(w.resting_hr);
    if (typeof w.sleep_secs === 'number' && w.sleep_secs > 3600) {
      baselineSleeps.push(w.sleep_secs / 3600);
    }
  }

  const n60 = baselineHrvs.length;
  const mean60Ms = n60 >= 7 ? Number(mean(baselineHrvs).toFixed(1)) : null;
  const sd60Ms = n60 >= 7 ? Number(sampleSd(baselineHrvs).toFixed(1)) : null;
  const lowBoundMs =
    mean60Ms !== null && sd60Ms !== null ? Number((mean60Ms - sd60Ms).toFixed(1)) : null;
  const highBoundMs =
    mean60Ms !== null && sd60Ms !== null ? Number((mean60Ms + sd60Ms).toFixed(1)) : null;

  const lnBaseline = baselineHrvs.map((v) => Math.log(v));
  const lnMean60 = lnBaseline.length >= 7 ? Number(mean(lnBaseline).toFixed(4)) : null;
  const lnSd60 = lnBaseline.length >= 7 ? Number(sampleSd(lnBaseline).toFixed(4)) : null;
  const swcLowLn =
    lnMean60 !== null && lnSd60 !== null ? Number((lnMean60 - 0.5 * lnSd60).toFixed(4)) : null;
  const swcHighLn =
    lnMean60 !== null && lnSd60 !== null ? Number((lnMean60 + 0.5 * lnSd60).toFixed(4)) : null;

  const todayW = byDate.get(asOfDate);
  const todayMs = typeof todayW?.hrv === 'number' && todayW.hrv > 0 ? todayW.hrv : null;
  const todayZ =
    todayMs !== null && mean60Ms !== null && sd60Ms && sd60Ms > 0
      ? Number(((todayMs - mean60Ms) / sd60Ms).toFixed(2))
      : null;

  let legacyLowDaysInLast3 = 0;
  if (lowBoundMs !== null) {
    for (const off of [0, -1, -2]) {
      const w = byDate.get(addDaysStr(asOfDate, off));
      if (w && typeof w.hrv === 'number' && w.hrv > 0 && w.hrv < lowBoundMs) {
        legacyLowDaysInLast3++;
      }
    }
  }
  const legacyRuleTriggered = legacyLowDaysInLast3 >= 2;

  const recent7Days: ReadinessSnapshot['hrv']['recent7Days'] = [];
  const last7Hrvs: number[] = [];
  for (let off = -6; off <= 0; off++) {
    const d = addDaysStr(asOfDate, off);
    const w = byDate.get(d);
    const h = w && typeof w.hrv === 'number' && w.hrv > 0 ? w.hrv : null;
    if (h !== null) last7Hrvs.push(h);
    recent7Days.push({
      date: d,
      hrv: h,
      rhr: w && typeof w.resting_hr === 'number' ? w.resting_hr : null,
      sleepH:
        w && typeof w.sleep_secs === 'number' && w.sleep_secs > 0
          ? Number((w.sleep_secs / 3600).toFixed(2))
          : null,
    });
  }

  const ln7 = last7Hrvs.map((v) => Math.log(v));
  const lnMean7 = ln7.length >= 3 ? Number(mean(ln7).toFixed(4)) : null;
  const lnCv7Pct =
    ln7.length >= 3 && lnMean7 && lnMean7 > 0
      ? Number(((sampleSd(ln7) / lnMean7) * 100).toFixed(2))
      : null;
  const rawCv7Pct =
    last7Hrvs.length >= 3 && mean(last7Hrvs) > 0
      ? Number(((sampleSd(last7Hrvs) / mean(last7Hrvs)) * 100).toFixed(1))
      : null;

  let lnStatus: ReadinessSnapshot['hrv']['lnStatus'] = 'unknown';
  if (lnMean7 !== null && swcLowLn !== null && swcHighLn !== null) {
    if (lnMean7 < swcLowLn) lnStatus = 'suppressed';
    else if (lnMean7 > swcHighLn) lnStatus = 'elevated';
    else lnStatus = 'normal';
  }

  const mean60Bpm = baselineRhrs.length >= 7 ? Number(mean(baselineRhrs).toFixed(1)) : null;
  const sd60Bpm = baselineRhrs.length >= 7 ? Number(sampleSd(baselineRhrs).toFixed(1)) : null;
  const todayRhr = typeof todayW?.resting_hr === 'number' && todayW.resting_hr > 25 ? todayW.resting_hr : null;
  const todayRhrZ =
    todayRhr !== null && mean60Bpm !== null && sd60Bpm && sd60Bpm > 0
      ? Number(((todayRhr - mean60Bpm) / sd60Bpm).toFixed(2))
      : null;

  const median60H = baselineSleeps.length >= 7 ? Number(median(baselineSleeps).toFixed(2)) : null;
  const lastNightH =
    typeof todayW?.sleep_secs === 'number' && todayW.sleep_secs > 3600
      ? Number((todayW.sleep_secs / 3600).toFixed(2))
      : null;
  let balance3dH: number | null = null;
  if (median60H !== null) {
    let bal = 0;
    let cnt = 0;
    for (const off of [0, -1, -2]) {
      const w = byDate.get(addDaysStr(asOfDate, off));
      if (w && typeof w.sleep_secs === 'number' && w.sleep_secs > 3600) {
        bal += w.sleep_secs / 3600 - median60H;
        cnt++;
      }
    }
    if (cnt > 0) balance3dH = Number(bal.toFixed(2));
  }

  // EWMA ACWR & Foster Monotony / Strain across last 42 days
  const start42 = addDaysStr(asOfDate, -41);
  const actRows = db
    .prepare(
      `SELECT id, start_date_local, type, name, icu_training_load
       FROM activities
       WHERE substr(start_date_local, 1, 10) >= ?
         AND substr(start_date_local, 1, 10) <= ?
       ORDER BY start_date_local ASC`
    )
    .all(start42, asOfDate) as Array<{
    id: string;
    start_date_local: string;
    type: string;
    name: string;
    icu_training_load: number | null;
  }>;

  const dailyRun = new Map<string, number>();
  const dailyAll = new Map<string, number>();
  for (const a of actRows) {
    const d = (a.start_date_local || '').slice(0, 10);
    const ld = a.icu_training_load || 0;
    dailyAll.set(d, (dailyAll.get(d) || 0) + ld);
    if (RUNNING_TYPES.has(a.type)) {
      dailyRun.set(d, (dailyRun.get(d) || 0) + ld);
    }
  }

  const lambdaA = 2 / (7 + 1);
  const lambdaC = 2 / (28 + 1);
  let acuteRun = 0;
  let chronicRun = 0;
  let acuteAll = 0;
  let chronicAll = 0;
  const last7RunLoads: number[] = [];
  const last7AllLoads: number[] = [];

  for (let off = -41; off <= 0; off++) {
    const d = addDaysStr(asOfDate, off);
    const rLoad = dailyRun.get(d) || 0;
    const aLoad = dailyAll.get(d) || 0;
    if (off === -41) {
      acuteRun = rLoad;
      chronicRun = rLoad;
      acuteAll = aLoad;
      chronicAll = aLoad;
    } else {
      acuteRun = rLoad * lambdaA + acuteRun * (1 - lambdaA);
      chronicRun = rLoad * lambdaC + chronicRun * (1 - lambdaC);
      acuteAll = aLoad * lambdaA + acuteAll * (1 - lambdaA);
      chronicAll = aLoad * lambdaC + chronicAll * (1 - lambdaC);
    }
    if (off >= -6) {
      last7RunLoads.push(rLoad);
      last7AllLoads.push(aLoad);
    }
  }

  const ewmaAcwrRun =
    chronicRun >= 5 ? Number((acuteRun / chronicRun).toFixed(2)) : null;
  const ewmaAcwrAll =
    chronicAll >= 5 ? Number((acuteAll / chronicAll).toFixed(2)) : null;

  let ewmaAcwrStatus: ReadinessSnapshot['load']['ewmaAcwrStatus'] = 'unknown';
  if (ewmaAcwrRun !== null) {
    if (ewmaAcwrRun < 0.8) ewmaAcwrStatus = 'underloaded';
    else if (ewmaAcwrRun <= 1.3) ewmaAcwrStatus = 'sweet_spot';
    else if (ewmaAcwrRun <= 1.5) ewmaAcwrStatus = 'caution';
    else ewmaAcwrStatus = 'high_risk';
  }

  const calcMonotony = (loads: number[]) => {
    const m = mean(loads);
    const sd = sampleSd(loads);
    if (m <= 0) return { monotony: 0, strain: 0, sum: 0 };
    const mono = sd > 0.5 ? Math.min(4, m / sd) : 4;
    const sum = loads.reduce((a, b) => a + b, 0);
    return {
      monotony: Number(mono.toFixed(2)),
      strain: Math.round(sum * mono),
      sum: Math.round(sum),
    };
  };

  const runMono = calcMonotony(last7RunLoads);
  const allMono = calcMonotony(last7AllLoads);

  const ctl = typeof todayW?.ctl === 'number' ? Number(todayW.ctl.toFixed(1)) : null;
  const atl = typeof todayW?.atl === 'number' ? Number(todayW.atl.toFixed(1)) : null;
  const tsb = ctl !== null && atl !== null ? Number((ctl - atl).toFixed(1)) : null;

  // Cross-training in last 48h
  const start2 = addDaysStr(asOfDate, -2);
  const asOfEpoch = new Date(`${asOfDate}T23:59:59Z`).getTime();
  const recentCrossTraining48h = actRows
    .filter((a) => CROSS_TRAINING_TYPES.has(a.type) && (a.start_date_local || '').slice(0, 10) >= start2)
    .map((a) => {
      const t = new Date(`${a.start_date_local}Z`).getTime();
      const hrs = Math.max(0, Math.round((asOfEpoch - t) / 3600000));
      return {
        id: a.id,
        date: a.start_date_local.slice(0, 10),
        type: a.type,
        name: a.name,
        hoursAgo: hrs,
        load: Math.round(a.icu_training_load || 0),
      };
    })
    .reverse();

  // Unified traffic light verdict
  const reasons: string[] = [];
  if (legacyRuleTriggered) {
    reasons.push(
      `HRV below 60d range (${lowBoundMs} ms) on ${legacyLowDaysInLast3} of last 3 days (today: ${todayMs ?? '—'} ms).`
    );
  } else if (todayMs !== null && lowBoundMs !== null && todayMs < lowBoundMs) {
    reasons.push(`Single low HRV day (${todayMs} ms < ${lowBoundMs} ms) — monitor tomorrow.`);
  }
  if (lnStatus === 'suppressed') {
    reasons.push(
      `7d rolling ln(rMSSD) (${lnMean7?.toFixed(2)}) is below Plews/Buchheit SWC (${swcLowLn?.toFixed(2)}).`
    );
  }
  if (todayRhrZ !== null && todayRhrZ >= 1.0) {
    reasons.push(`Resting HR elevated (+${(todayRhr! - mean60Bpm!).toFixed(1)} bpm, z=${todayRhrZ}).`);
  }
  if (ewmaAcwrRun !== null && ewmaAcwrRun > 1.3) {
    reasons.push(`Running EWMA ACWR is ${ewmaAcwrRun} (${ewmaAcwrStatus.replace('_', ' ')}).`);
  }
  if (runMono.monotony > 2.0) {
    reasons.push(`7d running monotony is ${runMono.monotony} (>2.0 Foster threshold).`);
  }
  if (recentCrossTraining48h.length > 0) {
    const names = recentCrossTraining48h.map((c) => `${c.type} (${c.date})`).join(', ');
    reasons.push(`Recent non-run load in prior 48h: ${names}.`);
  }

  let verdict: ReadinessSnapshot['verdict'] = 'GREEN';
  if (
    legacyRuleTriggered &&
    (lnStatus === 'suppressed' || (todayRhrZ !== null && todayRhrZ >= 1.0) || (ewmaAcwrRun !== null && ewmaAcwrRun > 1.5))
  ) {
    verdict = 'RED';
  } else if (
    legacyRuleTriggered ||
    lnStatus === 'suppressed' ||
    (todayRhrZ !== null && todayRhrZ >= 1.2) ||
    (ewmaAcwrRun !== null && ewmaAcwrRun > 1.4) ||
    runMono.monotony > 2.0
  ) {
    verdict = 'AMBER';
  }

  const recommendation =
    verdict === 'RED'
      ? 'Autonomic & load markers are suppressed. Swap any planned quality session for an easy Z1-Z2 run (<=151 bpm) or full rest.'
      : verdict === 'AMBER'
      ? 'Readiness rule triggered or load elevated. Consider swapping quality work for an easy HR-capped run (<=151 bpm), or proceed conservatively if subjective feel is strong.'
      : 'Autonomic readiness and EWMA load are within normal range. Proceed as planned (respect 151 bpm cap on easy/long runs).';

  return {
    asOfDate,
    verdict,
    reasons,
    recommendation,
    hrv: {
      todayMs,
      mean60Ms,
      sd60Ms,
      lowBoundMs,
      highBoundMs,
      n60,
      legacyLowDaysInLast3,
      legacyRuleTriggered,
      todayZ,
      lnMean60,
      lnSd60,
      swcLowLn,
      swcHighLn,
      lnMean7,
      lnCv7Pct,
      rawCv7Pct,
      lnStatus,
      recent7Days,
    },
    rhr: {
      todayBpm: todayRhr,
      mean60Bpm,
      sd60Bpm,
      todayZ: todayRhrZ,
    },
    sleep: {
      lastNightH,
      median60H,
      balance3dH,
    },
    load: {
      ctl,
      atl,
      tsb,
      ewmaAcuteRun: Number(acuteRun.toFixed(1)),
      ewmaChronicRun: Number(chronicRun.toFixed(1)),
      ewmaAcwrRun,
      ewmaAcwrStatus,
      ewmaAcuteAll: Number(acuteAll.toFixed(1)),
      ewmaChronicAll: Number(chronicAll.toFixed(1)),
      ewmaAcwrAll,
      monotony7dRun: runMono.monotony,
      strain7dRun: runMono.strain,
      monotony7dAll: allMono.monotony,
      strain7dAll: allMono.strain,
      runLoad7d: runMono.sum,
      allLoad7d: allMono.sum,
    },
    recentCrossTraining48h,
  };
}

/**
 * Daniels-Gilbert VO2 / VDOT equations:
 * v in m/min, t in minutes.
 */
function danielsVo2AtVelocity(vMPerMin: number): number {
  return -4.6 + 0.182258 * vMPerMin + 0.000104 * vMPerMin * vMPerMin;
}

function danielsPctMaxAtTime(tMin: number): number {
  return (
    0.8 +
    0.1894393 * Math.exp(-0.012778 * tMin) +
    0.2989558 * Math.exp(-0.1932605 * tMin)
  );
}

export function computeVdotFromRace(distanceM: number, timeSec: number): number {
  const tMin = timeSec / 60;
  const v = distanceM / tMin;
  return danielsVo2AtVelocity(v) / danielsPctMaxAtTime(tMin);
}

export function predictTimeSecForVdot(vdot: number, distanceM: number): number {
  // Binary search tSec in [600s, 36000s] (or [180s, 36000s] for shorter distances)
  let lo = 180;
  let hi = 36000;
  for (let iter = 0; iter < 50; iter++) {
    const mid = (lo + hi) / 2;
    const est = computeVdotFromRace(distanceM, mid);
    if (est > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

export function computeAerobicEfficiencyAndVdot(): EfficiencyAndVdotReport {
  const profile = getCoachProfile();
  const thresholdMps = profile.physiology.thresholdPaceMps || 3.597;
  const thresholdPaceSecKm = Math.round(1000 / thresholdMps);
  // Daniels threshold pace corresponds to ~88% VO2max (60 min race pace approximation)
  const vdotFromThreshold = Number(
    (danielsVo2AtVelocity(thresholdMps * 60) / 0.88).toFixed(1)
  );

  // Check cached streams for Pace @ ~145 bpm (142..148 bpm after 10 min warmup, >= 10 min in band)
  const cachedRuns = db
    .prepare(
      `SELECT a.id, a.start_date_local, a.name, d.streams_json
       FROM activities a
       JOIN activity_details d ON d.activity_id = a.id
       WHERE a.type IN ('Run','TrailRun','VirtualRun','Track')
       ORDER BY a.start_date_local DESC
       LIMIT 35`
    )
    .all() as Array<{
    id: string;
    start_date_local: string;
    name: string;
    streams_json: string;
  }>;

  const pace145Samples: EfficiencyAndVdotReport['paceAt145']['samples'] = [];
  for (const row of cachedRuns) {
    try {
      const streams = JSON.parse(row.streams_json) as Array<{ type: string; data: any[] }>;
      const map = new Map(streams.map((s) => [s.type, s.data]));
      const time = map.get('time') || [];
      const hr = map.get('heartrate') || [];
      const vel = map.get('velocity_smooth') || [];
      const dist = map.get('distance') || [];
      const n = Math.min(time.length, hr.length);
      let secsInBand = 0;
      let speedSum = 0;
      for (let i = 1; i < n; i++) {
        const t = time[i];
        const h = hr[i];
        if (typeof t !== 'number' || t < 600) continue;
        if (typeof h !== 'number' || h < 142 || h > 148) continue;
        const dt = Math.max(0, Math.min(5, t - (time[i - 1] ?? t - 1)));
        let sp = typeof vel[i] === 'number' ? vel[i] : null;
        if (sp === null && typeof dist[i] === 'number' && typeof dist[i - 1] === 'number' && dt > 0) {
          sp = (dist[i] - dist[i - 1]) / dt;
        }
        if (sp !== null && sp > 1.5 && sp < 7.0) {
          secsInBand += dt;
          speedSum += sp * dt;
        }
      }
      if (secsInBand >= 600) {
        const meanSp = speedSum / secsInBand;
        pace145Samples.push({
          activityId: row.id,
          date: row.start_date_local.slice(0, 10),
          name: row.name,
          secsInBand: Math.round(secsInBand),
          rawPaceSecKm: Math.round(1000 / meanSp),
          gapPaceSecKm: null,
        });
      }
    } catch {
      // skip malformed stream
    }
  }
  pace145Samples.reverse();

  const recentPaces = pace145Samples.slice(-5).map((s) => s.rawPaceSecKm);
  const priorPaces = pace145Samples.slice(-10, -5).map((s) => s.rawPaceSecKm);
  const recentMeanSecKm = recentPaces.length > 0 ? Math.round(mean(recentPaces)) : null;
  const priorMeanSecKm = priorPaces.length > 0 ? Math.round(mean(priorPaces)) : null;
  const deltaSecKm =
    recentMeanSecKm !== null && priorMeanSecKm !== null ? recentMeanSecKm - priorMeanSecKm : null;

  // 80/20 HR zone distribution over last 28 days
  const maxDateRow = db
    .prepare(
      `SELECT MAX(substr(start_date_local, 1, 10)) as d FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track')`
    )
    .get() as { d: string | null };
  const anchorDate = maxDateRow?.d || new Date().toISOString().slice(0, 10);
  const cutoff28 = addDaysStr(anchorDate, -28);
  const recentSummaries = db
    .prepare(
      `SELECT summary_json FROM activities
       WHERE type IN ('Run','TrailRun','VirtualRun','Track')
         AND substr(start_date_local, 1, 10) >= ?`
    )
    .all(cutoff28) as Array<{ summary_json: string }>;

  let easySec = 0;
  let greySec = 0;
  let hardSec = 0;
  for (const r of recentSummaries) {
    try {
      const s = JSON.parse(r.summary_json);
      const z = s.icu_hr_zone_times;
      if (Array.isArray(z) && z.length >= 4) {
        easySec += (z[0] || 0) + (z[1] || 0);
        greySec += z[2] || 0;
        for (let k = 3; k < z.length; k++) hardSec += z[k] || 0;
      }
    } catch {
      // ignore
    }
  }
  const totalZSec = easySec + greySec + hardSec;
  const easyPct = totalZSec > 0 ? Number(((easySec / totalZSec) * 100).toFixed(1)) : 0;
  const greyPct = totalZSec > 0 ? Number(((greySec / totalZSec) * 100).toFixed(1)) : 0;
  const hardPct = totalZSec > 0 ? Number(((hardSec / totalZSec) * 100).toFixed(1)) : 0;

  // Pattern Lab CER + Drivers
  const pat = buildPatternAnalysis({
    from: addDaysStr(anchorDate, -180),
    to: anchorDate,
    cohort: 'all',
    target: 'cer',
    adjusted: true,
    includeCrossTraining: true,
  });

  const runs30 = pat.runs.filter((r) => r.date >= addDaysStr(anchorDate, -30));
  const runsPrior30 = pat.runs.filter(
    (r) => r.date >= addDaysStr(anchorDate, -60) && r.date < addDaysStr(anchorDate, -30)
  );
  const recent30dCerZ = runs30.length > 0 ? Number(mean(runs30.map((r) => r.cerZ)).toFixed(2)) : null;
  const prior30dCerZ =
    runsPrior30.length > 0 ? Number(mean(runsPrior30.map((r) => r.cerZ)).toFixed(2)) : null;
  const recent30dHrResidualBpm =
    runs30.length > 0 ? Number(mean(runs30.map((r) => r.hrResidualBpm)).toFixed(1)) : null;

  const strengthLag = pat.lagMatrix.find((l) => l.driverKey === 'strength_load');
  let strengthLagHighlight: string | null = null;
  if (strengthLag) {
    const best = [...strengthLag.lags].sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho))[0];
    if (best && Math.abs(best.rho) >= 0.1) {
      strengthLagHighlight = `Strength/HIIT lag ${best.lagDays}d shows rho=${best.rho} (p=${best.pValue}, n=${best.n}) on Cardiac Efficiency.`;
    }
  }

  const flowRule = pat.rules.find((r) => r.kind === 'flow_recipe');
  const forcedRule = pat.rules.find((r) => r.kind === 'forced_trap');

  const predDistances = [
    { distance: '5 km', distanceKm: 5, meters: 5000 },
    { distance: '10 km', distanceKm: 10, meters: 10000 },
    { distance: 'Half Marathon', distanceKm: 21.0975, meters: 21097.5 },
    { distance: 'Marathon', distanceKm: 42.195, meters: 42195 },
  ];
  const predictions = predDistances.map((pd) => {
    const timeSec = predictTimeSecForVdot(vdotFromThreshold, pd.meters);
    return {
      distance: pd.distance,
      distanceKm: pd.distanceKm,
      timeSec,
      paceSecKm: Math.round(timeSec / pd.distanceKm),
    };
  });

  const goalGaps = profile.goals.map((g) => {
    const predictedTimeSec = predictTimeSecForVdot(vdotFromThreshold, g.distanceKm * 1000);
    const targetVdot = Number(computeVdotFromRace(g.distanceKm * 1000, g.targetTimeSec).toFixed(1));
    return {
      distance: g.distance,
      targetLabel: g.targetLabel,
      targetTimeSec: g.targetTimeSec,
      predictedTimeSec,
      deltaSec: predictedTimeSec - g.targetTimeSec,
      targetVdot,
      vdotGap: Number((targetVdot - vdotFromThreshold).toFixed(1)),
    };
  });

  return {
    vdot: {
      current: vdotFromThreshold,
      source: `Intervals.icu threshold_pace (${thresholdMps} m/s)`,
      thresholdPaceSecKm,
      predictions,
      goalGaps,
    },
    paceAt145: {
      samples: pace145Samples,
      recentMeanSecKm,
      priorMeanSecKm,
      deltaSecKm,
    },
    zoneDistribution28d: {
      totalMinutes: Math.round(totalZSec / 60),
      easyPct,
      greyPct,
      hardPct,
      polarizedCompliant: easyPct >= 75 && greyPct <= 15,
    },
    patternLab: {
      filteredRunCount: pat.meta.filteredRunCount,
      recent30dCerZ,
      prior30dCerZ,
      recent30dHrResidualBpm,
      phenotypeCounts: pat.meta.phenotypeCounts,
      topDrivers: pat.impacts.slice(0, 5).map((imp) => ({
        key: imp.key,
        label: imp.label,
        partialRho: imp.partialRho,
        qValue: imp.qValue,
        significance: imp.significance,
        sweetSpotText: imp.sweetSpotText,
      })),
      topFlowRecipe: flowRule
        ? `${flowRule.conditions.join(' & ')} -> ${flowRule.flowPct}% Flow (d=${flowRule.cohenD}, n=${flowRule.n})`
        : null,
      topForcedTrap: forcedRule
        ? `${forcedRule.conditions.join(' & ')} -> ${forcedRule.forcedOrDepletedPct}% Forced/Depleted (d=${forcedRule.cohenD}, n=${forcedRule.n})`
        : null,
      strengthLagHighlight,
    },
  };
}

export async function analyzeRunForCoach(activityId: string) {
  const bundle = await getActivityBundle(activityId);
  const profile = getCoachProfile();
  const hrCap = profile.physiology.easyHrCapBpm || 151;
  const pts = bundle.points;

  // 60s smoothed HR + optical spike detection
  const smoothedHr: (number | null)[] = new Array(pts.length).fill(null);
  let spikeCount = 0;
  for (let i = 0; i < pts.length; i++) {
    const t0 = pts[i].t;
    const winVals: number[] = [];
    for (let j = i; j >= 0 && t0 - pts[j].t <= 30; j--) {
      if (pts[j].hr !== null) winVals.push(pts[j].hr!);
    }
    for (let j = i + 1; j < pts.length && pts[j].t - t0 <= 30; j++) {
      if (pts[j].hr !== null) winVals.push(pts[j].hr!);
    }
    if (winVals.length > 0) {
      smoothedHr[i] = mean(winVals);
      const med = median(winVals);
      if (pts[i].hr !== null && pts[i].hr! - med >= 18) {
        spikeCount++;
      }
    }
  }

  // Cooldown exemption: if plannedTargets has WORK steps (not just easy+strides),
  // everything after the last WORK step is cooldown-exempt from HR cap.
  const hasQualitySteps = bundle.plannedTargets.some((s) => s.kind === 'WORK');
  const lastWorkEndIdx = hasQualitySteps
    ? Math.max(...bundle.plannedTargets.filter((s) => s.kind === 'WORK').map((s) => s.endIndex))
    : -1;

  let rawAboveCapSec = 0;
  let exemptSmoothedAboveCapSec = 0;
  let totalMovingSec = 0;
  let hr145Secs = 0;
  let hr145SpeedSum = 0;
  let hr145GapSum = 0;

  for (let i = 1; i < pts.length; i++) {
    const dt = Math.max(0, Math.min(5, pts[i].t - pts[i - 1].t));
    if ((pts[i].speed ?? 0) > 0.5) totalMovingSec += dt;
    if (pts[i].hr !== null && pts[i].hr! > hrCap) rawAboveCapSec += dt;
    const isCooldownExempt = lastWorkEndIdx >= 0 && i > lastWorkEndIdx;
    if (!isCooldownExempt && smoothedHr[i] !== null && smoothedHr[i]! > hrCap) {
      exemptSmoothedAboveCapSec += dt;
    }
    if (pts[i].t >= 600 && pts[i].hr !== null && pts[i].hr! >= 142 && pts[i].hr! <= 148) {
      const sp = pts[i].speed;
      if (sp !== null && sp > 1.5 && sp < 7.0) {
        hr145Secs += dt;
        hr145SpeedSum += sp * dt;
        hr145GapSum += (pts[i].gapSpeed ?? sp) * dt;
      }
    }
  }

  const paceAt145 =
    hr145Secs >= 600
      ? {
          secsInBand: Math.round(hr145Secs),
          rawPaceSecKm: Math.round(1000 / (hr145SpeedSum / hr145Secs)),
          gapPaceSecKm: Math.round(1000 / (hr145GapSum / hr145Secs)),
        }
      : null;

  // Cross-reference Pattern Lab row & Shoe
  const pat = buildPatternAnalysis({ cohort: 'all', target: 'flow', adjusted: true, includeCrossTraining: true });
  const patRow = pat.runs.find((r) => r.id === activityId) || null;
  const ledger = loadShoeLedgerState();
  const shoeInfo = classifyShoeForRun(
    {
      id: bundle.activity.id,
      start_date_local: bundle.activity.start_date_local,
      name: bundle.activity.name,
      distance: bundle.activity.distance ?? null,
    },
    ledger
  );

  const act = bundle.activity;
  return {
    activity: {
      id: act.id,
      name: act.name,
      date: (act.start_date_local || '').slice(0, 10),
      startDateLocal: act.start_date_local,
      distanceKm: Number(((act.distance || 0) / 1000).toFixed(2)),
      movingTimeSec: act.moving_time,
      avgPaceSecKm: act.average_speed ? Math.round(1000 / act.average_speed) : null,
      gapPaceSecKm: act.gap ? Math.round(1000 / act.gap) : null,
      avgHr: act.average_heartrate ? Math.round(act.average_heartrate) : null,
      maxHr: act.max_heartrate ? Math.round(act.max_heartrate) : null,
      cadence: act.average_cadence ? Math.round(act.average_cadence * (act.average_cadence < 120 ? 2 : 1)) : null,
      elevationGainM: Math.round(act.total_elevation_gain || 0),
      load: act.icu_training_load ?? null,
      compliance: act.compliance ?? null,
    },
    shoe: {
      key: shoeInfo.shoeKey,
      name: ledger.shoes[shoeInfo.shoeKey]?.name || shoeInfo.shoeKey,
      reason: shoeInfo.reason,
    },
    hrCapAudit: {
      hrCapBpm: hrCap,
      rawAboveCapSec: Math.round(rawAboveCapSec),
      exemptSmoothedAboveCapSec: Math.round(exemptSmoothedAboveCapSec),
      exemptPctOfMoving:
        totalMovingSec > 0 ? Number(((exemptSmoothedAboveCapSec / totalMovingSec) * 100).toFixed(1)) : 0,
      cooldownExemptApplied: lastWorkEndIdx >= 0,
      suspectedOpticalSpikes: spikeCount,
    },
    paceAt145,
    badges: bundle.badges,
    plannedTargets: bundle.plannedTargets.map((s) => ({
      index: s.index,
      label: s.label,
      kind: s.kind,
      targetText: s.targetText,
      actualPaceSecKm: s.actualPaceSecsKm,
      actualHr: s.actualHr,
      status: s.status,
    })),
    splitsKm: bundle.splitsKm.map((sp) => ({
      km: sp.label,
      paceSecKm: sp.avgSpeed > 0 ? Math.round(1000 / sp.avgSpeed) : null,
      gapPaceSecKm: sp.gapSpeed > 0 ? Math.round(1000 / sp.gapSpeed) : null,
      avgHr: sp.avgHr,
      elevGain: sp.elevGain,
    })),
    patternLab: patRow
      ? {
          flowIndex: patRow.flowIndex,
          phenotype: patRow.phenotype,
          hrResidualBpm: patRow.hrResidualBpm,
          precedingContext: patRow.precedingContext,
          topShapleyDrivers: Object.entries(patRow.shapley)
            .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
            .slice(0, 4)
            .map(([k, v]) => ({ covariate: k, shap: Number(v.toFixed(3)) })),
        }
      : null,
  };
}

export async function getWeatherForecast(daysAhead = 5): Promise<WeatherForecastResult> {
  const profile = getCoachProfile();
  const { lat, lon, timezone, name } = profile.location;
  const clampedDays = Math.min(7, Math.max(1, daysAhead));
  const cacheKey = `openmeteo:${lat.toFixed(3)},${lon.toFixed(3)}:${clampedDays}`;

  const cached = db
    .prepare('SELECT payload_json, fetched_at FROM weather_cache WHERE cache_key = ?')
    .get(cacheKey) as { payload_json: string; fetched_at: string } | undefined;

  if (cached) {
    const ageMs = Date.now() - new Date(cached.fetched_at).getTime();
    if (ageMs < 30 * 60 * 1000) {
      return JSON.parse(cached.payload_json) as WeatherForecastResult;
    }
  }

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&hourly=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m` +
      `&daily=sunrise,sunset&timezone=${encodeURIComponent(timezone)}&forecast_days=${clampedDays}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const json = (await res.json()) as any;
    const hTimes: string[] = json.hourly?.time || [];
    const dTimes: string[] = json.daily?.time || [];
    const days: WeatherDaySlot[] = [];

    for (let di = 0; di < dTimes.length; di++) {
      const dateStr = dTimes[di];
      const dt = new Date(`${dateStr}T12:00:00Z`);
      const dow = dt.getUTCDay();
      const isWeekend = dow === 0 || dow === 6;
      const targetHour = isWeekend
        ? Number(profile.schedule.weekendRunTime.split(':')[0] || 14)
        : Number(profile.schedule.weekdayRunTime.split(':')[0] || 18);
      const targetTimeStr = `${dateStr}T${String(targetHour).padStart(2, '0')}:00`;
      const idx = hTimes.indexOf(targetTimeStr);

      const nearbySlots: WeatherDaySlot['nearbySlots'] = [];
      for (const deltaH of [-2, -1, 0, 1]) {
        const hh = targetHour + deltaH;
        if (hh < 0 || hh > 23) continue;
        const slotStr = `${dateStr}T${String(hh).padStart(2, '0')}:00`;
        const sIdx = hTimes.indexOf(slotStr);
        if (sIdx >= 0) {
          nearbySlots.push({
            time: `${String(hh).padStart(2, '0')}:00`,
            tempC: json.hourly.temperature_2m?.[sIdx] ?? null,
            precipMm: json.hourly.precipitation?.[sIdx] ?? null,
            windKmh: json.hourly.wind_speed_10m?.[sIdx] ?? null,
            windGustsKmh: json.hourly.wind_gusts_10m?.[sIdx] ?? null,
          });
        }
      }

      const windGustsKmh = idx >= 0 ? json.hourly.wind_gusts_10m?.[idx] ?? null : null;
      days.push({
        date: dateStr,
        dayName: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(dt),
        targetTime: `${String(targetHour).padStart(2, '0')}:00`,
        tempC: idx >= 0 ? json.hourly.temperature_2m?.[idx] ?? null : null,
        apparentTempC: idx >= 0 ? json.hourly.apparent_temperature?.[idx] ?? null : null,
        precipMm: idx >= 0 ? json.hourly.precipitation?.[idx] ?? null : null,
        windKmh: idx >= 0 ? json.hourly.wind_speed_10m?.[idx] ?? null : null,
        windGustsKmh,
        windDirDeg: idx >= 0 ? json.hourly.wind_direction_10m?.[idx] ?? null : null,
        gustAlert: typeof windGustsKmh === 'number' && windGustsKmh >= 35,
        sunrise: json.daily.sunrise?.[di]?.slice(11, 16) ?? null,
        sunset: json.daily.sunset?.[di]?.slice(11, 16) ?? null,
        nearbySlots,
      });
    }

    const result: WeatherForecastResult = {
      available: true,
      locationName: name,
      timezone,
      fetchedAt: new Date().toISOString(),
      days,
    };

    db.prepare(
      'INSERT INTO weather_cache (cache_key, payload_json, fetched_at) VALUES (?, ?, ?) ON CONFLICT(cache_key) DO UPDATE SET payload_json=excluded.payload_json, fetched_at=excluded.fetched_at'
    ).run(cacheKey, JSON.stringify(result), result.fetchedAt);

    return result;
  } catch (err: any) {
    if (cached) {
      return JSON.parse(cached.payload_json) as WeatherForecastResult;
    }
    return {
      available: false,
      locationName: name,
      timezone,
      fetchedAt: new Date().toISOString(),
      days: [],
      error: err?.message || 'Weather unavailable offline',
    };
  }
}

export function validateProposedWorkout(
  workout: { date?: string; name: string; description: string },
  profile: CoachProfile = getCoachProfile()
): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const lines = (workout.description || '').split('\n');
  let hasPaceTarget = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('-')) continue;
    if (/\bbpm\b/i.test(line)) {
      warnings.push(
        `Raw bpm target found ("${line}"): Intervals.icu cannot export bpm targets to Garmin; use "76-90% LTHR" instead.`
      );
    }
    const hasPace = /\/km|\/mi|%pace/i.test(line);
    const hasHr = /%lthr|lthr|hr\b/i.test(line);
    if (hasPace) hasPaceTarget = true;
    if (hasPace && hasHr) {
      warnings.push(
        `Combined pace and HR on the same step ("${line}"): Intervals.icu syntax allows only one target type per step.`
      );
    }
    const lthrMatch = line.match(/(\d+)\s*-\s*(\d+)\s*%\s*lthr/i);
    if (lthrMatch) {
      const hi = Number(lthrMatch[2]);
      if (hi > profile.physiology.easyHrCapPctLthr && /easy|warm|long|recovery/i.test(workout.name + ' ' + line)) {
        warnings.push(
          `HR cap ${hi}% LTHR exceeds your ${profile.physiology.easyHrCapPctLthr}% LTHR (${profile.physiology.easyHrCapBpm} bpm) easy cap.`
        );
      }
    }
  }

  if (hasPaceTarget && (!profile.physiology.thresholdPaceMps || profile.physiology.thresholdPaceMps <= 0)) {
    warnings.push(
      'Pace targets detected, but Intervals.icu Run threshold_pace is not set — Garmin pace export requires threshold_pace.'
    );
  }

  return {
    valid: warnings.length === 0,
    warnings,
  };
}
