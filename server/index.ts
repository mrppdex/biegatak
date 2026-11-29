import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { db, getConfig, setConfig } from './db.js';
import {
  getCredentials,
  syncOverview,
  syncRoutePolylines,
  getActivityBundle,
} from './intervals.js';
import { buildRollups, extractBestEffortsFromPaceCurves } from './analytics.js';
import {
  buildPatternAnalysis,
  buildRunForecastForDate,
  type ForecastWeatherOverride,
  type PatternTargetKey,
  type RunCohort,
} from './patternEngine.js';
import {
  addCoachMemory,
  computeAerobicEfficiencyAndVdot,
  computeReadinessSnapshot,
  deleteCoachMemory,
  deleteShoeOverride,
  getCoachMemories,
  getCoachProfile,
  getShoeLedger,
  getWeatherForecast,
  saveCoachProfile,
  setShoeOverride,
} from './coachScience.js';
import {
  approveCoachAction,
  createCoachThread,
  deleteCoachThread,
  getCoachRuntimeConfig,
  getCoachThreadMessages,
  getGeminiConfig,
  getPendingCoachActions,
  listAvailableGeminiModels,
  listCoachThreads,
  rejectCoachAction,
  runCoachTurnStream,
  type CoachProvider,
  type CoachRoutineKey,
} from './coach.js';
import { ensureBiegatakMcpPlugin, handleCoachMcpRequest } from './coachMcp.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const IS_PROD = process.env.NODE_ENV === 'production';
const HOST = process.env.HOST || (IS_PROD ? '127.0.0.1' : undefined);
const API_TOKEN = (process.env.BIEGATAK_API_TOKEN || '').trim();
const CORS_ORIGINS = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const CORS_ORIGIN_MATCHERS = CORS_ORIGINS.map((pattern) => {
  if (!pattern.includes('*')) {
    return (origin: string) => origin === pattern;
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+');
  const regex = new RegExp(`^${escaped}$`);
  return (origin: string) => regex.test(origin);
});

if (CORS_ORIGIN_MATCHERS.length > 0) {
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || CORS_ORIGIN_MATCHERS.some((m) => m(origin))),
      allowedHeaders: ['Content-Type', 'Authorization'],
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    })
  );
} else {
  app.use(cors({ allowedHeaders: ['Content-Type', 'Authorization'] }));
}
app.use(express.json());

app.get('/healthz', (_req, res) => {
  res.json({ ok: true });
});

function tokensMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

app.use('/api', (req, res, next) => {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }
  if (!API_TOKEN) {
    next();
    return;
  }
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim() || '';
  if (!provided || !tokensMatch(provided, API_TOKEN)) {
    res.status(401).json({ error: 'Unauthorized: invalid or missing API token' });
    return;
  }
  next();
});

const RUNNING_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Track']);

app.get('/api/status', (_req, res) => {
  const { athleteId, apiKey } = getCredentials();
  const actCount = (db.prepare('SELECT COUNT(*) as c FROM activities').get() as { c: number }).c;
  const runCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track')")
      .get() as { c: number }
  ).c;
  const routesCount = (
    db.prepare('SELECT COUNT(*) as c FROM route_polylines').get() as { c: number }
  ).c;
  const gpsRunsCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM activities WHERE has_gps = 1 AND type IN ('Run','TrailRun','VirtualRun','Track')"
      )
      .get() as { c: number }
  ).c;

  const coachCfg = getCoachRuntimeConfig();

  res.json({
    configured: Boolean(athleteId && apiKey),
    athleteId,
    hasApiKey: Boolean(apiKey),
    coachProvider: coachCfg.provider,
    agyInstalled: coachCfg.agyInstalled,
    agyModel: coachCfg.agyModel,
    hasGeminiKey: Boolean(coachCfg.geminiApiKey),
    geminiModel: coachCfg.geminiModel,
    hasDeepseekKey: Boolean(coachCfg.deepseekApiKey),
    deepseekModel: coachCfg.deepseekModel,
    lastSyncAt: getConfig('last_sync_at'),
    maptilerKey: getConfig('maptiler_key') || '',
    mapboxKey: getConfig('mapbox_key') || '',
    counts: {
      activities: actCount,
      runs: runCount,
      cachedRoutes: routesCount,
      totalGpsRuns: gpsRunsCount,
    },
  });
});

app.post('/api/config', (req, res) => {
  const {
    athleteId,
    apiKey,
    maptilerKey,
    mapboxKey,
    geminiApiKey,
    geminiModel,
    deepseekApiKey,
    deepseekModel,
    coachProvider,
    agyModel,
  } = req.body || {};
  if (typeof athleteId === 'string' && athleteId.trim()) {
    setConfig('athlete_id', athleteId.trim());
  }
  if (typeof apiKey === 'string' && apiKey.trim()) {
    setConfig('api_key', apiKey.trim());
  }
  if (typeof maptilerKey === 'string') {
    setConfig('maptiler_key', maptilerKey.trim());
  }
  if (typeof mapboxKey === 'string') {
    setConfig('mapbox_key', mapboxKey.trim());
  }
  if (typeof geminiApiKey === 'string' && geminiApiKey.trim()) {
    setConfig('gemini_api_key', geminiApiKey.trim());
  }
  if (typeof geminiModel === 'string' && geminiModel.trim()) {
    setConfig('gemini_model', geminiModel.trim());
  }
  if (typeof deepseekApiKey === 'string' && deepseekApiKey.trim()) {
    setConfig('deepseek_api_key', deepseekApiKey.trim());
  }
  if (typeof deepseekModel === 'string' && deepseekModel.trim()) {
    setConfig('deepseek_model', deepseekModel.trim());
  }
  if (coachProvider === 'agy' || coachProvider === 'aistudio' || coachProvider === 'deepseek') {
    setConfig('coach_provider', coachProvider);
  }
  if (typeof agyModel === 'string' && agyModel.trim()) {
    setConfig('agy_model', agyModel.trim());
  }
  res.json({ ok: true });
});

app.post('/api/sync', async (_req, res) => {
  try {
    const result = await syncOverview();
    // Kick off initial route polyline sync for the 30 most recent GPS runs
    const routeStats = await syncRoutePolylines(30);
    res.json({ ok: true, ...result, routeStats });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Sync failed' });
  }
});

app.post('/api/sync/routes', async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(10, Number(req.body?.limit) || 40));
    const stats = await syncRoutePolylines(limit);
    res.json({ ok: true, ...stats });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Route sync failed' });
  }
});

app.get('/api/overview', async (req, res) => {
  try {
    const includeAllSports = req.query.allSports === 'true';

    // Auto-sync on first run if database is empty and credentials exist
    const existingCount = (db.prepare('SELECT COUNT(*) as c FROM activities').get() as { c: number }).c;
    const { athleteId, apiKey } = getCredentials();
    if (existingCount === 0 && athleteId && apiKey) {
      await syncOverview();
      await syncRoutePolylines(30);
    }

    const athleteJson = getConfig('athlete_json');
    const athlete = athleteJson ? JSON.parse(athleteJson) : null;
    const paceCurvesJson = getConfig('pace_curves_json');
    const paceCurves = paceCurvesJson ? JSON.parse(paceCurvesJson) : null;
    const gearJson = getConfig('gear_json');
    const gear = gearJson ? JSON.parse(gearJson) : [];

    const allActivityRows = db
      .prepare('SELECT summary_json FROM activities ORDER BY start_date_local DESC')
      .all() as { summary_json: string }[];
    const allActivities = allActivityRows.map((r) => JSON.parse(r.summary_json));

    const activities = includeAllSports
      ? allActivities
      : allActivities.filter((a) => RUNNING_TYPES.has(a.type));

    const runActivities = allActivities.filter((a) => RUNNING_TYPES.has(a.type));

    const sportCounts: Record<string, number> = {};
    for (const a of allActivities) {
      sportCounts[a.type] = (sportCounts[a.type] || 0) + 1;
    }

    const wellnessRows = db
      .prepare('SELECT wellness_json FROM wellness ORDER BY id ASC')
      .all() as { wellness_json: string }[];
    const todayStr = new Date().toISOString().slice(0, 10);
    const wellness = wellnessRows
      .map((r) => JSON.parse(r.wellness_json))
      .filter((w) => w.id <= todayStr);

    const eventRows = db
      .prepare('SELECT event_json FROM events ORDER BY start_date_local DESC')
      .all() as { event_json: string }[];
    const events = eventRows.map((r) => JSON.parse(r.event_json));

    const routeRows = db
      .prepare('SELECT * FROM route_polylines ORDER BY start_date_local DESC')
      .all() as any[];
    const routes = routeRows
      .filter((r) => includeAllSports || RUNNING_TYPES.has(r.type))
      .map((r) => ({
        activityId: r.activity_id,
        startDateLocal: r.start_date_local,
        type: r.type,
        name: r.name,
        distance: r.distance,
        movingTime: r.moving_time,
        averageSpeed: r.average_speed,
        averageHeartrate: r.average_heartrate,
        elevationGain: r.total_elevation_gain,
        coords: JSON.parse(r.coords_json),
        bounds: r.bounds_json ? JSON.parse(r.bounds_json) : null,
      }));

    const rollups = buildRollups(activities);
    const bestEfforts = extractBestEffortsFromPaceCurves(paceCurves, runActivities);
    const runSettings = athlete?.sportSettings?.find((s: any) => s.types?.includes('Run')) || null;

    // Combine athlete.shoes/bikes with /gear if available
    const combinedGear = [
      ...(Array.isArray(gear) ? gear : []),
      ...(Array.isArray(athlete?.shoes) ? athlete.shoes : []),
      ...(Array.isArray(athlete?.bikes) ? athlete.bikes : []),
    ];

    res.json({
      athlete: athlete
        ? {
            id: athlete.id,
            name: athlete.name,
            city: athlete.city,
            country: athlete.country,
            restingHr: athlete.icu_resting_hr,
            weight: athlete.icu_weight || athlete.weight,
            profileMedium: athlete.profile_medium,
          }
        : null,
      runSettings,
      lastSyncAt: getConfig('last_sync_at'),
      sportCounts,
      activities,
      wellness,
      events,
      routes,
      rollups,
      bestEfforts,
      gear: combinedGear,
      mapConfig: {
        maptilerKey: getConfig('maptiler_key') || '',
        mapboxKey: getConfig('mapbox_key') || '',
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load overview' });
  }
});

app.get('/api/patterns', (req, res) => {
  try {
    const forecastHour =
      typeof req.query.forecastHour === 'string' && req.query.forecastHour !== ''
        ? Number(req.query.forecastHour)
        : undefined;
    const result = buildPatternAnalysis({
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      cohort: (req.query.cohort as RunCohort) || 'all',
      target: (req.query.target as PatternTargetKey) || 'flow',
      adjusted: req.query.adjusted !== 'false',
      includeCrossTraining: req.query.crossTraining !== 'false',
      forecastDate: typeof req.query.forecastDate === 'string' ? req.query.forecastDate : undefined,
      forecastHour: Number.isFinite(forecastHour) ? forecastHour : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Pattern analysis failed' });
  }
});

app.get('/api/patterns/forecast', async (req, res) => {
  try {
    const forecastDate = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;
    const hourRaw = typeof req.query.hour === 'string' && req.query.hour !== '' ? Number(req.query.hour) : undefined;
    const forecastHour = hourRaw !== undefined && Number.isFinite(hourRaw) ? hourRaw : undefined;

    let weatherOverride: ForecastWeatherOverride | null = null;
    try {
      const weather = await getWeatherForecast(7);
      if (weather.available && weather.days.length > 0) {
        const targetDate = forecastDate || weather.days[0].date;
        const day = weather.days.find((d) => d.date === targetDate);
        if (day) {
          let chosenSlot: any = null;
          if (forecastHour !== undefined && Array.isArray(day.nearbySlots)) {
            let bestDiff = Infinity;
            for (const s of day.nearbySlots) {
              const [hh, mm] = String(s.time || '12:00').split(':').map(Number);
              const h = (hh || 0) + (mm || 0) / 60;
              const diff = Math.abs(h - forecastHour);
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
      // fall back to weather_cache inside patternEngine
    }

    const result = buildPatternAnalysis({
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      cohort: (req.query.cohort as RunCohort) || 'all',
      target: (req.query.target as PatternTargetKey) || 'flow',
      adjusted: req.query.adjusted !== 'false',
      includeCrossTraining: req.query.crossTraining !== 'false',
      forecastDate,
      forecastHour,
      weatherOverride,
    });
    res.json({ forecast: result.todayForecast, meta: result.meta });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Run forecast failed' });
  }
});

app.get('/api/activities/:id', async (req, res) => {
  try {
    const force = req.query.refresh === 'true';
    const bundle = await getActivityBundle(req.params.id, force);
    res.json(bundle);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load activity' });
  }
});

// ============================================================================
// Scientific Running Coach (Gemini API + Local Telemetry & Pattern Lab)
// ============================================================================

app.all('/api/coach/mcp', handleCoachMcpRequest);

app.get('/api/coach/models', async (req, res) => {
  try {
    const p =
      req.query.provider === 'agy' ||
      req.query.provider === 'aistudio' ||
      req.query.provider === 'deepseek'
        ? (req.query.provider as CoachProvider)
        : undefined;
    const info = await listAvailableGeminiModels(p);
    res.json(info);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to list Coach models' });
  }
});

app.get('/api/coach/dashboard', async (_req, res) => {
  try {
    const coachCfg = getCoachRuntimeConfig();
    const profile = getCoachProfile();
    const readiness = computeReadinessSnapshot();
    const efficiency = computeAerobicEfficiencyAndVdot();
    const shoes = getShoeLedger();
    const memories = getCoachMemories();
    const pendingActions = getPendingCoachActions();
    const weather = await getWeatherForecast(5);

    const todayLocal = new Intl.DateTimeFormat('en-CA', {
      timeZone: profile.location.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const todayWeatherDay = weather.available
      ? weather.days.find((d) => d.date === todayLocal) || null
      : null;
    const todayForecast = buildRunForecastForDate({
      forecastDate: todayLocal,
      weatherOverride: todayWeatherDay
        ? {
            source: 'live',
            slotTime: todayWeatherDay.targetTime,
            tempC: todayWeatherDay.tempC,
            windSpeedMs:
              typeof todayWeatherDay.windKmh === 'number'
                ? Number((todayWeatherDay.windKmh / 3.6).toFixed(1))
                : null,
            windGustsKmh: todayWeatherDay.windGustsKmh,
            precipMm: todayWeatherDay.precipMm,
          }
        : null,
    }).forecast;

    const todayStr = readiness.asOfDate;
    const upcomingRows = db
      .prepare(
        `SELECT id, start_date_local, category, type, name, paired_activity_id, event_json
         FROM events
         WHERE substr(start_date_local, 1, 10) >= ?
         ORDER BY start_date_local ASC
         LIMIT 14`
      )
      .all(todayStr) as any[];
    const upcomingEvents = upcomingRows.map((r) => {
      const ev = JSON.parse(r.event_json);
      return {
        id: r.id,
        startDateLocal: r.start_date_local,
        category: r.category,
        type: r.type,
        name: r.name,
        description: ev.description || '',
        pairedActivityId: r.paired_activity_id || null,
      };
    });

    const latestRunRow = db
      .prepare(
        `SELECT id, start_date_local, name, distance, moving_time, average_speed, average_heartrate
         FROM activities
         WHERE type IN ('Run','TrailRun','VirtualRun','Track')
         ORDER BY start_date_local DESC
         LIMIT 1`
      )
      .get() as any;

    res.json({
      configured: coachCfg.configured,
      activeProvider: coachCfg.provider,
      activeModel: coachCfg.activeModel,
      agyInstalled: coachCfg.agyInstalled,
      hasGeminiKey: Boolean(coachCfg.geminiApiKey),
      hasDeepseekKey: Boolean(coachCfg.deepseekApiKey),
      profile,
      readiness,
      efficiency,
      shoes,
      upcomingEvents,
      weather,
      memories,
      pendingActions,
      todayForecast,
      latestRun: latestRunRow
        ? {
            id: latestRunRow.id,
            date: (latestRunRow.start_date_local || '').slice(0, 10),
            name: latestRunRow.name,
            distanceKm: latestRunRow.distance ? Number((latestRunRow.distance / 1000).toFixed(2)) : 0,
            movingMin: latestRunRow.moving_time ? Math.round(latestRunRow.moving_time / 60) : 0,
            avgPaceSecKm:
              latestRunRow.average_speed && latestRunRow.average_speed > 0.5
                ? Math.round(1000 / latestRunRow.average_speed)
                : null,
            avgHr: latestRunRow.average_heartrate ? Math.round(latestRunRow.average_heartrate) : null,
          }
        : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to build coach dashboard' });
  }
});

app.get('/api/coach/threads', (_req, res) => {
  res.json({ threads: listCoachThreads() });
});

app.post('/api/coach/threads', (req, res) => {
  const { title, kind } = req.body || {};
  const thread = createCoachThread(
    typeof title === 'string' && title.trim() ? title.trim() : 'New Coaching Session',
    typeof kind === 'string' ? kind : 'chat'
  );
  res.json(thread);
});

app.delete('/api/coach/threads/:id', (req, res) => {
  deleteCoachThread(req.params.id);
  res.json({ ok: true });
});

app.get('/api/coach/threads/:id/messages', (req, res) => {
  res.json(getCoachThreadMessages(req.params.id));
});

app.post('/api/coach/chat', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const emit = (event: string, data: any) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  const keepalive = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 15000);

  try {
    const { threadId, message, routine, runId, model, provider } = req.body || {};
    await runCoachTurnStream({
      threadId: typeof threadId === 'string' ? threadId : undefined,
      message: typeof message === 'string' ? message : undefined,
      routine: routine as CoachRoutineKey | undefined,
      runId: typeof runId === 'string' ? runId : undefined,
      model: typeof model === 'string' ? model : undefined,
      provider:
        provider === 'agy' || provider === 'aistudio' || provider === 'deepseek'
          ? provider
          : undefined,
      signal: ac.signal,
      emit,
    });
  } catch (err: any) {
    if (!res.writableEnded) {
      emit('error', { error: err?.message || 'Coach stream failed' });
    }
  } finally {
    clearInterval(keepalive);
    res.end();
  }
});

app.post('/api/coach/actions/:id/approve', async (req, res) => {
  try {
    const action = await approveCoachAction(req.params.id);
    res.json({ ok: true, action });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to execute action on Intervals.icu' });
  }
});

app.post('/api/coach/actions/:id/reject', (req, res) => {
  try {
    const action = rejectCoachAction(req.params.id);
    res.json({ ok: true, action });
  } catch (err: any) {
    res.status(404).json({ error: err?.message || 'Action not found' });
  }
});

app.put('/api/coach/profile', (req, res) => {
  try {
    const profile = saveCoachProfile(req.body || {});
    res.json({ ok: true, profile });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Invalid profile update' });
  }
});

app.post('/api/coach/shoes/override', (req, res) => {
  try {
    const { activityId, date, shoeKey, reason } = req.body || {};
    const ledger = setShoeOverride({ activityId, date, shoeKey, reason });
    res.json({ ok: true, shoes: ledger });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to save shoe override' });
  }
});

app.delete('/api/coach/shoes/override/:key', (req, res) => {
  const ledger = deleteShoeOverride(req.params.key);
  res.json({ ok: true, shoes: ledger });
});

app.post('/api/coach/memories', (req, res) => {
  try {
    const { category, fact } = req.body || {};
    if (typeof fact !== 'string' || !fact.trim()) {
      res.status(400).json({ error: 'fact is required' });
      return;
    }
    const item = addCoachMemory(String(category || 'finding'), fact, 'user');
    res.json({ ok: true, memory: item });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to add memory' });
  }
});

app.delete('/api/coach/memories/:id', (req, res) => {
  deleteCoachMemory(Number(req.params.id));
  res.json({ ok: true });
});

if (!IS_PROD && process.env.BIEGATAK_DISABLE_MCP_PLUGIN !== 'true') {
  ensureBiegatakMcpPlugin(PORT);
}

if (IS_PROD && !API_TOKEN) {
  console.warn('WARNING: BIEGATAK_API_TOKEN is not set in production mode! API routes are unauthenticated.');
}

const server = HOST
  ? app.listen(PORT, HOST, () => {
      console.log(`Biegatak API server listening on http://${HOST}:${PORT}`);
    })
  : app.listen(PORT, () => {
      console.log(`Biegatak API server listening on http://localhost:${PORT}`);
    });

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down Biegatak API server...`);
  const forceTimer = setTimeout(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  }, 10000);
  forceTimer.unref();

  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
