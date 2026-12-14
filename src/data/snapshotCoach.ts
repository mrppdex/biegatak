import type {
  CoachActionRecord,
  CoachDashboardResponse,
  CoachMemoryItem,
  CoachMessage,
  CoachProfile,
  CoachProvider,
  CoachRoutineKey,
  CoachThread,
  CoachToolTraceItem,
  EfficiencyAndVdotReport,
  GeminiModelInfo,
  OrchestratedPlan,
  PendingSztabPlan,
  ReadinessSnapshot,
  SharedCalendarPayload,
  SharedCalendarSession,
  SharedMemoryItem,
  ShoeLedgerReport,
  SztabAcceptanceLedgerEntry,
  SztabSessionDecision,
} from '../types/coach';
import { loadRuntimeConfig, setLocalConfigUpdatedAt } from '../lib/runtimeConfig';
import { cloudSync, getCachedCrossAppContext } from '../lib/cloudSync';
import { applyCrossAppToReadiness } from '../lib/crossAppCoach';
import { getSnapshotState, SNAPSHOT_COACH_PROFILE } from './snapshotDataset';
import { buildSnapshotPatternAnalysis, buildSnapshotRunForecastForDate } from './snapshotPatterns';

const COACH_STORE_KEY = 'biegatak.snapshotCoachStore.v1';

interface LocalCoachStore {
  todayAnchor: string;
  profile: CoachProfile;
  memories: CoachMemoryItem[];
  threads: CoachThread[];
  messagesByThread: Record<string, CoachMessage[]>;
  actionsById: Record<string, CoachActionRecord>;
  orchestratedPlan?: OrchestratedPlan | null;
  pendingSztabPlan?: PendingSztabPlan | null;
  shoeOverrides?: {
    activityOverrides: Record<string, { shoeKey: string; reason: string }>;
    dateOverrides: Record<string, { shoeKey: string; reason: string }>;
  };
  deletedThreadIds?: Record<string, number>;
  deletedMemoryIds?: Record<string, number>;
  nextMemoryId: number;
  nextMessageId: number;
}

const GEMINI_CATALOG: GeminiModelInfo[] = [
  {
    id: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    description: 'Fast, balanced reasoning model for daily running coaching & tool grounding.',
  },
  {
    id: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    description: 'Deep physiological & periodization analysis model.',
  },
  {
    id: 'gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash',
    description: 'Low-latency multimodal model.',
  },
];

const DEEPSEEK_CATALOG: GeminiModelInfo[] = [
  {
    id: 'deepseek-chat',
    displayName: 'DeepSeek V3 Chat',
    description: 'Fast analytical model for workout debriefs and training blocks.',
  },
  {
    id: 'deepseek-reasoner',
    displayName: 'DeepSeek R1 Reasoner',
    description: 'Extended chain-of-thought reasoning for complex training plans.',
  },
];

function buildInitialStore(): LocalCoachStore {
  const state = getSnapshotState();
  const today = state.todayIso;
  const actionsById: Record<string, CoachActionRecord> = {};
  for (const act of state.initialActions) {
    actionsById[act.id] = act;
  }

  const threads: CoachThread[] = [
    {
      id: 'thread-demo-debrief',
      title: 'Debrief: Arve Valley Threshold Cruise 5x1km',
      kind: 'debrief',
      createdAt: `${today}T07:25:00Z`,
      updatedAt: `${today}T07:31:00Z`,
    },
    {
      id: 'thread-demo-briefing',
      title: 'Readiness & Alpine Climb Load Review',
      kind: 'briefing',
      createdAt: `${today}T06:50:00Z`,
      updatedAt: `${today}T06:55:00Z`,
    },
  ];

  const messagesByThread: Record<string, CoachMessage[]> = {
    'thread-demo-debrief': [
      {
        id: 1,
        threadId: 'thread-demo-debrief',
        role: 'user',
        content: 'Run scientific post-run debrief for [Run: i900101] and check if I am ready to progress threshold volume next week.',
        toolTrace: [],
        actionIds: [],
        model: null,
        createdAt: `${today}T07:25:00Z`,
      },
      {
        id: 2,
        threadId: 'thread-demo-debrief',
        role: 'assistant',
        content: [
          '### Execution Summary — [Run: i900101]',
          '',
          '- **Distance / Time**: `11.42 km` in `48:45` (`4:16/km` avg, `+124 m` gain) with **97% workout compliance**.',
          '- **Cardiac Efficiency**: `158 bpm` average (`175 bpm` peak) and **-2.1% aerobic decoupling** across the session — well inside the `<3.5%` durable aerobic threshold.',
          '- **Mechanics**: Cadence averaged `180 spm` on **Salomon S/Lab Phantasm 2** (`184 / 400 km`), holding clean stride symmetry through the Bois du Bouchet rise.',
          '',
          '### Pattern Lab & Readiness Context',
          '1. Your 7-day `ln(rMSSD)` sits safely above the SWC floor with **EWMA ACWR ~1.06** (`sweet_spot`), confirming the cruise reps were absorbed cleanly.',
          '2. Compared against your [Run: i900102] Montenvers ridge climb (`542 m` vert), keeping the prior 48h free of heavy lower-body strength preserved your sub-threshold economy.',
          '',
          '### Recommendation',
          'Keep today strictly aerobic (`≤151 bpm` Z2 cap on **Asics Superblast 2**), then extend tomorrow’s progression to **3x10min @ 4:12–4:20/km** using the staged workout card below.',
        ].join('\n'),
        toolTrace: [
          {
            name: 'get_run_deep_dive',
            args: { activityId: 'i900101' },
            summary: 'Loaded i900101 (11.42 km, 158 bpm avg, 97% compliance, -2.1% decoupling)',
          },
          {
            name: 'get_readiness_and_wellness',
            args: {},
            summary: 'GREEN readiness verdict · 7d ln(rMSSD) stable · ACWR sweet spot',
          },
          {
            name: 'get_today_run_forecast',
            args: { date: today },
            summary: 'Predicted Flow Index in favorable window with low cardiac strain',
          },
          {
            name: 'propose_workout_action',
            args: { title: 'Stage Next-Week Threshold Progression' },
            summary: 'Staged act-demo-1 (Sub-Threshold 3x10min Cruise)',
            actionId: 'act-demo-1',
          },
        ],
        actionIds: ['act-demo-1'],
        model: 'snapshot-preview',
        createdAt: `${today}T07:31:00Z`,
      },
    ],
    'thread-demo-briefing': [
      {
        id: 3,
        threadId: 'thread-demo-briefing',
        role: 'user',
        content: 'How did my Montenvers climb and Argentière long run affect my 10K readiness?',
        toolTrace: [],
        actionIds: [],
        model: null,
        createdAt: `${today}T06:50:00Z`,
      },
      {
        id: 4,
        threadId: 'thread-demo-briefing',
        role: 'assistant',
        content: [
          '### Aerobic Base & Elevation Balance',
          '',
          '- [Run: i900102] (**Montenvers Ridge Trail Climb**, `15.64 km`, `+542 m`) delivered strong muscular endurance at `153 bpm` avg.',
          '- [Run: i900105] (**Argentière Valley Long Endurance**, `21.35 km`, `+486 m`) anchored your half-marathon durability while staying controlled at `148 bpm`.',
          '- Meanwhile, [Run: i900103] (`9.24 km` Z2) and [Run: i900106] (`8x400m` track VO2max) keep your 28-day polarization squarely around **80/20**.',
          '',
          'With **Annecy 10K Road Championship** 18 days out (`39:50` target / `~54.6 VDOT`), shifting vertical load slightly toward flat valley tempo work will sharpen specific 10K turnover.',
        ].join('\n'),
        toolTrace: [
          {
            name: 'get_recent_runs',
            args: { limit: 6 },
            summary: 'Reviewed 6 recent runs (i900101–i900106) across road & trail',
          },
          {
            name: 'get_pattern_lab_insights',
            args: { target: 'flow' },
            summary: 'Evaluated sleep, HRV & cross-training lag drivers',
          },
        ],
        actionIds: [],
        model: 'snapshot-preview',
        createdAt: `${today}T06:55:00Z`,
      },
    ],
  };

  return {
    todayAnchor: today,
    profile: structuredClone(SNAPSHOT_COACH_PROFILE),
    memories: structuredClone(state.initialMemories),
    threads,
    messagesByThread,
    actionsById,
    shoeOverrides: { activityOverrides: {}, dateOverrides: {} },
    deletedThreadIds: {},
    deletedMemoryIds: {},
    nextMemoryId: 100,
    nextMessageId: 100,
  };
}

function loadStore(): LocalCoachStore {
  const state = getSnapshotState();
  if (typeof window === 'undefined') return buildInitialStore();
  try {
    const raw = window.localStorage.getItem(COACH_STORE_KEY);
    if (!raw) {
      const fresh = buildInitialStore();
      saveStore(fresh, false);
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<LocalCoachStore> | null;
    const isPlainObj = (v: unknown): v is Record<string, unknown> =>
      Boolean(v) && typeof v === 'object' && !Array.isArray(v);
    if (!isPlainObj(parsed)) {
      const fresh = buildInitialStore();
      saveStore(fresh, false);
      return fresh;
    }

    const defaults = buildInitialStore();
    const rawProfile = isPlainObj(parsed.profile) ? (parsed.profile as Partial<CoachProfile>) : null;
    const hydratedProfile: CoachProfile = rawProfile
      ? {
          ...defaults.profile,
          ...rawProfile,
          location: {
            ...defaults.profile.location,
            ...(isPlainObj(rawProfile.location) ? rawProfile.location : {}),
          },
          schedule: {
            ...defaults.profile.schedule,
            ...(isPlainObj(rawProfile.schedule) ? rawProfile.schedule : {}),
          },
          physiology: {
            ...defaults.profile.physiology,
            ...(isPlainObj(rawProfile.physiology) ? rawProfile.physiology : {}),
            vdotEstimate:
              typeof (rawProfile.physiology as any)?.vdotEstimate === 'number'
                ? (rawProfile.physiology as any).vdotEstimate
                : defaults.profile.physiology.vdotEstimate,
            thresholdPaceMps:
              typeof (rawProfile.physiology as any)?.thresholdPaceMps === 'number'
                ? (rawProfile.physiology as any).thresholdPaceMps
                : defaults.profile.physiology.thresholdPaceMps,
          },
          goals: Array.isArray(rawProfile.goals) ? rawProfile.goals : defaults.profile.goals,
          standingRules: Array.isArray(rawProfile.standingRules)
            ? rawProfile.standingRules
            : defaults.profile.standingRules,
        }
      : defaults.profile;

    const store: LocalCoachStore = {
      todayAnchor: typeof parsed.todayAnchor === 'string' && parsed.todayAnchor ? parsed.todayAnchor : state.todayIso,
      profile: hydratedProfile,
      memories: Array.isArray(parsed.memories) ? parsed.memories : defaults.memories,
      threads: Array.isArray(parsed.threads) ? parsed.threads : defaults.threads,
      messagesByThread: isPlainObj(parsed.messagesByThread)
        ? (parsed.messagesByThread as Record<string, CoachMessage[]>)
        : defaults.messagesByThread,
      actionsById: isPlainObj(parsed.actionsById)
        ? (parsed.actionsById as Record<string, CoachActionRecord>)
        : defaults.actionsById,
      orchestratedPlan: (parsed.orchestratedPlan as OrchestratedPlan | null | undefined) ?? undefined,
      pendingSztabPlan: (parsed.pendingSztabPlan as PendingSztabPlan | null | undefined) ?? undefined,
      shoeOverrides: isPlainObj(parsed.shoeOverrides)
        ? {
            activityOverrides: isPlainObj((parsed.shoeOverrides as any).activityOverrides)
              ? (parsed.shoeOverrides as any).activityOverrides
              : {},
            dateOverrides: isPlainObj((parsed.shoeOverrides as any).dateOverrides)
              ? (parsed.shoeOverrides as any).dateOverrides
              : {},
          }
        : defaults.shoeOverrides,
      deletedThreadIds: isPlainObj(parsed.deletedThreadIds)
        ? (parsed.deletedThreadIds as Record<string, number>)
        : {},
      deletedMemoryIds: isPlainObj(parsed.deletedMemoryIds)
        ? (parsed.deletedMemoryIds as Record<string, number>)
        : {},
      nextMemoryId: typeof parsed.nextMemoryId === 'number' ? parsed.nextMemoryId : defaults.nextMemoryId,
      nextMessageId: typeof parsed.nextMessageId === 'number' ? parsed.nextMessageId : defaults.nextMessageId,
    };

    if (store.todayAnchor !== state.todayIso) {
      store.todayAnchor = state.todayIso;
      // Preserve raw profile omission so demo profile does not leak back into localStorage
      if (rawProfile) {
        saveStore(store, false);
      }
    }
    return store;
  } catch {
    return buildInitialStore();
  }
}

function saveStore(store: LocalCoachStore, scheduleCloud = true): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COACH_STORE_KEY, JSON.stringify(store));
    if (scheduleCloud) cloudSync.schedulePush();
  } catch {
    // ignore storage quota failures
  }
}

function computeReadiness(): ReadinessSnapshot {
  const state = getSnapshotState();
  const well = state.wellness.toSorted((a, b) => a.id.localeCompare(b.id));
  const latest = well[well.length - 1];
  const last60 = well.slice(-60);
  const last7 = well.slice(-7);

  const hrvVals = last60.map((w) => w.hrv).filter((v): v is number => typeof v === 'number' && v > 0);
  const hrvMean = hrvVals.length ? hrvVals.reduce((s, v) => s + v, 0) / hrvVals.length : 68;
  const hrvSd =
    hrvVals.length > 1
      ? Math.sqrt(hrvVals.reduce((s, v) => s + (v - hrvMean) ** 2, 0) / (hrvVals.length - 1))
      : 5.2;

  const lnVals = hrvVals.map((v) => Math.log(v));
  const lnMean60 = lnVals.length ? lnVals.reduce((s, v) => s + v, 0) / lnVals.length : Math.log(68);
  const lnSd60 =
    lnVals.length > 1
      ? Math.sqrt(lnVals.reduce((s, v) => s + (v - lnMean60) ** 2, 0) / (lnVals.length - 1))
      : 0.08;

  const last7Hrv = last7.map((w) => w.hrv).filter((v): v is number => typeof v === 'number' && v > 0);
  const last7Ln = last7Hrv.map((v) => Math.log(v));
  const lnMean7 = last7Ln.length ? last7Ln.reduce((s, v) => s + v, 0) / last7Ln.length : lnMean60;
  const lnSd7 =
    last7Ln.length > 1
      ? Math.sqrt(last7Ln.reduce((s, v) => s + (v - lnMean7) ** 2, 0) / (last7Ln.length - 1))
      : 0.05;
  const mean7 = last7Hrv.length ? last7Hrv.reduce((s, v) => s + v, 0) / last7Hrv.length : hrvMean;
  const sd7 =
    last7Hrv.length > 1
      ? Math.sqrt(last7Hrv.reduce((s, v) => s + (v - mean7) ** 2, 0) / (last7Hrv.length - 1))
      : 4;

  const rhrVals = last60.map((w) => w.restingHR).filter((v): v is number => typeof v === 'number' && v > 0);
  const rhrMean = rhrVals.length ? rhrVals.reduce((s, v) => s + v, 0) / rhrVals.length : 46;
  const rhrSd =
    rhrVals.length > 1
      ? Math.sqrt(rhrVals.reduce((s, v) => s + (v - rhrMean) ** 2, 0) / (rhrVals.length - 1))
      : 1.5;

  const sleepVals = last60
    .map((w) => (typeof w.sleepSecs === 'number' ? w.sleepSecs / 3600 : null))
    .filter((v): v is number => v !== null);
  const sortedSleep = sleepVals.toSorted((a, b) => a - b);
  const median60H = sortedSleep.length ? sortedSleep[Math.floor(sortedSleep.length / 2)] : 7.5;
  const lastNightH = latest?.sleepSecs ? Number((latest.sleepSecs / 3600).toFixed(2)) : 7.6;
  const last3Sleep = well
    .slice(-3)
    .map((w) => (w.sleepSecs ? w.sleepSecs / 3600 - median60H : 0))
    .reduce((s, v) => s + v, 0);

  const ctl = latest?.ctl ?? 54;
  const atl = latest?.atl ?? 56;
  const tsb = Number((ctl - atl).toFixed(1));
  const acwr = ctl > 0 ? Number((atl / ctl).toFixed(2)) : 1.04;

  const runActs7d = state.activities.filter((a) => {
    if (a.type !== 'Run' && a.type !== 'TrailRun') return false;
    const d = a.start_date_local.slice(0, 10);
    return d >= last7[0]?.id;
  });
  const allActs7d = state.activities.filter((a) => a.start_date_local.slice(0, 10) >= last7[0]?.id);
  const runLoad7d = Math.round(runActs7d.reduce((s, a) => s + (a.icu_training_load ?? 0), 0));
  const allLoad7d = Math.round(allActs7d.reduce((s, a) => s + (a.icu_training_load ?? 0), 0));

  const recent48hCross = state.activities
    .filter((a) => a.type !== 'Run' && a.type !== 'TrailRun')
    .slice(0, 2)
    .map((a, idx) => ({
      id: a.id,
      date: a.start_date_local.slice(0, 10),
      type: a.type,
      name: a.name,
      hoursAgo: idx === 0 ? 38 : 92,
      load: Math.round(a.icu_training_load ?? 45),
    }))
    .filter((x) => x.hoursAgo <= 48);

  const todayHrv = latest?.hrv ?? 71;
  const todayRhr = latest?.restingHR ?? 45;

  const baseReadiness: ReadinessSnapshot = {
    asOfDate: state.todayIso,
    verdict: acwr > 1.3 ? 'AMBER' : 'GREEN',
    reasons: [
      `7-day ln(rMSSD) (${lnMean7.toFixed(2)}) is well inside your smallest worthwhile change band.`,
      `EWMA ACWR is ${acwr} (sweet spot 0.85–1.25) with CTL ${ctl.toFixed(1)} and TSB ${tsb >= 0 ? '+' : ''}${tsb}.`,
      `3-night sleep balance is ${last3Sleep >= 0 ? '+' : ''}${last3Sleep.toFixed(1)}h vs ${median60H.toFixed(1)}h baseline.`,
    ],
    recommendation:
      'Autonomic recovery and chronic load support normal training progression; keep easy volume capped at ≤151 bpm.',
    hrv: {
      todayMs: todayHrv,
      mean60Ms: Number(hrvMean.toFixed(1)),
      sd60Ms: Number(hrvSd.toFixed(1)),
      lowBoundMs: Number((hrvMean - 0.5 * hrvSd).toFixed(1)),
      highBoundMs: Number((hrvMean + 0.5 * hrvSd).toFixed(1)),
      n60: hrvVals.length,
      legacyLowDaysInLast3: 0,
      legacyRuleTriggered: false,
      todayZ: Number(((todayHrv - hrvMean) / Math.max(1, hrvSd)).toFixed(2)),
      lnMean60: Number(lnMean60.toFixed(3)),
      lnSd60: Number(lnSd60.toFixed(3)),
      swcLowLn: Number((lnMean60 - 0.5 * lnSd60).toFixed(3)),
      swcHighLn: Number((lnMean60 + 0.5 * lnSd60).toFixed(3)),
      lnMean7: Number(lnMean7.toFixed(3)),
      lnCv7Pct: Number(((lnSd7 / Math.max(0.1, lnMean7)) * 100).toFixed(1)),
      rawCv7Pct: Number(((sd7 / Math.max(1, mean7)) * 100).toFixed(1)),
      lnStatus: 'normal',
      recent7Days: last7.map((w) => ({
        date: w.id,
        hrv: w.hrv ?? null,
        rhr: w.restingHR ?? null,
        sleepH: w.sleepSecs ? Number((w.sleepSecs / 3600).toFixed(1)) : null,
      })),
    },
    rhr: {
      todayBpm: todayRhr,
      mean60Bpm: Number(rhrMean.toFixed(1)),
      sd60Bpm: Number(rhrSd.toFixed(1)),
      todayZ: Number(((todayRhr - rhrMean) / Math.max(0.5, rhrSd)).toFixed(2)),
    },
    sleep: {
      lastNightH,
      median60H: Number(median60H.toFixed(1)),
      balance3dH: Number(last3Sleep.toFixed(1)),
    },
    load: {
      ctl: Number(ctl.toFixed(1)),
      atl: Number(atl.toFixed(1)),
      tsb,
      ewmaAcuteRun: Number((atl * 0.92).toFixed(1)),
      ewmaChronicRun: Number((ctl * 0.94).toFixed(1)),
      ewmaAcwrRun: acwr,
      ewmaAcwrStatus: acwr > 1.3 ? 'caution' : acwr < 0.8 ? 'underloaded' : 'sweet_spot',
      ewmaAcuteAll: Number(atl.toFixed(1)),
      ewmaChronicAll: Number(ctl.toFixed(1)),
      ewmaAcwrAll: acwr,
      monotony7dRun: 1.42,
      strain7dRun: Math.round(runLoad7d * 1.42),
      monotony7dAll: 1.54,
      strain7dAll: Math.round(allLoad7d * 1.54),
      runLoad7d,
      allLoad7d,
    },
    recentCrossTraining48h: recent48hCross,
  };
  return applyCrossAppToReadiness(baseReadiness, getCachedCrossAppContext());
}

function computeEfficiency(profile: CoachProfile): EfficiencyAndVdotReport {
  const state = getSnapshotState();
  const patterns = buildSnapshotPatternAnalysis({
    cohort: 'all',
    target: 'flow',
    adjusted: true,
    includeCrossTraining: true,
  });

  const runs = state.activities.filter((a) => a.type === 'Run' || a.type === 'TrailRun');
  const recent28Runs = runs.slice(0, 12);
  let easySecs = 0;
  let greySecs = 0;
  let hardSecs = 0;
  for (const r of recent28Runs) {
    const z = r.icu_hr_zone_times || [];
    easySecs += (z[0] || 0) + (z[1] || 0);
    greySecs += z[2] || 0;
    hardSecs += (z[3] || 0) + (z[4] || 0) + (z[5] || 0) + (z[6] || 0);
  }
  const tot = Math.max(1, easySecs + greySecs + hardSecs);
  const easyPct = Math.round((easySecs / tot) * 100);
  const greyPct = Math.round((greySecs / tot) * 100);
  const hardPct = Math.max(0, 100 - easyPct - greyPct);

  const easySamples = runs
    .filter((r) => (r.average_heartrate ?? 999) <= 152 && r.average_speed && r.average_speed > 1.5)
    .slice(0, 6)
    .map((r) => ({
      activityId: r.id,
      date: r.start_date_local.slice(0, 10),
      name: r.name,
      secsInBand: Math.round((r.moving_time ?? 2400) * 0.72),
      rawPaceSecKm: Math.round(1000 / r.average_speed!),
      gapPaceSecKm: r.gap ? Math.round(1000 / r.gap) : null,
    }));

  const recentMeanSecKm =
    easySamples.length > 0
      ? Math.round(easySamples.slice(0, 3).reduce((s, x) => s + x.rawPaceSecKm, 0) / Math.min(3, easySamples.length))
      : 288;

  return {
    vdot: {
      current: profile.physiology.vdotEstimate,
      source: 'Annecy 10K Tune-Up & Cruise Threshold Calibration',
      thresholdPaceSecKm: Math.round(1000 / profile.physiology.thresholdPaceMps),
      predictions: [
        { distance: '5 km', distanceKm: 5, timeSec: 1172, paceSecKm: 234 },
        { distance: '10 km', distanceKm: 10, timeSec: 2432, paceSecKm: 243 },
        { distance: 'Half Marathon', distanceKm: 21.0975, timeSec: 5390, paceSecKm: 255 },
      ],
      goalGaps: [
        {
          distance: '10 km',
          targetLabel: '39:50',
          targetTimeSec: 2390,
          predictedTimeSec: 2432,
          deltaSec: 42,
          targetVdot: 55.6,
          vdotGap: 1.0,
        },
        {
          distance: 'Half Marathon',
          targetLabel: '1:28:00',
          targetTimeSec: 5280,
          predictedTimeSec: 5390,
          deltaSec: 110,
          targetVdot: 55.9,
          vdotGap: 1.3,
        },
      ],
    },
    paceAt145: {
      samples: easySamples,
      recentMeanSecKm,
      priorMeanSecKm: recentMeanSecKm + 5,
      deltaSecKm: -5,
    },
    zoneDistribution28d: {
      totalMinutes: Math.round(tot / 60),
      easyPct,
      greyPct,
      hardPct,
      polarizedCompliant: easyPct >= 72,
    },
    patternLab: {
      filteredRunCount: patterns.meta.filteredRunCount,
      recent30dCerZ: 0.24,
      prior30dCerZ: 0.08,
      recent30dHrResidualBpm: -1.6,
      phenotypeCounts: patterns.meta.phenotypeCounts,
      topDrivers: patterns.impacts.slice(0, 5).map((imp) => ({
        key: imp.key,
        label: imp.label,
        partialRho: imp.partialRho,
        qValue: imp.qValue,
        significance: imp.significance,
        sweetSpotText: imp.sweetSpotText ?? null,
      })),
      topFlowRecipe: patterns.rules.find((r) => r.kind === 'flow_recipe')?.conditions.join(' & ') ?? null,
      topForcedTrap: patterns.rules.find((r) => r.kind === 'forced_trap')?.conditions.join(' & ') ?? null,
      strengthLagHighlight: 'Heavy lower-body strength shows a measurable -0.3σ stride/flow dip at 24h lag before rebounding by 48–72h.',
    },
  };
}

export function getSnapshotCoachDashboard(): CoachDashboardResponse {
  const state = getSnapshotState();
  const store = loadStore();
  const cfg = loadRuntimeConfig();
  const readiness = computeReadiness();
  const efficiency = computeEfficiency(store.profile);
  const patterns = buildSnapshotPatternAnalysis({
    cohort: 'all',
    target: 'flow',
    adjusted: true,
    includeCrossTraining: true,
  });

  const activeProvider: CoachProvider =
    cfg.coachProvider === 'deepseek' ? 'deepseek' : 'aistudio';
  const activeModel =
    activeProvider === 'deepseek' ? cfg.deepseekModel : cfg.geminiModel;
  const hasGeminiKey = Boolean(cfg.geminiApiKey);
  const hasDeepseekKey = Boolean(cfg.deepseekApiKey);
  const configured =
    activeProvider === 'deepseek' ? hasDeepseekKey : hasGeminiKey;

  const upcomingEvents = state.events
    .filter((ev) => ev.start_date_local.slice(0, 10) >= state.todayIso)
    .map((ev) => ({
      id: ev.id,
      startDateLocal: ev.start_date_local,
      category: ev.category,
      type: ev.type ?? null,
      name: ev.name ?? null,
      description: ev.description ?? '',
      pairedActivityId: ev.paired_activity_id ?? null,
    }));

  const runs = state.activities.filter((a) => a.type === 'Run' || a.type === 'TrailRun');
  const latestRunAct = runs[0] || null;
  const pendingActions = Object.values(store.actionsById).filter((a) => a.status === 'pending');

  const shoesMerged: ShoeLedgerReport = {
    ...state.shoes,
    activityOverrides: {
      ...state.shoes.activityOverrides,
      ...(store.shoeOverrides?.activityOverrides || {}),
    },
    dateOverrides: {
      ...state.shoes.dateOverrides,
      ...(store.shoeOverrides?.dateOverrides || {}),
    },
  };
  const crossApp = getCachedCrossAppContext();

  return {
    configured,
    activeProvider,
    activeModel,
    agyInstalled: false,
    hasGeminiKey,
    hasDeepseekKey,
    profile: store.profile,
    readiness,
    efficiency,
    shoes: shoesMerged,
    upcomingEvents,
    weather: state.weather,
    memories: store.memories,
    pendingActions,
    todayForecast: patterns.todayForecast,
    crossApp,
    orchestratedPlan: store.orchestratedPlan ?? null,
    pendingSztabPlan: store.pendingSztabPlan ?? null,
    latestRun: latestRunAct
      ? {
          id: latestRunAct.id,
          date: latestRunAct.start_date_local.slice(0, 10),
          name: latestRunAct.name,
          distanceKm: Number(((latestRunAct.distance ?? 0) / 1000).toFixed(2)),
          movingMin: Math.round((latestRunAct.moving_time ?? 0) / 60),
          avgPaceSecKm: latestRunAct.average_speed ? Math.round(1000 / latestRunAct.average_speed) : null,
          avgHr: latestRunAct.average_heartrate ?? null,
        }
      : null,
  };
}

export function getSnapshotOrchestratedPlan(): OrchestratedPlan | null {
  return loadStore().orchestratedPlan ?? null;
}

export function setSnapshotOrchestratedPlan(plan: OrchestratedPlan | null): OrchestratedPlan | null {
  const store = loadStore();
  store.orchestratedPlan = plan;
  saveStore(store);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('biegatak:coach-store-updated'));
  }
  return store.orchestratedPlan ?? null;
}

export function getSnapshotPendingSztabPlan(): PendingSztabPlan | null {
  return loadStore().pendingSztabPlan ?? null;
}

export function setSnapshotPendingSztabPlan(plan: PendingSztabPlan | null): PendingSztabPlan | null {
  const store = loadStore();
  if (plan) {
    const decisions: Record<string, SztabSessionDecision> = { ...(plan.decisions || {}) };
    for (const s of plan.sessions) {
      if (!decisions[s.id]) decisions[s.id] = 'pending';
    }
    store.pendingSztabPlan = { ...plan, decisions };
  } else {
    store.pendingSztabPlan = null;
  }
  setLocalConfigUpdatedAt(Date.now());
  saveStore(store, false);
  cloudSync.scheduleSync();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('biegatak:coach-store-updated'));
  }
  return store.pendingSztabPlan ?? null;
}

const SZTAB_LEDGER_KEY = 'sztab_acceptance_ledger_v1';
const SHARED_CALENDAR_KEY = 'paweldos.sharedCalendar.v1';

export function decideSnapshotPendingSztabPlan(options: {
  mode: 'accept_all' | 'accept_selected' | 'reject_all';
  selectedIds?: string[];
}): {
  orchestratedPlan: OrchestratedPlan | null;
  acceptedSessions: OrchestratedPlan['sessions'];
  decisions: Record<string, SztabSessionDecision>;
  proposalId: string | null;
} {
  const store = loadStore();
  const pending = store.pendingSztabPlan;
  if (!pending) {
    return {
      orchestratedPlan: store.orchestratedPlan ?? null,
      acceptedSessions: [],
      decisions: {},
      proposalId: null,
    };
  }

  const nowIso = new Date().toISOString();
  const selectedSet = new Set(options.selectedIds || []);
  const decisions: Record<string, SztabSessionDecision> = {};
  const acceptedSessions: OrchestratedPlan['sessions'] = [];

  for (const s of pending.sessions) {
    const isAccepted =
      options.mode === 'accept_all' ||
      (options.mode === 'accept_selected' && selectedSet.has(s.id));
    decisions[s.id] = isAccepted ? 'accepted' : 'rejected';
    if (isAccepted) acceptedSessions.push(s);
  }

  // Merge accepted sessions by date into active orchestratedPlan (leaving unselected dates untouched)
  let nextActive: OrchestratedPlan | null = store.orchestratedPlan ?? null;
  if (acceptedSessions.length > 0) {
    const acceptedDates = new Set(acceptedSessions.map((s) => s.date));
    const preserved = (nextActive?.sessions || []).filter((s) => !acceptedDates.has(s.date));
    const mergedSessions = [...preserved, ...acceptedSessions].sort((a, b) => a.date.localeCompare(b.date));
    nextActive = {
      ...(nextActive || {
        id: pending.id,
        orchestratedBy: 'sztab' as const,
        directiveId: pending.directiveId,
        priorityTier: pending.priorityTier,
        weekStart: pending.weekStart,
        weekEnd: pending.weekEnd,
        syncedAt: pending.syncedAt,
        updatedAt: nowIso,
        rationale: pending.rationale,
        mode: pending.mode,
        sessions: [],
      }),
      directiveId: pending.directiveId ?? nextActive?.directiveId,
      priorityTier: pending.priorityTier,
      weekStart: pending.weekStart,
      weekEnd: pending.weekEnd,
      updatedAt: nowIso,
      rationale: pending.rationale,
      sessions: mergedSessions,
    };
    store.orchestratedPlan = nextActive;
  }

  // Clear pending inbox after decision
  store.pendingSztabPlan = null;
  setLocalConfigUpdatedAt(Date.now());
  saveStore(store, false);

  // Persist to sztab_acceptance_ledger_v1 and paweldos.sharedCalendar.v1
  if (typeof window !== 'undefined') {
    try {
      const rawLedger = window.localStorage.getItem(SZTAB_LEDGER_KEY);
      const ledger: Record<string, SztabAcceptanceLedgerEntry> = rawLedger ? JSON.parse(rawLedger) : {};
      for (const s of pending.sessions) {
        ledger[s.id] = {
          sessionId: s.id,
          proposalId: pending.proposalId,
          sport: 'biegatak',
          date: s.date,
          status: decisions[s.id],
          decidedAt: nowIso,
        };
      }
      window.localStorage.setItem(SZTAB_LEDGER_KEY, JSON.stringify(ledger));
    } catch {
      // ignore storage errors
    }

    try {
      const rawCal = window.localStorage.getItem(SHARED_CALENDAR_KEY);
      const existingCal: SharedCalendarPayload = rawCal
        ? JSON.parse(rawCal)
        : { updatedAt: nowIso, weekStartIso: pending.weekStart, sessions: [] };
      const byId = new Map<string, SharedCalendarSession>();
      for (const item of existingCal.sessions || []) {
        if (item && item.id) byId.set(item.id, item);
      }
      for (const s of pending.sessions) {
        byId.set(s.id, {
          id: s.id,
          proposalId: pending.proposalId,
          sport: 'biegatak',
          date: s.date,
          slot: s.slot,
          durationMin: s.durationMin,
          title: s.name,
          focusLabel: s.modality,
          intensity: s.intensity,
          specSummary: `${s.distanceKm} km · ${s.durationMin}m`,
          orchestratedBy: 'sztab',
          acceptanceStatus: decisions[s.id],
          status: decisions[s.id],
          deepLink: `/biegatak/dist/index.html#/coach?plan=${encodeURIComponent(s.date)}`,
        });
      }
      const nextCal: SharedCalendarPayload = {
        updatedAt: nowIso,
        weekStartIso: existingCal.weekStartIso || pending.weekStart,
        proposalId: pending.proposalId,
        sessions: Array.from(byId.values()).sort((a, b) => a.date.localeCompare(b.date)),
      };
      window.localStorage.setItem(SHARED_CALENDAR_KEY, JSON.stringify(nextCal));
    } catch {
      // ignore storage errors
    }

    window.dispatchEvent(new Event('biegatak:coach-store-updated'));
  }

  cloudSync.scheduleSync();
  void cloudSync.createPeerNote({
    fromApp: 'biegatak',
    toApp: 'sztab',
    category: 'goal_alignment',
    priority: 'medium',
    message: `BiegaTak ${options.mode === 'reject_all' ? 'rejected' : `accepted ${acceptedSessions.length}/${pending.sessions.length}`} running sessions for ${pending.weekStart}.`,
    context: {
      kind: 'plan_acceptance',
      proposalId: pending.proposalId,
      decisions,
    },
  });

  return {
    orchestratedPlan: nextActive,
    acceptedSessions,
    decisions,
    proposalId: pending.proposalId,
  };
}

export function updateSnapshotCoachProfile(
  patch: Partial<CoachProfile> | ((prev: CoachProfile) => CoachProfile),
): { ok: boolean; profile: CoachProfile } {
  const store = loadStore();
  const nextProfile: CoachProfile =
    typeof patch === 'function'
      ? patch(store.profile)
      : {
          ...store.profile,
          ...patch,
          physiology: {
            ...store.profile.physiology,
            ...(patch.physiology || {}),
          },
          schedule: {
            ...store.profile.schedule,
            ...(patch.schedule || {}),
          },
          abilities: patch.abilities
            ? { ...(store.profile.abilities || {}), ...patch.abilities }
            : store.profile.abilities,
          goals: patch.goals ?? store.profile.goals,
        };

  store.profile = nextProfile;
  setLocalConfigUpdatedAt(Date.now());
  saveStore(store, false);
  cloudSync.scheduleSync();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('biegatak:coach-store-updated'));
  }
  return { ok: true, profile: store.profile };
}

function estimateVdotFromEffort(distanceM: number, movingTimeSec: number): number {
  const tMin = Math.max(1, movingTimeSec / 60);
  const v = distanceM / tMin;
  const pctMax =
    0.8 +
    0.1894393 * Math.exp(-0.012778 * tMin) +
    0.2989558 * Math.exp(-0.1932605 * tMin);
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const raw = vo2 / Math.max(0.5, pctMax);
  return Math.max(28, Math.min(75, Number(raw.toFixed(1))));
}

function thresholdMpsFromVdot(vdot: number): number {
  const vo2T = vdot * 0.88;
  const vMMin = (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (4.6 + vo2T))) / (2 * 0.000104);
  return Number(Math.max(2.0, vMMin / 60).toFixed(3));
}

export function autoEstimateAbilitiesFromRuns(options?: {
  persist?: boolean;
}): {
  profile: CoachProfile;
  estimated: {
    vdotEstimate: number;
    thresholdPaceMps: number;
    thresholdPaceSecKm: number;
    lthr: number;
    easyHrCapBpm: number;
    weeklyKmCap: number;
    maxLongRunKm: number;
    maxLongRunMin: number;
    benchmarkRunName: string;
    benchmarkDate: string;
  };
} {
  const state = getSnapshotState();
  const runs = state.activities
    .filter((a) => (a.type === 'Run' || a.type === 'TrailRun') && (a.distance ?? 0) >= 3000 && (a.moving_time ?? 0) >= 600)
    .toSorted((a, b) => b.start_date_local.localeCompare(a.start_date_local));

  const store = loadStore();
  const baseProfile = store.profile;

  let bestRun = runs[0] || null;
  let bestVdot = baseProfile.physiology.vdotEstimate;
  for (const r of runs.slice(0, 30)) {
    const v = estimateVdotFromEffort(r.distance || 0, r.moving_time || 1);
    if (!bestRun || v > bestVdot) {
      bestVdot = v;
      bestRun = r;
    }
  }

  const vdotEstimate = Number(Math.max(30, Math.min(72, bestVdot)).toFixed(1));
  const thresholdPaceMps = thresholdMpsFromVdot(vdotEstimate);
  const thresholdPaceSecKm = Math.round(1000 / thresholdPaceMps);

  const hrSamples = runs
    .slice(0, 20)
    .map((r) => r.average_heartrate)
    .filter((h): h is number => typeof h === 'number' && h > 120)
    .toSorted((a, b) => a - b);
  const peakHr = hrSamples.length > 0 ? hrSamples[Math.floor(hrSamples.length * 0.9)] : baseProfile.physiology.lthr;
  const lthr = Math.max(150, Math.min(198, Math.round(peakHr)));
  const easyCapPct = baseProfile.physiology.easyHrCapPctLthr || 84;
  const easyHrCapBpm = Math.round((lthr * easyCapPct) / 100);

  // Recent 28-day weekly volume & longest run
  const latestMs = runs[0] ? new Date(runs[0].start_date_local).getTime() : Date.now();
  const recent28 = runs.filter((r) => latestMs - new Date(r.start_date_local).getTime() <= 28 * 86400_000);
  const totalKm28 = recent28.reduce((s, r) => s + (r.distance || 0) / 1000, 0);
  const avgWeeklyKm = totalKm28 / 4;
  const weeklyKmCap = Math.max(20, Math.round(Math.max(avgWeeklyKm * 1.12, 35)));

  const longestRun = runs.slice(0, 20).reduce(
    (best, r) => ((r.distance || 0) > (best?.distance || 0) ? r : best),
    runs[0] || null,
  );
  const maxLongRunKm = longestRun ? Math.max(10, Math.round((longestRun.distance || 0) / 1000)) : 20;
  const maxLongRunMin = longestRun ? Math.max(50, Math.round((longestRun.moving_time || 0) / 60)) : 110;

  const updatedAbilities = {
    ...(baseProfile.abilities || {}),
    recentRaceDistanceKm: bestRun ? Number(((bestRun.distance || 0) / 1000).toFixed(2)) : undefined,
    recentRaceTimeSec: bestRun ? Math.round(bestRun.moving_time || 0) : undefined,
    recentRaceDate: bestRun ? bestRun.start_date_local.slice(0, 10) : undefined,
    weeklyKmCap,
    maxLongRunKm,
    maxLongRunMin,
    updatedAt: new Date().toISOString(),
  };

  const patch: Partial<CoachProfile> = {
    physiology: {
      ...baseProfile.physiology,
      vdotEstimate,
      thresholdPaceMps,
      lthr,
      easyHrCapBpm,
    },
    abilities: updatedAbilities,
  };

  const profile = options?.persist === false
    ? { ...baseProfile, ...patch, physiology: { ...baseProfile.physiology, ...patch.physiology }, abilities: updatedAbilities }
    : updateSnapshotCoachProfile(patch).profile;

  return {
    profile,
    estimated: {
      vdotEstimate,
      thresholdPaceMps,
      thresholdPaceSecKm,
      lthr,
      easyHrCapBpm,
      weeklyKmCap,
      maxLongRunKm,
      maxLongRunMin,
      benchmarkRunName: bestRun?.name || 'Recent runs',
      benchmarkDate: bestRun?.start_date_local.slice(0, 10) || state.todayIso,
    },
  };
}

export function getSnapshotCoachThreads(): { threads: CoachThread[] } {
  const store = loadStore();
  return {
    threads: store.threads.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

export function createSnapshotCoachThread(title?: string, kind = 'chat'): CoachThread {
  const store = loadStore();
  const now = new Date().toISOString();
  const id = `thread-local-${Date.now()}`;
  const thread: CoachThread = {
    id,
    title: title?.trim() || 'Snapshot Coaching Session',
    kind,
    createdAt: now,
    updatedAt: now,
  };
  store.threads.unshift(thread);
  store.messagesByThread[id] = [];
  saveStore(store);
  return thread;
}

export function deleteSnapshotCoachThread(id: string): { ok: boolean } {
  const store = loadStore();
  store.threads = store.threads.filter((t) => t.id !== id);
  delete store.messagesByThread[id];
  store.deletedThreadIds = { ...(store.deletedThreadIds || {}), [id]: Date.now() };
  saveStore(store);
  return { ok: true };
}

export function getSnapshotCoachMessages(threadId: string): {
  messages: CoachMessage[];
  actions: CoachActionRecord[];
} {
  const store = loadStore();
  const messages = store.messagesByThread[threadId] || [];
  const actionIds = new Set<string>();
  for (const m of messages) {
    for (const aid of m.actionIds || []) actionIds.add(aid);
  }
  const actions = Array.from(actionIds)
    .map((id) => store.actionsById[id])
    .filter((a): a is CoachActionRecord => Boolean(a));
  return { messages, actions };
}

const SHARED_MEMORIES_KEY = 'paweldos.sharedMemories.v1';

export function detectDurableMemoryCandidate(
  message: string,
): { category: string; fact: string } | null {
  const trimmed = message.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 12) return null;
  // Skip pure questions that don't state a durable personal fact
  if (trimmed.endsWith('?') && !/\b(i have|i am|i'm|my |i can't|i cannot|i prefer|i only)\b/i.test(trimmed)) {
    return null;
  }

  let category: string | null = null;
  if (/\b(knee|achilles|hamstring|calf|shin|ankle|hip|it band|plantar|pain|sore|injur|niggle|tweaked|strain)\b/i.test(trimmed)) {
    category = 'injury';
  } else if (/\b(goal|target|race|marathon|half marathon|10k|5k|sub-\d+|pr|pb)\b/i.test(trimmed)) {
    category = 'goal';
  } else if (/\b(only run|can't run|cannot run|available|travel|vacation|work trip|treadmill|schedule|days a week)\b/i.test(trimmed)) {
    category = 'constraint';
  } else if (/\b(prefer|favorite|hate|love|vaporfly|pegasus|shoe|shoes|gel|gels|caffeine|morning|evening)\b/i.test(trimmed)) {
    category = 'preference';
  }
  if (!category) return null;

  const fact = trimmed.length > 180 ? `${trimmed.slice(0, 177)}…` : trimmed;
  return { category, fact };
}

export function mirrorMemoryToSharedMemories(memory: {
  id: number | string;
  category: string;
  fact: string;
  createdAt?: string;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(SHARED_MEMORIES_KEY);
    const list: SharedMemoryItem[] = raw ? JSON.parse(raw) : [];
    const arr = Array.isArray(list) ? list : [];
    const nowIso = new Date().toISOString();
    const idStr = `biegatak-${memory.id}`;
    const entry: SharedMemoryItem = {
      id: idStr,
      source: 'biegatak',
      category: memory.category,
      fact: memory.fact,
      createdAt: memory.createdAt || nowIso,
      updatedAt: nowIso,
    };
    const filtered = arr.filter(
      (item) =>
        item &&
        item.id !== idStr &&
        !(item.source === 'biegatak' && item.fact.trim().toLowerCase() === memory.fact.trim().toLowerCase()),
    );
    window.localStorage.setItem(SHARED_MEMORIES_KEY, JSON.stringify([entry, ...filtered].slice(0, 200)));
  } catch {
    // ignore storage errors
  }
}

export function addSnapshotCoachMemory(category: string, fact: string): {
  ok: boolean;
  memory: CoachMemoryItem;
} {
  const store = loadStore();
  const memory: CoachMemoryItem = {
    id: store.nextMemoryId++,
    category: category.trim() || 'finding',
    fact: fact.trim(),
    source: 'user',
    createdAt: new Date().toISOString(),
  };
  store.memories.unshift(memory);
  setLocalConfigUpdatedAt(Date.now());
  saveStore(store, false);
  mirrorMemoryToSharedMemories(memory);
  cloudSync.scheduleSync();
  return { ok: true, memory };
}

export function deleteSnapshotCoachMemory(id: number): { ok: boolean } {
  const store = loadStore();
  store.memories = store.memories.filter((m) => m.id !== id);
  store.deletedMemoryIds = { ...(store.deletedMemoryIds || {}), [String(id)]: Date.now() };
  saveStore(store);
  return { ok: true };
}

export function approveSnapshotCoachAction(id: string): {
  ok: boolean;
  action: CoachActionRecord;
} {
  const store = loadStore();
  const existing = store.actionsById[id];
  if (!existing) throw new Error('Coach action not found in snapshot store.');
  const updated: CoachActionRecord = {
    ...existing,
    status: 'approved',
    resolvedAt: new Date().toISOString(),
    result: {
      mode: 'snapshot',
      note: 'Simulated in Public Snapshot — connect a live backend to push to Intervals.icu.',
    },
  };
  store.actionsById[id] = updated;
  saveStore(store);
  return { ok: true, action: updated };
}

export function rejectSnapshotCoachAction(id: string): {
  ok: boolean;
  action: CoachActionRecord;
} {
  const store = loadStore();
  const existing = store.actionsById[id];
  if (!existing) throw new Error('Coach action not found in snapshot store.');
  const updated: CoachActionRecord = {
    ...existing,
    status: 'rejected',
    resolvedAt: new Date().toISOString(),
  };
  store.actionsById[id] = updated;
  saveStore(store);
  return { ok: true, action: updated };
}

export function setSnapshotShoeOverride(payload: {
  activityId?: string;
  date?: string;
  shoeKey: string;
  reason?: string;
}): { ok: boolean; shoes: ShoeLedgerReport } {
  const state = getSnapshotState();
  const store = loadStore();
  store.shoeOverrides = store.shoeOverrides || { activityOverrides: {}, dateOverrides: {} };
  if (payload.activityId) {
    const ov = { shoeKey: payload.shoeKey, reason: payload.reason || 'Manual override' };
    state.shoes.activityOverrides[payload.activityId] = ov;
    store.shoeOverrides.activityOverrides[payload.activityId] = ov;
  }
  if (payload.date) {
    const ov = { shoeKey: payload.shoeKey, reason: payload.reason || 'Manual override' };
    state.shoes.dateOverrides[payload.date] = ov;
    store.shoeOverrides.dateOverrides[payload.date] = ov;
  }
  saveStore(store);
  return { ok: true, shoes: state.shoes };
}

export async function getSnapshotCoachModels(provider?: CoachProvider): Promise<{
  provider: CoachProvider;
  configured: boolean;
  activeModel: string;
  models: GeminiModelInfo[];
}> {
  const cfg = loadRuntimeConfig();
  const effective: CoachProvider =
    provider === 'deepseek' ? 'deepseek' : provider === 'aistudio' ? 'aistudio' : cfg.coachProvider === 'deepseek' ? 'deepseek' : 'aistudio';

  if (effective === 'deepseek') {
    if (cfg.deepseekApiKey) {
      try {
        const res = await fetch('https://api.deepseek.com/v1/models', {
          headers: { Authorization: `Bearer ${cfg.deepseekApiKey}` },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id: string }> };
          const ids = (json.data || []).map((m) => m.id).filter(Boolean);
          if (ids.length > 0) {
            return {
              provider: 'deepseek',
              configured: true,
              activeModel: cfg.deepseekModel,
              models: ids.map((id) => ({
                id,
                displayName: id,
                description: 'Verified DeepSeek API model',
              })),
            };
          }
        }
      } catch {
        // Fall back to curated catalog cleanly
      }
    }
    return {
      provider: 'deepseek',
      configured: Boolean(cfg.deepseekApiKey),
      activeModel: cfg.deepseekModel,
      models: DEEPSEEK_CATALOG,
    };
  }

  if (cfg.geminiApiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          models?: Array<{ name: string; displayName?: string; description?: string; supportedGenerationMethods?: string[] }>;
        };
        const liveModels = (json.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
          .map((m) => ({
            id: m.name.replace(/^models\//, ''),
            displayName: m.displayName || m.name.replace(/^models\//, ''),
            description: m.description || 'Verified Google AI Studio model',
          }))
          .slice(0, 12);
        if (liveModels.length > 0) {
          return {
            provider: 'aistudio',
            configured: true,
            activeModel: cfg.geminiModel,
            models: liveModels,
          };
        }
      }
    } catch {
      // Fall back to curated catalog
    }
  }

  return {
    provider: 'aistudio',
    configured: Boolean(cfg.geminiApiKey),
    activeModel: cfg.geminiModel,
    models: GEMINI_CATALOG,
  };
}

function buildRoutinePrompt(routine?: CoachRoutineKey, runId?: string): string {
  switch (routine) {
    case 'briefing':
      return 'Give me a concise day-before scientific briefing using readiness, Pattern Lab run forecast, upcoming workouts, weather, and shoe rotation.';
    case 'debrief':
      return runId
        ? `Provide a scientific post-run debrief for run ${runId} (reference it as [Run: ${runId}]) covering pacing, cardiac decoupling, climbs/splits, and recovery impact.`
        : 'Provide a scientific post-run debrief for my latest run, referencing its [Run: id] chip.';
    case 'weekly':
      return 'Review my trailing 7–28 day training load, 80/20 polarization, VDOT progress, and upcoming race readiness.';
    case 'interference':
      return 'Audit cross-training and strength/climbing interference based on my Pattern Lab lag drivers and recent 48h sessions.';
    case 'block3':
      return 'Draft a next-block progression toward my 10K goal (39:50 target) respecting my HR caps and shoe rotation.';
    default:
      return 'Analyze my current running readiness and next session.';
  }
}

function buildSnapshotSystemPrompt(dash: CoachDashboardResponse): string {
  const state = getSnapshotState();
  const recentRuns = state.activities
    .filter((a) => a.type === 'Run' || a.type === 'TrailRun')
    .slice(0, 8)
    .map(
      (r) =>
        `- [Run: ${r.id}] ${r.start_date_local.slice(0, 10)} | ${r.name} | ${((r.distance ?? 0) / 1000).toFixed(2)}km | +${r.total_elevation_gain ?? 0}m | avgHR ${r.average_heartrate ?? '—'} bpm | compliance ${r.compliance ?? '—'}%`
    )
    .join('\n');

  const forecastLine = dash.todayForecast
    ? `Today (${dash.todayForecast.date}): Predicted Flow ${dash.todayForecast.predictedFlowIndex}/100 (80% CI ${dash.todayForecast.flowIndexCI80[0]}–${dash.todayForecast.flowIndexCI80[1]}), suitability=${dash.todayForecast.qualitySessionSuitability}, most likely phenotype=${dash.todayForecast.mostLikelyPhenotype}.`
    : 'Forecast unavailable.';

  const memoriesLine = dash.memories.map((m) => `- [${m.category}] ${m.fact}`).join('\n');
  const shoesLine = dash.shoes.shoes
    .map((s) => `- ${s.name}: ${s.totalKm}/${s.limitKm} km (${s.use})`)
    .join('\n');
  const crossNotes = dash.crossApp?.activePeerNotes || [];
  const crossLine = crossNotes.length
    ? crossNotes.map((n) => `- [${n.priority.toUpperCase()} ${n.category}] (${n.id}): ${n.message}`).join('\n')
    : 'No active peer notes from Fieldwork.';

  const restDaysLine = dash.profile.schedule.restDays?.length
    ? dash.profile.schedule.restDays.join(', ')
    : 'none';
  const weeklyKmCapVal = dash.profile.abilities?.weeklyKmCap ?? 'unset';
  const maxLongRunKmVal = dash.profile.abilities?.maxLongRunKm ?? 'unset';

  return [
    'You are Biegatak Scientific Running Coach operating in browser Public Snapshot mode with cross-app Fieldwork coordination.',
    `Athlete: ${dash.profile.athleteName} (${dash.profile.location.name}, VDOT ${dash.efficiency.vdot.current}, LTHR ${dash.profile.physiology.lthr} bpm, Easy HR cap ≤${dash.profile.physiology.easyHrCapBpm} bpm).`,
    `Weekly Schedule & Caps: max ${dash.profile.schedule.runsPerWeek} runs/week (rest days: ${restDaysLine}), Weekly km Cap <= ${weeklyKmCapVal} km, Max Long Run <= ${maxLongRunKmVal} km. NEVER exceed runsPerWeek or weeklyKmCap when proposing or adjusting plans.`,
    `Readiness (${dash.readiness.asOfDate}): ${dash.readiness.verdict} — HRV ${dash.readiness.hrv.todayMs}ms (60d mean ${dash.readiness.hrv.mean60Ms}ms), RHR ${dash.readiness.rhr.todayBpm}bpm, Sleep ${dash.readiness.sleep.lastNightH}h, ACWR ${dash.readiness.load.ewmaAcwrRun}, CTL ${dash.readiness.load.ctl}, ATL ${dash.readiness.load.atl}.`,
    forecastLine,
    `28d Polarization: Easy ${dash.efficiency.zoneDistribution28d.easyPct}% / Grey ${dash.efficiency.zoneDistribution28d.greyPct}% / Hard ${dash.efficiency.zoneDistribution28d.hardPct}%.`,
    'Recent Runs (always cite runs using exact `[Run: id]` markdown syntax so they become clickable 3D links):',
    recentRuns,
    'Active Fieldwork Cross-App Peer Notes:',
    crossLine,
    'Shoes:',
    shoesLine,
    'Coach Memories:',
    memoriesLine,
    'Use your tools when inspecting fresh telemetry or acknowledging/leaving Fieldwork peer notes. Be concise, quantitative, and practical.',
  ].join('\n\n');
}

const SNAPSHOT_TOOL_SCHEMAS = [
  {
    name: 'get_readiness_and_wellness',
    description: 'Compute current readiness verdict, HRV/RHR/sleep status, EWMA ACWR, and 48h cross-training load.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_recent_runs',
    description: 'Fetch recent completed runs with distance, elevation, HR, and compliance.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
  {
    name: 'get_today_run_forecast',
    description: 'Get Pattern Lab predicted Flow Index, 80% CI, and phenotype outlook for today or a date.',
    parameters: {
      type: 'object',
      properties: { date: { type: 'string' } },
    },
  },
  {
    name: 'get_cross_app_context',
    description: 'Inspect recent 7–14 day Fieldwork strength/climbing load and active peer notes left by the Fieldwork coach.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'acknowledge_peer_coach_note',
    description: 'Acknowledge an active peer note from Fieldwork once factored into running guidance.',
    parameters: {
      type: 'object',
      properties: { noteId: { type: 'string' } },
      required: ['noteId'],
    },
  },
  {
    name: 'leave_peer_coach_note',
    description:
      'Leave a prioritized handoff note for the Fieldwork Strength Coach or CruxLab Climbing Coach (e.g. heavy long run or trail climb fatigue warning).',
    parameters: {
      type: 'object',
      properties: {
        toApp: {
          type: 'string',
          enum: ['fieldwork', 'cruxlab'],
          description: 'Target coaching lab (defaults to fieldwork).',
        },
        category: {
          type: 'string',
          enum: ['fatigue_warning', 'volume_adjustment', 'injury_caution', 'schedule_conflict', 'recovery_clear', 'goal_alignment'],
        },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        message: { type: 'string' },
        ttlHours: { type: 'number' },
      },
      required: ['category', 'priority', 'message'],
    },
  },
  {
    name: 'save_coach_memory',
    description: 'Persist a durable coaching fact or constraint.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        fact: { type: 'string' },
      },
      required: ['category', 'fact'],
    },
  },
];

async function executeSnapshotTool(name: string, args: Record<string, any>): Promise<{ output: any; summary: string }> {
  const dash = getSnapshotCoachDashboard();
  const state = getSnapshotState();
  switch (name) {
    case 'get_readiness_and_wellness':
      return {
        output: dash.readiness,
        summary: `${dash.readiness.verdict} readiness (HRV ${dash.readiness.hrv.todayMs}ms, ACWR ${dash.readiness.load.ewmaAcwrRun})`,
      };
    case 'get_recent_runs': {
      const limit = Math.min(12, Math.max(1, Number(args.limit) || 6));
      const runs = state.activities
        .filter((a) => a.type === 'Run' || a.type === 'TrailRun')
        .slice(0, limit)
        .map((r) => ({
          id: r.id,
          date: r.start_date_local.slice(0, 10),
          name: r.name,
          distanceKm: Number(((r.distance ?? 0) / 1000).toFixed(2)),
          elevationGainM: r.total_elevation_gain ?? 0,
          avgHr: r.average_heartrate ?? null,
        }));
      return { output: { runs }, summary: `Loaded ${runs.length} recent runs` };
    }
    case 'get_today_run_forecast': {
      const date = typeof args.date === 'string' && args.date ? args.date : state.todayIso;
      const res = buildSnapshotRunForecastForDate({ date });
      return {
        output: res.forecast,
        summary: res.forecast
          ? `Forecast ${date}: Flow ${res.forecast.predictedFlowIndex}/100 (${res.forecast.mostLikelyPhenotype})`
          : `Forecast for ${date}`,
      };
    }
    case 'get_cross_app_context': {
      const ctx = getCachedCrossAppContext();
      return {
        output: ctx || { available: false, activePeerNotes: [], peerLoad: [] },
        summary: ctx
          ? `Cross-app: ${ctx.activePeerNotes?.length || 0} active Fieldwork notes, ${ctx.peerLoad?.length || 0} peer sessions`
          : 'No synced Fieldwork context cached',
      };
    }
    case 'acknowledge_peer_coach_note': {
      const noteId = String(args.noteId || '').trim();
      if (!noteId) return { output: { ok: false }, summary: 'Missing noteId' };
      await cloudSync.ackPeerNote(noteId);
      return { output: { ok: true, noteId }, summary: `Acknowledged Fieldwork note ${noteId}` };
    }
    case 'leave_peer_coach_note': {
      const message = String(args.message || '').trim();
      if (!message) return { output: { ok: false }, summary: 'Missing message' };
      const toApp = args.toApp === 'cruxlab' ? 'cruxlab' : 'fieldwork';
      await cloudSync.createPeerNote({
        fromApp: 'biegatak',
        toApp,
        category: String(args.category || 'fatigue_warning'),
        priority: String(args.priority || 'medium'),
        message: message.slice(0, 600),
        ttlHours: Number(args.ttlHours) || 48,
      });
      return { output: { ok: true, message }, summary: `Left handoff note for ${toApp === 'cruxlab' ? 'CruxLab' : 'Fieldwork'}` };
    }
    case 'save_coach_memory': {
      const res = addSnapshotCoachMemory(String(args.category || 'finding'), String(args.fact || ''));
      return { output: res, summary: `Saved memory (${res.memory.category})` };
    }
    default:
      return { output: { error: `Unknown tool: ${name}` }, summary: `Unknown tool ${name}` };
  }
}

export function buildLocalSnapshotCoachReply(
  dash: CoachDashboardResponse,
  routine?: CoachRoutineKey,
  userPrompt = '',
): string {
  const { readiness, efficiency, todayForecast, latestRun, crossApp } = dash;
  const crossNotes = crossApp?.activePeerNotes || [];
  const crossLine = crossNotes.length
    ? `\n\n**Fieldwork Cross-App Note (${crossNotes[0].priority.toUpperCase()}):** ${crossNotes[0].message}`
    : readiness.recentCrossTraining48h.length > 0
      ? `\n\n**48h Cross-Training:** ${readiness.recentCrossTraining48h.map((c) => `${c.name} (${c.hoursAgo}h ago)`).join(', ')}.`
      : '';

  if (routine === 'interference' || /strength|climb|fieldwork|interference/i.test(userPrompt)) {
    return [
      `### Cross-Training & Interference Audit (${readiness.asOfDate})`,
      `- **Readiness Verdict:** \`${readiness.verdict}\` · ACWR \`${readiness.load.ewmaAcwrRun}\` · HRV \`${readiness.hrv.todayMs} ms\`.`,
      `- **Pattern Lab Signal:** ${efficiency.patternLab.strengthLagHighlight || 'Heavy lower-body strength shows a measurable ~24h lag before rebounding at 48–72h.'}`,
      `- **Recommendation:** ${readiness.recommendation}${crossLine}`,
    ].join('\n');
  }

  if (routine === 'debrief' && latestRun) {
    return [
      `### Local Post-Run Debrief — [Run: ${latestRun.id}]`,
      `- **Session:** ${latestRun.name} — \`${latestRun.distanceKm} km\` in \`${latestRun.movingMin} min\` (avg HR \`${latestRun.avgHr ?? '—'} bpm\`).`,
      `- **Readiness & Recovery:** \`${readiness.verdict}\` · 28d polarization \`${efficiency.zoneDistribution28d.easyPct}/${efficiency.zoneDistribution28d.greyPct}/${efficiency.zoneDistribution28d.hardPct}\`.`,
      `- **Next Step:** ${readiness.recommendation}${crossLine}`,
    ].join('\n');
  }

  const forecastLine = todayForecast
    ? `Predicted Flow **${todayForecast.predictedFlowIndex}/100** (${todayForecast.mostLikelyPhenotype}, ${todayForecast.qualitySessionSuitability}).`
    : 'Pattern Lab baseline active.';

  return [
    `### Local Coach Briefing (${readiness.asOfDate})`,
    `- **Readiness:** \`${readiness.verdict}\` — HRV \`${readiness.hrv.todayMs} ms\`, RHR \`${readiness.rhr.todayBpm} bpm\`, Sleep \`${readiness.sleep.lastNightH}h\`, ACWR \`${readiness.load.ewmaAcwrRun}\`.`,
    `- **Today's Outlook:** ${forecastLine}`,
    `- **Guidance:** ${readiness.recommendation}${crossLine}`,
  ].join('\n');
}

export async function streamSnapshotCoachChat(
  payload: {
    threadId?: string;
    message?: string;
    routine?: CoachRoutineKey;
    runId?: string;
    model?: string;
    provider?: CoachProvider;
  },
  onEvent: (event: string, data: any) => void,
  signal?: AbortSignal
): Promise<void> {
  const cfg = loadRuntimeConfig();
  const provider: CoachProvider =
    payload.provider === 'deepseek' || (!payload.provider && cfg.coachProvider === 'deepseek')
      ? 'deepseek'
      : 'aistudio';

  const apiKey = provider === 'deepseek' ? cfg.deepseekApiKey : cfg.geminiApiKey;
  const model =
    payload.model || (provider === 'deepseek' ? cfg.deepseekModel : cfg.geminiModel);

  const userPrompt = payload.message?.trim() || buildRoutinePrompt(payload.routine, payload.runId);
  const store = loadStore();
  let threadId = payload.threadId;

  if (!threadId || !store.messagesByThread[threadId]) {
    const newThread = createSnapshotCoachThread(
      userPrompt.slice(0, 56) + (userPrompt.length > 56 ? '…' : ''),
      payload.routine || 'chat'
    );
    threadId = newThread.id;
    onEvent('thread_created', newThread);
  }

  const currentStore = loadStore();
  const history = currentStore.messagesByThread[threadId] || [];
  const nowIso = new Date().toISOString();
  const userMsg: CoachMessage = {
    id: currentStore.nextMessageId++,
    threadId,
    role: 'user',
    content: userPrompt,
    toolTrace: [],
    actionIds: [],
    model: null,
    createdAt: nowIso,
  };
  currentStore.messagesByThread[threadId] = [...history, userMsg];
  const threadMeta = currentStore.threads.find((t) => t.id === threadId);
  if (threadMeta) threadMeta.updatedAt = nowIso;
  saveStore(currentStore);

  const dash = getSnapshotCoachDashboard();
  const toolTraces: CoachToolTraceItem[] = [];
  const snapshotToolTrace: CoachToolTraceItem = {
    name: 'snapshot_telemetry_context',
    args: { asOfDate: dash.readiness.asOfDate },
    summary: `Grounded in readiness (${dash.readiness.verdict}), Pattern Lab & Fieldwork cross-app context`,
  };
  toolTraces.push(snapshotToolTrace);
  onEvent('tool_start', { name: snapshotToolTrace.name });
  onEvent('tool_done', snapshotToolTrace);

  let fullReply = '';
  let usedModel = model;

  if (!apiKey) {
    usedModel = 'local-coach';
    fullReply = buildLocalSnapshotCoachReply(dash, payload.routine, userPrompt);
    onEvent('delta', { text: fullReply });
  } else {
    const systemPrompt = buildSnapshotSystemPrompt(dash);
    const timeoutSig = AbortSignal.timeout(45000);
    const combinedSignal =
      signal && typeof (AbortSignal as any).any === 'function'
        ? (AbortSignal as any).any([signal, timeoutSig])
        : signal || timeoutSig;

    try {
      if (provider === 'deepseek') {
        const apiMessages: any[] = [
          { role: 'system', content: systemPrompt },
          ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: userPrompt },
        ];
        const openAiTools = SNAPSHOT_TOOL_SCHEMAS.map((t) => ({ type: 'function', function: t }));

        for (let round = 0; round < 4; round++) {
          const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: apiMessages,
              tools: openAiTools,
              stream: false,
              temperature: 0.4,
            }),
            signal: combinedSignal,
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => res.statusText);
            throw new Error(`DeepSeek API error (${res.status}): ${errText.slice(0, 200)}`);
          }
          const json = (await res.json()) as any;
          const msg = json?.choices?.[0]?.message || {};
          const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
          if (calls.length === 0) {
            fullReply = String(msg.content || '').trim();
            if (fullReply) onEvent('delta', { text: fullReply });
            break;
          }
          apiMessages.push({
            role: 'assistant',
            content: msg.content || '',
            tool_calls: calls,
          });
          for (const tc of calls) {
            const fnName = tc?.function?.name || '';
            let parsedArgs: Record<string, any> = {};
            try {
              parsedArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
            } catch {
              parsedArgs = {};
            }
            onEvent('tool_start', { name: fnName, args: parsedArgs });
            const tRes = await executeSnapshotTool(fnName, parsedArgs);
            const trace: CoachToolTraceItem = { name: fnName, args: parsedArgs, summary: tRes.summary };
            toolTraces.push(trace);
            onEvent('tool_done', trace);
            apiMessages.push({
              role: 'tool',
              tool_call_id: tc.id || `call_${round}_${fnName}`,
              content: JSON.stringify(tRes.output),
            });
          }
        }
      } else {
        const contents: any[] = [
          ...history.slice(-8).map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
          { role: 'user', parts: [{ text: userPrompt }] },
        ];
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        for (let round = 0; round < 4; round++) {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              tools: [{ functionDeclarations: SNAPSHOT_TOOL_SCHEMAS }],
              generationConfig: { temperature: 0.4 },
            }),
            signal: combinedSignal,
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => res.statusText);
            throw new Error(`Google AI Studio error (${res.status}): ${errText.slice(0, 200)}`);
          }
          const json = (await res.json()) as any;
          const parts = json?.candidates?.[0]?.content?.parts || [];
          const calls = parts.filter((p: any) => p?.functionCall?.name);
          const textPart = parts
            .filter((p: any) => typeof p?.text === 'string')
            .map((p: any) => p.text)
            .join('');

          if (calls.length === 0) {
            fullReply = textPart.trim();
            if (fullReply) onEvent('delta', { text: fullReply });
            break;
          }

          contents.push({ role: 'model', parts });
          const respParts: any[] = [];
          for (const c of calls) {
            const fnName = c.functionCall.name;
            const parsedArgs = c.functionCall.args || {};
            onEvent('tool_start', { name: fnName, args: parsedArgs });
            const tRes = await executeSnapshotTool(fnName, parsedArgs);
            const trace: CoachToolTraceItem = { name: fnName, args: parsedArgs, summary: tRes.summary };
            toolTraces.push(trace);
            onEvent('tool_done', trace);
            respParts.push({
              functionResponse: { name: fnName, response: { result: tRes.output } },
            });
          }
          contents.push({ role: 'user', parts: respParts });
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      usedModel = 'local-coach';
      fullReply = buildLocalSnapshotCoachReply(dash, payload.routine, userPrompt);
      onEvent('delta', { text: fullReply });
    }
  }

  const finalStore = loadStore();
  const assistantMsg: CoachMessage = {
    id: finalStore.nextMessageId++,
    threadId,
    role: 'assistant',
    content: fullReply || '(No text returned by model.)',
    toolTrace: toolTraces,
    actionIds: [],
    model: usedModel,
    createdAt: new Date().toISOString(),
  };
  finalStore.messagesByThread[threadId] = [
    ...(finalStore.messagesByThread[threadId] || []),
    assistantMsg,
  ];
  const tMeta = finalStore.threads.find((t) => t.id === threadId);
  if (tMeta) tMeta.updatedAt = assistantMsg.createdAt;
  saveStore(finalStore);
  onEvent('done', { threadId });
}
