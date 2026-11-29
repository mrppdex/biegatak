export interface RawStream {
  type: string;
  data: any[];
  data2?: any[];
}

export interface StreamPoint {
  i: number;
  t: number; // seconds
  d: number; // meters
  lat: number | null;
  lng: number | null;
  alt: number | null;
  speed: number | null; // m/s
  gapSpeed: number | null; // m/s
  hr: number | null;
  hrZone: number | null;
  paceZone: number | null;
  cadence: number | null; // full spm
  stride: number | null; // meters
  watts: number | null;
  grade: number | null; // %
  windSpeed: number | null; // m/s
  windGust: number | null; // m/s
  windDeg: number | null; // deg (0-360 meteorological blowing FROM)
  headwind: number | null; // m/s (+ headwind, - tailwind)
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
  pinCoord: [number, number] | null; // [lng, lat]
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
  targetMin: number | null; // secs/km or bpm or watts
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

// Minetti-inspired grade adjustment multiplier (matches Strava GAP curve closely)
function gradeAdjustmentFactor(gradePct: number): number {
  const g = Math.max(-25, Math.min(25, gradePct)) / 100;
  // Energy cost ratio relative to flat running (C(0) ≈ 3.6 J/kg/m)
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
  runSettings?: any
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

  const n = Math.max(time.length, distance.length, latlng.length, hr.length);
  if (n === 0) return [];

  // Choose best altitude per point and fill leading nulls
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
  // Backfill any leading nulls
  const firstValidAlt = alts.find((a) => a !== null) ?? null;
  if (firstValidAlt !== null) {
    for (let i = 0; i < n && alts[i] === null; i++) alts[i] = firstValidAlt;
  }

  // Smooth altitude with 7-point moving average for grade calculation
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
    activity?.icu_hr_zones || runSettings?.hr_zones || [140, 152, 162, 172, 180, 190, 200];
  const thresholdPace: number | undefined =
    activity?.threshold_pace || runSettings?.threshold_pace || 3.5;
  const paceZones: number[] | undefined =
    activity?.pace_zones || runSettings?.pace_zones || [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999];

  // Detect if cadence is single-foot (typical median ~75-95) vs double-foot (~150-190)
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

    // Compute grade over +/- 10 samples (~30-50m window)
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
      typeof hr[i] === 'number' && hr[i] > 30 && hr[i] < 240 ? hr[i] : null;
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
      windSpeed: null,
      windGust: null,
      windDeg: null,
      headwind: null,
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
    let hrSum = 0,
      hrCount = 0,
      maxHr: number | null = null;
    let cadSum = 0,
      cadCount = 0;
    let wattsSum = 0,
      wattsCount = 0;
    let gapSum = 0,
      gapCount = 0;
    let elevGain = 0,
      elevLoss = 0;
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

export function detectClimbs(points: StreamPoint[]): ClimbSegment[] {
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
            name: `Climb ${climbs.length + 1}`,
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

function flattenWorkoutSteps(steps: any[], lthr = 168, thresholdPace = 3.597): FlatPlannedStep[] {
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
          // Heuristic: faster pace or first step in rep pair is WORK, slower/shorter second step is RECOVERY
          kind = i === 0 ? 'WORK' : 'RECOVERY';
        }
        const rawLabel = s.text?.trim() || (repContext ? `${repContext} · ${kind === 'WORK' ? 'Interval' : 'Recovery'}` : kind === 'WARMUP' ? 'Warmup' : kind === 'COOLDOWN' ? 'Cooldown' : `Step ${out.length + 1}`);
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
  pairedEvent: any,
  points: StreamPoint[],
  activity: any,
  runSettings?: any
): PlannedStepComparison[] {
  const steps = pairedEvent?.workout_doc?.steps;
  if (!Array.isArray(steps) || steps.length === 0 || points.length < 2) return [];

  const lthr = activity?.lthr || runSettings?.lthr || 168;
  const thresholdPace = activity?.threshold_pace || runSettings?.threshold_pace || 3.597;
  const flat = flattenWorkoutSteps(steps, lthr, thresholdPace);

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

    // Ensure at least 1 sample
    if (endIdx <= startIdx) endIdx = Math.min(points.length - 1, startIdx + 1);
    cursor = endIdx;

    const actualDuration = Math.max(1, points[endIdx].t - points[startIdx].t);
    const actualDistance = Math.max(0, points[endIdx].d - points[startIdx].d);
    const actualSpeed = actualDistance > 0 ? actualDistance / actualDuration : null;
    const actualPaceSecsKm = actualSpeed && actualSpeed > 0.3 ? 1000 / actualSpeed : null;

    let hrSum = 0,
      hrCnt = 0,
      wSum = 0,
      wCnt = 0;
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
        // % of threshold speed -> convert to secs/km (higher % = faster = lower secs/km)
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
          // 5 sec/km tolerance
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

export function computeRunBadges(points: StreamPoint[], activity: any): RunBadges {
  const totalDist = points.length > 0 ? points[points.length - 1].d : activity?.distance || 0;
  const totalElev = activity?.total_elevation_gain || 0;

  // Negative split
  let firstHalfPaceSec: number | null = null;
  let secondHalfPaceSec: number | null = null;
  let negativeSplitAchieved = false;
  let deltaSec: number | null = null;

  if (points.length > 20 && totalDist >= 2000) {
    const halfD = totalDist / 2;
    let midIdx = points.findIndex((p) => p.d >= halfD);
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

  // Aerobic decoupling (Pa:HR drift)
  let decouplingPct: number | null =
    typeof activity?.decoupling === 'number' ? Number(activity.decoupling.toFixed(1)) : null;

  if (decouplingPct === null && points.length > 60) {
    // Skip first 5 min warmup if run > 20 min
    const totalT = points[points.length - 1].t - points[0].t;
    const startT = totalT > 1200 ? points[0].t + 300 : points[0].t;
    const startIdx = Math.max(0, points.findIndex((p) => p.t >= startT));
    const midIdx = Math.floor((startIdx + points.length - 1) / 2);

    const calcEF = (a: number, b: number) => {
      let spSum = 0,
        hrSum = 0,
        cnt = 0;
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

  // Best efforts within this run (sliding two-pointer window on distance)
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
      // Interpolate exact time for target distance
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

export function buildRollups(activities: any[]) {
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

    // Monday of the ISO week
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

export function extractBestEffortsFromPaceCurves(paceCurves: any, activities: any[]) {
  const targets = [
    { label: '400m', dist: 400 },
    { label: '800m', dist: 800 },
    { label: '1 km', dist: 1000 },
    { label: '1 Mile', dist: 1609.34 },
    { label: '3 km', dist: 3000 },
    { label: '5 km', dist: 5000 },
    { label: '10 km', dist: 10000 },
    { label: '15 km', dist: 15000 },
    { label: 'Half Marathon', dist: 21097.5 },
    { label: 'Marathon', dist: 42195 },
  ];

  const actMap = new Map<string, any>();
  for (const a of activities) actMap.set(a.id, a);
  if (paceCurves?.activities) {
    for (const [k, v] of Object.entries(paceCurves.activities)) {
      if (!actMap.has(k)) actMap.set(k, v);
    }
  }

  const curve = paceCurves?.list?.[0];
  const results: Array<{
    label: string;
    distance: number;
    timeSec: number;
    paceSecKm: number;
    activityId: string | null;
    activityName: string | null;
    date: string | null;
  }> = [];

  if (curve && Array.isArray(curve.distance) && Array.isArray(curve.values)) {
    const dists: number[] = curve.distance;
    const vals: number[] = curve.values;
    const actIds: string[] = curve.activity_id || [];

    for (const t of targets) {
      let bestIdx = -1;
      let bestDiff = Infinity;
      for (let i = 0; i < dists.length; i++) {
        const diff = Math.abs(dists[i] - t.dist);
        if (diff < bestDiff && diff <= t.dist * 0.03) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0 && vals[bestIdx] > 0) {
        // Intervals.icu pace-curve `values` is time in seconds (for distance >= ~100m, or if tiny check)
        // Wait: if `vals[bestIdx]` is seconds, speed = dist / val. Let's sanity check realistic running speed (1.5 - 9 m/s)
        const rawVal = vals[bestIdx];
        const exactDist = dists[bestIdx];
        let timeSec = rawVal;
        if (exactDist / rawVal > 11 && rawVal < 15) {
          // If it happens to be speed in m/s instead of seconds
          timeSec = exactDist / rawVal;
        }
        // Reject corrupt GPS spikes (faster than world record ~9.5 m/s for 400m, ~6.8 m/s for 5k)
        const speed = exactDist / timeSec;
        if (speed <= 9.5 && speed >= 1.2) {
          const aid = actIds[bestIdx] || null;
          const act = aid ? actMap.get(aid) : null;
          results.push({
            label: t.label,
            distance: t.dist,
            timeSec: Math.round((timeSec / exactDist) * t.dist),
            paceSecKm: Math.round((timeSec / exactDist) * 1000),
            activityId: aid,
            activityName: act?.name || null,
            date: act?.start_date_local?.slice(0, 10) || null,
          });
        }
      }
    }
  }

  return results;
}
