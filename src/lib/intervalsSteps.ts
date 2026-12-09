export interface PlannedWorkoutStepView {
  label: string;
  durationText?: string;
  targetText?: string;
}

export interface IntervalsFormatOptions {
  lthr?: number | null;
  thresholdPaceMps?: number | null;
}

function formatPaceSecsPerKm(secPerKm: number): string {
  const safe = Math.max(60, Math.min(1800, Math.round(secPerKm)));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatIntervalsDuration(
  durationSec?: number | null,
  distanceM?: number | null,
): string | undefined {
  const sec = typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
    ? Math.round(durationSec)
    : 0;
  if (sec > 0) {
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) {
      const m = Math.floor(sec / 60);
      const rem = sec % 60;
      return rem === 0 ? `${m}m` : `${m}m ${rem}s`;
    }
    const h = Math.floor(sec / 3600);
    const remM = Math.round((sec % 3600) / 60);
    return remM === 0 ? `${h}h` : `${h}h ${remM}m`;
  }

  const dist = typeof distanceM === 'number' && Number.isFinite(distanceM) && distanceM > 0
    ? distanceM
    : 0;
  if (dist > 0) {
    return dist < 1000 ? `${Math.round(dist)}m` : `${(dist / 1000).toFixed(1)} km`;
  }
  return undefined;
}

export function formatIntervalsTarget(
  raw: unknown,
  kind: 'pace' | 'hr' | 'power' | 'generic' = 'generic',
  opts?: IntervalsFormatOptions,
): string | null {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[object Object]') return null;
    return trimmed;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;

  const obj = raw as Record<string, unknown>;
  const unitsRaw = typeof obj.units === 'string' ? obj.units.trim() : '';
  const u = unitsRaw.toLowerCase();
  const loNum =
    typeof obj.start === 'number' && Number.isFinite(obj.start)
      ? obj.start
      : typeof obj.value === 'number' && Number.isFinite(obj.value)
        ? obj.value
        : null;
  const hiNum =
    typeof obj.end === 'number' && Number.isFinite(obj.end)
      ? obj.end
      : typeof obj.value === 'number' && Number.isFinite(obj.value)
        ? obj.value
        : null;

  if (loNum == null && hiNum == null) return null;
  const lo = loNum ?? hiNum!;
  const hi = hiNum ?? loNum!;
  const same = Math.abs(lo - hi) < 1e-6;

  if (kind === 'pace' || u.includes('pace') || u.includes('secs/km') || u === 's/km' || u === 'm/s') {
    if (u === 'pace_zone' || u === 'zone') {
      return same ? `Pace Z${Math.round(lo)}` : `Pace Z${Math.round(Math.min(lo, hi))}–Z${Math.round(Math.max(lo, hi))}`;
    }
    if (u === '%pace') {
      const thr = opts?.thresholdPaceMps;
      if (typeof thr === 'number' && Number.isFinite(thr) && thr > 0) {
        const fastSec = 1000 / (thr * (Math.max(lo, hi) / 100));
        const slowSec = 1000 / (thr * (Math.min(lo, hi) / 100));
        return Math.abs(fastSec - slowSec) < 2
          ? `${formatPaceSecsPerKm(fastSec)}/km`
          : `${formatPaceSecsPerKm(fastSec)}–${formatPaceSecsPerKm(slowSec)}/km`;
      }
      return same ? `${Math.round(lo)}% Pace` : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}% Pace`;
    }
    if (u === 'm/s') {
      const fastSec = 1000 / Math.max(0.5, Math.max(lo, hi));
      const slowSec = 1000 / Math.max(0.5, Math.min(lo, hi));
      return same
        ? `${formatPaceSecsPerKm(fastSec)}/km`
        : `${formatPaceSecsPerKm(fastSec)}–${formatPaceSecsPerKm(slowSec)}/km`;
    }
    // secs/km or default
    const a = Math.min(lo, hi);
    const b = Math.max(lo, hi);
    return same ? `${formatPaceSecsPerKm(a)}/km` : `${formatPaceSecsPerKm(a)}–${formatPaceSecsPerKm(b)}/km`;
  }

  if (kind === 'hr' || u.includes('lthr') || u.includes('bpm') || u.includes('hr')) {
    if (u === 'hr_zone' || u === 'zone') {
      return same ? `HR Z${Math.round(lo)}` : `HR Z${Math.round(Math.min(lo, hi))}–Z${Math.round(Math.max(lo, hi))}`;
    }
    if (u === '%lthr') {
      return same
        ? `${Math.round(lo)}% LTHR`
        : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}% LTHR`;
    }
    if (u === '%hr' || u === '%max_hr' || u === '%maxhr') {
      return same
        ? `${Math.round(lo)}% Max HR`
        : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}% Max HR`;
    }
    if (u === 'bpm') {
      return same
        ? `${Math.round(lo)} bpm`
        : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))} bpm`;
    }
    return same
      ? `${Math.round(lo)}${unitsRaw ? ` ${unitsRaw}` : '% LTHR'}`
      : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}${unitsRaw ? ` ${unitsRaw}` : '% LTHR'}`;
  }

  if (kind === 'power' || u.includes('ftp') || u === 'w' || u === 'watts' || u.includes('power')) {
    if (u === 'power_zone' || u === 'zone') {
      return same ? `Power Z${Math.round(lo)}` : `Power Z${Math.round(Math.min(lo, hi))}–Z${Math.round(Math.max(lo, hi))}`;
    }
    if (u === '%ftp') {
      return same
        ? `${Math.round(lo)}% FTP`
        : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}% FTP`;
    }
    return same
      ? `${Math.round(lo)} W`
      : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))} W`;
  }

  const suffix = unitsRaw ? ` ${unitsRaw}` : '';
  return same
    ? `${Math.round(lo)}${suffix}`
    : `${Math.round(Math.min(lo, hi))}–${Math.round(Math.max(lo, hi))}${suffix}`;
}

function getStepTargetText(st: Record<string, unknown>, opts?: IntervalsFormatOptions): string | undefined {
  const parts = [
    formatIntervalsTarget(st.pace, 'pace', opts),
    formatIntervalsTarget(st.hr, 'hr', opts),
    formatIntervalsTarget(st.power, 'power', opts),
    formatIntervalsTarget(st.target, 'generic', opts),
  ].filter((v): v is string => Boolean(v));
  return parts.length > 0 ? Array.from(new Set(parts)).join(' · ') : undefined;
}

function getLeafStepLabel(st: Record<string, unknown>): string {
  const raw = st.text || st.name || st.description;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (st.warmup) return 'Warmup';
  if (st.cooldown) return 'Cooldown';
  if (st.recovery || st.rest) return 'Recovery';
  return 'Run';
}

function computeNestedStepTotals(st: Record<string, unknown>): { durationSec: number; distanceM: number } {
  if (Array.isArray(st.steps) && st.steps.length > 0) {
    const reps = Math.max(1, Number(st.reps) || 1);
    let dSec = 0;
    let dM = 0;
    for (const child of st.steps) {
      if (child && typeof child === 'object') {
        const sub = computeNestedStepTotals(child as Record<string, unknown>);
        dSec += sub.durationSec;
        dM += sub.distanceM;
      }
    }
    return { durationSec: dSec * reps, distanceM: dM * reps };
  }
  return {
    durationSec: typeof st.duration === 'number' && Number.isFinite(st.duration) ? st.duration : 0,
    distanceM: typeof st.distance === 'number' && Number.isFinite(st.distance) ? st.distance : 0,
  };
}

export function formatIntervalsWorkoutSteps(
  rawSteps: unknown,
  opts?: IntervalsFormatOptions,
): PlannedWorkoutStepView[] {
  if (!Array.isArray(rawSteps)) return [];
  const out: PlannedWorkoutStepView[] = [];

  for (const item of rawSteps) {
    if (!item || typeof item !== 'object') continue;
    const st = item as Record<string, unknown>;

    if (Array.isArray(st.steps) && st.steps.length > 0) {
      const reps = Math.max(1, Math.round(Number(st.reps) || 1));
      const children = formatIntervalsWorkoutSteps(st.steps, opts);
      const totals = computeNestedStepTotals(st);
      const childSummary = children
        .map((c) => {
          const parts = [c.durationText, c.label].filter(Boolean).join(' ');
          return c.targetText ? `${parts} @ ${c.targetText}` : parts;
        })
        .join(' + ');
      const label = reps > 1 ? `${reps}× (${childSummary})` : childSummary || 'Interval Set';
      const workTarget = children.find((c) => Boolean(c.targetText))?.targetText;
      out.push({
        label,
        durationText: formatIntervalsDuration(totals.durationSec, totals.distanceM),
        targetText: workTarget,
      });
      continue;
    }

    const durSec = typeof st.duration === 'number' && Number.isFinite(st.duration) ? st.duration : null;
    const distM = typeof st.distance === 'number' && Number.isFinite(st.distance) ? st.distance : null;
    out.push({
      label: getLeafStepLabel(st),
      durationText: formatIntervalsDuration(durSec, distM),
      targetText: getStepTargetText(st, opts),
    });
  }

  return out;
}

export function extractPaceOrHrFromText(text?: string | null): string | null {
  if (!text) return null;
  const paceMatch = text.match(/\b\d:\d{2}(?:-\d:\d{2})?\s*\/km\b/i);
  const hrMatch = text.match(/\b\d{2,3}(?:-\d{2,3})?\s*%\s*LTHR\b/i);
  const parts = [paceMatch?.[0], hrMatch?.[0]].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function extractEventTargetSummary(
  ev: {
    target?: unknown;
    description?: string | null;
    workout_doc?: { description?: string | null } | null;
  },
  steps: PlannedWorkoutStepView[],
  opts?: IntervalsFormatOptions,
): string | null {
  const stepTarget = steps.find((s) => Boolean(s.targetText))?.targetText;
  if (stepTarget) return stepTarget;

  const textTarget = extractPaceOrHrFromText(ev.description || ev.workout_doc?.description);
  if (textTarget) return textTarget;

  const rawTarget = formatIntervalsTarget(ev.target, 'generic', opts);
  if (rawTarget && !/^(HR|PACE|POWER)$/i.test(rawTarget)) {
    return rawTarget;
  }
  return null;
}
