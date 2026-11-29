import type {
  ActivityBundle,
  ActivitySummary,
  CalendarEvent,
  ClimbSegment,
  PlannedStepComparison,
  RoutePolyline,
  RunBadges,
  RunSettings,
  SplitRow,
  StreamPoint,
} from '../types/intervals';

export interface RawStream {
  type: string;
  data: any[];
  data2?: any[];
}

function gradeAdjustmentFactor(gradePct: number): number {
  const g = Math.max(-25, Math.min(25, gradePct)) / 100;
  const cost =
    155.4 * Math.pow(g, 5) -
    30.4 * Math.pow(g, 4) -
    43.3 * Math.pow(g, 3) +
    46.3 * Math.pow(g, 2) +
    19.5 * g +
    3.6;
  const ratio = cost / 3.6;
  return Math.max(0.72, Math.min(2.4, ratio));
}

function getZone(value: number | null, thresholds: number[] | undefined): number | null {
  if (value == null || !thresholds || thresholds.length === 0) return null;
  for (let i = 0; i < thresholds.length; i++) {
    if (value <= thresholds[i]) return i + 1;
  }
  return thresholds.length;
}

function getPaceZone(
  speed: number | null,
  thresholdPace: number | null | undefined,
  paceZones: number[] | undefined
): number | null {
  if (speed == null || speed <= 0.4 || !thresholdPace || !paceZones || paceZones.length === 0) {
    return null;
  }
  const pct = (speed / thresholdPace) * 100;
  for (let i = 0; i < paceZones.length; i++) {
    if (pct <= paceZones[i]) return i + 1;
  }
  return paceZones.length;
}

export function buildDerivedStreams(
  rawStreams: RawStream[],
  activity: any,
  runSettings?: RunSettings | null
): StreamPoint[] {
  const map = new Map<string, any[]>();
  let latStream: any[] = [];
  let lngStream: any[] = [];
  for (const s of rawStreams) {
    if (s?.type && Array.isArray(s.data)) {
      map.set(s.type, s.data);
      if (s.type === 'latlng') {
        latStream = s.data;
        if (Array.isArray(s.data2)) lngStream = s.data2;
      }
    }
  }

  const time = map.get('time') || [];
  const distance = map.get('distance') || [];
  const latlng = map.get('latlng') || [];
  const fixedAlt = map.get('fixed_altitude') || [];
  const rawAlt = map.get('altitude') || [];
  const vel = map.get('velocity_smooth') || [];
  const hr = map.get('heartrate') || [];
  const cad = map.get('cadence') || [];
  const watts = map.get('watts') || [];
  const windSpd = map.get('wind_speed') || [];
  const windGst = map.get('wind_gust') || [];
  const windDir = map.get('wind_deg') || [];
  const headWind = map.get('headwind') || [];

  const n = Math.max(time.length, distance.length, latlng.length, hr.length);
  if (n === 0) return [];

  const alts: (number | null)[] = new Array(n).fill(null);
  let lastAlt: number | null = null;
  for (let i = 0; i < n; i++) {
    const f = typeof fixedAlt[i] === 'number' ? fixedAlt[i] : null;
    const r = typeof rawAlt[i] === 'number' ? rawAlt[i] : null;
    const v = f ?? r;
    if (v !== null && Number.isFinite(v)) {
      alts[i] = v;
      lastAlt = v;
    } else if (lastAlt !== null) {
      alts[i] = lastAlt;
    }
  }
  const firstValidAlt = alts.find((a) => a !== null) ?? null;
  if (firstValidAlt !== null) {
    for (let i = 0; i < n && alts[i] === null; i++) alts[i] = firstValidAlt;
  }

  const smoothAlt: (number | null)[] = new Array(n).fill(null);
  const win = 5;
  for (let i = 0; i < n; i++) {
    if (alts[i] === null) continue;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) {
      if (alts[j] !== null) {
        sum += alts[j]!;
        count++;
      }
    }
    smoothAlt[i] = count > 0 ? sum / count : alts[i];
  }

  const hrZones: number[] | undefined =
    activity?.icu_hr_zones || runSettings?.hr_zones || [139, 151, 161, 168, 176, 184, 190];
  const thresholdPace: number | undefined =
    activity?.threshold_pace || runSettings?.threshold_pace || 3.82;
  const paceZones: number[] | undefined =
    activity?.pace_zones || runSettings?.pace_zones || [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999];

  const validCads = cad.filter((c) => typeof c === 'number' && c > 20);
  const avgRawCad =
    validCads.length > 0
      ? validCads.reduce((a: number, b: number) => a + b, 0) / validCads.length
      : 0;
  const cadMultiplier = avgRawCad > 0 && avgRawCad < 120 ? 2 : 1;

  const points: StreamPoint[] = new Array(n);
  let lastDist = 0;
  let lastT = 0;

  for (let i = 0; i < n; i++) {
    const t = typeof time[i] === 'number' ? time[i] : lastT + 1;
    lastT = t;
    const d = typeof distance[i] === 'number' ? distance[i] : lastDist;
    lastDist = d;

    let lat: number | null = null;
    let lng: number | null = null;
    const ll = latlng[i];
    if (Array.isArray(ll) && ll.length >= 2) {
      lat = typeof ll[0] === 'number' && Number.isFinite(ll[0]) ? ll[0] : null;
      lng = typeof ll[1] === 'number' && Number.isFinite(ll[1]) ? ll[1] : null;
    } else if (typeof latStream[i] === 'number' && typeof lngStream[i] === 'number') {
      lat = Number.isFinite(latStream[i]) ? latStream[i] : null;
      lng = Number.isFinite(lngStream[i]) ? lngStream[i] : null;
    }

    let grade: number | null = null;
    const prevIdx = Math.max(0, i - 8);
    const nextIdx = Math.min(n - 1, i + 8);
    const dPrev = typeof distance[prevIdx] === 'number' ? distance[prevIdx] : d;
    const dNext = typeof distance[nextIdx] === 'number' ? distance[nextIdx] : d;
    const dd = dNext - dPrev;
    if (dd >= 12 && smoothAlt[prevIdx] !== null && smoothAlt[nextIdx] !== null) {
      const da = smoothAlt[nextIdx]! - smoothAlt[prevIdx]!;
      grade = Math.max(-30, Math.min(30, (da / dd) * 100));
    } else if (smoothAlt[i] !== null) {
      grade = 0;
    }

    let speed: number | null =
      typeof vel[i] === 'number' && Number.isFinite(vel[i]) ? vel[i] : null;
    if (speed === null && i > 0) {
      const dt = t - (typeof time[i - 1] === 'number' ? time[i - 1] : t - 1);
      const stepD = d - (typeof distance[i - 1] === 'number' ? distance[i - 1] : d);
      if (dt > 0) speed = Math.max(0, Math.min(10, stepD / dt));
    }

    const gapSpeed =
      speed !== null && speed > 0.3 && grade !== null
        ? speed * Math.sqrt(gradeAdjustmentFactor(grade))
        : speed;

    const hrVal =
      typeof hr[i] === 'number' && hr[i] > 30 && hr[i] < 240 ? Math.round(hr[i]) : null;
    const cadVal =
      typeof cad[i] === 'number' && cad[i] > 10 ? Math.round(cad[i] * cadMultiplier) : null;
    const wattsVal =
      typeof watts[i] === 'number' && watts[i] >= 0 ? Math.round(watts[i]) : null;
    const strideVal =
      speed !== null && speed > 0.5 && cadVal !== null && cadVal > 60
        ? Number(((speed * 60) / cadVal).toFixed(2))
        : null;

    points[i] = {
      i,
      t,
      d,
      lat,
      lng,
      alt: alts[i] !== null ? Number(alts[i]!.toFixed(1)) : null,
      speed: speed !== null ? Number(speed.toFixed(3)) : null,
      gapSpeed: gapSpeed !== null ? Number(gapSpeed.toFixed(3)) : null,
      hr: hrVal,
      hrZone: getZone(hrVal, hrZones),
      paceZone: getPaceZone(gapSpeed ?? speed, thresholdPace, paceZones),
      cadence: cadVal,
      stride: strideVal,
      watts: wattsVal,
      grade: grade !== null ? Number(grade.toFixed(1)) : null,
      windSpeed: typeof windSpd[i] === 'number' ? Number(windSpd[i].toFixed(1)) : null,
      windGust: typeof windGst[i] === 'number' ? Number(windGst[i].toFixed(1)) : null,
      windDeg: typeof windDir[i] === 'number' ? Math.round(windDir[i]) : null,
      headwind: typeof headWind[i] === 'number' ? Number(headWind[i].toFixed(1)) : null,
    };
  }

  return points;
}

export function computeSplits(points: StreamPoint[], splitMeters = 1000): SplitRow[] {
  if (points.length < 2) return [];
  const splits: SplitRow[] = [];
  let startIdx = 0;
  let nextTarget = splitMeters;
  let splitNum = 1;

  const finalizeSplit = (sIdx: number, eIdx: number, num: number, isPartial: boolean) => {
    const startP = points[sIdx];
    const endP = points[eIdx];
    const dist = Math.max(1, endP.d - startP.d);
    const dur = Math.max(1, endP.t - startP.t);
    let hrSum = 0;
    let hrCount = 0;
    let maxHr: number | null = null;
    let cadSum = 0;
    let cadCount = 0;
    let wattsSum = 0;
    let wattsCount = 0;
    let gapSum = 0;
    let gapCount = 0;
    let elevGain = 0;
    let elevLoss = 0;
    let prevAlt: number | null = null;

    for (let i = sIdx; i <= eIdx; i++) {
      const p = points[i];
      if (p.hr !== null) {
        hrSum += p.hr;
        hrCount++;
        if (maxHr === null || p.hr > maxHr) maxHr = p.hr;
      }
      if (p.cadence !== null) {
        cadSum += p.cadence;
        cadCount++;
      }
      if (p.watts !== null && p.watts > 0) {
        wattsSum += p.watts;
        wattsCount++;
      }
      if (p.gapSpeed !== null && p.gapSpeed > 0.3) {
        gapSum += p.gapSpeed;
        gapCount++;
      }
      if (p.alt !== null) {
        if (prevAlt !== null) {
          const diff = p.alt - prevAlt;
          if (diff > 0.35) elevGain += diff;
          else if (diff < -0.35) elevLoss += Math.abs(diff);
        }
        prevAlt = p.alt;
      }
    }

    let pinCoord: [number, number] | null = null;
    for (let k = eIdx; k >= sIdx; k--) {
      if (points[k].lng !== null && points[k].lat !== null) {
        pinCoord = [points[k].lng!, points[k].lat!];
        break;
      }
    }

    const avgSpeed = dist / dur;
    const altDelta =
      endP.alt !== null && startP.alt !== null ? endP.alt - startP.alt : elevGain - elevLoss;

    splits.push({
      index: num,
      label: isPartial
        ? `${(dist / (splitMeters === 1000 ? 1000 : 1609.344)).toFixed(2)}`
        : `${num}`,
      startIndex: sIdx,
      endIndex: eIdx,
      distance: Number(dist.toFixed(1)),
      duration: Math.round(dur),
      avgSpeed: Number(avgSpeed.toFixed(3)),
      gapSpeed: Number((gapCount > 0 ? gapSum / gapCount : avgSpeed).toFixed(3)),
      avgHr: hrCount > 0 ? Math.round(hrSum / hrCount) : null,
      maxHr,
      elevGain: Math.round(elevGain),
      elevLoss: Math.round(elevLoss),
      avgCadence: cadCount > 0 ? Math.round(cadSum / cadCount) : null,
      avgWatts: wattsCount > 0 ? Math.round(wattsSum / wattsCount) : null,
      avgGrade: Number(((altDelta / dist) * 100).toFixed(1)),
      pinCoord,
    });
  };

  for (let i = 1; i < points.length; i++) {
    if (points[i].d >= nextTarget) {
      finalizeSplit(startIdx, i, splitNum, false);
      startIdx = i;
      splitNum++;
      nextTarget += splitMeters;
    }
  }

  const remaining = points[points.length - 1].d - points[startIdx].d;
  if (remaining > 80) {
    finalizeSplit(startIdx, points.length - 1, splitNum, true);
  }

  return splits;
}

export function detectClimbs(points: StreamPoint[], climbLabels?: string[]): ClimbSegment[] {
  if (points.length < 30) return [];
  const climbs: ClimbSegment[] = [];
  let inClimb = false;
  let climbStart = 0;
  let peakIdx = 0;
  let peakAlt = -Infinity;
  let startAlt = 0;
  let dipSincePeak = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.alt === null) continue;
    const g = p.grade ?? 0;

    if (!inClimb) {
      if (g >= 2.0) {
        inClimb = true;
        climbStart = i;
        startAlt = p.alt;
        peakIdx = i;
        peakAlt = p.alt;
        dipSincePeak = 0;
      }
    } else {
      if (p.alt > peakAlt) {
        peakAlt = p.alt;
        peakIdx = i;
        dipSincePeak = 0;
      } else {
        dipSincePeak = peakAlt - p.alt;
      }

      const endClimb = dipSincePeak > 6 || (g < -1.0 && peakAlt - startAlt > 8) || i === points.length - 1;
      if (endClimb) {
        const gain = peakAlt - startAlt;
        const dist = points[peakIdx].d - points[climbStart].d;
        const dur = Math.max(1, points[peakIdx].t - points[climbStart].t);
        const avgGrade = dist > 0 ? (gain / dist) * 100 : 0;

        if (gain >= 12 && dist >= 180 && avgGrade >= 2.0) {
          let maxGrade = avgGrade;
          for (let k = climbStart; k <= peakIdx; k++) {
            if ((points[k].grade ?? 0) > maxGrade) maxGrade = points[k].grade!;
          }
          const startP = points[climbStart];
          const summitP = points[peakIdx];
          climbs.push({
            id: `climb-${climbs.length + 1}`,
            name: climbLabels?.[climbs.length] || `Climb ${climbs.length + 1}`,
            startIndex: climbStart,
            endIndex: peakIdx,
            summitIndex: peakIdx,
            distance: Math.round(dist),
            elevGain: Math.round(gain),
            avgGrade: Number(avgGrade.toFixed(1)),
            maxGrade: Number(maxGrade.toFixed(1)),
            duration: Math.round(dur),
            vam: Math.round((gain / dur) * 3600),
            startCoord:
              startP.lng !== null && startP.lat !== null ? [startP.lng, startP.lat] : null,
            summitCoord:
              summitP.lng !== null && summitP.lat !== null ? [summitP.lng, summitP.lat] : null,
          });
        }
        inClimb = false;
      }
    }
  }

  return climbs.sort((a, b) => b.elevGain - a.elevGain).slice(0, 8);
}

interface FlatPlannedStep {
  label: string;
  kind: PlannedStepComparison['kind'];
  duration: number | null;
  distance: number | null;
  pace?: { start?: number; end?: number; value?: number; units?: string };
  hr?: { start?: number; end?: number; value?: number; units?: string };
  power?: { start?: number; end?: number; value?: number; units?: string };
}

function flattenWorkoutSteps(steps: any[]): FlatPlannedStep[] {
  const out: FlatPlannedStep[] = [];
  const totalTop = steps.length;

  const walk = (arr: any[], repContext?: string, topIdx?: number) => {
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      if (!s) continue;
      if (Array.isArray(s.steps) && s.steps.length > 0) {
        const reps = Math.max(1, Number(s.reps) || 1);
        for (let r = 1; r <= reps; r++) {
          walk(s.steps, `Set ${r}/${reps}`, topIdx ?? i);
        }
      } else {
        const idx = topIdx ?? i;
        let kind: PlannedStepComparison['kind'] = 'STEP';
        if (!repContext && idx === 0 && totalTop > 1) kind = 'WARMUP';
        else if (!repContext && idx === totalTop - 1 && totalTop > 1) kind = 'COOLDOWN';
        else if (repContext) {
          kind = i === 0 ? 'WORK' : 'RECOVERY';
        }
        const rawLabel =
          s.text?.trim() ||
          (repContext
            ? `${repContext} · ${kind === 'WORK' ? 'Interval' : 'Recovery'}`
            : kind === 'WARMUP'
            ? 'Warmup'
            : kind === 'COOLDOWN'
            ? 'Cooldown'
            : `Step ${out.length + 1}`);
        out.push({
          label: rawLabel,
          kind,
          duration: typeof s.duration === 'number' ? s.duration : null,
          distance: typeof s.distance === 'number' ? s.distance : null,
          pace: s.pace,
          hr: s.hr,
          power: s.power,
        });
      }
    }
  };

  walk(steps);
  return out;
}

function formatPaceSec(secPerKm: number): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

export function matchPlannedWorkoutTargets(
  pairedEvent: CalendarEvent | null,
  points: StreamPoint[],
  activity: ActivitySummary,
  runSettings?: RunSettings | null
): PlannedStepComparison[] {
  const steps = pairedEvent?.workout_doc?.steps;
  if (!Array.isArray(steps) || steps.length === 0 || points.length < 2) return [];

  const lthr = activity?.lthr || runSettings?.lthr || 168;
  const thresholdPace = activity?.threshold_pace || runSettings?.threshold_pace || 3.82;
  const flat = flattenWorkoutSteps(steps);

  const results: PlannedStepComparison[] = [];
  let cursor = 0;

  for (let idx = 0; idx < flat.length; idx++) {
    const step = flat[idx];
    if (cursor >= points.length - 1) break;

    const startIdx = cursor;
    const startT = points[startIdx].t;
    const startD = points[startIdx].d;

    let endIdx = startIdx;
    if (step.distance && step.distance > 0) {
      const targetD = startD + step.distance;
      while (endIdx < points.length - 1 && points[endIdx].d < targetD) endIdx++;
    } else if (step.duration && step.duration > 0) {
      const targetT = startT + step.duration;
      while (endIdx < points.length - 1 && points[endIdx].t < targetT) endIdx++;
    } else {
      endIdx = Math.min(points.length - 1, startIdx + Math.floor(points.length / flat.length));
    }

    if (endIdx <= startIdx) endIdx = Math.min(points.length - 1, startIdx + 1);
    cursor = endIdx;

    const actualDuration = Math.max(1, points[endIdx].t - points[startIdx].t);
    const actualDistance = Math.max(0, points[endIdx].d - points[startIdx].d);
    const actualSpeed = actualDistance > 0 ? actualDistance / actualDuration : null;
    const actualPaceSecsKm = actualSpeed && actualSpeed > 0.3 ? 1000 / actualSpeed : null;

    let hrSum = 0;
    let hrCnt = 0;
    let wSum = 0;
    let wCnt = 0;
    for (let k = startIdx; k <= endIdx; k++) {
      if (points[k].hr !== null) {
        hrSum += points[k].hr!;
        hrCnt++;
      }
      if (points[k].watts !== null && points[k].watts! > 0) {
        wSum += points[k].watts!;
        wCnt++;
      }
    }
    const actualHr = hrCnt > 0 ? Math.round(hrSum / hrCnt) : null;
    const actualWatts = wCnt > 0 ? Math.round(wSum / wCnt) : null;

    let targetType: PlannedStepComparison['targetType'] = 'open';
    let targetMin: number | null = null;
    let targetMax: number | null = null;
    let targetText = 'Open effort';
    let status: PlannedStepComparison['status'] = 'INFO';

    if (step.pace) {
      targetType = 'pace';
      const u = step.pace.units || 'secs/km';
      let lo = step.pace.start ?? step.pace.value ?? null;
      let hi = step.pace.end ?? step.pace.value ?? null;
      if (u === '%pace' && lo != null && hi != null && thresholdPace > 0) {
        const fastSec = 1000 / (thresholdPace * (hi / 100));
        const slowSec = 1000 / (thresholdPace * (lo / 100));
        lo = Math.round(fastSec);
        hi = Math.round(slowSec);
      }
      if (lo != null && hi != null) {
        targetMin = Math.min(lo, hi);
        targetMax = Math.max(lo, hi);
        targetText = `${formatPaceSec(targetMin)}–${formatPaceSec(targetMax)} /km`;
        if (actualPaceSecsKm != null) {
          if (actualPaceSecsKm < targetMin - 5) status = 'FAST';
          else if (actualPaceSecsKm > targetMax + 5) status = 'SLOW';
          else status = 'HIT';
        }
      }
    } else if (step.hr) {
      targetType = 'hr';
      const u = step.hr.units || '%lthr';
      let lo = step.hr.start ?? step.hr.value ?? null;
      let hi = step.hr.end ?? step.hr.value ?? null;
      if (u === '%lthr' && lo != null && hi != null) {
        lo = Math.round((lo / 100) * lthr);
        hi = Math.round((hi / 100) * lthr);
      }
      if (lo != null && hi != null) {
        targetMin = Math.min(lo, hi);
        targetMax = Math.max(lo, hi);
        targetText = `${targetMin}–${targetMax} bpm`;
        if (actualHr != null) {
          if (actualHr > targetMax + 3) status = 'OVER';
          else if (actualHr < targetMin - 3) status = 'UNDER';
          else status = 'HIT';
        }
      }
    } else if (step.power) {
      targetType = 'power';
      targetMin = step.power.start ?? step.power.value ?? null;
      targetMax = step.power.end ?? step.power.value ?? null;
      if (targetMin != null && targetMax != null) {
        targetText = `${Math.round(targetMin)}–${Math.round(targetMax)} W`;
        if (actualWatts != null) {
          if (actualWatts > targetMax + 10) status = 'OVER';
          else if (actualWatts < targetMin - 10) status = 'UNDER';
          else status = 'HIT';
        }
      }
    }

    const startP = points[startIdx];
    results.push({
      index: idx + 1,
      label: step.label,
      kind: step.kind,
      targetType,
      targetMin,
      targetMax,
      targetText,
      plannedDuration: step.duration,
      plannedDistance: step.distance,
      actualDuration: Math.round(actualDuration),
      actualDistance: Math.round(actualDistance),
      actualSpeed: actualSpeed ? Number(actualSpeed.toFixed(3)) : null,
      actualPaceSecsKm: actualPaceSecsKm ? Math.round(actualPaceSecsKm) : null,
      actualHr,
      actualWatts,
      status,
      startIndex: startIdx,
      endIndex: endIdx,
      startCoord:
        startP.lng !== null && startP.lat !== null ? [startP.lng, startP.lat] : null,
    });
  }

  return results;
}

export function computeRunBadges(points: StreamPoint[], activity: ActivitySummary): RunBadges {
  const totalDist = points.length > 0 ? points[points.length - 1].d : activity?.distance || 0;
  const totalElev = activity?.total_elevation_gain || 0;

  let firstHalfPaceSec: number | null = null;
  let secondHalfPaceSec: number | null = null;
  let negativeSplitAchieved = false;
  let deltaSec: number | null = null;

  if (points.length > 20 && totalDist >= 2000) {
    const halfD = totalDist / 2;
    const midIdx = points.findIndex((p) => p.d >= halfD);
    if (midIdx > 5 && midIdx < points.length - 5) {
      const t1 = points[midIdx].t - points[0].t;
      const d1 = points[midIdx].d - points[0].d;
      const t2 = points[points.length - 1].t - points[midIdx].t;
      const d2 = points[points.length - 1].d - points[midIdx].d;
      if (d1 > 500 && d2 > 500 && t1 > 0 && t2 > 0) {
        firstHalfPaceSec = Math.round((t1 / d1) * 1000);
        secondHalfPaceSec = Math.round((t2 / d2) * 1000);
        deltaSec = secondHalfPaceSec - firstHalfPaceSec;
        negativeSplitAchieved = deltaSec <= -2;
      }
    }
  }

  let decouplingPct: number | null =
    typeof activity?.decoupling === 'number' ? Number(activity.decoupling.toFixed(1)) : null;

  if (decouplingPct === null && points.length > 60) {
    const totalT = points[points.length - 1].t - points[0].t;
    const startT = totalT > 1200 ? points[0].t + 300 : points[0].t;
    const startIdx = Math.max(0, points.findIndex((p) => p.t >= startT));
    const midIdx = Math.floor((startIdx + points.length - 1) / 2);

    const calcEF = (a: number, b: number) => {
      let spSum = 0;
      let hrSum = 0;
      let cnt = 0;
      for (let i = a; i <= b; i++) {
        const sp = points[i].gapSpeed ?? points[i].speed;
        const h = points[i].hr;
        if (sp && sp > 1.2 && h && h > 90) {
          spSum += sp;
          hrSum += h;
          cnt++;
        }
      }
      return cnt > 20 ? spSum / cnt / (hrSum / cnt) : null;
    };

    const ef1 = calcEF(startIdx, midIdx);
    const ef2 = calcEF(midIdx + 1, points.length - 1);
    if (ef1 && ef2 && ef1 > 0) {
      decouplingPct = Number((((ef1 - ef2) / ef1) * 100).toFixed(1));
    }
  }

  const decStatus: RunBadges['aerobicDecoupling']['status'] =
    decouplingPct === null
      ? 'UNKNOWN'
      : decouplingPct <= 3.5
      ? 'EXCELLENT'
      : decouplingPct <= 5.5
      ? 'GOOD'
      : 'DRIFT';

  const targetEfforts = [
    { label: '400m', dist: 400 },
    { label: '1 km', dist: 1000 },
    { label: '1 mi', dist: 1609.34 },
    { label: '5 km', dist: 5000 },
    { label: '10 km', dist: 10000 },
    { label: 'Half Marathon', dist: 21097.5 },
  ];
  const bestRunSegments: RunBadges['bestRunSegments'] = [];
  for (const te of targetEfforts) {
    if (totalDist < te.dist) continue;
    let bestTime = Infinity;
    let bestS = 0;
    let bestE = 0;
    let right = 0;
    for (let left = 0; left < points.length; left++) {
      while (right < points.length - 1 && points[right].d - points[left].d < te.dist) {
        right++;
      }
      const spanD = points[right].d - points[left].d;
      if (spanD < te.dist) break;
      const dt = points[right].t - points[left].t;
      const exactT = (dt / spanD) * te.dist;
      if (exactT > 20 && exactT < bestTime) {
        bestTime = exactT;
        bestS = left;
        bestE = right;
      }
    }
    if (Number.isFinite(bestTime)) {
      const mid = Math.floor((bestS + bestE) / 2);
      const mp = points[mid];
      bestRunSegments.push({
        label: te.label,
        distance: te.dist,
        timeSec: Math.round(bestTime),
        paceSecKm: Math.round((bestTime / te.dist) * 1000),
        startIndex: bestS,
        endIndex: bestE,
        midCoord: mp?.lng != null && mp?.lat != null ? [mp.lng, mp.lat] : null,
      });
    }
  }

  return {
    negativeSplit: {
      achieved: negativeSplitAchieved,
      firstHalfPaceSec,
      secondHalfPaceSec,
      deltaSec,
    },
    aerobicDecoupling: {
      percent: decouplingPct,
      status: decStatus,
    },
    bestRunSegments,
    compliance: typeof activity?.compliance === 'number' ? Math.round(activity.compliance) : null,
    elevationPerKm: totalDist > 100 ? Number(((totalElev / totalDist) * 1000).toFixed(1)) : 0,
  };
}

export function computeBounds(points: StreamPoint[]): [[number, number], [number, number]] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const p of points) {
    if (p.lng !== null && p.lat !== null) {
      if (p.lng < minLng) minLng = p.lng;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lng > maxLng) maxLng = p.lng;
      if (p.lat > maxLat) maxLat = p.lat;
    }
  }
  return Number.isFinite(minLng)
    ? [
        [minLng, minLat],
        [maxLng, maxLat],
      ]
    : null;
}

export function extractRoutePolyline(act: ActivitySummary, points: StreamPoint[]): RoutePolyline {
  const coords: [number, number][] = [];
  const step = points.length > 260 ? Math.ceil(points.length / 220) : 1;
  for (let i = 0; i < points.length; i += step) {
    const p = points[i];
    if (p.lng !== null && p.lat !== null) coords.push([p.lng, p.lat]);
  }
  const last = points[points.length - 1];
  if (last?.lng != null && last?.lat != null) {
    coords.push([last.lng, last.lat]);
  }
  return {
    activityId: act.id,
    startDateLocal: act.start_date_local,
    type: act.type,
    name: act.name,
    distance: act.distance ?? null,
    movingTime: act.moving_time ?? null,
    averageSpeed: act.average_speed ?? null,
    averageHeartrate: act.average_heartrate ?? null,
    elevationGain: act.total_elevation_gain ?? null,
    coords,
    bounds: computeBounds(points),
  };
}

export function buildRollups(activities: ActivitySummary[]) {
  const weeklyMap = new Map<
    string,
    { week: string; distance: number; elevation: number; time: number; load: number; runs: number }
  >();
  const monthlyMap = new Map<
    string,
    { month: string; distance: number; elevation: number; time: number; load: number; runs: number }
  >();

  for (const a of activities) {
    if (!a.start_date_local) continue;
    const d = new Date(a.start_date_local);
    if (Number.isNaN(d.getTime())) continue;

    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d);
    monday.setDate(diff);
    const weekKey = monday.toISOString().slice(0, 10);
    const monthKey = a.start_date_local.slice(0, 7);

    const w = weeklyMap.get(weekKey) || {
      week: weekKey,
      distance: 0,
      elevation: 0,
      time: 0,
      load: 0,
      runs: 0,
    };
    w.distance += a.distance || 0;
    w.elevation += a.total_elevation_gain || 0;
    w.time += a.moving_time || 0;
    w.load += a.icu_training_load || 0;
    w.runs += 1;
    weeklyMap.set(weekKey, w);

    const m = monthlyMap.get(monthKey) || {
      month: monthKey,
      distance: 0,
      elevation: 0,
      time: 0,
      load: 0,
      runs: 0,
    };
    m.distance += a.distance || 0;
    m.elevation += a.total_elevation_gain || 0;
    m.time += a.moving_time || 0;
    m.load += a.icu_training_load || 0;
    m.runs += 1;
    monthlyMap.set(monthKey, m);
  }

  const weekly = [...weeklyMap.values()]
    .sort((a, b) => a.week.localeCompare(b.week))
    .slice(-16);
  const monthly = [...monthlyMap.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-12);

  return { weekly, monthly };
}

export interface CorridorProfile {
  centerLat: number;
  centerLng: number;
  radiusLat: number;
  radiusLng: number;
  rotationRad: number;
  baseAlt: number;
  peakGain: number;
  climbNames?: string[];
  hasIntervals?: boolean;
  windSpeedMs?: number;
  windDeg?: number;
}

export function generateSyntheticBundle(opts: {
  activity: ActivitySummary;
  pairedEvent: CalendarEvent | null;
  runSettings: RunSettings;
  corridor: CorridorProfile;
  seedNum: number;
}): ActivityBundle {
  const { activity, pairedEvent, runSettings, corridor, seedNum } = opts;
  const totalDist = Math.max(2500, activity.distance || 8000);
  const totalTime = Math.max(900, activity.moving_time || 2400);
  const avgSpeed = totalDist / totalTime;
  const avgHr = activity.average_heartrate || 152;
  const maxHr = activity.max_heartrate || Math.min(188, avgHr + 22);
  const avgCad = activity.average_cadence || 174;
  const windBase = corridor.windSpeedMs ?? 3.4;
  const windDeg = corridor.windDeg ?? 235;

  // ~4-5s sampling so 3D replay is silky smooth while keeping memory tiny (~450-850 pts)
  const n = Math.min(860, Math.max(240, Math.round(totalTime / 4.5)));
  const dt = totalTime / (n - 1);

  const timeArr: number[] = [];
  const distArr: number[] = [];
  const latlngArr: [number, number][] = [];
  const altArr: number[] = [];
  const velArr: number[] = [];
  const hrArr: number[] = [];
  const cadArr: number[] = [];
  const wattsArr: number[] = [];
  const windSpdArr: number[] = [];
  const windGstArr: number[] = [];
  const windDegArr: number[] = [];
  const headWindArr: number[] = [];

  let cumDist = 0;
  let prevLat = corridor.centerLat;
  let prevLng = corridor.centerLng;
  const cosR = Math.cos(corridor.rotationRad);
  const sinR = Math.sin(corridor.rotationRad);

  const isTrail = activity.type === 'TrailRun' || (activity.total_elevation_gain || 0) > 200;

  for (let i = 0; i < n; i++) {
    const frac = i / (n - 1);
    const t = Math.round(i * dt);
    const theta = frac * Math.PI * 2;

    // Scenic figure-loop / ridge curve in Chamonix Valley
    const u = Math.sin(theta) + 0.22 * Math.sin(2 * theta + seedNum * 0.4);
    const v = 0.68 * (1 - Math.cos(theta)) + 0.14 * Math.sin(3 * theta);

    const rotU = u * cosR - v * sinR;
    const rotV = u * sinR + v * cosR;
    const lat = Number((corridor.centerLat + rotV * corridor.radiusLat).toFixed(6));
    const lng = Number((corridor.centerLng + rotU * corridor.radiusLng).toFixed(6));

    // Elevation profile with 1–3 clear sustained climbs so detectClimbs finds real summits
    const climbWave1 = Math.sin(Math.min(Math.PI, Math.max(0, (frac - 0.08) * 3.1))) * corridor.peakGain;
    const climbWave2 =
      isTrail
        ? Math.sin(Math.min(Math.PI, Math.max(0, (frac - 0.52) * 3.3))) * (corridor.peakGain * 0.72)
        : Math.sin(Math.min(Math.PI, Math.max(0, (frac - 0.55) * 3.0))) * (corridor.peakGain * 0.45);
    const microRipple = Math.sin(frac * Math.PI * 12 + seedNum) * 3.5;
    const alt = Number((corridor.baseAlt + Math.max(0, climbWave1 + climbWave2) + microRipple).toFixed(1));

    // Speed modulation: warmup -> work surges (if interval/tempo) -> steady negative split finish
    let speedFactor = 0.94 + 0.1 * frac; // negative split progression
    if (corridor.hasIntervals) {
      if (frac < 0.18 || frac > 0.85) speedFactor = 0.84;
      else {
        const repPhase = ((frac - 0.18) / 0.67) * 5;
        const inRep = repPhase - Math.floor(repPhase) < 0.62;
        speedFactor = inRep ? 1.18 : 0.78;
      }
    } else if (i > 0) {
      const dAlt = alt - altArr[i - 1];
      speedFactor -= Math.max(-0.14, Math.min(0.24, dAlt * 0.035));
    }
    const instSpeed = Math.max(1.8, Math.min(5.8, avgSpeed * speedFactor));

    if (i > 0) {
      cumDist += instSpeed * dt;
    }

    // Physiological HR response with realistic thermal/aerobic lag
    const targetHr =
      avgHr -
      14 * Math.exp(-frac * 7) +
      (speedFactor - 1) * 34 +
      frac * 6 +
      Math.sin(frac * 18 + seedNum) * 2.1;
    const instHr = Math.round(Math.max(108, Math.min(maxHr, targetHr)));
    const instCad = Math.round(avgCad + (speedFactor - 1) * 18 + Math.sin(frac * 20) * 1.5);
    const instWatts = Math.round((activity.icu_average_watts || 285) * (0.65 + 0.35 * speedFactor));

    // Heading & relative headwind
    const dLat = lat - prevLat;
    const dLng = lng - prevLng;
    const headingDeg = i > 0 ? ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360 : 45;
    const relRad = ((windDeg - headingDeg) * Math.PI) / 180;
    const instWind = Math.max(0.4, windBase + Math.sin(frac * Math.PI * 4) * 1.1);
    const headwind = Number((instWind * Math.cos(relRad)).toFixed(1));

    prevLat = lat;
    prevLng = lng;

    timeArr.push(t);
    distArr.push(Number(cumDist.toFixed(1)));
    latlngArr.push([lat, lng]);
    altArr.push(alt);
    velArr.push(Number(instSpeed.toFixed(3)));
    hrArr.push(instHr);
    cadArr.push(instCad);
    wattsArr.push(instWatts);
    windSpdArr.push(Number(instWind.toFixed(1)));
    windGstArr.push(Number((instWind * 1.45).toFixed(1)));
    windDegArr.push(windDeg);
    headWindArr.push(headwind);
  }

  // Rescale cumulative distance cleanly to match exact activity.distance
  const rawMaxD = distArr[distArr.length - 1] || 1;
  const distScale = totalDist / rawMaxD;
  for (let i = 0; i < distArr.length; i++) {
    distArr[i] = Number((distArr[i] * distScale).toFixed(1));
  }

  const points = buildDerivedStreams(
    [
      { type: 'time', data: timeArr },
      { type: 'distance', data: distArr },
      { type: 'latlng', data: latlngArr },
      { type: 'altitude', data: altArr },
      { type: 'velocity_smooth', data: velArr },
      { type: 'heartrate', data: hrArr },
      { type: 'cadence', data: cadArr },
      { type: 'watts', data: wattsArr },
      { type: 'wind_speed', data: windSpdArr },
      { type: 'wind_gust', data: windGstArr },
      { type: 'wind_deg', data: windDegArr },
      { type: 'headwind', data: headWindArr },
    ],
    activity,
    runSettings
  );

  const splitsKm = computeSplits(points, 1000);
  const splitsMi = computeSplits(points, 1609.344);
  const climbs = detectClimbs(points, corridor.climbNames);
  const plannedTargets = matchPlannedWorkoutTargets(pairedEvent, points, activity, runSettings);
  const badges = computeRunBadges(points, activity);
  const bounds = computeBounds(points);

  const intervals: any[] = [];
  if (plannedTargets.length > 0) {
    for (const pt of plannedTargets) {
      intervals.push({
        id: `iv-${pt.index}`,
        type: pt.kind === 'WORK' ? 'WORK' : 'RECOVERY',
        label: pt.label,
        start_index: pt.startIndex,
        end_index: pt.endIndex,
        distance: pt.actualDistance,
        moving_time: pt.actualDuration,
        average_speed: pt.actualSpeed ?? avgSpeed,
        gap: pt.actualSpeed ?? avgSpeed,
        average_heartrate: pt.actualHr,
        average_cadence: avgCad,
        startCoord: pt.startCoord,
      });
    }
  } else {
    // 3 natural thirds for easy/trail runs
    const segLen = Math.floor(points.length / 3);
    for (let s = 0; s < 3; s++) {
      const sIdx = s * segLen;
      const eIdx = s === 2 ? points.length - 1 : (s + 1) * segLen - 1;
      const d = points[eIdx].d - points[sIdx].d;
      const dtSeg = Math.max(1, points[eIdx].t - points[sIdx].t);
      const sp = d / dtSeg;
      intervals.push({
        id: `seg-${s + 1}`,
        type: s === 1 && corridor.hasIntervals ? 'WORK' : 'LAP',
        label: `Segment ${s + 1}`,
        start_index: sIdx,
        end_index: eIdx,
        distance: Math.round(d),
        moving_time: Math.round(dtSeg),
        average_speed: Number(sp.toFixed(3)),
        gap: Number(sp.toFixed(3)),
        average_heartrate: avgHr + (s - 1) * 4,
        average_cadence: avgCad,
        startCoord:
          points[sIdx].lng != null && points[sIdx].lat != null
            ? [points[sIdx].lng!, points[sIdx].lat!]
            : null,
      });
    }
  }

  return {
    activity,
    pairedEvent,
    runSettings,
    points,
    splitsKm,
    splitsMi,
    climbs,
    intervals,
    plannedTargets,
    badges,
    bounds,
    weather: {
      tempC: (activity as any).average_weather_temp ?? 11.4,
      windSpeedMs: (activity as any).average_wind_speed ?? windBase,
      source: 'snapshot',
    },
    windMeta: {
      source: 'Alpine Valley Snapshot Wind Field',
      avgWindMs: Number(windBase.toFixed(1)),
      maxGustMs: Number((windBase * 1.45).toFixed(1)),
      prevailingDeg: windDeg,
      sampleCount: points.length,
    },
  };
}
