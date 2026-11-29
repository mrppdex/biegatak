import type {
  ActivityBundle,
  ActivitySummary,
  AthleteSummary,
  BestEffort,
  CalendarEvent,
  RoutePolyline,
  RunSettings,
  WellnessDay,
} from '../types/intervals';
import type {
  CoachActionRecord,
  CoachMemoryItem,
  CoachProfile,
  ShoeLedgerReport,
  WeatherForecastResult,
} from '../types/coach';
import {
  buildRollups,
  extractRoutePolyline,
  generateSyntheticBundle,
  type CorridorProfile,
} from './snapshotTelemetry';

export const SNAPSHOT_TIMEZONE = 'Europe/Paris';
export const SNAPSHOT_CENTER: [number, number] = [6.8694, 45.9237]; // Chamonix Alpine Valley

function addDaysIso(baseIso: string, deltaDays: number): string {
  const d = new Date(`${baseIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function getSnapshotTodayIso(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: SNAPSHOT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export const SNAPSHOT_ATHLETE: AthleteSummary = {
  id: 'DEMO-01',
  name: 'Alex Rivera',
  city: 'Chamonix',
  country: 'France',
  restingHr: 46,
  weight: 68,
};

export const SNAPSHOT_RUN_SETTINGS: RunSettings = {
  lthr: 168,
  max_hr: 190,
  hr_zones: [139, 151, 161, 168, 176, 184, 190],
  hr_zone_names: [
    'Recovery',
    'Aerobic',
    'Tempo',
    'SubThreshold',
    'SuperThreshold',
    'Aerobic Capacity',
    'Anaerobic',
  ],
  threshold_pace: 3.82, // ~4:22/km
  pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999],
  best_effort_distances: [400, 800, 1000, 1609.34, 3000, 5000, 10000, 15000, 21097.5],
};

export const SNAPSHOT_COACH_PROFILE: CoachProfile = {
  athleteName: 'Alex Rivera',
  location: {
    name: 'Chamonix Valley',
    lat: 45.9237,
    lon: 6.8694,
    timezone: SNAPSHOT_TIMEZONE,
  },
  goals: [
    {
      distance: '10 km',
      distanceKm: 10,
      targetTimeSec: 2390,
      targetLabel: '39:50',
      targetPaceSecKm: 239,
      horizon: 'Spring Road Block',
    },
    {
      distance: 'Half Marathon',
      distanceKm: 21.0975,
      targetTimeSec: 5280,
      targetLabel: '1:28:00',
      targetPaceSecKm: 250,
      horizon: 'Autumn Peak',
    },
  ],
  schedule: {
    weekdayRunTime: '18:00',
    weekendRunTime: '09:30',
    weekdayQualityMaxMin: 70,
    restDays: ['Monday'],
    runsPerWeek: 5,
    flexibleFridayRest: true,
  },
  physiology: {
    vdotEstimate: 54.6,
    thresholdPaceMps: 3.82,
    lthr: 168,
    maxHr: 190,
    easyHrCapBpm: 151,
    easyHrCapPctLthr: 90,
    hrZones: [139, 151, 161, 168, 176, 184, 190],
  },
  standingRules: [
    'Cap easy aerobic runs strictly at ≤151 bpm (Z2 ceiling).',
    'Avoid heavy lower-body strength within 24h before threshold or VO2 sessions.',
    'Respect 48h spacing between mountain climbs and track intervals.',
  ],
};

const CORRIDORS: CorridorProfile[] = [
  {
    // Arve Valley Loop (Chamonix -> Les Praz -> Bois du Bouchet)
    centerLat: 45.9275,
    centerLng: 6.876,
    radiusLat: 0.011,
    radiusLng: 0.018,
    rotationRad: 0.42,
    baseAlt: 1035,
    peakGain: 78,
    climbNames: ['Bois du Bouchet Rise', 'Les Praz Terrace'],
    hasIntervals: true,
    windSpeedMs: 2.6,
    windDeg: 225,
  },
  {
    // Montenvers / Blaitière Ridge Trail
    centerLat: 45.919,
    centerLng: 6.894,
    radiusLat: 0.014,
    radiusLng: 0.021,
    rotationRad: -0.35,
    baseAlt: 1080,
    peakGain: 340,
    climbNames: ['Caillet Forest Switchbacks', 'Montenvers Traverse'],
    hasIntervals: false,
    windSpeedMs: 4.1,
    windDeg: 260,
  },
  {
    // Aiguille Midi View Valley Path
    centerLat: 45.915,
    centerLng: 6.854,
    radiusLat: 0.009,
    radiusLng: 0.016,
    rotationRad: 0.18,
    baseAlt: 1018,
    peakGain: 62,
    climbNames: ['Gaillands Ridge Roll'],
    hasIntervals: false,
    windSpeedMs: 2.1,
    windDeg: 205,
  },
  {
    // Les Houches / Merlet Foothills
    centerLat: 45.899,
    centerLng: 6.818,
    radiusLat: 0.013,
    radiusLng: 0.02,
    rotationRad: 0.65,
    baseAlt: 995,
    peakGain: 155,
    climbNames: ['Coupeau Ascent', 'Les Houches Crest'],
    hasIntervals: false,
    windSpeedMs: 3.3,
    windDeg: 245,
  },
  {
    // Argentière Valley Long Trail
    centerLat: 45.969,
    centerLng: 6.916,
    radiusLat: 0.017,
    radiusLng: 0.025,
    rotationRad: 0.52,
    baseAlt: 1210,
    peakGain: 295,
    climbNames: ['Lavancher Climb', 'Argentière Moraine'],
    hasIntervals: false,
    windSpeedMs: 4.6,
    windDeg: 280,
  },
  {
    // Chamonix Valley Fast Flat Track Corridor
    centerLat: 45.9245,
    centerLng: 6.8685,
    radiusLat: 0.0055,
    radiusLng: 0.011,
    rotationRad: 0.1,
    baseAlt: 1032,
    peakGain: 28,
    climbNames: ['Stadium Loop Rise'],
    hasIntervals: true,
    windSpeedMs: 1.9,
    windDeg: 215,
  },
];

interface ActivityBlueprint {
  id: string;
  daysAgo: number;
  time: string;
  type: string;
  name: string;
  distance: number;
  movingTime: number;
  elevGain: number;
  avgHr: number;
  maxHr: number;
  cadence: number;
  watts: number;
  load: number;
  temp: number;
  wind: number;
  compliance: number | null;
  pairedEventId: number | null;
  shoeKey: string;
  shoeName: string;
  corridorIdx: number;
  hasIntervals?: boolean;
  description?: string;
}

const BLUEPRINTS: ActivityBlueprint[] = [
  // Featured 6 runs (i900101..i900106) + rich 115-day history
  {
    id: 'i900101',
    daysAgo: 1,
    time: '18:05:00',
    type: 'Run',
    name: 'Arve Valley Threshold Cruise 5x1km',
    distance: 11420,
    movingTime: 2925,
    elevGain: 124,
    avgHr: 158,
    maxHr: 175,
    cadence: 180,
    watts: 318,
    load: 84,
    temp: 10.4,
    wind: 2.3,
    compliance: 97,
    pairedEventId: 9101,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 0,
    hasIntervals: true,
    description: 'Smooth cruise reps along the Arve river path with strong late negative split.',
  },
  {
    id: 'i900102',
    daysAgo: 3,
    time: '09:20:00',
    type: 'TrailRun',
    name: 'Montenvers Ridge Trail Climb',
    distance: 15640,
    movingTime: 4680,
    elevGain: 542,
    avgHr: 153,
    maxHr: 173,
    cadence: 168,
    watts: 295,
    load: 112,
    temp: 8.6,
    wind: 3.9,
    compliance: 94,
    pairedEventId: 9102,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 1,
    description: 'Sustained singletrack climb through Caillet pine switchbacks; crisp legs on descent.',
  },
  {
    id: 'i900103',
    daysAgo: 5,
    time: '17:55:00',
    type: 'Run',
    name: 'Aiguille Midi View Easy Aerobic',
    distance: 9240,
    movingTime: 2640,
    elevGain: 118,
    avgHr: 141,
    maxHr: 150,
    cadence: 174,
    watts: 268,
    load: 52,
    temp: 11.8,
    wind: 1.8,
    compliance: 100,
    pairedEventId: 9103,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
    description: 'HR-capped Z2 aerobic flow loop; zero cardiac drift across second half.',
  },
  {
    id: 'i900104',
    daysAgo: 8,
    time: '18:10:00',
    type: 'Run',
    name: 'Les Houches Tempo Progression',
    distance: 13850,
    movingTime: 3560,
    elevGain: 245,
    avgHr: 160,
    maxHr: 177,
    cadence: 179,
    watts: 312,
    load: 96,
    temp: 9.7,
    wind: 3.1,
    compliance: 95,
    pairedEventId: 9104,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 3,
    hasIntervals: true,
    description: 'Rolling valley progression closing last 4 km at sub-threshold effort.',
  },
  {
    id: 'i900105',
    daysAgo: 12,
    time: '08:45:00',
    type: 'TrailRun',
    name: 'Argentière Valley Long Endurance',
    distance: 21350,
    movingTime: 6180,
    elevGain: 486,
    avgHr: 148,
    maxHr: 165,
    cadence: 170,
    watts: 284,
    load: 136,
    temp: 7.4,
    wind: 4.4,
    compliance: 96,
    pairedEventId: 9105,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 4,
    description: 'Half-marathon endurance effort on snow-dusted moraine trails.',
  },
  {
    id: 'i900106',
    daysAgo: 15,
    time: '18:00:00',
    type: 'Run',
    name: 'Chamonix Track 8x400m VO2max',
    distance: 8620,
    movingTime: 2180,
    elevGain: 58,
    avgHr: 161,
    maxHr: 184,
    cadence: 186,
    watts: 334,
    load: 79,
    temp: 12.1,
    wind: 1.7,
    compliance: 99,
    pairedEventId: 9106,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 5,
    hasIntervals: true,
    description: 'Fast 400m repeats on valley loop with 90s jog recoveries.',
  },
  // Cross-training & additional runs over 115 days
  {
    id: 'i900107',
    daysAgo: 2,
    time: '12:15:00',
    type: 'WeightTraining',
    name: 'Posterior Chain & Single-Leg Strength',
    distance: 0,
    movingTime: 2700,
    elevGain: 0,
    avgHr: 118,
    maxHr: 144,
    cadence: 0,
    watts: 0,
    load: 42,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900108',
    daysAgo: 6,
    time: '19:10:00',
    type: 'RockClimbing',
    name: 'Bouldering & Core Session',
    distance: 0,
    movingTime: 3600,
    elevGain: 0,
    avgHr: 112,
    maxHr: 148,
    cadence: 0,
    watts: 0,
    load: 38,
    temp: 20,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900109',
    daysAgo: 7,
    time: '18:05:00',
    type: 'Run',
    name: 'Bois du Bouchet Morning Shakeout',
    distance: 7400,
    movingTime: 2220,
    elevGain: 82,
    avgHr: 147,
    maxHr: 158,
    cadence: 171,
    watts: 256,
    load: 48,
    temp: 13.5,
    wind: 3.8,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900110',
    daysAgo: 10,
    time: '12:30:00',
    type: 'WeightTraining',
    name: 'Heavy Trap-Bar Deadlift + Split Squats',
    distance: 0,
    movingTime: 2850,
    elevGain: 0,
    avgHr: 121,
    maxHr: 149,
    cadence: 0,
    watts: 0,
    load: 52,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900111',
    daysAgo: 11,
    time: '18:15:00',
    type: 'Run',
    name: 'Post-Lift Recovery 8K',
    distance: 8100,
    movingTime: 2520,
    elevGain: 92,
    avgHr: 152,
    maxHr: 162,
    cadence: 168,
    watts: 248,
    load: 54,
    temp: 14.2,
    wind: 4.5,
    compliance: 89,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
  },
  {
    id: 'i900112',
    daysAgo: 14,
    time: '18:00:00',
    type: 'Run',
    name: 'Arve River Easy 10K',
    distance: 10100,
    movingTime: 2880,
    elevGain: 104,
    avgHr: 142,
    maxHr: 152,
    cadence: 175,
    watts: 272,
    load: 56,
    temp: 10.2,
    wind: 2.0,
    compliance: 98,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900113',
    daysAgo: 18,
    time: '09:15:00',
    type: 'TrailRun',
    name: 'Flégère Balcony Long Trail',
    distance: 18200,
    movingTime: 5420,
    elevGain: 610,
    avgHr: 150,
    maxHr: 169,
    cadence: 167,
    watts: 286,
    load: 124,
    temp: 8.8,
    wind: 3.4,
    compliance: 93,
    pairedEventId: null,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 1,
  },
  {
    id: 'i900114',
    daysAgo: 20,
    time: '18:20:00',
    type: 'Run',
    name: 'Evening Aerobic Base 9K',
    distance: 9050,
    movingTime: 2590,
    elevGain: 88,
    avgHr: 140,
    maxHr: 149,
    cadence: 176,
    watts: 270,
    load: 51,
    temp: 11.0,
    wind: 1.9,
    compliance: 99,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
  },
  {
    id: 'i900115',
    daysAgo: 22,
    time: '18:00:00',
    type: 'Run',
    name: 'Threshold 3x2km Valley Tempo',
    distance: 12400,
    movingTime: 3180,
    elevGain: 135,
    avgHr: 159,
    maxHr: 176,
    cadence: 181,
    watts: 315,
    load: 88,
    temp: 10.6,
    wind: 2.5,
    compliance: 96,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 3,
    hasIntervals: true,
  },
  {
    id: 'i900116',
    daysAgo: 23,
    time: '12:00:00',
    type: 'WeightTraining',
    name: 'Kettlebell Power & Plyometrics',
    distance: 0,
    movingTime: 2400,
    elevGain: 0,
    avgHr: 124,
    maxHr: 152,
    cadence: 0,
    watts: 0,
    load: 44,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900117',
    daysAgo: 25,
    time: '09:30:00',
    type: 'Run',
    name: 'Les Praz Steady 14K',
    distance: 14200,
    movingTime: 3980,
    elevGain: 190,
    avgHr: 146,
    maxHr: 159,
    cadence: 174,
    watts: 278,
    load: 82,
    temp: 9.2,
    wind: 2.8,
    compliance: 95,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 4,
  },
  {
    id: 'i900118',
    daysAgo: 27,
    time: '18:05:00',
    type: 'Run',
    name: 'Gaillands Rolling Easy 8.5K',
    distance: 8500,
    movingTime: 2460,
    elevGain: 96,
    avgHr: 143,
    maxHr: 152,
    cadence: 174,
    watts: 266,
    load: 49,
    temp: 12.0,
    wind: 2.2,
    compliance: 97,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
  },
  {
    id: 'i900119',
    daysAgo: 29,
    time: '18:10:00',
    type: 'Run',
    name: '10K Tune-Up Effort',
    distance: 10020,
    movingTime: 2435,
    elevGain: 74,
    avgHr: 166,
    maxHr: 185,
    cadence: 184,
    watts: 332,
    load: 92,
    temp: 10.8,
    wind: 1.6,
    compliance: 100,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 5,
  },
  {
    id: 'i900120',
    daysAgo: 32,
    time: '09:00:00',
    type: 'TrailRun',
    name: 'Chamonix North Ridge 17K',
    distance: 17100,
    movingTime: 5120,
    elevGain: 520,
    avgHr: 149,
    maxHr: 168,
    cadence: 168,
    watts: 282,
    load: 118,
    temp: 8.5,
    wind: 3.6,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 1,
  },
  {
    id: 'i900121',
    daysAgo: 35,
    time: '18:15:00',
    type: 'Run',
    name: 'Valley Easy 9K',
    distance: 9100,
    movingTime: 2640,
    elevGain: 85,
    avgHr: 142,
    maxHr: 151,
    cadence: 175,
    watts: 265,
    load: 50,
    temp: 11.4,
    wind: 2.1,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900122',
    daysAgo: 37,
    time: '12:30:00',
    type: 'HighIntensityIntervalTraining',
    name: 'Alpine Erg & Core Conditioning',
    distance: 0,
    movingTime: 2100,
    elevGain: 0,
    avgHr: 138,
    maxHr: 168,
    cadence: 0,
    watts: 0,
    load: 46,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900123',
    daysAgo: 38,
    time: '18:30:00',
    type: 'Run',
    name: 'Heavy-Leg Recovery Shuffle 7K',
    distance: 7050,
    movingTime: 2240,
    elevGain: 68,
    avgHr: 153,
    maxHr: 164,
    cadence: 166,
    watts: 244,
    load: 49,
    temp: 16.5,
    wind: 4.8,
    compliance: 85,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
  },
  {
    id: 'i900124',
    daysAgo: 41,
    time: '18:00:00',
    type: 'Run',
    name: 'Threshold 4x6min Cruise',
    distance: 11600,
    movingTime: 3010,
    elevGain: 112,
    avgHr: 159,
    maxHr: 174,
    cadence: 180,
    watts: 310,
    load: 82,
    temp: 11.2,
    wind: 2.2,
    compliance: 95,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 3,
    hasIntervals: true,
  },
  {
    id: 'i900125',
    daysAgo: 45,
    time: '09:10:00',
    type: 'TrailRun',
    name: 'Argentière Out & Back 19K',
    distance: 19100,
    movingTime: 5640,
    elevGain: 430,
    avgHr: 147,
    maxHr: 164,
    cadence: 170,
    watts: 279,
    load: 121,
    temp: 9.0,
    wind: 3.1,
    compliance: 94,
    pairedEventId: null,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 4,
  },
  {
    id: 'i900126',
    daysAgo: 48,
    time: '18:00:00',
    type: 'Run',
    name: 'Aerobic Strides 10K',
    distance: 10050,
    movingTime: 2840,
    elevGain: 95,
    avgHr: 144,
    maxHr: 159,
    cadence: 176,
    watts: 274,
    load: 58,
    temp: 12.4,
    wind: 2.4,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900127',
    daysAgo: 51,
    time: '18:20:00',
    type: 'RockClimbing',
    name: 'Lead Climbing & Fingerboard',
    distance: 0,
    movingTime: 4200,
    elevGain: 0,
    avgHr: 110,
    maxHr: 145,
    cadence: 0,
    watts: 0,
    load: 40,
    temp: 20,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900128',
    daysAgo: 52,
    time: '18:05:00',
    type: 'Run',
    name: 'Fartlek 10x1min Valley Surge',
    distance: 10800,
    movingTime: 2820,
    elevGain: 110,
    avgHr: 158,
    maxHr: 176,
    cadence: 181,
    watts: 308,
    load: 79,
    temp: 13.0,
    wind: 2.7,
    compliance: 92,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 5,
    hasIntervals: true,
  },
  {
    id: 'i900129',
    daysAgo: 56,
    time: '09:20:00',
    type: 'Run',
    name: 'Sunday Valley Long 16K',
    distance: 16150,
    movingTime: 4480,
    elevGain: 215,
    avgHr: 145,
    maxHr: 158,
    cadence: 174,
    watts: 276,
    load: 92,
    temp: 10.1,
    wind: 2.0,
    compliance: 98,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 3,
  },
  {
    id: 'i900130',
    daysAgo: 60,
    time: '18:10:00',
    type: 'Run',
    name: 'Easy Arve Loop 8.5K',
    distance: 8540,
    movingTime: 2510,
    elevGain: 78,
    avgHr: 141,
    maxHr: 150,
    cadence: 174,
    watts: 264,
    load: 47,
    temp: 14.0,
    wind: 2.6,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900131',
    daysAgo: 63,
    time: '12:20:00',
    type: 'WeightTraining',
    name: 'Lower-Body Strength & Mobility',
    distance: 0,
    movingTime: 2700,
    elevGain: 0,
    avgHr: 119,
    maxHr: 146,
    cadence: 0,
    watts: 0,
    load: 45,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900132',
    daysAgo: 64,
    time: '18:15:00',
    type: 'Run',
    name: 'Tired-Leg Easy 7.5K',
    distance: 7520,
    movingTime: 2350,
    elevGain: 76,
    avgHr: 152,
    maxHr: 161,
    cadence: 167,
    watts: 249,
    load: 50,
    temp: 17.8,
    wind: 4.9,
    compliance: 87,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 2,
  },
  {
    id: 'i900133',
    daysAgo: 68,
    time: '09:00:00',
    type: 'TrailRun',
    name: 'Blaitière Forest Climb 14.5K',
    distance: 14600,
    movingTime: 4460,
    elevGain: 485,
    avgHr: 151,
    maxHr: 170,
    cadence: 168,
    watts: 288,
    load: 105,
    temp: 11.6,
    wind: 3.3,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 1,
  },
  {
    id: 'i900134',
    daysAgo: 72,
    time: '18:00:00',
    type: 'Run',
    name: 'Threshold 20min Continuous',
    distance: 10400,
    movingTime: 2710,
    elevGain: 92,
    avgHr: 161,
    maxHr: 175,
    cadence: 180,
    watts: 311,
    load: 78,
    temp: 12.8,
    wind: 2.1,
    compliance: 95,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 5,
  },
  {
    id: 'i900135',
    daysAgo: 76,
    time: '18:10:00',
    type: 'Run',
    name: 'Evening Aerobic 9.5K',
    distance: 9520,
    movingTime: 2790,
    elevGain: 90,
    avgHr: 143,
    maxHr: 152,
    cadence: 174,
    watts: 266,
    load: 52,
    temp: 13.4,
    wind: 2.4,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
  {
    id: 'i900136',
    daysAgo: 80,
    time: '08:50:00',
    type: 'Run',
    name: 'Les Houches Long 17.5K',
    distance: 17550,
    movingTime: 5020,
    elevGain: 310,
    avgHr: 147,
    maxHr: 162,
    cadence: 173,
    watts: 279,
    load: 104,
    temp: 11.2,
    wind: 2.9,
    compliance: 94,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 3,
  },
  {
    id: 'i900137',
    daysAgo: 84,
    time: '18:00:00',
    type: 'Run',
    name: 'Track 6x800m Aerobic Power',
    distance: 9800,
    movingTime: 2540,
    elevGain: 45,
    avgHr: 162,
    maxHr: 181,
    cadence: 183,
    watts: 320,
    load: 81,
    temp: 14.5,
    wind: 1.8,
    compliance: 96,
    pairedEventId: null,
    shoeKey: 'phantasm',
    shoeName: 'Salomon S/Lab Phantasm 2',
    corridorIdx: 5,
    hasIntervals: true,
  },
  {
    id: 'i900138',
    daysAgo: 88,
    time: '18:15:00',
    type: 'WeightTraining',
    name: 'Strength Maintenance & Hip Stability',
    distance: 0,
    movingTime: 2500,
    elevGain: 0,
    avgHr: 117,
    maxHr: 142,
    cadence: 0,
    watts: 0,
    load: 40,
    temp: 19,
    wind: 0,
    compliance: null,
    pairedEventId: null,
    shoeKey: '',
    shoeName: '',
    corridorIdx: 0,
  },
  {
    id: 'i900139',
    daysAgo: 91,
    time: '09:15:00',
    type: 'TrailRun',
    name: 'Valley Floor Base 14K',
    distance: 14100,
    movingTime: 4120,
    elevGain: 290,
    avgHr: 148,
    maxHr: 162,
    cadence: 171,
    watts: 274,
    load: 89,
    temp: 12.1,
    wind: 2.7,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'tecton',
    shoeName: 'Hoka Tecton X 3',
    corridorIdx: 4,
  },
  {
    id: 'i900140',
    daysAgo: 96,
    time: '18:00:00',
    type: 'Run',
    name: 'Base Builder 8K',
    distance: 8050,
    movingTime: 2400,
    elevGain: 75,
    avgHr: 144,
    maxHr: 154,
    cadence: 173,
    watts: 262,
    load: 46,
    temp: 14.8,
    wind: 2.3,
    compliance: null,
    pairedEventId: null,
    shoeKey: 'superblast',
    shoeName: 'Asics Superblast 2',
    corridorIdx: 0,
  },
];

function buildWellnessDays(todayIso: string): WellnessDay[] {
  const days: WellnessDay[] = [];
  // Map days with strength/heavy workouts to realistic autonomic dips
  const strengthDaysAgo = new Set(
    BLUEPRINTS.filter((b) => b.type === 'WeightTraining' || b.type === 'HighIntensityIntervalTraining').map(
      (b) => b.daysAgo
    )
  );
  const hardRunDaysAgo = new Set(
    BLUEPRINTS.filter(
      (b) => (b.type === 'Run' || b.type === 'TrailRun') && (b.load >= 90 || b.avgHr >= 158)
    ).map((b) => b.daysAgo)
  );

  for (let offset = -97; offset <= 0; offset++) {
    const daysAgo = -offset;
    const id = addDaysIso(todayIso, offset);
    const prog = (offset + 97) / 97; // 0 -> 1

    const postStrength = strengthDaysAgo.has(daysAgo + 1);
    const postHard = hardRunDaysAgo.has(daysAgo + 1);

    const ctl = Number((44.5 + prog * 13.8 + Math.sin(offset * 0.18) * 1.1).toFixed(1));
    const atlDelta = postHard ? 7.5 : postStrength ? 4.2 : -1.8 + Math.cos(offset * 0.42) * 4.5;
    const atl = Number(Math.max(32, ctl + atlDelta - 2.0).toFixed(1));
    const rampRate = Number((0.9 + Math.sin(offset * 0.25) * 0.7).toFixed(2));

    // Sleep & HRV intentionally covary cleanly so Pattern Lab discovers authentic physiological signals
    let sleepHours = 7.75 + Math.sin(offset * 0.55) * 0.55;
    if (postStrength) sleepHours -= 0.75;
    if (daysAgo === 0 || daysAgo === 1 || daysAgo === 5 || daysAgo === 14) sleepHours += 0.45;
    sleepHours = Math.max(5.8, Math.min(8.9, sleepHours));

    let hrv = 71 + prog * 5 + Math.sin(offset * 0.48) * 6.5;
    if (postStrength) hrv -= 10.5;
    if (postHard) hrv -= 6.0;
    if (daysAgo === 0 || daysAgo === 1 || daysAgo === 5) hrv += 6.5;
    hrv = Math.round(Math.max(46, Math.min(94, hrv)));

    let restingHR = 46.8 - prog * 1.2 - Math.sin(offset * 0.48) * 1.6;
    if (postStrength) restingHR += 3.2;
    if (postHard) restingHR += 2.0;
    if (daysAgo === 0 || daysAgo === 1 || daysAgo === 5) restingHR -= 1.4;
    restingHR = Math.round(Math.max(42, Math.min(55, restingHR)));

    const sleepScore = Math.round(
      Math.max(60, Math.min(96, 52 + (sleepHours - 5.5) * 11 + (hrv - 60) * 0.25))
    );

    days.push({
      id,
      ctl,
      atl,
      rampRate,
      restingHR,
      hrv,
      sleepSecs: Math.round(sleepHours * 3600),
      sleepScore,
      weight: Number((68.6 - prog * 0.6).toFixed(1)),
      steps: 9400 + ((daysAgo * 1373) % 5200),
      vo2max: Number((56.2 + prog * 1.4).toFixed(1)),
    });
  }
  return days;
}

function buildEvents(todayIso: string): CalendarEvent[] {
  return [
    {
      id: 9101,
      start_date_local: `${addDaysIso(todayIso, -1)}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Threshold Cruise 5x1km',
      description: '2km Warmup @ Z2\n5x (1km @ 4:10-4:22/km + 200m float)\n2km Cooldown',
      paired_activity_id: 'i900101',
      workout_doc: {
        distance: 11200,
        duration: 2940,
        steps: [
          { text: 'Warmup', distance: 2200, pace: { start: 295, end: 325, units: 'secs/km' } },
          {
            reps: 5,
            steps: [
              { text: 'Threshold 1km', distance: 1000, pace: { start: 244, end: 256, units: 'secs/km' } },
              { text: 'Float Rec', distance: 300, pace: { start: 300, end: 340, units: 'secs/km' } },
            ],
          },
          { text: 'Cooldown', distance: 2500, pace: { start: 300, end: 335, units: 'secs/km' } },
        ],
      },
    },
    {
      id: 9102,
      start_date_local: `${addDaysIso(todayIso, -3)}T09:15:00`,
      category: 'WORKOUT',
      type: 'TrailRun',
      name: 'Montenvers Ridge Climb',
      description: 'Steady aerobic trail climb + controlled downhill turnover',
      paired_activity_id: 'i900102',
      workout_doc: {
        distance: 15500,
        duration: 4680,
        steps: [
          { text: 'Valley Approach', distance: 4000, hr: { start: 136, end: 150, units: 'bpm' } },
          { text: 'Ridge Climb', distance: 6500, hr: { start: 152, end: 168, units: 'bpm' } },
          { text: 'Trail Descent', distance: 5000, hr: { start: 138, end: 154, units: 'bpm' } },
        ],
      },
    },
    {
      id: 9103,
      start_date_local: `${addDaysIso(todayIso, -5)}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Easy Aerobic Z2 9km',
      description: 'Strictly ≤151 bpm aerobic recovery',
      paired_activity_id: 'i900103',
      workout_doc: {
        distance: 9000,
        duration: 2640,
        steps: [{ text: 'Aerobic Z2', distance: 9000, hr: { start: 134, end: 150, units: 'bpm' } }],
      },
    },
    {
      id: 9104,
      start_date_local: `${addDaysIso(todayIso, -8)}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Les Houches Tempo Progression',
      description: '8km steady + 4km sub-threshold progression',
      paired_activity_id: 'i900104',
      workout_doc: {
        distance: 13800,
        duration: 3560,
        steps: [
          { text: 'Aerobic Cruise', distance: 8000, pace: { start: 268, end: 288, units: 'secs/km' } },
          { text: 'Tempo Close', distance: 5800, pace: { start: 245, end: 258, units: 'secs/km' } },
        ],
      },
    },
    {
      id: 9105,
      start_date_local: `${addDaysIso(todayIso, -12)}T08:45:00`,
      category: 'WORKOUT',
      type: 'TrailRun',
      name: 'Argentière Long Endurance 21km',
      description: 'Aerobic long run with steady fueling (60g carbs/h)',
      paired_activity_id: 'i900105',
      workout_doc: {
        distance: 21000,
        duration: 6150,
        steps: [{ text: 'Endurance Base', distance: 21000, hr: { start: 140, end: 156, units: 'bpm' } }],
      },
    },
    {
      id: 9106,
      start_date_local: `${addDaysIso(todayIso, -15)}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Track 8x400m VO2max',
      description: '8x 400m @ 3:40-3:52/km w/ 200m jog',
      paired_activity_id: 'i900106',
      workout_doc: {
        distance: 8600,
        duration: 2180,
        steps: [
          { text: 'Warmup', distance: 2000, pace: { start: 295, end: 325, units: 'secs/km' } },
          {
            reps: 8,
            steps: [
              { text: '400m VO2', distance: 400, pace: { start: 218, end: 232, units: 'secs/km' } },
              { text: '200m Jog', distance: 200, pace: { start: 320, end: 360, units: 'secs/km' } },
            ],
          },
          { text: 'Cooldown', distance: 1800, pace: { start: 300, end: 335, units: 'secs/km' } },
        ],
      },
    },
    // Today & upcoming planned events
    {
      id: 9201,
      start_date_local: `${todayIso}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Easy Aerobic Valley 10K + 4 Strides',
      description: '10km Z2 ≤151 bpm + 4x15s relaxed neuromuscular strides',
      paired_activity_id: null,
      workout_doc: {
        distance: 10000,
        duration: 2880,
        steps: [{ text: 'Easy Z2', distance: 10000, hr: { start: 135, end: 150, units: 'bpm' } }],
      },
    },
    {
      id: 9202,
      start_date_local: `${addDaysIso(todayIso, 1)}T18:00:00`,
      category: 'WORKOUT',
      type: 'Run',
      name: 'Sub-Threshold 3x10min Cruise',
      description: '2km Warmup + 3x10min @ 4:15/km (2min jog) + 2km Cooldown',
      paired_activity_id: null,
      workout_doc: {
        distance: 13200,
        duration: 3360,
      },
    },
    {
      id: 9203,
      start_date_local: `${addDaysIso(todayIso, 3)}T09:30:00`,
      category: 'WORKOUT',
      type: 'TrailRun',
      name: 'Chamonix Valley Long Run 20km',
      description: 'Steady aerobic endurance progression',
      paired_activity_id: null,
      workout_doc: {
        distance: 20000,
        duration: 5700,
      },
    },
    {
      id: 9204,
      start_date_local: `${addDaysIso(todayIso, 18)}T09:00:00`,
      category: 'RACE_A',
      type: 'Run',
      name: 'Annecy 10K Road Championship',
      description: 'A-Race 10K Target: 39:50 (3:59/km)',
      paired_activity_id: null,
    },
  ];
}

export interface SnapshotState {
  todayIso: string;
  athlete: AthleteSummary;
  runSettings: RunSettings;
  wellness: WellnessDay[];
  events: CalendarEvent[];
  activities: ActivitySummary[];
  routes: RoutePolyline[];
  rollups: ReturnType<typeof buildRollups>;
  bestEfforts: BestEffort[];
  gear: any[];
  weather: WeatherForecastResult;
  shoes: ShoeLedgerReport;
  initialMemories: CoachMemoryItem[];
  initialActions: CoachActionRecord[];
  bundlesById: Map<string, ActivityBundle>;
}

let cachedState: SnapshotState | null = null;

export function getSnapshotState(): SnapshotState {
  const todayIso = getSnapshotTodayIso();
  if (cachedState && cachedState.todayIso === todayIso) {
    return cachedState;
  }

  const wellness = buildWellnessDays(todayIso);
  const wellByDate = new Map(wellness.map((w) => [w.id, w]));
  const events = buildEvents(todayIso);
  const eventById = new Map(events.map((e) => [e.id, e]));

  const activities: ActivitySummary[] = BLUEPRINTS.map((bp) => {
    const dateStr = addDaysIso(todayIso, -bp.daysAgo);
    const w = wellByDate.get(dateStr);
    const isRun = bp.type === 'Run' || bp.type === 'TrailRun';
    const avgSpeed = isRun && bp.movingTime > 0 ? Number((bp.distance / bp.movingTime).toFixed(3)) : null;
    const gap =
      avgSpeed !== null
        ? Number((avgSpeed * (1 + (bp.elevGain / Math.max(1000, bp.distance)) * 0.42)).toFixed(3))
        : null;
    const avgStride =
      avgSpeed && bp.cadence > 0 ? Number(((avgSpeed * 60) / bp.cadence).toFixed(2)) : null;

    // Distribute HR zone times realistically based on avgHr
    const t = bp.movingTime;
    let hrZonesTimes: number[] = [t, 0, 0, 0, 0, 0, 0];
    if (isRun) {
      if (bp.avgHr >= 158) {
        hrZonesTimes = [
          Math.round(t * 0.06),
          Math.round(t * 0.22),
          Math.round(t * 0.24),
          Math.round(t * 0.31),
          Math.round(t * 0.14),
          Math.round(t * 0.03),
          0,
        ];
      } else if (bp.avgHr >= 149) {
        hrZonesTimes = [
          Math.round(t * 0.1),
          Math.round(t * 0.56),
          Math.round(t * 0.25),
          Math.round(t * 0.08),
          Math.round(t * 0.01),
          0,
          0,
        ];
      } else {
        hrZonesTimes = [
          Math.round(t * 0.14),
          Math.round(t * 0.78),
          Math.round(t * 0.08),
          0,
          0,
          0,
          0,
        ];
      }
    }

    const act: ActivitySummary & Record<string, any> = {
      id: bp.id,
      start_date_local: `${dateStr}T${bp.time}`,
      type: bp.type,
      name: bp.name,
      description: bp.description ?? null,
      distance: bp.distance,
      moving_time: bp.movingTime,
      elapsed_time: Math.round(bp.movingTime * 1.03),
      total_elevation_gain: bp.elevGain,
      total_elevation_loss: bp.elevGain > 0 ? Math.round(bp.elevGain * 0.96) : 0,
      average_speed: avgSpeed,
      max_speed: avgSpeed ? Number((avgSpeed * 1.26).toFixed(3)) : null,
      gap,
      average_heartrate: bp.avgHr,
      max_heartrate: bp.maxHr,
      average_cadence: bp.cadence || null,
      average_stride: avgStride,
      icu_average_watts: bp.watts || null,
      icu_weighted_avg_watts: bp.watts ? Math.round(bp.watts * 1.04) : null,
      icu_training_load: bp.load,
      icu_ctl: w?.ctl ?? 52,
      icu_atl: w?.atl ?? 54,
      decoupling: isRun ? (bp.avgHr <= 146 ? 2.1 : 3.8) : null,
      compliance: bp.compliance,
      paired_event_id: bp.pairedEventId,
      calories: Math.round(bp.movingTime * 0.24),
      carbs_used: isRun && bp.movingTime > 3600 ? Math.round((bp.movingTime / 3600) * 58) : 0,
      average_temp: bp.temp,
      device_name: 'Garmin Forerunner 965',
      gear: bp.shoeName ? { id: bp.shoeKey, name: bp.shoeName } : null,
      stream_types: isRun ? ['time', 'distance', 'latlng', 'altitude', 'heartrate', 'cadence', 'watts'] : [],
      icu_hr_zone_times: hrZonesTimes,
      gap_zone_times: isRun ? hrZonesTimes : null,
      icu_hr_zones: SNAPSHOT_RUN_SETTINGS.hr_zones,
      pace_zones: SNAPSHOT_RUN_SETTINGS.pace_zones,
      lthr: SNAPSHOT_RUN_SETTINGS.lthr,
      threshold_pace: SNAPSHOT_RUN_SETTINGS.threshold_pace,
      // Engine fields used by Pattern Lab
      icu_intensity: isRun ? Math.round((bp.avgHr / 168) * 100) : 65,
      average_weather_temp: bp.temp,
      average_wind_speed: bp.wind,
      pace_load: bp.load,
      hr_load: Math.round(bp.load * (bp.avgHr > 152 ? 1.06 : 0.94)),
      trimp: Math.round(bp.load * 1.1),
      icu_resting_hr: w?.restingHR ?? 46,
    };
    return act;
  });

  // Sort newest first for overview & table, while patternEngine sorts ascending internally
  activities.sort((a, b) => b.start_date_local.localeCompare(a.start_date_local));

  const bundlesById = new Map<string, ActivityBundle>();
  const routes: RoutePolyline[] = [];

  for (let idx = 0; idx < BLUEPRINTS.length; idx++) {
    const bp = BLUEPRINTS[idx];
    if (bp.type !== 'Run' && bp.type !== 'TrailRun') continue;
    const act = activities.find((a) => a.id === bp.id)!;
    const pairedEvent = bp.pairedEventId ? eventById.get(bp.pairedEventId) ?? null : null;
    const corridor = CORRIDORS[bp.corridorIdx % CORRIDORS.length];
    const bundle = generateSyntheticBundle({
      activity: act,
      pairedEvent,
      runSettings: SNAPSHOT_RUN_SETTINGS,
      corridor: { ...corridor, hasIntervals: bp.hasIntervals ?? corridor.hasIntervals },
      seedNum: idx + 1,
    });
    bundlesById.set(bp.id, bundle);
    routes.push(extractRoutePolyline(act, bundle.points));
  }

  // Sort routes newest first matching activities
  routes.sort((a, b) => b.startDateLocal.localeCompare(a.startDateLocal));

  const runOnly = activities.filter((a) => a.type === 'Run' || a.type === 'TrailRun');
  const rollups = buildRollups(runOnly);

  const bestEfforts: BestEffort[] = [
    {
      label: '400m',
      distance: 400,
      timeSec: 79,
      paceSecKm: 198,
      activityId: 'i900106',
      activityName: 'Chamonix Track 8x400m VO2max',
      date: addDaysIso(todayIso, -15),
    },
    {
      label: '1 km',
      distance: 1000,
      timeSec: 216,
      paceSecKm: 216,
      activityId: 'i900101',
      activityName: 'Arve Valley Threshold Cruise 5x1km',
      date: addDaysIso(todayIso, -1),
    },
    {
      label: '1 Mile',
      distance: 1609.34,
      timeSec: 362,
      paceSecKm: 225,
      activityId: 'i900119',
      activityName: '10K Tune-Up Effort',
      date: addDaysIso(todayIso, -29),
    },
    {
      label: '5 km',
      distance: 5000,
      timeSec: 1205,
      paceSecKm: 241,
      activityId: 'i900119',
      activityName: '10K Tune-Up Effort',
      date: addDaysIso(todayIso, -29),
    },
    {
      label: '10 km',
      distance: 10000,
      timeSec: 2435,
      paceSecKm: 244,
      activityId: 'i900119',
      activityName: '10K Tune-Up Effort',
      date: addDaysIso(todayIso, -29),
    },
    {
      label: 'Half Marathon',
      distance: 21097.5,
      timeSec: 5560,
      paceSecKm: 264,
      activityId: 'i900105',
      activityName: 'Argentière Valley Long Endurance',
      date: addDaysIso(todayIso, -12),
    },
  ];

  const gear = [
    { id: 'superblast', name: 'Asics Superblast 2 (Daily / Long)', distance: 412000 },
    { id: 'phantasm', name: 'Salomon S/Lab Phantasm 2 (Tempo / Race)', distance: 184000 },
    { id: 'tecton', name: 'Hoka Tecton X 3 (Alpine Trail)', distance: 326000 },
  ];

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weatherDays = Array.from({ length: 7 }, (_, i) => {
    const dStr = addDaysIso(todayIso, i);
    const dow = new Date(`${dStr}T12:00:00Z`).getUTCDay();
    const baseTemp = 9 + Math.sin(i * 0.9) * 3.2;
    const windKmh = Number((9 + (i % 3) * 4.5).toFixed(1));
    const gusts = Number((windKmh * 1.55).toFixed(1));
    const precip = i === 2 || i === 5 ? 1.4 : 0;
    return {
      date: dStr,
      dayName: dayNames[dow],
      targetTime: dow === 0 || dow === 6 ? '09:30' : '18:00',
      tempC: Number(baseTemp.toFixed(1)),
      apparentTempC: Number((baseTemp - 1.4).toFixed(1)),
      precipMm: precip,
      windKmh,
      windGustsKmh: gusts,
      windDirDeg: 230,
      gustAlert: gusts >= 28,
      sunrise: '07:48',
      sunset: '17:04',
      nearbySlots: [
        { time: '07:00', tempC: Number((baseTemp - 4.2).toFixed(1)), precipMm: 0, windKmh: Number((windKmh * 0.7).toFixed(1)), windGustsKmh: Number((gusts * 0.7).toFixed(1)) },
        { time: '12:00', tempC: Number((baseTemp + 2.4).toFixed(1)), precipMm: precip, windKmh: Number((windKmh * 1.1).toFixed(1)), windGustsKmh: Number((gusts * 1.1).toFixed(1)) },
        { time: '18:00', tempC: Number(baseTemp.toFixed(1)), precipMm: precip * 0.5, windKmh, windGustsKmh: gusts },
        { time: '20:00', tempC: Number((baseTemp - 2.1).toFixed(1)), precipMm: 0, windKmh: Number((windKmh * 0.8).toFixed(1)), windGustsKmh: Number((gusts * 0.8).toFixed(1)) },
      ],
    };
  });

  const weather: WeatherForecastResult = {
    available: true,
    locationName: 'Chamonix Valley',
    timezone: SNAPSHOT_TIMEZONE,
    fetchedAt: new Date().toISOString(),
    days: weatherDays,
  };

  const shoes: ShoeLedgerReport = {
    baselineCutoffDate: addDaysIso(todayIso, -90),
    shoes: [
      {
        key: 'superblast',
        name: 'Asics Superblast 2',
        use: 'Daily aerobic & valley road miles',
        baselineKm: 228,
        limitKm: 650,
        warnKm: 520,
        urgentKm: 600,
        addedKm: 184,
        totalKm: 412,
        remainingKm: 238,
        pctUsed: 63,
        alertLevel: 'ok',
        runCount: 16,
      },
      {
        key: 'phantasm',
        name: 'Salomon S/Lab Phantasm 2',
        use: 'Threshold, intervals & road races',
        baselineKm: 92,
        limitKm: 400,
        warnKm: 320,
        urgentKm: 360,
        addedKm: 92,
        totalKm: 184,
        remainingKm: 216,
        pctUsed: 46,
        alertLevel: 'ok',
        runCount: 8,
      },
      {
        key: 'tecton',
        name: 'Hoka Tecton X 3',
        use: 'Alpine singletrack & long climbs',
        baselineKm: 196,
        limitKm: 500,
        warnKm: 400,
        urgentKm: 450,
        addedKm: 130,
        totalKm: 326,
        remainingKm: 174,
        pctUsed: 65,
        alertLevel: 'ok',
        runCount: 7,
      },
    ],
    recentAssignments: BLUEPRINTS.filter((b) => b.shoeKey)
      .slice(0, 8)
      .map((b) => ({
        activityId: b.id,
        date: addDaysIso(todayIso, -b.daysAgo),
        name: b.name,
        distanceKm: Number((b.distance / 1000).toFixed(1)),
        shoeKey: b.shoeKey,
        shoeName: b.shoeName,
        reason: 'Auto-matched by surface & workout intensity',
        isOverride: false,
      })),
    dateOverrides: {},
    activityOverrides: {},
  };

  const initialMemories: CoachMemoryItem[] = [
    {
      id: 1,
      category: 'finding',
      fact: 'Morning RHR ≤ 46 bpm + 7.5h+ sleep predicts a -4 bpm cardiac drift reduction on valley tempos.',
      source: 'pattern-lab',
      createdAt: `${addDaysIso(todayIso, -14)}T09:00:00Z`,
    },
    {
      id: 2,
      category: 'constraint',
      fact: 'Lower-body heavy strength sessions cause measurable stride stiffness for ~24–36h afterward.',
      source: 'coach',
      createdAt: `${addDaysIso(todayIso, -9)}T19:00:00Z`,
    },
    {
      id: 3,
      category: 'goal',
      fact: 'Primary spring target: sub-40:00 10K (3:59/km) at Annecy Road Championship.',
      source: 'user',
      createdAt: `${addDaysIso(todayIso, -21)}T10:00:00Z`,
    },
  ];

  const initialActions: CoachActionRecord[] = [
    {
      id: 'act-demo-1',
      threadId: 'thread-demo-debrief',
      kind: 'upsert_workouts',
      title: 'Stage Next-Week Threshold Progression',
      rationale:
        'Following yesterday’s 97% compliance cruise intervals (158 bpm avg, -2.1% decoupling), your aerobic ceiling supports extending reps to 3x10min at 4:15/km with easy Z2 capping on recovery days.',
      payload: {
        workouts: [
          {
            start_date_local: `${addDaysIso(todayIso, 1)}T18:00:00`,
            name: 'Sub-Threshold 3x10min Cruise',
            description:
              'Warmup\n- 2km 4:55-5:25/km Pace\n\nMain Set 3x\n- 10m 4:12-4:20/km Pace\n- 2m 5:15-5:45/km Pace\n\nCooldown\n- 2km 5:00-5:30/km Pace',
          },
        ],
      },
      warnings: ['Public Snapshot preview — approving updates local demo state without pushing to Intervals.icu.'],
      status: 'pending',
      result: null,
      createdAt: `${todayIso}T07:30:00Z`,
      resolvedAt: null,
    },
  ];

  cachedState = {
    todayIso,
    athlete: SNAPSHOT_ATHLETE,
    runSettings: SNAPSHOT_RUN_SETTINGS,
    wellness,
    events,
    activities,
    routes,
    rollups,
    bestEfforts,
    gear,
    weather,
    shoes,
    initialMemories,
    initialActions,
    bundlesById,
  };

  return cachedState;
}
