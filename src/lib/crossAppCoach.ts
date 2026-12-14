import type { ActivitySummary } from '../types/intervals';
import type {
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossAppPeerNote,
  ReadinessSnapshot,
} from '../types/coach';

export const RUNNING_ACTIVITY_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Track']);
export const SNAPSHOT_ACTIVITY_ID_RE = /^i9001\d{2}$/;
export const SNAPSHOT_DEMO_ATHLETE_ID = 'DEMO-01';
export const SNAPSHOT_DEMO_ATHLETE_NAME = 'alex rivera';

export function isRunningActivityType(type: unknown): boolean {
  return typeof type === 'string' && RUNNING_ACTIVITY_TYPES.has(type);
}

export function isSnapshotDemoActivityId(id: unknown): boolean {
  return typeof id === 'string' && SNAPSHOT_ACTIVITY_ID_RE.test(id.trim());
}

export function isSnapshotOverviewData(
  overview: { athlete?: { id?: string | null; name?: string | null } | null; activities?: Array<{ id?: unknown }> | null } | null | undefined,
  mode?: 'live' | 'snapshot',
): boolean {
  if (mode === 'snapshot') return true;
  if (!overview || typeof overview !== 'object') return false;
  if (String(overview.athlete?.id || '').trim() === SNAPSHOT_DEMO_ATHLETE_ID) return true;
  const activities = Array.isArray(overview.activities) ? overview.activities : [];
  if (activities.length > 0 && activities.every((a) => isSnapshotDemoActivityId(a?.id))) {
    return true;
  }
  return false;
}

/**
 * Extract recent real running activities (last 14 days, newest-first, up to 30) eligible for
 * cross-app cloud load sync. Returns [] in snapshot/demo mode or for synthetic i9001xx IDs.
 */
export function extractRecentLiveRunsForSync(
  overview: { athlete?: { id?: string | null; name?: string | null } | null; activities?: ActivitySummary[] | null } | null | undefined,
  mode: 'live' | 'snapshot',
  nowMs = Date.now(),
): ActivitySummary[] {
  if (mode !== 'live' || !overview || isSnapshotOverviewData(overview, mode)) return [];
  if (!Array.isArray(overview.activities) || overview.activities.length === 0) return [];
  const cutoff14d = nowMs - 14 * 24 * 3600 * 1000;
  return overview.activities
    .filter((a) => {
      if (!a || !isRunningActivityType(a.type)) return false;
      if (isSnapshotDemoActivityId(a.id)) return false;
      const ts = Date.parse(a.start_date_local || '');
      return Number.isFinite(ts) && ts >= cutoff14d;
    })
    .sort((a, b) => Date.parse(b.start_date_local || '') - Date.parse(a.start_date_local || ''))
    .slice(0, 30);
}

function isDemoSnapshotGoal(goal: unknown): boolean {
  if (!isPlainObject(goal)) return false;
  const distance = String(goal.distance || '').trim().toLowerCase();
  const targetLabel = String(goal.targetLabel || '').trim();
  const horizon = String(goal.horizon || '').trim().toLowerCase();
  if (distance === '10 km' && targetLabel === '39:50' && (!horizon || horizon === 'spring road block')) {
    return true;
  }
  if (distance === 'half marathon' && targetLabel === '1:28:00' && (!horizon || horizon === 'autumn peak')) {
    return true;
  }
  return false;
}

/**
 * Returns true when a CoachProfile is the untouched synthetic "Alex Rivera" Chamonix seed profile.
 */
export function isDemoBiegatakProfile(profile: unknown): boolean {
  if (!isPlainObject(profile)) return false;
  const name = String(profile.athleteName || '').trim().toLowerCase();
  if (name !== SNAPSHOT_DEMO_ATHLETE_NAME) return false;

  const abilities = isPlainObject(profile.abilities) ? profile.abilities : null;
  if (
    abilities &&
    (abilities.updatedAt ||
      abilities.recentRaceDistanceKm ||
      abilities.recentRaceTimeSec ||
      abilities.weeklyKmCap ||
      abilities.maxLongRunKm)
  ) {
    return false;
  }

  const locationName = isPlainObject(profile.location) ? String(profile.location.name || '').trim().toLowerCase() : '';
  if (locationName && locationName !== 'chamonix valley') return false;

  const weekendRunTime = isPlainObject(profile.schedule) ? String(profile.schedule.weekendRunTime || '').trim() : '';
  if (weekendRunTime && weekendRunTime !== '09:30') return false;

  const goals = Array.isArray(profile.goals) ? profile.goals : [];
  if (goals.length > 0 && !goals.every(isDemoSnapshotGoal)) return false;

  return true;
}

function clampScore(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function toMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

export interface RunRpeOverrideInput {
  rpe?: number | null;
  durationMin?: number | null;
  rpeSource?: 'athlete' | 'planned' | 'derived';
  updatedAt?: number;
}

/**
 * Normalize a BiegaTak running activity into the shared training_load_events schema.
 */
export function normalizeRunActivityToLoadEvent(
  act: ActivitySummary,
  override?: RunRpeOverrideInput | null,
): CrossAppLoadEvent {
  const occurredAt = act.start_date_local.includes('T')
    ? (act.start_date_local.endsWith('Z') ? act.start_date_local : `${act.start_date_local}Z`)
    : `${act.start_date_local}T12:00:00Z`;
  const localDate = act.start_date_local.slice(0, 10);
  const overrideDur = Number(override?.durationMin);
  const durationMin =
    Number.isFinite(overrideDur) && overrideDur >= 1 && overrideDur <= 1440
      ? Math.round(overrideDur)
      : Math.max(1, Math.round((act.moving_time ?? 0) / 60));
  const distanceKm = Number(((act.distance ?? 0) / 1000).toFixed(2));
  const elevationGainM = Math.round(act.total_elevation_gain ?? 0);
  const loadScore = Math.round((act.icu_training_load ?? durationMin * 1.1) * 10) / 10;

  const lowerName = (act.name || '').toLowerCase();
  const isTrail = act.type === 'TrailRun' || elevationGainM >= 250;
  const isLong = distanceKm >= 16 || durationMin >= 75;
  const isIntervals = /interval|vo2|400|800|1000|track|fartlek|reps/.test(lowerName);
  const isThreshold = /threshold|tempo|cruise|lactate|sub-?t/.test(lowerName);

  const modality = isTrail
    ? 'trail_run'
    : isIntervals
      ? 'run_intervals'
      : isThreshold
        ? 'run_threshold'
        : isLong
          ? 'run_long'
          : 'run_easy';

  const overrideRpe = Number(override?.rpe);
  const icuRpe = Number(act.perceived_exertion);
  let rpe: number;
  let rpeSource: 'athlete' | 'derived';
  if (Number.isFinite(overrideRpe) && overrideRpe >= 1 && overrideRpe <= 10) {
    rpe = Math.round(overrideRpe * 10) / 10;
    rpeSource = 'athlete';
  } else if (Number.isFinite(icuRpe) && icuRpe >= 1 && icuRpe <= 10) {
    rpe = Math.round(icuRpe * 10) / 10;
    rpeSource = 'athlete';
  } else {
    rpe = isIntervals ? 8.5 : isThreshold ? 8 : isLong ? 7.5 : 5.5;
    rpeSource = 'derived';
  }
  const lowerBodyLoad = clampScore(
    (distanceKm * 2.8 + elevationGainM * 0.06 + (isIntervals || isThreshold ? 22 : 8)),
  );
  const cardioLoad = clampScore(
    (loadScore * 0.65 + (isIntervals || isThreshold ? 25 : 10)),
  );

  return {
    sourceApp: 'biegatak',
    externalEventId: String(act.id),
    occurredAt,
    localDate,
    durationMin,
    modality,
    rpe,
    loadScore,
    lowerBodyLoad,
    upperBodyLoad: 0,
    fingerLoad: 0,
    cardioLoad,
    distanceKm,
    elevationGainM,
    soreness: {},
    summary: `${distanceKm} km ${modality.replace('_', ' ')}${elevationGainM >= 100 ? ` (+${elevationGainM}m)` : ''} in ${durationMin}m (load ${loadScore})`,
    metadata: {
      name: act.name,
      avgHr: act.average_heartrate ?? null,
      origin: 'sync',
      rpeSource,
    },
  };
}

/**
 * Evaluate recent runs (<36h) and emit prioritized peer coach notes for Fieldwork.
 */
export function evaluateRunningHandoffNotes(
  activities: ActivitySummary[],
  nowMs = Date.now(),
): Array<{
  fromApp: 'biegatak';
  toApp: 'fieldwork' | 'cruxlab';
  category: CrossAppPeerNote['category'];
  priority: CrossAppPeerNote['priority'];
  message: string;
  context: Record<string, unknown>;
  dedupeKey: string;
  ttlHours: number;
}> {
  const cutoffMs = nowMs - 36 * 3600 * 1000;
  const notes: Array<any> = [];

  for (const act of activities) {
    if (!isRunningActivityType(act.type)) continue;
    if (isSnapshotDemoActivityId(act.id)) continue;
    const ev = normalizeRunActivityToLoadEvent(act);
    const ts = Date.parse(ev.occurredAt || '');
    const lowerBody = ev.lowerBodyLoad ?? 0;
    if (!Number.isFinite(ts) || ts < cutoffMs || ts > nowMs + 6 * 3600 * 1000) continue;

    if (
      (ev.distanceKm ?? 0) >= 16 ||
      (ev.elevationGainM ?? 0) >= 400 ||
      lowerBody >= 70 ||
      ev.modality === 'run_intervals' ||
      ev.modality === 'run_threshold'
    ) {
      notes.push({
        fromApp: 'biegatak',
        toApp: 'fieldwork',
        category: 'fatigue_warning',
        priority: (ev.distanceKm ?? 0) >= 18 || (ev.elevationGainM ?? 0) >= 450 || lowerBody >= 80 ? 'high' : 'medium',
        message: `BiegaTak logged ${ev.distanceKm ?? 0} km (${ev.modality.replace('_', ' ')}${ev.elevationGainM ? `, +${ev.elevationGainM}m` : ''}) on ${ev.localDate}. Trim heavy lower-body strength volume for 24–48h.`,
        context: {
          activityId: act.id,
          distanceKm: ev.distanceKm,
          elevationGainM: ev.elevationGainM,
          lowerBodyLoad: lowerBody,
        },
        dedupeKey: `bt-run-${act.id}`,
        ttlHours: 48,
      });
    }

    if ((ev.distanceKm ?? 0) >= 18 || (ev.elevationGainM ?? 0) >= 450 || lowerBody >= 80) {
      notes.push({
        fromApp: 'biegatak',
        toApp: 'cruxlab',
        category: 'volume_adjustment',
        priority: 'medium',
        message: `BiegaTak logged a high-strain run (${ev.distanceKm ?? 0} km${ev.elevationGainM ? `, +${ev.elevationGainM}m` : ''}) on ${ev.localDate}. Account for systemic CNS fatigue in CruxLab.`,
        context: {
          activityId: act.id,
          distanceKm: ev.distanceKm,
          elevationGainM: ev.elevationGainM,
          lowerBodyLoad: lowerBody,
        },
        dedupeKey: `bt-run-cl-${act.id}`,
        ttlHours: 48,
      });
    }
  }

  return notes.slice(0, 6);
}

/**
 * Merge synced Fieldwork & CruxLab load and active peer notes into BiegaTak's ReadinessSnapshot.
 */
export function applyCrossAppToReadiness(
  readiness: ReadinessSnapshot,
  crossApp: CrossAppContextSummary | null | undefined,
  nowMs = Date.now(),
): ReadinessSnapshot {
  if (!crossApp) return readiness;

  const peerLoad = Array.isArray(crossApp.peerLoad)
    ? crossApp.peerLoad
    : Array.isArray(crossApp.recentLoad)
      ? crossApp.recentLoad.filter((e) => (e.source_app ?? e.sourceApp) !== 'biegatak')
      : [];

  const cutoff48h = nowMs - 48 * 3600 * 1000;
  const existingKeys = new Set(
    (readiness.recentCrossTraining48h || []).map(
      (c) => `${c.date}|${c.name.toLowerCase()}`,
    ),
  );

  const mergedCross = [...(readiness.recentCrossTraining48h || [])];
  let heavyLegs48h = false;
  let heavyClimb48h = false;

  for (const ev of peerLoad) {
    const source = ev.source_app ?? ev.sourceApp ?? 'fieldwork';
    const occurredStr = ev.occurred_at ?? ev.occurredAt ?? '';
    const ts = Date.parse(occurredStr);
    if (!Number.isFinite(ts) || ts < cutoff48h || ts > nowMs + 6 * 3600 * 1000) continue;

    const localDate = ev.local_date ?? ev.localDate ?? occurredStr.slice(0, 10);
    const isCrux = source === 'cruxlab';
    const label = isCrux ? `CruxLab: ${ev.modality || 'climbing'}` : `Fieldwork: ${ev.modality || 'strength'}`;
    const dedupe = `${localDate}|${label.toLowerCase()}`;
    const lowerLoad = Number(ev.lower_body_load ?? ev.lowerBodyLoad ?? 0);
    const loadScore = Number(ev.load_score ?? ev.loadScore ?? 45);
    const rpe = Number(ev.rpe ?? 0);
    if (!isCrux && lowerLoad >= 60) heavyLegs48h = true;
    if (isCrux && (loadScore >= 850 || rpe >= 8.5)) heavyClimb48h = true;

    if (!existingKeys.has(dedupe)) {
      existingKeys.add(dedupe);
      mergedCross.push({
        id: `${isCrux ? 'cl' : 'fw'}-${ev.external_event_id ?? ev.externalEventId ?? localDate}`,
        date: localDate,
        type:
          isCrux || ev.modality === 'fingerboard' || ev.modality === 'climbing_strength'
            ? 'RockClimbing'
            : 'WeightTraining',
        name: ev.summary || label,
        hoursAgo: Math.max(1, Math.round((nowMs - ts) / 3600000)),
        load: Math.round(loadScore),
      });
    }
  }

  const activeNotes = Array.isArray(crossApp.activePeerNotes) ? crossApp.activePeerNotes : [];
  const highNote = activeNotes.find(
    (n) => n.priority === 'high' && (n.category === 'fatigue_warning' || n.category === 'injury_caution'),
  );

  let verdict = readiness.verdict;
  const reasons = [...(readiness.reasons || [])];
  let recommendation = readiness.recommendation;

  if (heavyLegs48h || heavyClimb48h || highNote) {
    if (verdict === 'GREEN') verdict = 'AMBER';
    if (highNote) {
      const senderLabel = highNote.from_app === 'cruxlab' ? 'CruxLab' : 'Fieldwork';
      reasons.unshift(`${senderLabel} Coach Note: ${highNote.message}`);
    } else if (heavyLegs48h) {
      reasons.unshift('Fieldwork logged heavy lower-body strength within 48h — keep today easy (≤151 bpm).');
    } else if (heavyClimb48h) {
      reasons.unshift('CruxLab logged high systemic climbing strain within 48h — keep today easy (≤151 bpm).');
    }
    recommendation =
      'Cross-app fatigue detected from peer coaching labs. Favor easy aerobic running (≤151 bpm) or allow extra recovery before quality.';
  }

  return {
    ...readiness,
    verdict,
    reasons,
    recommendation,
    recentCrossTraining48h: mergedCross,
  };
}

function mergeTombstones(
  localMap: Record<string, number> = {},
  remoteMap: Record<string, number> = {},
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, ts] of [...Object.entries(remoteMap), ...Object.entries(localMap)]) {
    const t = toMs(ts);
    if (t > (out[id] || 0)) out[id] = t;
  }
  return out;
}

/**
 * Deterministic conflict-safe merge for BiegaTak cloud sync (strips secrets defensively).
 */
export function mergeBiegatakLocalAndRemote(localRaw: any, remoteRaw: any): any {
  const strip = (s: any) => {
    if (!isPlainObject(s)) return {};
    const c = structuredClone(s);
    if (isPlainObject(c.runtimeConfig)) {
      delete c.runtimeConfig.deepseekApiKey;
      delete c.runtimeConfig.geminiApiKey;
      delete c.runtimeConfig.maptilerKey;
      delete c.runtimeConfig.backendToken;
    }
    return c;
  };

  const local = strip(localRaw);
  const remote = strip(remoteRaw);
  if (!Object.keys(remote).length) return local;
  if (!Object.keys(local).length) return remote;

  const localCoach = isPlainObject(local.coachStore) ? local.coachStore : {};
  const remoteCoach = isPlainObject(remote.coachStore) ? remote.coachStore : {};
  const deletedThreads = mergeTombstones(localCoach.deletedThreadIds, remoteCoach.deletedThreadIds);
  const deletedMemories = mergeTombstones(localCoach.deletedMemoryIds, remoteCoach.deletedMemoryIds);

  const threadMap = new Map<string, any>();
  for (const t of [...(remoteCoach.threads || []), ...(localCoach.threads || [])]) {
    if (!isPlainObject(t) || !t.id) continue;
    const delTs = deletedThreads[t.id] || 0;
    const updTs = toMs(t.updatedAt || t.createdAt);
    if (delTs > updTs) continue;
    const prev = threadMap.get(t.id);
    if (!prev || updTs >= toMs(prev.updatedAt || prev.createdAt)) {
      threadMap.set(t.id, t);
    }
  }
  const threads = [...threadMap.values()].sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));

  const messagesByThread: Record<string, any[]> = {};
  for (const thr of threads) {
    const byKey = new Map<string, any>();
    for (const m of [
      ...(remoteCoach.messagesByThread?.[thr.id] || []),
      ...(localCoach.messagesByThread?.[thr.id] || []),
    ]) {
      if (!isPlainObject(m)) continue;
      const key = m.clientId
        ? String(m.clientId)
        : `${m.createdAt ?? ''}|${m.role ?? ''}|${String(m.content || '').slice(0, 48)}`;
      if (!byKey.has(key)) byKey.set(key, m);
    }
    messagesByThread[thr.id] = [...byKey.values()].sort(
      (a, b) => toMs(a.createdAt) - toMs(b.createdAt) || Number(a.id || 0) - Number(b.id || 0),
    );
  }

  const memMap = new Map<string, any>();
  for (const m of [...(remoteCoach.memories || []), ...(localCoach.memories || [])]) {
    if (!isPlainObject(m)) continue;
    if ((deletedMemories[String(m.id ?? '')] || 0) > toMs(m.createdAt)) continue;
    const key = `${m.category || ''}|${String(m.fact || '').trim().toLowerCase()}`;
    if (!memMap.has(key)) memMap.set(key, m);
  }

  const actionsById: Record<string, any> = { ...(remoteCoach.actionsById || {}) };
  for (const [id, act] of Object.entries(localCoach.actionsById || {})) {
    const prev = actionsById[id];
    if (!prev) {
      actionsById[id] = act;
      continue;
    }
    const prevDone = prev.status !== 'pending';
    const nextDone = (act as any).status !== 'pending';
    if (
      (nextDone && !prevDone) ||
      (nextDone === prevDone &&
        toMs((act as any).resolvedAt || (act as any).createdAt) >= toMs(prev.resolvedAt || prev.createdAt))
    ) {
      actionsById[id] = act;
    }
  }

  const localSectionTs = isPlainObject(local.sectionTimestamps) ? local.sectionTimestamps : {};
  const remoteSectionTs = isPlainObject(remote.sectionTimestamps) ? remote.sectionTimestamps : {};
  const localTs = toMs(local.updatedAt);
  const remoteTs = toMs(remote.updatedAt);
  const lTs = (k: string) => toMs(localSectionTs[k]) || localTs;
  const rTs = (k: string) => toMs(remoteSectionTs[k]) || remoteTs;

  const localProfile =
    isPlainObject(localCoach.profile) && !isDemoBiegatakProfile(localCoach.profile)
      ? localCoach.profile
      : undefined;
  const remoteProfile =
    isPlainObject(remoteCoach.profile) && !isDemoBiegatakProfile(remoteCoach.profile)
      ? remoteCoach.profile
      : undefined;

  let mergedProfile: any = undefined;
  if (localProfile && remoteProfile) {
    const localProfTs = lTs('coachProfile');
    const remoteProfTs = rTs('coachProfile');
    const pickLocalProfile = localProfTs > 0 && localProfTs >= remoteProfTs;
    const chosen = pickLocalProfile ? localProfile : remoteProfile;
    const other = pickLocalProfile ? remoteProfile : localProfile;
    const chosenNameIsDemo = String(chosen.athleteName || '').trim().toLowerCase() === SNAPSHOT_DEMO_ATHLETE_NAME;
    const otherName = String(other.athleteName || '').trim();
    mergedProfile = {
      ...chosen,
      ...(chosenNameIsDemo && otherName && otherName.toLowerCase() !== SNAPSHOT_DEMO_ATHLETE_NAME
        ? { athleteName: otherName }
        : {}),
      ...(chosen.abilities === undefined && other.abilities !== undefined
        ? { abilities: other.abilities }
        : {}),
      ...(chosen.goals === undefined && other.goals !== undefined
        ? { goals: other.goals }
        : {}),
    };
  } else {
    mergedProfile = localProfile || remoteProfile;
  }

  const localPlan = isPlainObject(localCoach.orchestratedPlan) ? localCoach.orchestratedPlan : null;
  const remotePlan = isPlainObject(remoteCoach.orchestratedPlan) ? remoteCoach.orchestratedPlan : null;
  const localPlanTs = localPlan ? toMs(localPlan.updatedAt || localPlan.syncedAt) : 0;
  const remotePlanTs = remotePlan ? toMs(remotePlan.updatedAt || remotePlan.syncedAt) : 0;
  const clearedTs = Math.max(
    toMs(localCoach.orchestratedPlanClearedAt),
    toMs(remoteCoach.orchestratedPlanClearedAt),
  );
  const candidatePlan =
    localPlan && remotePlan
      ? (localPlanTs >= remotePlanTs ? localPlan : remotePlan)
      : (localPlan || remotePlan || null);
  const candidatePlanTs = Math.max(localPlanTs, remotePlanTs);
  const orchestratedPlan =
    candidatePlan && clearedTs > candidatePlanTs ? null : candidatePlan;

  const mergedSectionTs: Record<string, number> = {};
  for (const k of new Set([...Object.keys(localSectionTs), ...Object.keys(remoteSectionTs)])) {
    mergedSectionTs[k] = Math.max(toMs(localSectionTs[k]), toMs(remoteSectionTs[k]));
  }

  const useLocalRuntime = lTs('runtimeConfig') > 0 && lTs('runtimeConfig') >= rTs('runtimeConfig');
  const useLocalView = lTs('viewConfig') > 0 && lTs('viewConfig') >= rTs('viewConfig');

  const localRpeOverrides = isPlainObject(localCoach.activityRpeOverrides)
    ? localCoach.activityRpeOverrides
    : {};
  const remoteRpeOverrides = isPlainObject(remoteCoach.activityRpeOverrides)
    ? remoteCoach.activityRpeOverrides
    : {};
  const mergedRpeOverrides: Record<string, any> = {};
  for (const actId of new Set([...Object.keys(remoteRpeOverrides), ...Object.keys(localRpeOverrides)])) {
    const lOv = localRpeOverrides[actId];
    const rOv = remoteRpeOverrides[actId];
    if (lOv && rOv) {
      mergedRpeOverrides[actId] = toMs(lOv.updatedAt) >= toMs(rOv.updatedAt) ? lOv : rOv;
    } else if (lOv || rOv) {
      mergedRpeOverrides[actId] = lOv || rOv;
    }
  }

  return {
    app: 'biegatak',
    updatedAt: Math.max(localTs, remoteTs, 1),
    ...(Object.keys(mergedSectionTs).length > 0 ? { sectionTimestamps: mergedSectionTs } : {}),
    runtimeConfig: useLocalRuntime
      ? local.runtimeConfig || remote.runtimeConfig
      : remote.runtimeConfig || local.runtimeConfig,
    viewConfig: useLocalView
      ? local.viewConfig || remote.viewConfig
      : remote.viewConfig || local.viewConfig,
    coachStore: {
      todayAnchor:
        String(localCoach.todayAnchor || '') >= String(remoteCoach.todayAnchor || '')
          ? localCoach.todayAnchor
          : remoteCoach.todayAnchor,
      ...(mergedProfile !== undefined ? { profile: mergedProfile } : {}),
      memories: [...memMap.values()],
      threads,
      messagesByThread,
      actionsById,
      orchestratedPlan,
      ...(clearedTs > 0 ? { orchestratedPlanClearedAt: clearedTs } : {}),
      shoeOverrides: {
        activityOverrides: {
          ...(remoteCoach.shoeOverrides?.activityOverrides || {}),
          ...(localCoach.shoeOverrides?.activityOverrides || {}),
        },
        dateOverrides: {
          ...(remoteCoach.shoeOverrides?.dateOverrides || {}),
          ...(localCoach.shoeOverrides?.dateOverrides || {}),
        },
      },
      ...(Object.keys(mergedRpeOverrides).length > 0
        ? { activityRpeOverrides: mergedRpeOverrides }
        : {}),
      deletedThreadIds: deletedThreads,
      deletedMemoryIds: deletedMemories,
      nextMemoryId: Math.max(Number(localCoach.nextMemoryId || 100), Number(remoteCoach.nextMemoryId || 100)),
      nextMessageId: Math.max(Number(localCoach.nextMessageId || 100), Number(remoteCoach.nextMessageId || 100)),
    },
  };
}
