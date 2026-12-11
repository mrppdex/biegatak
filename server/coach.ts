import crypto from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { canUseSharedAiKeys, db, getConfig, isAdminContext } from './db.js';
import { popActiveCoachTurn, pushActiveCoachTurn } from './coachMcp.js';
import {
  deletePlannedEvent,
  updatePlannedEvent,
  upsertPlannedWorkouts,
} from './intervals.js';
import { buildRollups } from './analytics.js';
import {
  buildPatternAnalysis,
  buildRunForecastForDate,
  type ForecastWeatherOverride,
  type PatternTargetKey,
  type RunCohort,
} from './patternEngine.js';
import {
  addCoachMemory,
  analyzeRunForCoach,
  classifyShoeForRun,
  computeAerobicEfficiencyAndVdot,
  computeReadinessSnapshot,
  getCoachMemories,
  getCoachProfile,
  getShoeLedger,
  getWeatherForecast,
  validateProposedWorkout,
} from './coachScience.js';

export type CoachRoutineKey =
  | 'briefing'
  | 'debrief'
  | 'weekly'
  | 'interference'
  | 'block3';

export interface CoachToolTraceItem {
  name: string;
  args: Record<string, any>;
  summary: string;
  actionId?: string;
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

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  description: string;
}

const CURATED_GEMINI_MODELS: GeminiModelInfo[] = [
  {
    id: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    description: 'Fast, balanced reasoning and reliable tool calling (recommended default).',
  },
  {
    id: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    description: 'Deep analytical reasoning for complex training block design and data synthesis.',
  },
  {
    id: 'gemini-3-flash-preview',
    displayName: 'Gemini 3 Flash (Preview)',
    description: 'Next-gen low-latency reasoning and agentic tool use.',
  },
  {
    id: 'gemini-3.1-pro-preview',
    displayName: 'Gemini 3.1 Pro (Preview)',
    description: 'Frontier reasoning for complex scientific and periodization tasks.',
  },
];

export type CoachProvider = 'agy' | 'aistudio' | 'deepseek';

const CURATED_DEEPSEEK_MODELS: GeminiModelInfo[] = [
  {
    id: 'deepseek-chat',
    displayName: 'DeepSeek Chat (V3)',
    description: 'Fast, balanced reasoning and reliable tool calling (recommended default).',
  },
  {
    id: 'deepseek-reasoner',
    displayName: 'DeepSeek Reasoner (Thinking)',
    description: 'Deep step-by-step reasoning with tool calling for complex training analysis.',
  },
];

const execFileAsync = promisify(execFile);

const CURATED_AGY_MODELS: GeminiModelInfo[] = [
  {
    id: 'gemini-3.8-flash-medium',
    displayName: 'Gemini 3.8 Flash (Medium)',
    description: 'Fast, low-latency reasoning on your Google AI Ultra quota (recommended default).',
  },
  {
    id: 'gemini-3.8-flash-high',
    displayName: 'Gemini 3.8 Flash (High)',
    description: 'Higher reasoning depth on Flash using Google AI Ultra quota.',
  },
  {
    id: 'gemini-4-neon-medium',
    displayName: 'Gemini 4 Neon (Medium)',
    description: 'Balanced frontier reasoning on Google AI Ultra quota.',
  },
  {
    id: 'gemini-4-neon-high',
    displayName: 'Gemini 4 Neon (High)',
    description: 'Deep scientific & periodization reasoning on Google AI Ultra quota.',
  },
  {
    id: 'gemini-4-carbon-medium',
    displayName: 'Gemini 4 Carbon (Medium)',
    description: 'Alternative Gemini 4 tier on Google AI Ultra quota.',
  },
  {
    id: 'claude-sonnet-5-5-medium',
    displayName: 'Claude Sonnet 5.5 (Medium)',
    description: 'Available through Antigravity CLI subscription.',
  },
];

let cachedAgyPath: string | null | undefined;
let cachedAgyModels: { fetchedAt: number; models: GeminiModelInfo[] } | null = null;

export function resolveAgyBinary(): string | null {
  if (process.env.NODE_ENV === 'production' || process.env.BIEGATAK_DISABLE_AGY === 'true') {
    cachedAgyPath = null;
    return null;
  }
  if (cachedAgyPath !== undefined) return cachedAgyPath;
  const candidates = [
    process.env.AGY_BIN,
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ].filter((x): x is string => Boolean(x));

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        cachedAgyPath = p;
        return p;
      }
    } catch {
      // ignore
    }
  }

  try {
    const out = execFileSync('which', ['agy'], { encoding: 'utf8', timeout: 2000 }).trim();
    if (out) {
      cachedAgyPath = out.split('\n')[0].trim();
      return cachedAgyPath;
    }
  } catch {
    // not in PATH
  }
  cachedAgyPath = null;
  return null;
}

function cleanAgyEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Never pass depleted AI Studio keys into agy so it strictly uses Google AI Ultra OAuth
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  return env;
}

export function getGeminiConfig(): { apiKey: string; model: string } {
  const shared = canUseSharedAiKeys();
  const apiKey = getConfig('gemini_api_key') || (shared ? process.env.GEMINI_API_KEY || '' : '');
  const model =
    getConfig('gemini_model') || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  return { apiKey, model };
}

export function getDeepseekConfig(): { apiKey: string; model: string; baseUrl: string } {
  const shared = canUseSharedAiKeys();
  const apiKey = getConfig('deepseek_api_key') || (shared ? process.env.DEEPSEEK_API_KEY || '' : '');
  const model =
    getConfig('deepseek_model') || process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const baseUrl = (
    getConfig('deepseek_base_url') ||
    process.env.DEEPSEEK_BASE_URL ||
    'https://api.deepseek.com'
  ).replace(/\/+$/, '');
  return { apiKey, model, baseUrl };
}

export function getPersonalCoachKeysStatus(): {
  hasPersonalGeminiKey: boolean;
  hasPersonalDeepseekKey: boolean;
  canUseSharedAiKeys: boolean;
} {
  return {
    hasPersonalGeminiKey: Boolean(getConfig('gemini_api_key')),
    hasPersonalDeepseekKey: Boolean(getConfig('deepseek_api_key')),
    canUseSharedAiKeys: canUseSharedAiKeys(),
  };
}

export function getCoachRuntimeConfig(): {
  provider: CoachProvider;
  agyPath: string | null;
  agyInstalled: boolean;
  agyModel: string;
  geminiApiKey: string;
  geminiModel: string;
  deepseekApiKey: string;
  deepseekModel: string;
  activeModel: string;
  configured: boolean;
} {
  const agyPath = isAdminContext() ? resolveAgyBinary() : null;
  const agyInstalled = Boolean(agyPath);
  const { apiKey: geminiApiKey, model: geminiModel } = getGeminiConfig();
  const { apiKey: deepseekApiKey, model: deepseekModel } = getDeepseekConfig();
  const agyModel =
    getConfig('agy_model') || process.env.AGY_MODEL || 'gemini-3.8-flash-medium';

  const savedProvider = getConfig('coach_provider') || process.env.COACH_PROVIDER;
  const provider: CoachProvider =
    savedProvider === 'deepseek'
      ? 'deepseek'
      : savedProvider === 'aistudio'
      ? 'aistudio'
      : savedProvider === 'agy'
      ? 'agy'
      : agyInstalled
      ? 'agy'
      : geminiApiKey
      ? 'aistudio'
      : deepseekApiKey
      ? 'deepseek'
      : 'aistudio';

  const activeModel =
    provider === 'agy'
      ? agyModel
      : provider === 'deepseek'
      ? deepseekModel
      : geminiModel;
  const configured =
    (provider === 'agy' && agyInstalled) ||
    (provider === 'aistudio' && Boolean(geminiApiKey)) ||
    (provider === 'deepseek' && Boolean(deepseekApiKey));

  return {
    provider,
    agyPath,
    agyInstalled,
    agyModel,
    geminiApiKey,
    geminiModel,
    deepseekApiKey,
    deepseekModel,
    activeModel,
    configured,
  };
}

export async function listAvailableGeminiModels(requestedProvider?: CoachProvider): Promise<{
  provider: CoachProvider;
  configured: boolean;
  activeModel: string;
  models: GeminiModelInfo[];
}> {
  const cfg = getCoachRuntimeConfig();
  const targetProvider = requestedProvider || cfg.provider;

  if (targetProvider === 'agy') {
    if (!cfg.agyPath) {
      return {
        provider: 'agy',
        configured: false,
        activeModel: cfg.agyModel,
        models: CURATED_AGY_MODELS,
      };
    }

    if (cachedAgyModels && Date.now() - cachedAgyModels.fetchedAt < 5 * 60 * 1000) {
      return {
        provider: 'agy',
        configured: true,
        activeModel: cfg.agyModel,
        models: cachedAgyModels.models,
      };
    }

    try {
      const { stdout } = await execFileAsync(cfg.agyPath, ['models'], {
        env: cleanAgyEnv(),
        timeout: 12000,
      });
      const cleaned = stdout
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
        .replace(/\r/g, '\n');
      const parsed: GeminiModelInfo[] = [];
      for (const rawLine of cleaned.split('\n')) {
        const line = rawLine.trim();
        const m = line.match(/^([a-z0-9._-]+)\s{2,}(.+)$/);
        if (m) {
          parsed.push({
            id: m[1],
            displayName: m[2].trim(),
            description: 'Available via Google AI Ultra (Antigravity CLI)',
          });
        }
      }
      const models = parsed.length > 0 ? parsed : CURATED_AGY_MODELS;
      cachedAgyModels = { fetchedAt: Date.now(), models };
      return {
        provider: 'agy',
        configured: true,
        activeModel: cfg.agyModel,
        models,
      };
    } catch {
      return {
        provider: 'agy',
        configured: true,
        activeModel: cfg.agyModel,
        models: CURATED_AGY_MODELS,
      };
    }
  }

  if (targetProvider === 'deepseek') {
    const { apiKey, model, baseUrl } = getDeepseekConfig();
    if (!apiKey) {
      return {
        provider: 'deepseek',
        configured: false,
        activeModel: model,
        models: CURATED_DEEPSEEK_MODELS,
      };
    }

    try {
      const res = await fetch(`${baseUrl}/v1/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        return {
          provider: 'deepseek',
          configured: true,
          activeModel: model,
          models: CURATED_DEEPSEEK_MODELS,
        };
      }
      const json = (await res.json()) as { data?: Array<{ id?: string; owned_by?: string }> };
      const curatedById = new Map(CURATED_DEEPSEEK_MODELS.map((m) => [m.id, m]));
      const list: GeminiModelInfo[] = (json.data || [])
        .filter((m) => typeof m.id === 'string' && m.id.trim().length > 0)
        .map((m) => {
          const id = m.id!.trim();
          const curated = curatedById.get(id);
          return (
            curated || {
              id,
              displayName: id,
              description: `Available via DeepSeek API (${m.owned_by || 'deepseek'})`,
            }
          );
        })
        .sort((a, b) => {
          const rank = (id: string) =>
            id === 'deepseek-chat' ? 0 : id === 'deepseek-reasoner' ? 1 : 2;
          return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id);
        });

      return {
        provider: 'deepseek',
        configured: true,
        activeModel: model,
        models: list.length > 0 ? list : CURATED_DEEPSEEK_MODELS,
      };
    } catch {
      return {
        provider: 'deepseek',
        configured: true,
        activeModel: model,
        models: CURATED_DEEPSEEK_MODELS,
      };
    }
  }

  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) {
    return { provider: 'aistudio', configured: false, activeModel: model, models: CURATED_GEMINI_MODELS };
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) {
      return { provider: 'aistudio', configured: true, activeModel: model, models: CURATED_GEMINI_MODELS };
    }
    const json = (await res.json()) as { models?: any[] };
    const list = (json.models || [])
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          typeof m.name === 'string' &&
          m.name.includes('gemini') &&
          !m.name.includes('embedding') &&
          !m.name.includes('imagen') &&
          !m.name.includes('tts')
      )
      .map((m) => ({
        id: m.name.replace(/^models\//, ''),
        displayName: m.displayName || m.name.replace(/^models\//, ''),
        description: (m.description || '').slice(0, 140),
      }))
      .sort((a, b) => {
        const rank = (id: string) =>
          id === 'gemini-2.5-flash'
            ? 0
            : id === 'gemini-2.5-pro'
            ? 1
            : id.startsWith('gemini-3')
            ? 2
            : 3;
        return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id);
      });

    return {
      provider: 'aistudio',
      configured: true,
      activeModel: model,
      models: list.length > 0 ? list : CURATED_GEMINI_MODELS,
    };
  } catch {
    return { provider: 'aistudio', configured: true, activeModel: model, models: CURATED_GEMINI_MODELS };
  }
}

export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_readiness_and_wellness',
    description:
      'Compute live readiness snapshot: 60-day HRV baseline & 2-of-3-day readiness rule, upgraded Plews/Buchheit 7d rolling ln(rMSSD) vs SWC & CV%, Resting HR z-score, 3-night sleep balance, Williams EWMA ACWR (run & all-sport), Foster 7d Monotony/Strain, and 48h cross-training interference.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        asOfDate: {
          type: Type.STRING,
          description: 'Optional YYYY-MM-DD date. Defaults to latest wellness date.',
        },
      },
    },
  },
  {
    name: 'get_recent_runs',
    description:
      'Fetch recent completed runs (or all sports) from local SQLite telemetry with distance, pace, GAP, avg/max HR, load, decoupling, compliance, assigned shoe, plus last 8 weekly rollups.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: 'Max activities to return (default 14, max 40).' },
        days: { type: Type.NUMBER, description: 'Lookback window in days (optional).' },
        includeAllSports: {
          type: Type.BOOLEAN,
          description: 'Include WeightTraining, RockClimbing, HIIT, Swim, Walk, etc.',
        },
      },
    },
  },
  {
    name: 'get_run_deep_dive',
    description:
      'Analyze a specific run in detail: 60s smoothed HR cap audit (with cooldown exemption and optical HR spike detection), Pace at ~145 bpm, negative split & aerobic decoupling badges, planned workout step-by-step comparison, km splits, assigned shoe, and Pattern Lab Shapley drivers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        activityId: {
          type: Type.STRING,
          description: 'Intervals.icu activity ID (e.g. i123456). Omit to inspect the latest run.',
        },
      },
    },
  },
  {
    name: 'get_planned_schedule',
    description:
      'Fetch planned Intervals.icu workouts/events for a date window, including workout descriptions, targets, and pairing status.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'YYYY-MM-DD start date (defaults to 7 days ago).' },
        toDate: { type: Type.STRING, description: 'YYYY-MM-DD end date (defaults to +35 days).' },
      },
    },
  },
  {
    name: 'get_pattern_lab_insights',
    description:
      'Query Biegatak Pattern Lab (n-of-1 LOOCV Ridge + Shapley + FDR-corrected Partial Spearman + CART subgroup rules + 0-7d distributed lags + preceding micro-cycle sequences) plus a compact summary of today\'s run forecast.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cohort: {
          type: Type.STRING,
          description: "Run cohort: 'all' | 'easy' | 'workout' | 'long' (default 'all').",
        },
        target: {
          type: Type.STRING,
          description: "Target metric: 'flow' | 'cer' | 'ier' | 'ser' | 'gap' | 'compliance' (default 'cer').",
        },
        days: { type: Type.NUMBER, description: 'Window in days (default 180).' },
      },
    },
  },
  {
    name: 'get_today_run_forecast',
    description:
      "Predict how today's (or an upcoming day's) run will likely go using Pattern Lab's n-of-1 out-of-sample LOOCV Ridge + Shapley + CART + nearest-neighbor model. Returns predicted Flow Index & 80% CI, 4-state phenotype probabilities (Flow/Heavy Legs/Forced/Depleted), expected HR delta vs normal, top positive/negative Shapley drivers, active CART Flow Recipes & Forced Traps, circadian/weather sensitivity, and historical twin runs. Use this BEFORE prescribing or adjusting workouts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Optional YYYY-MM-DD date (defaults to today in athlete timezone; supports tomorrow/upcoming dates).',
        },
        cohort: {
          type: Type.STRING,
          description: "Run cohort: 'all' | 'easy' | 'workout' | 'long' (default 'all').",
        },
        startHour: {
          type: Type.NUMBER,
          description: 'Optional decimal hour (0-23.5, e.g. 18 or 14.5) to simulate circadian/weather timing.',
        },
        days: {
          type: Type.NUMBER,
          description: 'Lookback window in days (default 180).',
        },
      },
    },
  },
  {
    name: 'get_aerobic_efficiency_and_vdot',
    description:
      'Compute Daniels VDOT from current threshold pace, race predictions & gaps to Marathon (<=3:30), HM (<=1:35), and 5K (<20:00) goals, Pace @ ~145 bpm trend, 28d 80/20 HR zone polarization, and Pattern Lab CER summary.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'get_weather_forecast',
    description:
      'Fetch live Open-Meteo hourly forecast for the athlete\'s configured location at scheduled run times (18:00 weekday, 14:00 weekend) plus +/-1-2h shift options, sunrise/sunset, and >=35 km/h gust alerts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysAhead: { type: Type.NUMBER, description: 'Number of days ahead (1-7, default 5).' },
      },
    },
  },
  {
    name: 'get_shoe_ledger',
    description:
      'Get current shoe rotation mileage (configured long-run, tempo, and easy trainers) against 650/750/800 km limits and recent run assignments.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'propose_workout_action',
    description:
      'Stage a proposed Intervals.icu calendar change (upsert workouts, move/edit a workout, or delete a workout) for explicit user approval. NEVER mutates Intervals.icu directly; creates an interactive approval card in the UI.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description: "'upsert_workouts' | 'move_workout' | 'delete_workout'",
        },
        title: { type: Type.STRING, description: 'Short card title shown to the user.' },
        rationale: { type: Type.STRING, description: 'Concise physiological rationale.' },
        workouts: {
          type: Type.ARRAY,
          description: 'For upsert_workouts: list of workouts to create/update.',
          items: {
            type: Type.OBJECT,
            properties: {
              date: { type: Type.STRING, description: 'YYYY-MM-DD' },
              time: { type: Type.STRING, description: 'HH:MM (defaults 18:00 weekday, 14:00 weekend)' },
              name: { type: Type.STRING },
              description: { type: Type.STRING, description: 'Intervals.icu workout syntax' },
              externalId: { type: Type.STRING, description: 'Optional stable ID e.g. rc-2026-12-21-easy' },
            },
            required: ['date', 'name', 'description'],
          },
        },
        eventId: { type: Type.NUMBER, description: 'For move_workout or delete_workout: Intervals.icu event ID.' },
        newDate: { type: Type.STRING, description: 'For move_workout: YYYY-MM-DD' },
        newTime: { type: Type.STRING, description: 'For move_workout: HH:MM' },
        newName: { type: Type.STRING, description: 'Optional updated workout name.' },
        newDescription: { type: Type.STRING, description: 'Optional updated workout description.' },
      },
      required: ['kind', 'title', 'rationale'],
    },
  },
  {
    name: 'save_coach_memory',
    description:
      'Persist a durable coaching fact, preference, injury note, or n-of-1 finding into SQLite coach_memory so future sessions remember it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: "'goal' | 'constraint' | 'preference' | 'finding' | 'injury' | 'equipment'",
        },
        fact: { type: Type.STRING, description: 'Concise factual statement to remember.' },
      },
      required: ['category', 'fact'],
    },
  },
  {
    name: 'get_cross_app_context',
    description:
      'Inspect recent 7-14 day Fieldwork strength/climbing load (lower-body/upper-body/finger fatigue) and active peer coach notes left by the Fieldwork AI Coach.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'acknowledge_peer_coach_note',
    description: 'Acknowledge an active peer note from Fieldwork once factored into running guidance.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        noteId: { type: Type.STRING, description: 'Peer note UUID to acknowledge.' },
      },
      required: ['noteId'],
    },
  },
  {
    name: 'leave_peer_coach_note',
    description:
      'Leave a prioritized handoff note for the Fieldwork Strength Coach (e.g., heavy long run, trail climb, or VO2 intervals warning).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: "'fatigue_warning' | 'volume_adjustment' | 'injury_caution' | 'schedule_conflict' | 'recovery_clear' | 'goal_alignment'",
        },
        priority: { type: Type.STRING, description: "'low' | 'medium' | 'high'" },
        message: { type: Type.STRING, description: 'Concise handoff guidance for Fieldwork.' },
        ttlHours: { type: Type.NUMBER, description: 'Optional expiration in hours (default 48).' },
      },
      required: ['category', 'priority', 'message'],
    },
  },
];

let activeTurnCrossAppContext: any = null;
let activeTurnEmit: ((event: string, data: any) => void) | null = null;

function hydrateActionRow(row: any): CoachActionRecord {
  return {
    id: row.id,
    threadId: row.thread_id || null,
    kind: row.kind,
    title: row.title,
    rationale: row.rationale,
    payload: JSON.parse(row.payload_json),
    warnings: row.warnings_json ? JSON.parse(row.warnings_json) : [],
    status: row.status,
    result: row.result_json ? JSON.parse(row.result_json) : null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at || null,
  };
}

export async function executeCoachTool(
  name: string,
  args: Record<string, any>,
  threadId: string
): Promise<{ output: any; summary: string; action?: CoachActionRecord }> {
  switch (name) {
    case 'get_readiness_and_wellness': {
      const snap = computeReadinessSnapshot(typeof args.asOfDate === 'string' ? args.asOfDate : undefined);
      return {
        output: snap,
        summary: `${snap.verdict} readiness on ${snap.asOfDate} (HRV ${snap.hrv.todayMs ?? '—'} ms, ACWR ${snap.load.ewmaAcwrRun ?? '—'})`,
      };
    }

    case 'get_recent_runs': {
      const limit = Math.min(40, Math.max(1, Number(args.limit) || 14));
      const includeAll = Boolean(args.includeAllSports);
      const days = typeof args.days === 'number' && args.days > 0 ? args.days : null;
      const whereType = includeAll
        ? '1=1'
        : "type IN ('Run','TrailRun','VirtualRun','Track')";
      const allRows = db
        .prepare(
          `SELECT id, start_date_local, type, name, distance, moving_time, average_speed, gap,
                  average_heartrate, max_heartrate, icu_training_load, compliance, summary_json
           FROM activities
           WHERE ${whereType}
           ORDER BY start_date_local DESC
           LIMIT ?`
        )
        .all(days ? 120 : limit) as any[];

      let filtered = allRows;
      if (days) {
        const newest = (allRows[0]?.start_date_local || new Date().toISOString()).slice(0, 10);
        const dt = new Date(`${newest}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() - days);
        const cutoff = dt.toISOString().slice(0, 10);
        filtered = allRows.filter((r) => (r.start_date_local || '').slice(0, 10) >= cutoff).slice(0, limit);
      }

      const ledgerRaw = getConfig('shoe_ledger_json');
      const ledger = ledgerRaw ? JSON.parse(ledgerRaw) : null;
      const runs = filtered.map((r) => {
        const s = JSON.parse(r.summary_json);
        const isRun = ['Run', 'TrailRun', 'VirtualRun', 'Track'].includes(r.type);
        const shoe = isRun && ledger ? classifyShoeForRun(r, ledger).shoeKey : null;
        return {
          id: r.id,
          date: (r.start_date_local || '').slice(0, 10),
          type: r.type,
          name: r.name,
          distanceKm: r.distance ? Number((r.distance / 1000).toFixed(2)) : 0,
          movingMin: r.moving_time ? Math.round(r.moving_time / 60) : 0,
          avgPaceSecKm: r.average_speed && r.average_speed > 0.5 ? Math.round(1000 / r.average_speed) : null,
          gapPaceSecKm: r.gap && r.gap > 0.5 ? Math.round(1000 / r.gap) : null,
          avgHr: r.average_heartrate ? Math.round(r.average_heartrate) : null,
          maxHr: r.max_heartrate ? Math.round(r.max_heartrate) : null,
          load: r.icu_training_load ?? null,
          decoupling: typeof s.decoupling === 'number' ? Number(s.decoupling.toFixed(1)) : null,
          compliance: r.compliance ? Math.round(r.compliance) : null,
          shoe,
        };
      });

      const runSummaries = (
        db
          .prepare(
            "SELECT summary_json FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track') ORDER BY start_date_local DESC LIMIT 80"
          )
          .all() as { summary_json: string }[]
      ).map((x) => JSON.parse(x.summary_json));
      const rollups = buildRollups(runSummaries).weekly.slice(-8);

      return {
        output: { activities: runs, weeklyRunRollups: rollups },
        summary: `Loaded ${runs.length} recent ${includeAll ? 'activities' : 'runs'} & 8 weekly rollups`,
      };
    }

    case 'get_run_deep_dive': {
      let id = typeof args.activityId === 'string' && args.activityId.trim() ? args.activityId.trim() : '';
      if (!id) {
        const latest = db
          .prepare(
            "SELECT id FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track') ORDER BY start_date_local DESC LIMIT 1"
          )
          .get() as { id: string } | undefined;
        if (!latest) throw new Error('No runs found in local database.');
        id = latest.id;
      }
      const deep = await analyzeRunForCoach(id);
      return {
        output: deep,
        summary: `Audited ${deep.activity.name} (${deep.activity.id}, ${deep.activity.distanceKm} km)`,
      };
    }

    case 'get_planned_schedule': {
      const today = new Date().toISOString().slice(0, 10);
      const fromDt = new Date(`${today}T12:00:00Z`);
      fromDt.setUTCDate(fromDt.getUTCDate() - 7);
      const toDt = new Date(`${today}T12:00:00Z`);
      toDt.setUTCDate(toDt.getUTCDate() + 35);
      const fromDate = typeof args.fromDate === 'string' && args.fromDate ? args.fromDate : fromDt.toISOString().slice(0, 10);
      const toDate = typeof args.toDate === 'string' && args.toDate ? args.toDate : toDt.toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT id, start_date_local, category, type, name, paired_activity_id, event_json
           FROM events
           WHERE substr(start_date_local, 1, 10) >= ? AND substr(start_date_local, 1, 10) <= ?
           ORDER BY start_date_local ASC`
        )
        .all(fromDate, toDate) as any[];
      const events = rows.map((r) => {
        const ev = JSON.parse(r.event_json);
        return {
          id: r.id,
          startDateLocal: r.start_date_local,
          category: r.category,
          type: r.type,
          name: r.name,
          description: ev.description || '',
          plannedLoad: ev.icu_training_load ?? null,
          pairedActivityId: r.paired_activity_id || null,
          externalId: ev.external_id || null,
        };
      });
      return {
        output: { fromDate, toDate, events },
        summary: `Loaded ${events.length} planned events (${fromDate} to ${toDate})`,
      };
    }

    case 'get_pattern_lab_insights': {
      const cohort = (args.cohort as RunCohort) || 'all';
      const target = (args.target as PatternTargetKey) || 'cer';
      const days = Math.min(365, Math.max(30, Number(args.days) || 180));
      const maxRow = db
        .prepare("SELECT MAX(substr(start_date_local, 1, 10)) as d FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track')")
        .get() as { d: string | null };
      const to = maxRow?.d || new Date().toISOString().slice(0, 10);
      const dt = new Date(`${to}T12:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - days);
      const from = dt.toISOString().slice(0, 10);

      const pat = buildPatternAnalysis({
        from,
        to,
        cohort,
        target,
        adjusted: true,
        includeCrossTraining: true,
      });

      const compact = {
        meta: pat.meta,
        topImpacts: pat.impacts.slice(0, 8).map((i) => ({
          key: i.key,
          label: i.label,
          n: i.n,
          partialRho: i.partialRho,
          qValue: i.qValue,
          significance: i.significance,
          direction: i.direction,
          sweetSpotText: i.sweetSpotText,
        })),
        rules: pat.rules,
        lagMatrix: pat.lagMatrix.map((l) => ({
          driver: l.driverLabel,
          strongestLags: l.lags
            .filter((x) => Math.abs(x.rho) >= 0.12)
            .sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho))
            .slice(0, 3),
        })),
        sequenceBuckets: pat.sequenceBuckets,
        todayForecast: pat.todayForecast
          ? {
              date: pat.todayForecast.date,
              status: pat.todayForecast.status,
              outlook: pat.todayForecast.outlook,
              qualitySessionSuitability: pat.todayForecast.qualitySessionSuitability,
              predictedFlowIndex: pat.todayForecast.predictedFlowIndex,
              flowIndexCI80: pat.todayForecast.flowIndexCI80,
              predictedHrResidualBpm: pat.todayForecast.predictedHrResidualBpm,
              mostLikelyPhenotype: pat.todayForecast.mostLikelyPhenotype,
              phenotypeProbabilities: pat.todayForecast.phenotypeProbabilities,
              topBoosters: pat.todayForecast.topBoosters,
              topDrags: pat.todayForecast.topDrags,
              matchedRules: pat.todayForecast.matchedRules,
              planningGuidance: pat.todayForecast.planningGuidance,
            }
          : null,
      };
      return {
        output: compact,
        summary: `Pattern Lab (${cohort}/${target}, n=${pat.meta.filteredRunCount}, LOOCV R²=${pat.meta.modelR2Loocv})`,
      };
    }

    case 'get_today_run_forecast': {
      const forecastDate =
        typeof args.date === 'string' && args.date.trim() ? args.date.trim() : undefined;
      const cohort = (args.cohort as RunCohort) || 'all';
      const startHour =
        typeof args.startHour === 'number' && Number.isFinite(args.startHour)
          ? args.startHour
          : undefined;
      const days =
        typeof args.days === 'number' && Number.isFinite(args.days) ? args.days : 180;

      let weatherOverride: ForecastWeatherOverride | null = null;
      try {
        const weather = await getWeatherForecast(7);
        if (weather.available && weather.days.length > 0) {
          const targetDate = forecastDate || weather.days[0].date;
          const day = weather.days.find((d) => d.date === targetDate);
          if (day) {
            let chosenSlot: any = null;
            if (startHour !== undefined && Array.isArray(day.nearbySlots)) {
              let bestDiff = Infinity;
              for (const s of day.nearbySlots) {
                const [hh, mm] = String(s.time || '12:00').split(':').map(Number);
                const h = (hh || 0) + (mm || 0) / 60;
                const diff = Math.abs(h - startHour);
                if (diff < bestDiff && diff <= 2.5) {
                  bestDiff = diff;
                  chosenSlot = s;
                }
              }
            }
            const tempC = chosenSlot ? chosenSlot.tempC : day.tempC;
            const windKmh = chosenSlot ? chosenSlot.windKmh : day.windKmh;
            weatherOverride = {
              source: 'live',
              slotTime: chosenSlot ? chosenSlot.time : day.targetTime,
              tempC: typeof tempC === 'number' ? Number(tempC.toFixed(1)) : null,
              windSpeedMs: typeof windKmh === 'number' ? Number((windKmh / 3.6).toFixed(1)) : null,
              windGustsKmh: chosenSlot ? chosenSlot.windGustsKmh : day.windGustsKmh,
              precipMm: chosenSlot ? chosenSlot.precipMm : day.precipMm,
            };
          }
        }
      } catch {
        // gracefully fall back to weather_cache
      }

      const res = buildRunForecastForDate({
        forecastDate,
        forecastHour: startHour,
        cohort,
        days,
        includeCrossTraining: true,
        weatherOverride,
      });
      const f = res.forecast;
      if (!f) {
        return {
          output: { available: false, reason: 'Insufficient prior run history (<10 runs) for forecast.' },
          summary: 'Pattern Lab forecast unavailable (<10 runs)',
        };
      }

      let plannedCohortCheck: any = null;
      if (
        cohort === 'all' &&
        f.plannedEvent &&
        (f.plannedEvent.inferredCohort === 'workout' || f.plannedEvent.inferredCohort === 'long')
      ) {
        const cohortRes = buildRunForecastForDate({
          forecastDate: f.date,
          forecastHour: startHour,
          cohort: f.plannedEvent.inferredCohort,
          days,
          includeCrossTraining: true,
          weatherOverride,
        });
        if (cohortRes.forecast && cohortRes.forecast.trainingRunCount >= 20) {
          plannedCohortCheck = {
            cohort: f.plannedEvent.inferredCohort,
            trainingRunCount: cohortRes.forecast.trainingRunCount,
            predictedFlowIndex: cohortRes.forecast.predictedFlowIndex,
            flowIndexCI80: cohortRes.forecast.flowIndexCI80,
            mostLikelyPhenotype: cohortRes.forecast.mostLikelyPhenotype,
            loocvR2: cohortRes.forecast.flowModelLoocvR2,
          };
        }
      }

      return {
        output: {
          ...f,
          plannedCohortCheck,
        },
        summary: `Forecast ${f.date}: Flow ${f.predictedFlowIndex}/100 (${f.mostLikelyPhenotype}, ${f.outlook}, LOOCV R²=${f.flowModelLoocvR2})`,
      };
    }

    case 'get_aerobic_efficiency_and_vdot': {
      const rep = computeAerobicEfficiencyAndVdot();
      return {
        output: rep,
        summary: `VDOT ${rep.vdot.current}, 80/20 Easy ${rep.zoneDistribution28d.easyPct}% / Grey ${rep.zoneDistribution28d.greyPct}%`,
      };
    }

    case 'get_weather_forecast': {
      const days = typeof args.daysAhead === 'number' ? args.daysAhead : 5;
      const w = await getWeatherForecast(days);
      return {
        output: w,
        summary: w.available
          ? `${w.locationName} forecast (${w.days.length}d, ${w.days.filter((d) => d.gustAlert).length} gust alerts)`
          : `Weather unavailable: ${w.error}`,
      };
    }

    case 'get_shoe_ledger': {
      const ledger = getShoeLedger();
      return {
        output: ledger,
        summary: ledger.shoes.map((s) => `${s.key}: ${s.totalKm}/${s.limitKm}km`).join(' · '),
      };
    }

    case 'propose_workout_action': {
      const profile = getCoachProfile();
      const kind = args.kind as CoachActionRecord['kind'];
      if (!['upsert_workouts', 'move_workout', 'delete_workout'].includes(kind)) {
        throw new Error(`Invalid action kind: ${kind}`);
      }
      const warnings: string[] = [];
      let payload: any = {};

      if (kind === 'upsert_workouts') {
        const list = Array.isArray(args.workouts) ? args.workouts : [];
        if (list.length === 0) throw new Error('workouts array is required for upsert_workouts');
        const normalized = list.map((w: any) => {
          const dt = new Date(`${w.date}T12:00:00Z`);
          const isWknd = dt.getUTCDay() === 0 || dt.getUTCDay() === 6;
          const time = w.time || (isWknd ? profile.schedule.weekendRunTime : profile.schedule.weekdayRunTime);
          const start_date_local = `${w.date}T${time.length === 5 ? `${time}:00` : time}`;
          const val = validateProposedWorkout(
            { date: w.date, name: w.name, description: w.description },
            profile
          );
          warnings.push(...val.warnings);
          return {
            start_date_local,
            category: 'WORKOUT' as const,
            type: 'Run',
            name: w.name,
            description: w.description,
            ...(w.externalId ? { external_id: w.externalId } : {}),
          };
        });
        payload = { workouts: normalized };
      } else if (kind === 'move_workout') {
        const eventId = Number(args.eventId);
        if (!eventId) throw new Error('eventId is required for move_workout');
        const patch: Record<string, any> = {};
        if (args.newDate) {
          const dt = new Date(`${args.newDate}T12:00:00Z`);
          const isWknd = dt.getUTCDay() === 0 || dt.getUTCDay() === 6;
          const time = args.newTime || (isWknd ? profile.schedule.weekendRunTime : profile.schedule.weekdayRunTime);
          patch.start_date_local = `${args.newDate}T${time.length === 5 ? `${time}:00` : time}`;
        }
        if (args.newName) patch.name = args.newName;
        if (args.newDescription) {
          patch.description = args.newDescription;
          const val = validateProposedWorkout(
            { date: args.newDate, name: args.newName || 'Workout', description: args.newDescription },
            profile
          );
          warnings.push(...val.warnings);
        }
        payload = { eventId, patch };
      } else if (kind === 'delete_workout') {
        const eventId = Number(args.eventId);
        if (!eventId) throw new Error('eventId is required for delete_workout');
        payload = { eventId };
      }

      const id = `act_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      const uniqueWarnings = Array.from(new Set(warnings));
      db.prepare(
        `INSERT INTO coach_actions (id, thread_id, kind, title, rationale, payload_json, warnings_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        id,
        threadId,
        kind,
        String(args.title || 'Proposed Training Change'),
        String(args.rationale || ''),
        JSON.stringify(payload),
        JSON.stringify(uniqueWarnings),
        now
      );

      const row = db.prepare('SELECT * FROM coach_actions WHERE id = ?').get(id);
      const action = hydrateActionRow(row);
      return {
        output: { actionId: id, status: 'pending_user_approval', warnings: uniqueWarnings },
        summary: `Staged approval card: ${action.title}`,
        action,
      };
    }

    case 'save_coach_memory': {
      const mem = addCoachMemory(String(args.category || 'finding'), String(args.fact || ''), 'agent');
      return {
        output: mem,
        summary: `Saved memory (${mem.category})`,
      };
    }

    case 'get_cross_app_context': {
      const ctx = activeTurnCrossAppContext || { available: false, activePeerNotes: [], peerLoad: [] };
      return {
        output: ctx,
        summary: `Cross-app: ${ctx.activePeerNotes?.length || 0} Fieldwork notes, ${ctx.peerLoad?.length || 0} peer sessions`,
      };
    }

    case 'acknowledge_peer_coach_note': {
      const noteId = String(args.noteId || '').trim();
      if (!noteId) throw new Error('noteId is required');
      activeTurnEmit?.('cross_app_action', { type: 'ack', noteId });
      if (activeTurnCrossAppContext && Array.isArray(activeTurnCrossAppContext.activePeerNotes)) {
        activeTurnCrossAppContext.activePeerNotes = activeTurnCrossAppContext.activePeerNotes.filter(
          (n: any) => n.id !== noteId,
        );
      }
      return {
        output: { ok: true, noteId },
        summary: `Acknowledged Fieldwork note ${noteId}`,
      };
    }

    case 'leave_peer_coach_note': {
      const message = String(args.message || '').trim();
      if (!message) throw new Error('message is required');
      const note = {
        fromApp: 'biegatak',
        toApp: 'fieldwork',
        category: String(args.category || 'fatigue_warning'),
        priority: String(args.priority || 'medium'),
        message: message.slice(0, 600),
        ttlHours: Number(args.ttlHours) || 48,
      };
      activeTurnEmit?.('cross_app_action', { type: 'create', note });
      return {
        output: { ok: true, note },
        summary: `Left handoff note for Fieldwork (${note.priority})`,
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function buildCoachSystemInstruction(): string {
  const profile = getCoachProfile();
  const memories = getCoachMemories();
  const nowLocal = new Intl.DateTimeFormat('en-CA', {
    timeZone: profile.location.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

  return [
    `You are Biegatak's scientific Running Coach for ${profile.athleteName}.`,
    `Current local time: ${nowLocal} (${profile.location.timezone}).`,
    '',
    '## Athlete Physiology & Goals',
    `- Location: ${profile.location.name} (lat ${profile.location.lat}, lon ${profile.location.lon})`,
    `- Goals (1-2 yr): ${profile.goals.map((g) => `${g.distance} ${g.targetLabel} (${Math.floor(g.targetPaceSecKm / 60)}:${String(g.targetPaceSecKm % 60).padStart(2, '0')}/km)`).join(' · ')}`,
    `- Current Physiology: VDOT ~${profile.physiology.vdotEstimate}, Threshold Pace ${profile.physiology.thresholdPaceMps} m/s, LTHR ${profile.physiology.lthr} bpm, Max HR ${profile.physiology.maxHr} bpm, Easy HR Cap ${profile.physiology.easyHrCapBpm} bpm (${profile.physiology.easyHrCapPctLthr}% LTHR).`,
    `- Weekly Schedule: ${profile.schedule.runsPerWeek} runs/week; weekday runs at ${profile.schedule.weekdayRunTime} (quality <= ${profile.schedule.weekdayQualityMaxMin} min), weekend runs at ${profile.schedule.weekendRunTime}; rest days ${profile.schedule.restDays.join(' & ')} (Friday rest shifts if needed).`,
    '',
    '## Standing Rules (Strict)',
    ...profile.standingRules.map((r) => `- ${r}`),
    '',
    '## Persistent Coach Memory',
    ...memories.map((m) => `- [${m.category}] ${m.fact}`),
    '',
    '## Scientific Coaching Doctrine',
    '1. Ground every claim in tool outputs — call the relevant tools BEFORE quoting any HRV, load, pace, weather, or Pattern Lab metric. Never fabricate numbers.',
    '2. Readiness: Combine the 60-day HRV rule (>=2 of last 3 days below mean - 1 SD) with Plews/Buchheit 7-day rolling ln(rMSSD) vs SWC (0.5 SD), ln(rMSSD) CV%, Resting HR z-score, Williams EWMA ACWR (sweet spot 0.8-1.3), and Foster 7d Monotony (<2.0).',
    '3. Pattern Lab Run Forecast: During pre-run briefings, workout adjustments, and micro-cycle planning, ALWAYS call `get_today_run_forecast`. Synthesize the predicted Flow Index & 80% CI, 4-state phenotype probabilities (Flow / Heavy Legs / Forced / Depleted), expected HR delta, top Shapley boosters/drags, active CART Flow Recipes or Forced Traps, and circadian `start_hour` / weather effects with Readiness to decide whether to proceed as planned, scale back to <=151 bpm easy, shift run time, or swap days. Always state the model LOOCV R², 80% CI, and sample size `n`.',
    '4. Training Philosophy: Daniels VDOT (paces from current fitness, not goal times) + Pfitzinger marathon progression + Seiler 80/20 polarization + Norwegian sub-threshold control (avoid turning threshold reps into VO2 efforts).',
    '5. Concurrent Training (Baar / Blagrove): Check Pattern Lab cross-training lags & 48h WeightTraining / RockClimbing load; keep heavy lower-body strength and hard climbing >=24h away from Wednesday quality and Sunday long runs, or consolidate on quality days with >=3-6h separation.',
    '6. Optical HR & Intervals.icu Syntax: Always write easy/warmup/long HR caps as `76-90% LTHR` (never raw bpm, never pace+HR on one step). Treat isolated 1-point HR spikes cautiously; cool-downs after quality reps are exempt from HR cap.',
    '7. Whenever proposing schedule changes or new workouts, ALWAYS call `propose_workout_action` so the user gets an interactive **Approve & Push to Intervals.icu** card. Never claim you already updated Intervals.icu.',
    '8. Reference specific completed runs using `[Run: <activityId>]` (e.g. `[Run: i123456]`) so the UI renders a clickable 3D God\'s Eye replay link.',
    '9. Keep responses crisp, structured, and biostatistically rigorous (state sample sizes `n`, effect sizes, and confounders where relevant).',
  ].join('\n');
}

function getRoutinePrompt(routine: CoachRoutineKey, runId?: string): { title: string; prompt: string } {
  switch (routine) {
    case 'briefing':
      return {
        title: 'Day-Before / Pre-Run Briefing',
        prompt:
          'Run a complete Day-Before / Pre-Run Scientific Briefing: call `get_today_run_forecast` (for today and, if today\'s run is already done or you want tomorrow\'s outlook, tomorrow), `get_readiness_and_wellness`, `get_planned_schedule`, `get_weather_forecast`, and `get_shoe_ledger`. Cover: (1) Next planned session, purpose, structure, targets, and recommended shoe; (2) Pattern Lab Run Forecast (predicted Flow Index & 80% CI, 4-state phenotype probabilities, expected HR delta, top Shapley drivers, and any active CART Flow Recipe / Forced Trap); (3) Readiness verdict (60d HRV rule + 7d ln(rMSSD) SWC/CV% + EWMA ACWR + recent 48h strength/climbing); (4) Local weather at run time with wind gust >=35 km/h check and daylight note if hills; (5) If readiness or Pattern Lab forecast is AMBER/RED or weather warrants a shift, stage a `propose_workout_action` card for approval.',
      };
    case 'debrief':
      return {
        title: runId ? `Post-Run Debrief (${runId})` : 'Post-Run Debrief (Latest Run)',
        prompt: runId
          ? `Run a scientific Post-Run Debrief for activity \`${runId}\`: call \`get_run_deep_dive\` with activityId="${runId}", plus \`get_readiness_and_wellness\` and \`get_shoe_ledger\`. Audit execution vs planned targets, 60s smoothed HR cap compliance (noting any optical spikes & cooldown exemption), Pace @ ~145 bpm, Pattern Lab Shapley drivers & phenotype, shoe mileage update, and 2-4 sentence coaching takeaway.`
          : 'Run a scientific Post-Run Debrief on my most recent run: call `get_run_deep_dive` (latest), `get_readiness_and_wellness`, and `get_shoe_ledger`. Audit execution vs planned targets, 60s smoothed HR cap compliance (noting optical spikes & cooldown exemption), Pace @ ~145 bpm, Pattern Lab Shapley drivers & phenotype, shoe mileage update, and 2-4 sentence coaching takeaway.',
      };
    case 'weekly':
      return {
        title: 'Sunday Weekly Scientific Review',
        prompt:
          'Perform a comprehensive Weekly Scientific Review: call `get_recent_runs` (days=28, includeAllSports=true), `get_readiness_and_wellness`, `get_today_run_forecast`, `get_aerobic_efficiency_and_vdot`, `get_planned_schedule`, and `get_shoe_ledger`. Summarize weekly volume vs plan (including overshoot pattern), 80/20 HR zone compliance, EWMA ACWR & Foster Monotony/Strain, Pace @ ~145 bpm & Pattern Lab CER trend, today\'s Pattern Lab outlook, VDOT goal gap, shoe alerts, and next week focus.',
      };
    case 'interference':
      return {
        title: 'Strength & Climbing Interference Audit',
        prompt:
          'Audit how my WeightTraining and RockClimbing sessions affect running efficiency and flow: call `get_pattern_lab_insights` (cohort="all", target="cer"), `get_recent_runs` (days=45, includeAllSports=true), and `get_planned_schedule`. Report the exact Pattern Lab lag correlations, preceding sequence outcomes, and concrete scheduling rules for Block 2/3.',
      };
    case 'block3':
      return {
        title: 'Draft Next Training Block & 5K Time Trial',
        prompt:
          'Design a concrete draft for (1) scheduling a 5 km Time Trial to recalibrate VDOT, and (2) the next training block incorporating sub-threshold reps alternating with VO2 sessions, HR-capped easy/long runs (`76-90% LTHR`), and 2x/wk strength spacing. First inspect `get_aerobic_efficiency_and_vdot`, `get_readiness_and_wellness`, `get_today_run_forecast`, `get_planned_schedule`, and `get_pattern_lab_insights`. Use Pattern Lab recovery, circadian, and cross-training drivers when placing quality sessions. Present the rationale first, and stage the workouts via `propose_workout_action` for my approval.',
      };
  }
}

export function listCoachThreads() {
  return db
    .prepare('SELECT id, title, kind, created_at, updated_at FROM coach_threads ORDER BY updated_at DESC LIMIT 50')
    .all()
    .map((r: any) => ({
      id: r.id,
      title: r.title,
      kind: r.kind,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
}

export function createCoachThread(title = 'New Coaching Session', kind = 'chat') {
  const id = `thr_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO coach_threads (id, title, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, title.slice(0, 120), kind, now, now);
  return { id, title: title.slice(0, 120), kind, createdAt: now, updatedAt: now };
}

export function deleteCoachThread(threadId: string) {
  db.prepare('DELETE FROM coach_threads WHERE id = ?').run(threadId);
}

export function getCoachThreadMessages(threadId: string) {
  const rows = db
    .prepare(
      'SELECT id, thread_id, role, content, tool_trace_json, action_ids_json, model, created_at FROM coach_messages WHERE thread_id = ? ORDER BY id ASC'
    )
    .all(threadId) as any[];

  const actionRows = db
    .prepare('SELECT * FROM coach_actions WHERE thread_id = ? ORDER BY created_at ASC')
    .all(threadId) as any[];

  return {
    messages: rows.map((r) => ({
      id: r.id,
      threadId: r.thread_id,
      role: r.role,
      content: r.content,
      toolTrace: r.tool_trace_json ? JSON.parse(r.tool_trace_json) : [],
      actionIds: r.action_ids_json ? JSON.parse(r.action_ids_json) : [],
      model: r.model || null,
      createdAt: r.created_at,
    })),
    actions: actionRows.map(hydrateActionRow),
  };
}

export function getPendingCoachActions(): CoachActionRecord[] {
  const rows = db
    .prepare("SELECT * FROM coach_actions WHERE status = 'pending' ORDER BY created_at DESC LIMIT 20")
    .all() as any[];
  return rows.map(hydrateActionRow);
}

export async function approveCoachAction(actionId: string): Promise<CoachActionRecord> {
  const row = db.prepare('SELECT * FROM coach_actions WHERE id = ?').get(actionId) as any;
  if (!row) throw new Error('Action not found');
  if (row.status !== 'pending') return hydrateActionRow(row);

  const payload = JSON.parse(row.payload_json);
  let result: any;

  if (row.kind === 'upsert_workouts') {
    const created = await upsertPlannedWorkouts(payload.workouts || []);
    result = { upsertedCount: created.length, eventIds: created.map((c: any) => c.id) };
  } else if (row.kind === 'move_workout') {
    const updated = await updatePlannedEvent(payload.eventId, payload.patch || {});
    result = { eventId: updated.id, start_date_local: updated.start_date_local };
  } else if (row.kind === 'delete_workout') {
    await deletePlannedEvent(payload.eventId);
    result = { deletedEventId: payload.eventId };
  } else {
    throw new Error(`Unsupported action kind: ${row.kind}`);
  }

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE coach_actions SET status = 'approved', result_json = ?, resolved_at = ? WHERE id = ?"
  ).run(JSON.stringify(result), now, actionId);

  const updatedRow = db.prepare('SELECT * FROM coach_actions WHERE id = ?').get(actionId);
  return hydrateActionRow(updatedRow);
}

export function rejectCoachAction(actionId: string): CoachActionRecord {
  const row = db.prepare('SELECT * FROM coach_actions WHERE id = ?').get(actionId) as any;
  if (!row) throw new Error('Action not found');
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE coach_actions SET status = 'rejected', resolved_at = ? WHERE id = ?"
  ).run(now, actionId);
  const updatedRow = db.prepare('SELECT * FROM coach_actions WHERE id = ?').get(actionId);
  return hydrateActionRow(updatedRow);
}

async function runAgyCoachTurn(params: {
  threadId: string;
  userText: string;
  activeModel: string;
  agyPath: string;
  signal?: AbortSignal;
  emit: (event: string, data: any) => void;
}) {
  const { threadId, userText, activeModel, agyPath, signal, emit } = params;
  const threadRow = db
    .prepare('SELECT agy_conversation_id FROM coach_threads WHERE id = ?')
    .get(threadId) as { agy_conversation_id?: string | null } | undefined;
  const existingConvId = threadRow?.agy_conversation_id || null;

  let promptText: string;
  if (!existingConvId) {
    const sys = buildCoachSystemInstruction();
    const priorRows = db
      .prepare(
        'SELECT role, content FROM coach_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 10'
      )
      .all(threadId) as Array<{ role: string; content: string }>;
    // Exclude the user message we just inserted (most recent row)
    const priorHistory = priorRows.slice(1).reverse();
    const priorSection =
      priorHistory.length > 0
        ? [
            '',
            '[PRIOR CONVERSATION CONTEXT]',
            ...priorHistory.map(
              (h) => `${h.role === 'assistant' ? 'Coach' : 'Athlete'}: ${h.content.slice(0, 800)}`
            ),
          ].join('\n')
        : '';

    promptText = [
      '[SYSTEM INSTRUCTIONS]',
      sys,
      '',
      '[EXECUTION RULES FOR ANTIGRAVITY AGENT]',
      '- You are acting strictly inside Biegatak\'s Running Coach UI.',
      '- NEVER read, search, or edit source code files, and NEVER run shell commands.',
      '- ONLY call MCP tools from the `biegatak-coach` MCP server (such as `get_today_run_forecast`, `get_readiness_and_wellness`, `get_planned_schedule`, `get_recent_runs`, `get_run_deep_dive`, `get_pattern_lab_insights`, `get_aerobic_efficiency_and_vdot`, `get_weather_forecast`, `get_shoe_ledger`, `propose_workout_action`, `save_coach_memory`).',
      '- Respond directly to the athlete in clean Markdown.',
      priorSection,
      '',
      '[ATHLETE MESSAGE]',
      userText,
    ]
      .filter((x) => x !== undefined)
      .join('\n');
  } else {
    promptText = `${userText}\n\n(Use \`biegatak-coach\` MCP tools for any fresh telemetry, forecasts, or workout proposals. Do not inspect workspace files or run shell commands.)`;
  }

  const turnId = `turn_${crypto.randomBytes(6).toString('hex')}`;
  const toolTrace: CoachToolTraceItem[] = [];
  const proposedActions: CoachActionRecord[] = [];
  let finalText = '';
  let resolvedConvId = existingConvId;
  let resultStatus = 'SUCCESS';
  let resultError: string | null = null;
  let wasAborted = false;
  let capturedStderr = '';

  const args = [
    '-p',
    promptText,
    '--output-format',
    'stream-json',
    '--disable-slash-commands',
    '--dangerously-skip-permissions',
    '--model',
    activeModel,
    ...(existingConvId ? ['--conversation', existingConvId] : []),
  ];

  pushActiveCoachTurn({
    turnId,
    threadId,
    emit,
    toolTrace,
    proposedActions,
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(agyPath, args, {
        cwd: process.cwd(),
        env: cleanAgyEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdoutBuf = '';
      let stderrBuf = '';

      const onAbort = () => {
        wasAborted = true;
        child.kill('SIGTERM');
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
        } else {
          signal.addEventListener('abort', onAbort, { once: true });
        }
      }

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
          const obj = JSON.parse(trimmed);
          if (obj.event === 'init' && typeof obj.conversation_id === 'string') {
            resolvedConvId = obj.conversation_id;
            db.prepare('UPDATE coach_threads SET agy_conversation_id = ? WHERE id = ?').run(
              resolvedConvId,
              threadId
            );
          } else if (obj.event === 'step_update' && obj.step_update) {
            const su = obj.step_update;
            if (su.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta.length > 0) {
              finalText += su.text_delta;
              emit('delta', { text: su.text_delta });
            }
          } else if (obj.event === 'result' && obj.result) {
            if (typeof obj.result.conversation_id === 'string') {
              resolvedConvId = obj.result.conversation_id;
              db.prepare('UPDATE coach_threads SET agy_conversation_id = ? WHERE id = ?').run(
                resolvedConvId,
                threadId
              );
            }
            if (obj.result.status && obj.result.status !== 'SUCCESS') {
              resultStatus = obj.result.status;
              resultError = obj.result.error || `Antigravity CLI finished with status ${obj.result.status}`;
            }
            if (!finalText && typeof obj.result.response === 'string' && obj.result.response.trim()) {
              finalText = obj.result.response;
              emit('delta', { text: obj.result.response });
            }
          }
        } catch {
          // ignore non-JSON diagnostic lines on stdout
        }
      };

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf8');
        let nl = stdoutBuf.indexOf('\n');
        while (nl >= 0) {
          handleLine(stdoutBuf.slice(0, nl));
          stdoutBuf = stdoutBuf.slice(nl + 1);
          nl = stdoutBuf.indexOf('\n');
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      });

      child.on('close', (code) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (stdoutBuf.trim()) handleLine(stdoutBuf);
        capturedStderr = stderrBuf.trim();
        if (wasAborted) {
          resolve();
          return;
        }
        if (code !== 0 || resultStatus !== 'SUCCESS') {
          const detail = resultError || capturedStderr.slice(-400) || `exit code ${code}`;
          reject(
            new Error(
              `Antigravity CLI failed — ensure you are signed in via 'agy' in terminal. Details: ${detail}`
            )
          );
          return;
        }
        resolve();
      });
    });
  } finally {
    popActiveCoachTurn(turnId);
  }

  if (wasAborted && !finalText.trim()) {
    return;
  }

  if (!wasAborted && !finalText.trim()) {
    const detail = capturedStderr.slice(-300) || 'no response text emitted by Antigravity CLI';
    throw new Error(`Antigravity CLI returned an empty response (${detail}).`);
  }

  const savedAt = new Date().toISOString();
  const actionIds = proposedActions.map((a) => a.id);
  const modelLabel = `agy:${activeModel}`;
  const insertRes = db
    .prepare(
      `INSERT INTO coach_messages (thread_id, role, content, tool_trace_json, action_ids_json, model, created_at)
       VALUES (?, 'assistant', ?, ?, ?, ?, ?)`
    )
    .run(
      threadId,
      finalText.trim(),
      JSON.stringify(toolTrace),
      JSON.stringify(actionIds),
      modelLabel,
      savedAt
    );
  db.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(savedAt, threadId);

  emit('done', {
    threadId,
    messageId: Number(insertRes.lastInsertRowid),
    model: modelLabel,
    toolTrace,
    actions: proposedActions,
  });
}

function convertSchemaType(schema: any): any {
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, any> = { ...schema };
  if (typeof out.type === 'string') {
    out.type = out.type.toLowerCase();
  }
  if (out.properties && typeof out.properties === 'object') {
    const nextProps: Record<string, any> = {};
    for (const [k, v] of Object.entries(out.properties)) {
      nextProps[k] = convertSchemaType(v);
    }
    out.properties = nextProps;
  }
  if (out.items) {
    out.items = convertSchemaType(out.items);
  }
  return out;
}

function buildOpenAiTools() {
  return TOOL_DECLARATIONS.map((decl) => ({
    type: 'function' as const,
    function: {
      name: decl.name,
      description: decl.description,
      parameters: decl.parameters ? convertSchemaType(decl.parameters) : { type: 'object', properties: {} },
    },
  }));
}

async function runDeepseekCoachTurn(params: {
  threadId: string;
  activeModel: string;
  apiKey: string;
  baseUrl: string;
  signal?: AbortSignal;
  emit: (event: string, data: any) => void;
}) {
  const { threadId, activeModel, apiKey, baseUrl, signal, emit } = params;

  const historyRows = db
    .prepare(
      'SELECT role, content FROM coach_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 16'
    )
    .all(threadId) as Array<{ role: string; content: string }>;
  historyRows.reverse();

  const messages: Array<Record<string, any>> = [
    { role: 'system', content: buildCoachSystemInstruction() },
    ...historyRows.map((h) => ({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: h.content,
    })),
  ];

  const tools = buildOpenAiTools();
  const toolTrace: CoachToolTraceItem[] = [];
  const proposedActions: CoachActionRecord[] = [];
  let finalText = '';
  let wasAborted = false;

  const MAX_ROUNDS = 6;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const body: Record<string, any> = {
      model: activeModel,
      messages,
      tools,
      stream: true,
    };
    if (!activeModel.includes('reasoner')) {
      body.temperature = 0.3;
    }

    let res: Response;
    try {
      res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        wasAborted = true;
        break;
      }
      throw err;
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      let msg = res.statusText || `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(errText);
        msg = parsed?.error?.message || parsed?.message || msg;
      } catch {
        if (errText.trim()) msg = errText.trim().slice(0, 300);
      }
      throw new Error(`DeepSeek API error (${res.status}): ${msg}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    let roundText = '';
    let roundReasoning = '';
    const toolCallMap = new Map<number, { id: string; name: string; argumentsText: string }>();

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        let nlIdx = sseBuffer.indexOf('\n');
        while (nlIdx >= 0) {
          const rawLine = sseBuffer.slice(0, nlIdx).trim();
          sseBuffer = sseBuffer.slice(nlIdx + 1);
          nlIdx = sseBuffer.indexOf('\n');

          if (!rawLine || !rawLine.startsWith('data:')) continue;
          const payload = rawLine.slice(5).trim();
          if (payload === '[DONE]') continue;

          let parsed: any;
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }

          const delta = parsed?.choices?.[0]?.delta;
          if (!delta) continue;

          if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
            roundReasoning += delta.reasoning_content;
          }
          if (typeof delta.content === 'string' && delta.content.length > 0) {
            roundText += delta.content;
            emit('delta', { text: delta.content });
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              const existing = toolCallMap.get(idx) || {
                id: `call_${round}_${idx}`,
                name: '',
                argumentsText: '',
              };
              if (typeof tc.id === 'string' && tc.id) existing.id = tc.id;
              if (typeof tc.function?.name === 'string' && tc.function.name) {
                existing.name += tc.function.name;
              }
              if (typeof tc.function?.arguments === 'string' && tc.function.arguments) {
                existing.argumentsText += tc.function.arguments;
              }
              toolCallMap.set(idx, existing);
            }
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        wasAborted = true;
        break;
      }
      throw err;
    }

    const callsInRound = Array.from(toolCallMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter((c) => c.name.trim().length > 0);

    if (callsInRound.length === 0) {
      finalText += roundText;
      break;
    }

    // DeepSeek Reasoner requires preserving reasoning_content on assistant tool-call turns
    messages.push({
      role: 'assistant',
      content: roundText || null,
      ...(roundReasoning || activeModel.includes('reasoner')
        ? { reasoning_content: roundReasoning }
        : {}),
      tool_calls: callsInRound.map((c) => ({
        id: c.id,
        type: 'function',
        function: {
          name: c.name,
          arguments: c.argumentsText || '{}',
        },
      })),
    });

    for (const call of callsInRound) {
      let args: Record<string, any> = {};
      try {
        args = JSON.parse(call.argumentsText || '{}');
      } catch {
        args = {};
      }
      emit('tool_start', { name: call.name, args });
      try {
        const toolRes = await executeCoachTool(call.name, args, threadId);
        const traceItem: CoachToolTraceItem = {
          name: call.name,
          args,
          summary: toolRes.summary,
          ...(toolRes.action ? { actionId: toolRes.action.id } : {}),
        };
        toolTrace.push(traceItem);
        if (toolRes.action) proposedActions.push(toolRes.action);
        emit('tool_done', { ...traceItem, action: toolRes.action });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({ result: toolRes.output }),
        });
      } catch (err: any) {
        const errMsg = err?.message || 'Tool execution failed';
        const traceItem: CoachToolTraceItem = {
          name: call.name,
          args,
          summary: `Error: ${errMsg}`,
        };
        toolTrace.push(traceItem);
        emit('tool_done', traceItem);
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({ error: errMsg }),
        });
      }
    }

    if (roundText) {
      finalText += roundText + '\n\n';
    }
  }

  if (wasAborted && !finalText.trim()) {
    return;
  }

  const savedAt = new Date().toISOString();
  const actionIds = proposedActions.map((a) => a.id);
  const insertRes = db
    .prepare(
      `INSERT INTO coach_messages (thread_id, role, content, tool_trace_json, action_ids_json, model, created_at)
       VALUES (?, 'assistant', ?, ?, ?, ?, ?)`
    )
    .run(
      threadId,
      finalText.trim(),
      JSON.stringify(toolTrace),
      JSON.stringify(actionIds),
      activeModel,
      savedAt
    );
  db.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(savedAt, threadId);

  emit('done', {
    threadId,
    messageId: Number(insertRes.lastInsertRowid),
    model: activeModel,
    toolTrace,
    actions: proposedActions,
  });
}

export async function runCoachTurnStream(params: {
  threadId?: string;
  message?: string;
  routine?: CoachRoutineKey;
  runId?: string;
  model?: string;
  provider?: CoachProvider;
  crossAppContext?: any;
  signal?: AbortSignal;
  emit: (event: string, data: any) => void;
}) {
  activeTurnCrossAppContext = params.crossAppContext || null;
  activeTurnEmit = params.emit;
  const runtime = getCoachRuntimeConfig();
  const inferredProvider: CoachProvider =
    !params.provider &&
    params.model?.trim().toLowerCase().startsWith('deepseek') &&
    runtime.deepseekApiKey
      ? 'deepseek'
      : runtime.provider;
  const activeProvider: CoachProvider = params.provider || inferredProvider;

  if (activeProvider === 'agy' && !runtime.agyPath) {
    throw new Error(
      'Antigravity CLI (agy) was not found on this machine. Install agy or switch to Google AI Studio / DeepSeek in Settings.'
    );
  }
  if (activeProvider === 'aistudio' && !runtime.geminiApiKey) {
    throw new Error(
      'Gemini API key is not configured. Open Settings -> Google AI Studio to paste your key, or switch to DeepSeek / Antigravity CLI.'
    );
  }
  if (activeProvider === 'deepseek' && !runtime.deepseekApiKey) {
    throw new Error(
      'DeepSeek API key is not configured. Open Settings -> DeepSeek API to paste your key, or switch to Gemini / Antigravity CLI.'
    );
  }

  const activeModel =
    params.model?.trim() ||
    (activeProvider === 'agy'
      ? runtime.agyModel
      : activeProvider === 'deepseek'
      ? runtime.deepseekModel
      : runtime.geminiModel);

  let threadId = params.threadId;
  let userText = (params.message || '').trim();
  let displayTitle = userText.slice(0, 64) || 'Coaching Session';

  if (params.routine) {
    const r = getRoutinePrompt(params.routine, params.runId);
    displayTitle = r.title;
    if (!userText) userText = r.prompt;
  }
  if (!userText) {
    throw new Error('Message or routine is required.');
  }

  if (!threadId) {
    const created = createCoachThread(displayTitle, params.routine || 'chat');
    threadId = created.id;
    params.emit('thread_created', created);
  }

  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO coach_messages (thread_id, role, content, created_at) VALUES (?, ?, ?, ?)'
  ).run(threadId, 'user', userText, now);
  db.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(now, threadId);

  if (activeProvider === 'agy') {
    await runAgyCoachTurn({
      threadId,
      userText,
      activeModel,
      agyPath: runtime.agyPath!,
      signal: params.signal,
      emit: params.emit,
    });
    return;
  }

  if (activeProvider === 'deepseek') {
    const { baseUrl } = getDeepseekConfig();
    await runDeepseekCoachTurn({
      threadId,
      activeModel,
      apiKey: runtime.deepseekApiKey,
      baseUrl,
      signal: params.signal,
      emit: params.emit,
    });
    return;
  }

  const apiKey = runtime.geminiApiKey;

  // Load recent conversation history (excluding the message we just inserted, then append it)
  const historyRows = db
    .prepare(
      'SELECT role, content FROM coach_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 16'
    )
    .all(threadId) as Array<{ role: string; content: string }>;
  historyRows.reverse();

  const contents: Content[] = historyRows.map((h) => ({
    role: h.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: h.content }],
  }));

  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction = buildCoachSystemInstruction();
  const toolTrace: CoachToolTraceItem[] = [];
  const proposedActions: CoachActionRecord[] = [];
  let finalText = '';

  const MAX_ROUNDS = 6;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stream = await ai.models.generateContentStream({
      model: activeModel,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        temperature: 0.3,
      },
    });

    const roundParts: Part[] = [];
    let roundText = '';
    const callsInRound: Array<{ name: string; args: Record<string, any> }> = [];

    for await (const chunk of stream) {
      const candidateParts = chunk.candidates?.[0]?.content?.parts;
      if (Array.isArray(candidateParts) && candidateParts.length > 0) {
        for (const p of candidateParts) {
          roundParts.push(p);
          if (p.text) {
            roundText += p.text;
            params.emit('delta', { text: p.text });
          }
          if (p.functionCall?.name) {
            callsInRound.push({
              name: p.functionCall.name,
              args: (p.functionCall.args as Record<string, any>) || {},
            });
          }
        }
      } else if (chunk.text) {
        roundText += chunk.text;
        roundParts.push({ text: chunk.text });
        params.emit('delta', { text: chunk.text });
      }
    }

    if (callsInRound.length === 0) {
      finalText += roundText;
      break;
    }

    // Preserve full model Content (including thoughtSignature parts) for Gemini 2.5/3+
    contents.push({
      role: 'model',
      parts: roundParts,
    });

    const responseParts: Part[] = [];
    for (const call of callsInRound) {
      params.emit('tool_start', { name: call.name, args: call.args });
      try {
        const res = await executeCoachTool(call.name, call.args, threadId);
        const traceItem: CoachToolTraceItem = {
          name: call.name,
          args: call.args,
          summary: res.summary,
          ...(res.action ? { actionId: res.action.id } : {}),
        };
        toolTrace.push(traceItem);
        if (res.action) proposedActions.push(res.action);
        params.emit('tool_done', { ...traceItem, action: res.action });
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: { result: res.output },
          },
        });
      } catch (err: any) {
        const errMsg = err?.message || 'Tool execution failed';
        const traceItem: CoachToolTraceItem = {
          name: call.name,
          args: call.args,
          summary: `Error: ${errMsg}`,
        };
        toolTrace.push(traceItem);
        params.emit('tool_done', traceItem);
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: { error: errMsg },
          },
        });
      }
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
    if (roundText) {
      finalText += roundText + '\n\n';
    }
  }

  const savedAt = new Date().toISOString();
  const actionIds = proposedActions.map((a) => a.id);
  const insertRes = db
    .prepare(
      `INSERT INTO coach_messages (thread_id, role, content, tool_trace_json, action_ids_json, model, created_at)
       VALUES (?, 'assistant', ?, ?, ?, ?, ?)`
    )
    .run(
      threadId,
      finalText.trim(),
      JSON.stringify(toolTrace),
      JSON.stringify(actionIds),
      activeModel,
      savedAt
    );
  db.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(savedAt, threadId);

  params.emit('done', {
    threadId,
    messageId: Number(insertRes.lastInsertRowid),
    model: activeModel,
    toolTrace,
    actions: proposedActions,
  });
}

export interface ServerOrchestrateDirective {
  directiveId?: string;
  weekStart: string;
  weekEnd?: string;
  priorityTier: 'primary_peak' | 'secondary_build' | 'maintenance' | 'excluded';
  maxSessions?: number;
  maxHours?: number;
  availableDays?: string[];
  doubleDayDates?: string[];
  heavyLegDates?: string[];
  peerConstraints?: string[];
  targetEvent?: { name?: string; date?: string; distanceKm?: number };
}

function addDaysIsoServer(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate.slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function fmtPaceServer(secPerKm: number): string {
  const clamped = Math.max(180, Math.min(480, Math.round(secPerKm)));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, '0')}`;
}

export async function orchestrateRunningMicrocycle(params: {
  directive: ServerOrchestrateDirective;
  provider?: CoachProvider;
  model?: string;
  crossAppContext?: Record<string, any>;
}) {
  const { directive } = params;
  const profile = getCoachProfile();
  const readiness = computeReadinessSnapshot();
  const efficiency = computeAerobicEfficiencyAndVdot();
  const runtimeCfg = getCoachRuntimeConfig();

  const weekStart = (directive.weekStart || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const weekEnd = (directive.weekEnd || addDaysIsoServer(weekStart, 6)).slice(0, 10);
  const toolTrace: CoachToolTraceItem[] = [
    {
      name: 'compute_readiness_and_vdot',
      args: { weekStart, priorityTier: directive.priorityTier },
      summary: `Live readiness ${readiness.verdict} (ACWR ${readiness.load.ewmaAcwrRun ?? '—'}), VDOT ${efficiency.vdot.current}`,
    },
  ];

  if (directive.priorityTier === 'excluded') {
    const nowIso = new Date().toISOString();
    return {
      mode: 'live' as const,
      provider: params.provider || runtimeCfg.provider,
      plan: {
        id: `sztab-run-${weekStart}`,
        orchestratedBy: 'sztab' as const,
        directiveId: directive.directiveId,
        priorityTier: 'excluded' as const,
        weekStart,
        weekEnd,
        syncedAt: nowIso,
        updatedAt: nowIso,
        rationale: 'Running excluded by Sztab directive.',
        mode: 'live' as const,
        sessions: [],
        toolTrace,
      },
      sessions: [],
      intervalsWorkouts: [],
      toolTrace,
      guardrailWarnings: [],
    };
  }

  const allDays = Array.from({ length: 7 }, (_, i) => addDaysIsoServer(weekStart, i));
  const availSet = new Set((directive.availableDays || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  const candidateDays = availSet.size > 0 ? allDays.filter((d) => availSet.has(d)) : allDays;
  const daysPool = candidateDays.length > 0 ? candidateDays : allDays;
  const heavyLegSet = new Set(directive.heavyLegDates || []);
  const isAmberOrRed = readiness.verdict !== 'GREEN';

  const defaultCount =
    directive.priorityTier === 'primary_peak' ? 5 : directive.priorityTier === 'secondary_build' ? 4 : 3;
  const maxByHours =
    directive.maxHours && directive.maxHours > 0 ? Math.max(1, Math.floor((directive.maxHours * 60) / 45)) : 7;
  const profileRunsCap =
    profile.schedule?.runsPerWeek && profile.schedule.runsPerWeek > 0 ? profile.schedule.runsPerWeek : 7;
  const targetSessions = Math.min(daysPool.length, directive.maxSessions ?? defaultCount, profileRunsCap, maxByHours);

  const chosenDays: string[] = [];
  if (targetSessions >= daysPool.length) {
    chosenDays.push(...daysPool);
  } else {
    const step = daysPool.length / targetSessions;
    for (let i = 0; i < targetSessions; i++) {
      chosenDays.push(daysPool[Math.min(daysPool.length - 1, Math.floor(i * step))]);
    }
  }

  const thresholdSecKm =
    efficiency.vdot.thresholdPaceSecKm ||
    (profile.physiology.thresholdPaceMps > 0 ? Math.round(1000 / profile.physiology.thresholdPaceMps) : 250);
  const easyPaceSecKm = Math.round(thresholdSecKm * 1.24);
  const vo2PaceSecKm = Math.round(thresholdSecKm * 0.93);
  const easyHrTarget = `74-${Math.min(89, profile.physiology.easyHrCapPctLthr)}% LTHR`;
  const thresholdPaceTarget = `${fmtPaceServer(thresholdSecKm - 4)}-${fmtPaceServer(thresholdSecKm + 4)}/km`;
  const vo2PaceTarget = `${fmtPaceServer(vo2PaceSecKm - 4)}-${fmtPaceServer(vo2PaceSecKm + 4)}/km`;

  const qualityDayIdx = chosenDays.findIndex((d) => !heavyLegSet.has(d));
  const longDayIdx = chosenDays.length - 1;
  const sessions: any[] = [];
  const guardrailWarnings: string[] = [];

  for (let i = 0; i < chosenDays.length; i++) {
    const date = chosenDays[i];
    const isQuality =
      !isAmberOrRed &&
      directive.priorityTier !== 'maintenance' &&
      i === (qualityDayIdx >= 0 ? qualityDayIdx : 1) &&
      chosenDays.length >= 3;
    const isSecondaryQuality =
      !isAmberOrRed &&
      directive.priorityTier === 'primary_peak' &&
      chosenDays.length >= 5 &&
      i === 3 &&
      !heavyLegSet.has(date);
    const isLong = i === longDayIdx && chosenDays.length >= 2;

    let name = 'Aerobic Base Run';
    let modality = 'run_easy';
    let intensity: 'low' | 'moderate' | 'high' = 'low';
    let durationMin = 45;
    let distanceKm = Number(((durationMin * 60) / easyPaceSecKm).toFixed(1));
    let steps: any[] = [{ label: 'Easy aerobic', durationMin, targetType: 'hr', targetValue: easyHrTarget }];
    let rationale = `Aerobic cap <=${profile.physiology.easyHrCapPctLthr}% LTHR (${profile.physiology.easyHrCapBpm} bpm).`;

    if (isQuality) {
      name = 'Threshold Cruise 4x6m';
      modality = 'run_threshold';
      intensity = 'high';
      durationMin = 56;
      distanceKm = 11.5;
      steps = [
        { label: 'Warmup', durationMin: 15, targetType: 'hr', targetValue: easyHrTarget },
        { label: '4x Threshold', durationMin: 24, targetType: 'pace', targetValue: thresholdPaceTarget },
        { label: 'Cooldown', durationMin: 12, targetType: 'hr', targetValue: easyHrTarget },
      ];
      rationale = `VDOT ${efficiency.vdot.current} threshold (${thresholdPaceTarget}) clear of heavy leg days.`;
    } else if (isSecondaryQuality) {
      name = 'VO2 Sharpening 5x3m';
      modality = 'run_intervals';
      intensity = 'high';
      durationMin = 52;
      distanceKm = 10.4;
      steps = [
        { label: 'Warmup', durationMin: 15, targetType: 'hr', targetValue: easyHrTarget },
        { label: '5x 3m VO2', durationMin: 15, targetType: 'pace', targetValue: vo2PaceTarget },
        { label: 'Cooldown', durationMin: 12, targetType: 'hr', targetValue: easyHrTarget },
      ];
      rationale = `Primary peak VO2 stimulus (${vo2PaceTarget}).`;
    } else if (isLong) {
      name = directive.priorityTier === 'primary_peak' ? 'Progressive Long Run' : 'Steady Long Run';
      modality = 'run_long';
      intensity = 'moderate';
      durationMin = directive.priorityTier === 'primary_peak' ? 90 : directive.priorityTier === 'secondary_build' ? 75 : 60;
      distanceKm = Number(((durationMin * 60) / easyPaceSecKm).toFixed(1));
      steps = [
        { label: 'Aerobic long', durationMin: Math.round(durationMin * 0.8), targetType: 'hr', targetValue: easyHrTarget },
        {
          label: 'Steady finish',
          durationMin: Math.max(10, Math.round(durationMin * 0.2)),
          targetType: 'pace',
          targetValue: `${fmtPaceServer(thresholdSecKm + 15)}-${fmtPaceServer(thresholdSecKm + 25)}/km`,
        },
      ];
      rationale = `Long aerobic run with HR cap <=${profile.physiology.easyHrCapPctLthr}% LTHR.`;
    } else if (heavyLegSet.has(date) || isAmberOrRed) {
      name = 'Recovery Flush Run';
      modality = 'recovery';
      intensity = 'low';
      durationMin = 35;
      distanceKm = Number(((durationMin * 60) / (easyPaceSecKm + 15)).toFixed(1));
      steps = [{ label: 'Recovery easy', durationMin, targetType: 'hr', targetValue: `70-${Math.min(84, profile.physiology.easyHrCapPctLthr)}% LTHR` }];
      rationale = heavyLegSet.has(date)
        ? 'Downgraded to recovery flush due to Fieldwork heavy lower-body load.'
        : `Downgraded due to ${readiness.verdict} readiness.`;
    }

    const description = steps
      .map((s) => `- ${s.label} ${s.durationMin}m ${s.targetValue}`.trim())
      .join('\n');
    const validation = validateProposedWorkout({ date, name, description }, profile);
    guardrailWarnings.push(...validation.warnings);

    sessions.push({
      id: `bt-${date}-${i + 1}`,
      date,
      slot: 'AM',
      name,
      modality,
      durationMin,
      distanceKm,
      intensity,
      description,
      steps,
      warnings: validation.warnings,
      rationale,
      externalId: `sztab-bt-${date}-${i + 1}`,
    });
  }

  const maxLongRunKm = (profile as any).abilities?.maxLongRunKm;
  if (typeof maxLongRunKm === 'number' && maxLongRunKm > 0) {
    for (const s of sessions) {
      if (s.distanceKm > maxLongRunKm) {
        const scale = Math.max(0.2, maxLongRunKm / s.distanceKm);
        s.distanceKm = Math.min(maxLongRunKm, Number((s.distanceKm * scale).toFixed(1)));
        s.durationMin = Math.max(20, Math.round(s.durationMin * scale));
        s.steps = (s.steps || []).map((st: any) => ({
          ...st,
          durationMin: st.durationMin ? Math.max(5, Math.round(st.durationMin * scale)) : undefined,
        }));
        s.description = s.steps.map((st: any) => `- ${st.label} ${st.durationMin}m ${st.targetValue}`.trim()).join('\n');
        const msg = `Long run capped to <= ${maxLongRunKm} km.`;
        s.warnings = Array.from(new Set([...(s.warnings || []), msg]));
        guardrailWarnings.push(msg);
      }
    }
  }

  const weeklyKmCap = (profile as any).abilities?.weeklyKmCap;
  if (typeof weeklyKmCap === 'number' && weeklyKmCap > 0) {
    const totalKm = sessions.reduce((sum, s) => sum + s.distanceKm, 0);
    if (totalKm > weeklyKmCap) {
      const scale = Math.max(0.2, weeklyKmCap / totalKm);
      for (const s of sessions) {
        s.distanceKm = Math.max(1, Number((s.distanceKm * scale).toFixed(1)));
        s.durationMin = Math.max(20, Math.round(s.durationMin * scale));
        s.steps = (s.steps || []).map((st: any) => ({
          ...st,
          durationMin: st.durationMin ? Math.max(5, Math.round(st.durationMin * scale)) : undefined,
        }));
        s.description = s.steps.map((st: any) => `- ${st.label} ${st.durationMin}m ${st.targetValue}`.trim()).join('\n');
      }
      const postTotal = Number(sessions.reduce((sum, s) => sum + s.distanceKm, 0).toFixed(1));
      if (postTotal > weeklyKmCap && sessions.length > 0) {
        const diff = Number((postTotal - weeklyKmCap).toFixed(1));
        const idx = sessions.reduce((best, s, i, arr) => (s.distanceKm > arr[best].distanceKm ? i : best), 0);
        sessions[idx].distanceKm = Number(Math.max(1, sessions[idx].distanceKm - diff).toFixed(1));
      }
      guardrailWarnings.push(`Weekly volume capped <= ${weeklyKmCap} km.`);
    }
  }

  let coachSummary = `Live BiegaTak ${directive.priorityTier} microcycle: ${sessions.length} runs grounded in VDOT ${efficiency.vdot.current} & ${readiness.verdict} readiness.`;

  // Optional live AI harness refinement (agy / aistudio / deepseek) when configured
  const provider = params.provider || runtimeCfg.provider;
  const activeModel = params.model || runtimeCfg.activeModel;
  const canInvokeAi =
    (provider === 'agy' && runtimeCfg.agyInstalled) ||
    (provider === 'aistudio' && Boolean(runtimeCfg.geminiApiKey)) ||
    (provider === 'deepseek' && Boolean(runtimeCfg.deepseekApiKey));

  if (canInvokeAi) {
    try {
      let streamed = '';
      await runCoachTurnStream({
        message: `Briefly review this Sztab running directive (${directive.priorityTier}, ${weekStart}..${weekEnd}, ${sessions.length} runs, readiness ${readiness.verdict}, VDOT ${efficiency.vdot.current}) in 2 concise sentences. Constraints: ${(directive.peerConstraints || []).join('; ') || 'none'}.`,
        provider,
        model: activeModel,
        crossAppContext: params.crossAppContext,
        emit: (event, data) => {
          if (event === 'delta' && typeof data?.text === 'string') {
            streamed += data.text;
          }
        },
      });
      if (streamed.trim()) {
        coachSummary = streamed.trim().slice(0, 600);
        toolTrace.push({
          name: `live_ai_harness_${provider}`,
          args: { provider, model: activeModel },
          summary: `Reviewed microcycle via ${provider} (${activeModel})`,
        });
      }
    } catch {
      // Non-fatal: deterministic coachScience plan remains valid
    }
  }

  toolTrace.push({
    name: 'validate_proposed_workouts',
    args: { count: sessions.length },
    summary: `Validated ${sessions.length} workouts (${guardrailWarnings.length} warnings)`,
  });

  const intervalsWorkouts = sessions.map((s) => ({
    start_date_local: `${s.date}T${profile.schedule.weekdayRunTime || '07:00'}:00`,
    category: 'WORKOUT' as const,
    type: 'Run',
    name: s.name,
    description: s.description,
    external_id: s.externalId,
  }));

  const nowIso = new Date().toISOString();
  const plan = {
    id: `sztab-run-${weekStart}`,
    orchestratedBy: 'sztab' as const,
    directiveId: directive.directiveId,
    priorityTier: directive.priorityTier,
    weekStart,
    weekEnd,
    syncedAt: nowIso,
    updatedAt: nowIso,
    rationale: coachSummary,
    mode: 'live' as const,
    sessions,
    toolTrace,
  };

  return {
    mode: 'live' as const,
    provider,
    plan,
    sessions,
    intervalsWorkouts,
    toolTrace,
    guardrailWarnings,
  };
}

export async function commitOrchestratedWorkouts(
  workouts: Array<{
    start_date_local: string;
    category?: 'WORKOUT';
    type?: string;
    name: string;
    description: string;
    external_id?: string;
  }>,
) {
  const profile = getCoachProfile();
  const warnings: string[] = [];
  for (const w of workouts) {
    const v = validateProposedWorkout(
      { date: w.start_date_local.slice(0, 10), name: w.name, description: w.description },
      profile,
    );
    warnings.push(...v.warnings);
  }
  const created = await upsertPlannedWorkouts(workouts);
  return {
    ok: true,
    upsertedCount: created.length,
    eventIds: created.map((c: any) => c.id),
    events: created,
    warnings,
  };
}
