import { db, getConfig } from './db.js';
import type {
  ForecastMatchedRule,
  ForecastPlannedEvent,
  ForecastShapleyDriver,
  ForecastTwinRun,
  TodayRunForecast,
} from '../src/types/patterns.js';

export type RunCohort = 'all' | 'easy' | 'workout' | 'long';
export type PatternTargetKey = 'flow' | 'cer' | 'ier' | 'ser' | 'gap' | 'compliance';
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

export const COVARIATE_CATALOG: CovariateMeta[] = [
  {
    key: 'sleep_hours',
    label: 'Last Night Sleep',
    shortLabel: 'Sleep (h)',
    unit: 'h',
    category: 'sleep_autonomic',
    description: 'Hours slept the night immediately before the run.',
  },
  {
    key: 'sleep_debt_3d',
    label: '3-Night Sleep Balance',
    shortLabel: '3d Sleep Δ',
    unit: 'h',
    category: 'sleep_autonomic',
    description: 'Cumulative 3-night sleep surplus (+) or deficit (-) vs your personal median.',
  },
  {
    key: 'sleep_score',
    label: 'Sleep Quality Score',
    shortLabel: 'Sleep Score',
    unit: 'pts',
    category: 'sleep_autonomic',
    description: 'Wearable sleep score (0–100) recorded on run morning.',
  },
  {
    key: 'hrv_z_28d',
    label: 'Overnight HRV (vs 28d)',
    shortLabel: 'HRV z-score',
    unit: 'σ',
    category: 'sleep_autonomic',
    description: 'Overnight HRV deviation from your rolling 28-day baseline.',
  },
  {
    key: 'hrv_stability_7d',
    label: '7d Autonomic Stability',
    shortLabel: '7d HRV Stab',
    unit: '%',
    category: 'sleep_autonomic',
    description: 'Inverse 7-day HRV coefficient of variation (100 - CV%); higher = steadier ANS.',
  },
  {
    key: 'rhr_delta_28d',
    label: 'Resting HR Δ (vs 28d)',
    shortLabel: 'RHR Δ',
    unit: 'bpm',
    category: 'sleep_autonomic',
    description: 'Morning Resting HR minus your 28-day rolling baseline (+bpm = elevated strain).',
  },
  {
    key: 'hours_since_prev_run',
    label: 'Rest Since Previous Run',
    shortLabel: 'Rest Hours',
    unit: 'h',
    category: 'run_microcycle',
    description: 'Elapsed recovery hours since your previous running session (capped at 144h).',
  },
  {
    key: 'run_streak_days',
    label: 'Consecutive Run Streak',
    shortLabel: 'Run Streak',
    unit: 'd',
    category: 'run_microcycle',
    description: 'Number of consecutive calendar days with a run entering this session.',
  },
  {
    key: 'prev_24h_run_load',
    label: 'Prior 24h Running Load',
    shortLabel: '24h Run Load',
    unit: 'load',
    category: 'run_microcycle',
    description: 'Total running training load accumulated in the preceding 24 hours.',
  },
  {
    key: 'prev_48h_hi_mins',
    label: 'Prior 48h Z4+ Intensity',
    shortLabel: '48h Z4+ Min',
    unit: 'min',
    category: 'run_microcycle',
    description: 'Minutes spent in Threshold / VO2max HR zones (Z4–Z7) across the prior 48 hours.',
  },
  {
    key: 'prev_48h_max_km',
    label: 'Longest Run in Prior 48h',
    shortLabel: '48h Max km',
    unit: 'km',
    category: 'run_microcycle',
    description: 'Longest single run distance completed in the prior 48 hours.',
  },
  {
    key: 'grey_zone_7d_pct',
    label: '7d Grey-Zone (Z3) Share',
    shortLabel: '7d Z3 %',
    unit: '%',
    category: 'run_microcycle',
    description: 'Percentage of 7-day running time spent in moderate Zone 3 rather than easy Z1–Z2.',
  },
  {
    key: 'prev_24h_strength_load',
    label: 'Prior 24h Strength / HIIT Load',
    shortLabel: '24h Lift Load',
    unit: 'load',
    category: 'crosstraining',
    description: 'Training load from WeightTraining or HIIT in the 24 hours before the run.',
  },
  {
    key: 'prev_48h_strength_sessions',
    label: 'Strength Sessions (Prior 48h)',
    shortLabel: '48h Lifts',
    unit: 'sess',
    category: 'crosstraining',
    description: 'Count of WeightTraining / HIIT sessions completed within 48 hours prior.',
  },
  {
    key: 'prev_3d_cross_load',
    label: '3-Day Cross-Training Load',
    shortLabel: '3d Cross Load',
    unit: 'load',
    category: 'crosstraining',
    description: 'Combined non-running load (Strength, Swim, Walk, Climb, HIIT) over prior 72 hours.',
  },
  {
    key: 'tsb',
    label: 'Form / Freshness (TSB)',
    shortLabel: 'TSB (Form)',
    unit: 'tsb',
    category: 'periodization',
    description: 'Training Stress Balance (CTL Fitness minus ATL Fatigue) entering the run.',
  },
  {
    key: 'acwr',
    label: 'Acute:Chronic Ratio (ACWR)',
    shortLabel: 'ACWR',
    unit: 'x',
    category: 'periodization',
    description: 'Ratio of Acute Fatigue (ATL) to Chronic Fitness (CTL). Sweet spot typically 0.8–1.25.',
  },
  {
    key: 'ramp_rate',
    label: '7d Fitness Ramp Rate',
    shortLabel: 'Ramp Rate',
    unit: 'ctl/w',
    category: 'periodization',
    description: 'Weekly rate of CTL fitness increase entering run day.',
  },
  {
    key: 'monotony_7d',
    label: '7d Load Monotony',
    shortLabel: 'Monotony',
    unit: 'idx',
    category: 'periodization',
    description: 'Mean daily training load divided by daily SD over prior 7 days (Foster Monotony).',
  },
  {
    key: 'start_hour',
    label: 'Time of Day',
    shortLabel: 'Hour of Day',
    unit: 'h',
    category: 'environment',
    description: 'Local decimal hour when the run started (e.g. 7.5 = 07:30, 18.0 = 18:00).',
  },
  {
    key: 'weather_temp',
    label: 'Ambient Temperature',
    shortLabel: 'Temp (°C)',
    unit: '°C',
    category: 'environment',
    description: 'Average outdoor weather temperature recorded during the run.',
  },
  {
    key: 'wind_speed',
    label: 'Wind Speed',
    shortLabel: 'Wind',
    unit: 'm/s',
    category: 'environment',
    description: 'Average wind speed during the session.',
  },
];

const RUNNING_SET = new Set(['Run', 'TrailRun', 'VirtualRun', 'Track']);
const STRENGTH_SET = new Set(['WeightTraining', 'HighIntensityIntervalTraining', 'Crossfit']);

// ----------------------- Linear Algebra & Stats Helpers -----------------------

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

function std(arr: number[], m?: number): number {
  if (arr.length < 2) return 1;
  const mu = m ?? mean(arr);
  let s = 0;
  for (const v of arr) s += (v - mu) * (v - mu);
  const sd = Math.sqrt(s / (arr.length - 1));
  return sd > 1e-9 ? sd : 1;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

/** Solve A * X = B via Gaussian elimination with partial pivoting (supports matrix rhs B) */
function solveLinearSystem(A: number[][], B: number[][]): number[][] {
  const n = A.length;
  const m = B[0].length;
  const M = A.map((row, i) => [...row, ...B[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivot = r;
      }
    }
    if (maxAbs < 1e-11) {
      M[col][col] += 1e-6;
    } else if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }

    const diag = M[col][col];
    for (let j = col; j < n + m; j++) M[col][j] /= diag;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j < n + m; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row.slice(n));
}

function fitRidgeSimple(X: number[][], y: number[], lambda = 2.0): { beta: number[]; yhat: number[] } {
  const n = X.length;
  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty: number[][] = Array.from({ length: p }, () => [0]);

  for (let i = 0; i < n; i++) {
    const row = X[i];
    const yi = y[i];
    for (let j = 0; j < p; j++) {
      Xty[j][0] += row[j] * yi;
      for (let k = j; k < p; k++) {
        XtX[j][k] += row[j] * row[k];
      }
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) XtX[j][k] = XtX[k][j];
    if (j > 0) XtX[j][j] += lambda; // don't penalize intercept (col 0)
  }

  const sol = solveLinearSystem(XtX, Xty);
  const beta = sol.map((r) => r[0]);
  const yhat = X.map((row) => row.reduce((acc, v, j) => acc + v * beta[j], 0));
  return { beta, yhat };
}

function rankArray(vals: number[]): number[] {
  const indexed = vals.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(vals.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  const ma = mean(a);
  const mb = mean(b);
  let num = 0,
    da = 0,
    db = 0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-12 ? Math.max(-1, Math.min(1, num / den)) : 0;
}

/** Accurate two-tailed p-value from correlation r and degrees of freedom df */
function corrPValue(r: number, df: number): number {
  if (df < 2 || Math.abs(r) >= 0.99999) return Math.abs(r) >= 0.99999 ? 1e-8 : 1;
  // Fisher z-transform with small-sample refinement
  const z = 0.5 * Math.log((1 + Math.abs(r)) / (1 - Math.abs(r))) * Math.sqrt(Math.max(1, df - 1));
  // Abramowitz & Stegun normal CDF tail approximation
  const t = 1 / (1 + 0.2316419 * z);
  const poly =
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const pdf = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  const p = 2 * pdf * poly;
  return Math.max(1e-8, Math.min(1, p));
}

function residualize1D(y: number[], controls: number[][]): number[] {
  if (controls.length === 0 || y.length < 5) return y;
  const X = y.map((_, i) => [1, ...controls.map((c) => c[i])]);
  const { yhat } = fitRidgeSimple(X, y, 0.5);
  return y.map((v, i) => v - yhat[i]);
}

function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

function bivariateQuadrantProbs(
  muX: number,
  seX: number,
  muY: number,
  seY: number,
  rhoRaw: number
): Record<RunPhenotype, number> {
  const sx = Math.max(0.05, seX);
  const sy = Math.max(0.05, seY);
  const rho = Math.max(-0.85, Math.min(0.85, rhoRaw));
  const condSd = sy * Math.sqrt(Math.max(0.05, 1 - rho * rho));

  const steps = 25;
  const uMin = -4.5;
  const uMax = 4.5;
  const du = (uMax - uMin) / steps;
  let pFlow = 0;
  let pHeavy = 0;
  let pForced = 0;
  let pDepleted = 0;

  for (let i = 0; i < steps; i++) {
    const u = uMin + (i + 0.5) * du;
    const w = (Math.exp(-0.5 * u * u) / Math.sqrt(2 * Math.PI)) * du;
    const xVal = muX + sx * u;
    const condMeanY = muY + rho * sy * u;
    const pYge0 = 1 - normalCdf((0 - condMeanY) / condSd);
    const pYlt0 = 1 - pYge0;
    if (xVal >= 0) {
      pFlow += w * pYge0;
      pHeavy += w * pYlt0;
    } else {
      pForced += w * pYge0;
      pDepleted += w * pYlt0;
    }
  }

  const raw: Record<RunPhenotype, number> = {
    flow: pFlow,
    heavy_legs: pHeavy,
    forced: pForced,
    depleted: pDepleted,
  };
  const total = pFlow + pHeavy + pForced + pDepleted || 1;
  const keys: RunPhenotype[] = ['flow', 'heavy_legs', 'forced', 'depleted'];
  const floored: Record<RunPhenotype, number> = {
    flow: 0,
    heavy_legs: 0,
    forced: 0,
    depleted: 0,
  };
  const rems: Array<{ k: RunPhenotype; rem: number }> = [];
  let sumInt = 0;
  for (const k of keys) {
    const exact = (raw[k] / total) * 100;
    const fl = Math.floor(exact);
    floored[k] = fl;
    sumInt += fl;
    rems.push({ k, rem: exact - fl });
  }
  rems.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < 100 - sumInt; i++) {
    floored[rems[i % rems.length].k] += 1;
  }
  return floored;
}

interface FittedLoocvRidge {
  betaVec: number[];
  Ainv: number[][];
  bestLambda: number;
  loocvR2: number;
  inSampleR2: number;
  yMean: number;
  ySd: number;
  rmseStd: number;
  looResiduals: number[];
  yhatTargetUnits: number[];
}

function fitLoocvRidgeModel(X: number[][], yRaw: number[]): FittedLoocvRidge {
  const N = yRaw.length;
  const p = X[0]?.length || 1;
  const yMean = mean(yRaw);
  const ySd = std(yRaw, yMean);
  const yStd = yRaw.map((v) => (v - yMean) / ySd);

  if (N < 10 || p <= 1) {
    return {
      betaVec: new Array(p).fill(0),
      Ainv: Array.from({ length: p }, (_, r) => Array.from({ length: p }, (__, c) => (r === c ? 0 : 0))),
      bestLambda: 20,
      loocvR2: 0,
      inSampleR2: 0,
      yMean,
      ySd,
      rmseStd: 1,
      looResiduals: [...yStd],
      yhatTargetUnits: new Array(N).fill(yMean),
    };
  }

  const XtXBase: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty: number[][] = Array.from({ length: p }, () => [0]);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j][0] += X[i][j] * yStd[i];
      for (let k = j; k < p; k++) XtXBase[j][k] += X[i][j] * X[i][k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) XtXBase[j][k] = XtXBase[k][j];
  }

  const identityP: number[][] = Array.from({ length: p }, (_, r) =>
    Array.from({ length: p }, (__, c) => (r === c ? 1 : 0))
  );

  const sst = yStd.reduce((acc, v) => acc + v * v, 0) || 1;
  let bestPress = Infinity;
  let bestLambda = 20;
  let bestBetaVec: number[] = new Array(p).fill(0);
  let bestAinv: number[][] = identityP;
  let bestLooResids: number[] = [...yStd];

  for (const lam of [1, 3, 8, 20, 45, 100, 220]) {
    const A = XtXBase.map((row, j) => row.map((val, k) => (j === k && j > 0 ? val + lam : val)));
    const rhs = identityP.map((row, j) => [...row, Xty[j][0]]);
    const sol = solveLinearSystem(A, rhs);
    const Ainv = sol.map((row) => row.slice(0, p));
    const beta = sol.map((row) => row[p]);

    let press = 0;
    const looResids = new Array<number>(N);
    for (let i = 0; i < N; i++) {
      let yhat = 0;
      let hii = 0;
      for (let j = 0; j < p; j++) {
        yhat += X[i][j] * beta[j];
        let tmp = 0;
        for (let k = 0; k < p; k++) tmp += Ainv[j][k] * X[i][k];
        hii += X[i][j] * tmp;
      }
      const denom = Math.max(0.08, 1 - hii);
      const looErr = (yStd[i] - yhat) / denom;
      looResids[i] = looErr;
      press += looErr * looErr;
    }

    if (press < bestPress) {
      bestPress = press;
      bestLambda = lam;
      bestBetaVec = beta;
      bestAinv = Ainv;
      bestLooResids = looResids;
    }
  }

  const loocvR2 = Number(Math.max(0, 1 - bestPress / sst).toFixed(3));
  const yhatStd = X.map((row) => row.reduce((acc, v, j) => acc + v * bestBetaVec[j], 0));
  const sse = yStd.reduce((acc, v, i) => acc + Math.pow(v - yhatStd[i], 2), 0);
  const inSampleR2 = Number(Math.max(0, 1 - sse / sst).toFixed(3));
  const rmseStd = Math.sqrt(bestPress / Math.max(1, N));
  const yhatTargetUnits = yhatStd.map((yh) => Number((yMean + yh * ySd).toFixed(3)));

  return {
    betaVec: bestBetaVec,
    Ainv: bestAinv,
    bestLambda,
    loocvR2,
    inSampleR2,
    yMean,
    ySd,
    rmseStd,
    looResiduals: bestLooResids,
    yhatTargetUnits,
  };
}

function predictWithRidge(
  model: FittedLoocvRidge,
  xNew: number[]
): { pred: number; se: number; ci80: [number, number] } {
  const p = model.betaVec.length;
  let yhatStd = 0;
  let quad = 0;
  for (let j = 0; j < p; j++) {
    yhatStd += (xNew[j] ?? 0) * model.betaVec[j];
    let tmp = 0;
    for (let k = 0; k < p; k++) {
      tmp += (model.Ainv[j]?.[k] ?? 0) * (xNew[k] ?? 0);
    }
    quad += (xNew[j] ?? 0) * tmp;
  }
  const pred = model.yMean + yhatStd * model.ySd;
  const se = model.rmseStd * Math.sqrt(1 + Math.max(0, quad)) * model.ySd;
  const margin = 1.2816 * se;
  return {
    pred,
    se,
    ci80: [pred - margin, pred + margin],
  };
}

/** 1D Tricube LOESS with deterministic seeded bootstrap 90% CI */
function computeLoessWithCI(
  xs: number[],
  ys: number[],
  gridPoints = 24
): { points: Array<{ x: number; y: number; ciLow: number; ciHigh: number }>; sweetSpot: string | null; unit?: string } {
  const n = xs.length;
  if (n < 6) return { points: [], sweetSpot: null };

  const sortedX = [...xs].sort((a, b) => a - b);
  const xMin = quantile(sortedX, 0.03);
  const xMax = quantile(sortedX, 0.97);
  if (xMax - xMin < 1e-6) return { points: [], sweetSpot: null };

  const grid: number[] = [];
  for (let g = 0; g < gridPoints; g++) {
    grid.push(xMin + (g / (gridPoints - 1)) * (xMax - xMin));
  }

  const evalLoess = (sampleIdx: number[]): number[] => {
    const k = Math.max(6, Math.min(sampleIdx.length, Math.ceil(sampleIdx.length * 0.68)));
    return grid.map((gx) => {
      const dists = sampleIdx.map((idx) => ({
        idx,
        d: Math.abs(xs[idx] - gx),
      }));
      dists.sort((a, b) => a.d - b.d);
      const maxD = Math.max(1e-6, dists[k - 1].d * 1.05);

      let sw = 0,
        swx = 0,
        swy = 0,
        swxx = 0,
        swxy = 0;
      for (let j = 0; j < k; j++) {
        const u = dists[j].d / maxD;
        const w = Math.pow(1 - u * u * u, 3);
        const xi = xs[dists[j].idx] - gx;
        const yi = ys[dists[j].idx];
        sw += w;
        swx += w * xi;
        swy += w * yi;
        swxx += w * xi * xi;
        swxy += w * xi * yi;
      }
      const det = sw * swxx - swx * swx;
      if (Math.abs(det) > 1e-8) {
        // Local linear intercept at xi = 0 (i.e. at gx) + mild ridge damping at edges
        return (swxx * swy - swx * swxy) / det;
      }
      return sw > 0 ? swy / sw : 0;
    });
  };

  const fullIdx = xs.map((_, i) => i);
  const mainCurve = evalLoess(fullIdx);

  // Deterministic LCG pseudo-random bootstrap (40 resamples -> <2ms)
  const B = 40;
  let seed = 1337 + n;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const bootCurves: number[][] = [];
  for (let b = 0; b < B; b++) {
    const bIdx = new Array<number>(n);
    for (let i = 0; i < n; i++) bIdx[i] = Math.floor(rand() * n);
    bootCurves.push(evalLoess(bIdx));
  }

  const points = grid.map((gx, gi) => {
    const samples = bootCurves.map((c) => c[gi]).sort((a, b) => a - b);
    return {
      x: Number(gx.toFixed(3)),
      y: Number(mainCurve[gi].toFixed(3)),
      ciLow: Number(quantile(samples, 0.1).toFixed(3)),
      ciHigh: Number(quantile(samples, 0.9).toFixed(3)),
    };
  });

  // Identify sweet-spot interval where mainCurve exceeds overall mean + 0.12*SD
  const overallMean = mean(ys);
  const threshold = overallMean + 0.12 * std(ys, overallMean);
  const goodXs = points.filter((pt) => pt.y >= threshold).map((pt) => pt.x);
  let sweetSpot: string | null = null;
  if (goodXs.length >= 2 && goodXs.length < points.length) {
    const lo = Math.min(...goodXs);
    const hi = Math.max(...goodXs);
    const fmt = (v: number) => (Math.abs(v) >= 20 ? v.toFixed(0) : v.toFixed(1));
    if (Math.abs(lo - points[0].x) < 1e-4) {
      sweetSpot = `≤ ${fmt(hi)}`;
    } else if (Math.abs(hi - points[points.length - 1].x) < 1e-4) {
      sweetSpot = `≥ ${fmt(lo)}`;
    } else {
      sweetSpot = `${fmt(lo)} – ${fmt(hi)}`;
    }
  }

  return { points, sweetSpot };
}

// ----------------------- Longitudinal Feature Extraction -----------------------

function classifyCohort(act: any): 'easy' | 'workout' | 'long' {
  const dist = act.distance || 0;
  const dur = act.moving_time || 0;
  if (dist >= 13500 || dur >= 4500) return 'long';

  const hrZones: number[] = Array.isArray(act.icu_hr_zone_times) ? act.icu_hr_zone_times : [];
  const totalZ = hrZones.reduce((a, b) => a + b, 0) || 1;
  const z4Plus = hrZones.slice(3).reduce((a, b) => a + b, 0);
  const name = String(act.name || '');

  if (
    /interval|threshold|tempo|vo2|fartlek|race|track|\d+\s*x\s*\d+/i.test(name) ||
    z4Plus / totalZ >= 0.25 ||
    (act.icu_intensity && act.icu_intensity >= 88)
  ) {
    return 'workout';
  }
  return 'easy';
}

function classifyPlannedEventCohort(ev: { name?: string | null; description?: string | null }): 'easy' | 'workout' | 'long' {
  const text = `${ev.name || ''} ${ev.description || ''}`;
  const kmMatch = text.match(/(\d+(?:\.\d+)?)\s*km\b/i);
  if (kmMatch && Number(kmMatch[1]) >= 14) return 'long';
  if (/\blong\b/i.test(text)) return 'long';
  if (/interval|threshold|tempo|vo2|fartlek|hill|race|time trial|\btt\b|\d+\s*x\s*\d+/i.test(text)) {
    return 'workout';
  }
  return 'easy';
}

function getAthleteScheduleAndTz(): {
  timezone: string;
  weekdayRunTime: string;
  weekendRunTime: string;
} {
  const raw = getConfig('coach_profile_json');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      return {
        timezone: parsed?.location?.timezone || 'UTC',
        weekdayRunTime: parsed?.schedule?.weekdayRunTime || '18:00',
        weekendRunTime: parsed?.schedule?.weekendRunTime || '14:00',
      };
    } catch {
      // ignore malformed json
    }
  }
  return {
    timezone: 'UTC',
    weekdayRunTime: '18:00',
    weekendRunTime: '14:00',
  };
}

function getLocalTodayDate(timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export interface ForecastWeatherOverride {
  tempC?: number | null;
  windSpeedMs?: number | null;
  windGustsKmh?: number | null;
  precipMm?: number | null;
  slotTime?: string | null;
  source?: 'live' | 'cache';
}

function readCachedWeatherForDate(
  dateStr: string,
  targetHour: number
): {
  weather: {
    source: 'cache' | 'none';
    slotTime: string | null;
    tempC: number | null;
    windSpeedMs: number | null;
    windGustsKmh: number | null;
    precipMm: number | null;
  };
  hourOptions: Array<{
    hour: number;
    label: string;
    tempC: number | null;
    windSpeedMs: number | null;
  }>;
} {
  try {
    const row = db
      .prepare('SELECT payload_json FROM weather_cache ORDER BY fetched_at DESC LIMIT 1')
      .get() as { payload_json: string } | undefined;
    if (!row) {
      return {
        weather: { source: 'none', slotTime: null, tempC: null, windSpeedMs: null, windGustsKmh: null, precipMm: null },
        hourOptions: [],
      };
    }
    const payload = JSON.parse(row.payload_json);
    const day = Array.isArray(payload?.days)
      ? payload.days.find((d: any) => d.date === dateStr)
      : null;
    if (!day) {
      return {
        weather: { source: 'none', slotTime: null, tempC: null, windSpeedMs: null, windGustsKmh: null, precipMm: null },
        hourOptions: [],
      };
    }

    const slots: any[] = Array.isArray(day.nearbySlots) ? day.nearbySlots : [];
    const hourOptions = slots
      .map((s) => {
        const [hh, mm] = String(s.time || '12:00').split(':').map(Number);
        const hVal = Number(((hh || 0) + (mm || 0) / 60).toFixed(2));
        return {
          hour: hVal,
          label: String(s.time || ''),
          tempC: typeof s.tempC === 'number' ? Number(s.tempC.toFixed(1)) : null,
          windSpeedMs: typeof s.windKmh === 'number' ? Number((s.windKmh / 3.6).toFixed(1)) : null,
          windGustsKmh: typeof s.windGustsKmh === 'number' ? s.windGustsKmh : null,
          precipMm: typeof s.precipMm === 'number' ? s.precipMm : null,
        };
      })
      .filter((o) => Number.isFinite(o.hour));

    let chosen: any = null;
    let bestDiff = Infinity;
    for (const s of hourOptions) {
      const diff = Math.abs(s.hour - targetHour);
      if (diff < bestDiff) {
        bestDiff = diff;
        chosen = s;
      }
    }

    if (chosen && bestDiff <= 2.5) {
      return {
        weather: {
          source: 'cache',
          slotTime: chosen.label,
          tempC: chosen.tempC,
          windSpeedMs: chosen.windSpeedMs,
          windGustsKmh: chosen.windGustsKmh,
          precipMm: chosen.precipMm,
        },
        hourOptions: hourOptions.map(({ hour, label, tempC, windSpeedMs }) => ({
          hour,
          label,
          tempC,
          windSpeedMs,
        })),
      };
    }

    const windMs = typeof day.windKmh === 'number' ? Number((day.windKmh / 3.6).toFixed(1)) : null;
    return {
      weather: {
        source: 'cache',
        slotTime: day.targetTime || null,
        tempC: typeof day.tempC === 'number' ? Number(day.tempC.toFixed(1)) : null,
        windSpeedMs: windMs,
        windGustsKmh: typeof day.windGustsKmh === 'number' ? day.windGustsKmh : null,
        precipMm: typeof day.precipMm === 'number' ? day.precipMm : null,
      },
      hourOptions: hourOptions.map(({ hour, label, tempC, windSpeedMs }) => ({
        hour,
        label,
        tempC,
        windSpeedMs,
      })),
    };
  } catch {
    return {
      weather: { source: 'none', slotTime: null, tempC: null, windSpeedMs: null, windGustsKmh: null, precipMm: null },
      hourOptions: [],
    };
  }
}

function extractPreRunCovariates(opts: {
  date: string;
  refTs: number;
  excludeActivityId?: string;
  startHour: number;
  weatherTemp: number | null;
  windSpeed: number | null;
  fallbackRhr?: number | null;
  getWellDay: (dateStr: string, daysOffset: number) => any;
  getLatestWellUpTo: (dateStr: string) => any;
  medianSleepH: number;
  indexedActs: Array<{ act: any; ts: number; date: string }>;
}): {
  covariates: Record<string, number | null>;
  precedingContext: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
  ctlVal: number;
} {
  const {
    date,
    refTs,
    excludeActivityId,
    startHour,
    weatherTemp,
    windSpeed,
    fallbackRhr,
    getWellDay,
    getLatestWellUpTo,
    medianSleepH,
    indexedActs,
  } = opts;

  const wToday = getWellDay(date, 0);
  const hrv28: number[] = [];
  const hrv7: number[] = [];
  const rhr28: number[] = [];
  for (let k = -28; k <= -1; k++) {
    const wk = getWellDay(date, k);
    if (wk) {
      if (typeof wk.hrv === 'number' && wk.hrv > 0) {
        hrv28.push(wk.hrv);
        if (k >= -7) hrv7.push(wk.hrv);
      }
      if (typeof wk.restingHR === 'number' && wk.restingHR > 25) {
        rhr28.push(wk.restingHR);
      }
    }
  }

  const sleepHours =
    wToday && typeof wToday.sleepSecs === 'number' && wToday.sleepSecs > 3600
      ? Number((wToday.sleepSecs / 3600).toFixed(2))
      : null;

  let sleep3dSum = 0;
  let sleep3dCnt = 0;
  for (let k = -2; k <= 0; k++) {
    const wk = getWellDay(date, k);
    if (wk && typeof wk.sleepSecs === 'number' && wk.sleepSecs > 3600) {
      sleep3dSum += wk.sleepSecs / 3600 - medianSleepH;
      sleep3dCnt++;
    }
  }
  const sleepDebt3d = sleep3dCnt >= 2 ? Number(sleep3dSum.toFixed(2)) : null;
  const sleepScore =
    wToday && typeof wToday.sleepScore === 'number' && wToday.sleepScore > 0
      ? wToday.sleepScore
      : null;

  const todayHrv = wToday && typeof wToday.hrv === 'number' && wToday.hrv > 0 ? wToday.hrv : null;
  const hrvZ28d =
    todayHrv !== null && hrv28.length >= 5
      ? Number(((todayHrv - mean(hrv28)) / std(hrv28)).toFixed(2))
      : null;

  const hrvWithToday = todayHrv !== null ? [...hrv7, todayHrv] : hrv7;
  const hrvStab7d =
    hrvWithToday.length >= 4
      ? Number((100 - (std(hrvWithToday) / Math.max(1, mean(hrvWithToday))) * 100).toFixed(1))
      : null;

  const todayRhr =
    (wToday && typeof wToday.restingHR === 'number' && wToday.restingHR > 25 ? wToday.restingHR : null) ??
    (typeof fallbackRhr === 'number' && fallbackRhr > 25 ? fallbackRhr : null);
  const rhrDelta28d =
    todayRhr !== null && rhr28.length >= 5
      ? Number((todayRhr - mean(rhr28)).toFixed(2))
      : null;

  // Scan preceding activities within 8 days
  let prevRunTs: number | null = null;
  let prev24hRunLoad = 0;
  let prev48hHiMins = 0;
  let prev48hMaxKm = 0;
  let prev24hStrengthLoad = 0;
  let prev36hStrength = false;
  let prev36hHardRun = false;
  let prev48hStrengthCount = 0;
  let prev3dCrossLoad = 0;
  let z3Secs7d = 0;
  let totRunSecs7d = 0;
  const dailyLoads7d = new Map<string, number>();
  const runDatesSet = new Set<string>();

  for (let j = indexedActs.length - 1; j >= 0; j--) {
    const other = indexedActs[j];
    if (other.ts >= refTs || (excludeActivityId && other.act.id === excludeActivityId)) continue;
    const dtHours = (refTs - other.ts) / 3600000;
    if (dtHours > 192) break;

    const oAct = other.act;
    const isRun = RUNNING_SET.has(oAct.type);
    const isStrength = STRENGTH_SET.has(oAct.type);
    const load = oAct.icu_training_load || 0;

    if (dtHours <= 168) {
      dailyLoads7d.set(other.date, (dailyLoads7d.get(other.date) || 0) + load);
    }

    if (isRun) {
      runDatesSet.add(other.date);
      if (prevRunTs === null) prevRunTs = other.ts;
      if (dtHours <= 24) prev24hRunLoad += load;
      if (dtHours <= 48) {
        const km = (oAct.distance || 0) / 1000;
        if (km > prev48hMaxKm) prev48hMaxKm = km;
        const zt: number[] = Array.isArray(oAct.icu_hr_zone_times) ? oAct.icu_hr_zone_times : [];
        const hiSec = zt.slice(3).reduce((a, b) => a + b, 0);
        prev48hHiMins += hiSec / 60;
        if (dtHours <= 36 && (classifyCohort(oAct) !== 'easy' || hiSec >= 480)) {
          prev36hHardRun = true;
        }
      }
      if (dtHours <= 168) {
        const zt: number[] = Array.isArray(oAct.icu_hr_zone_times) ? oAct.icu_hr_zone_times : [];
        z3Secs7d += zt[2] || 0;
        totRunSecs7d += zt.reduce((a, b) => a + b, 0);
      }
    } else {
      if (dtHours <= 72) prev3dCrossLoad += load;
      if (isStrength) {
        if (dtHours <= 24) prev24hStrengthLoad += load;
        if (dtHours <= 36) prev36hStrength = true;
        if (dtHours <= 48) prev48hStrengthCount += 1;
      }
    }
  }

  let streak = 1;
  for (let dBack = 1; dBack <= 7; dBack++) {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - dBack);
    if (runDatesSet.has(d.toISOString().slice(0, 10))) streak++;
    else break;
  }

  const sevenLoads: number[] = [];
  for (let dBack = 1; dBack <= 7; dBack++) {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - dBack);
    sevenLoads.push(dailyLoads7d.get(d.toISOString().slice(0, 10)) || 0);
  }
  const loadMean7 = mean(sevenLoads);
  const loadSd7 = std(sevenLoads, loadMean7);
  const monotony7d = loadMean7 > 0 ? Number(Math.min(5, loadMean7 / loadSd7).toFixed(2)) : 0;

  const hoursSincePrevRun =
    prevRunTs !== null ? Number(Math.min(144, (refTs - prevRunTs) / 3600000).toFixed(1)) : 144;

  // Strictly PRE-RUN periodization state from yesterday (date - 1) so today's run load never leaks!
  const wYesterday = getWellDay(date, -1) || getLatestWellUpTo(date);
  const ctl = typeof wYesterday?.ctl === 'number' ? wYesterday.ctl : null;
  const atl = typeof wYesterday?.atl === 'number' ? wYesterday.atl : null;
  const tsb = ctl !== null && atl !== null ? Number((ctl - atl).toFixed(1)) : null;
  const acwr = ctl !== null && atl !== null && ctl > 5 ? Number((atl / ctl).toFixed(2)) : null;
  const rampRate = typeof wYesterday?.rampRate === 'number' ? Number(wYesterday.rampRate.toFixed(2)) : null;

  let precedingContext: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
  if (streak >= 3) precedingContext = 'streak_3plus';
  else if (prev36hHardRun) precedingContext = 'hard_run';
  else if (prev36hStrength) precedingContext = 'strength';
  else if (prev24hRunLoad > 5 || streak === 2) precedingContext = 'easy_run';
  else precedingContext = 'rest';

  const covariates: Record<string, number | null> = {
    sleep_hours: sleepHours,
    sleep_debt_3d: sleepDebt3d,
    sleep_score: sleepScore,
    hrv_z_28d: hrvZ28d,
    hrv_stability_7d: hrvStab7d,
    rhr_delta_28d: rhrDelta28d,
    hours_since_prev_run: hoursSincePrevRun,
    run_streak_days: streak,
    prev_24h_run_load: Math.round(prev24hRunLoad),
    prev_48h_hi_mins: Number(prev48hHiMins.toFixed(1)),
    prev_48h_max_km: Number(prev48hMaxKm.toFixed(1)),
    grey_zone_7d_pct:
      totRunSecs7d > 600 ? Number(((z3Secs7d / totRunSecs7d) * 100).toFixed(1)) : null,
    prev_24h_strength_load: Math.round(prev24hStrengthLoad),
    prev_48h_strength_sessions: prev48hStrengthCount,
    prev_3d_cross_load: Math.round(prev3dCrossLoad),
    tsb,
    acwr,
    ramp_rate: rampRate,
    monotony_7d: monotony7d,
    start_hour: Number(startHour.toFixed(2)),
    weather_temp: typeof weatherTemp === 'number' ? Number(weatherTemp.toFixed(1)) : null,
    wind_speed: typeof windSpeed === 'number' ? Number(windSpeed.toFixed(1)) : null,
  };

  return { covariates, precedingContext, ctlVal: ctl ?? 40 };
}

export function buildPatternAnalysis(params: {
  from?: string;
  to?: string;
  cohort?: RunCohort;
  target?: PatternTargetKey;
  adjusted?: boolean;
  includeCrossTraining?: boolean;
  forecastDate?: string;
  forecastHour?: number;
  weatherOverride?: ForecastWeatherOverride | null;
}) {
  const {
    cohort = 'all',
    target = 'flow',
    adjusted = true,
    includeCrossTraining = true,
  } = params;

  const actRows = db
    .prepare('SELECT summary_json FROM activities ORDER BY start_date_local ASC')
    .all() as { summary_json: string }[];
  const allActivities = actRows.map((r) => JSON.parse(r.summary_json));

  const wellRows = db
    .prepare('SELECT wellness_json FROM wellness ORDER BY id ASC')
    .all() as { wellness_json: string }[];
  const wellnessList = wellRows.map((r) => JSON.parse(r.wellness_json));
  const wellMap = new Map<string, any>();
  for (const w of wellnessList) {
    if (w?.id) wellMap.set(w.id, w);
  }

  // Personal sleep median across all recorded sleep days
  const allSleepHours = wellnessList
    .filter((w) => typeof w.sleepSecs === 'number' && w.sleepSecs > 3600)
    .map((w) => w.sleepSecs / 3600);
  const medianSleepH = allSleepHours.length >= 5 ? median(allSleepHours) : 7.5;

  // Index activities with timestamps for fast backward window scans
  const indexedActs = allActivities
    .map((a) => ({
      act: a,
      ts: new Date(a.start_date_local).getTime(),
      date: String(a.start_date_local || '').slice(0, 10),
    }))
    .filter((x) => Number.isFinite(x.ts));

  // Filter valid runs (>= 1.5km, >= 8 min, valid HR & speed)
  const validRuns = indexedActs.filter(({ act }) => {
    if (!RUNNING_SET.has(act.type)) return false;
    const dist = act.distance || 0;
    const dur = act.moving_time || 0;
    const hr = act.average_heartrate || 0;
    const sp = act.gap || act.average_speed || 0;
    return dist >= 1500 && dur >= 480 && hr >= 95 && sp >= 1.4;
  });

  if (validRuns.length === 0) {
    return {
      meta: {
        totalRunsAvailable: 0,
        filteredRunCount: 0,
        fromDate: '',
        toDate: '',
        minAvailableDate: '',
        maxAvailableDate: '',
        cohort,
        target,
        adjusted,
        includeCrossTraining,
        modelR2InSample: 0,
        modelR2Loocv: 0,
        optimalLambda: 10,
        baselineMean: 0,
        phenotypeCounts: { flow: 0, forced: 0, heavy_legs: 0, depleted: 0 },
      },
      covariateCatalog: COVARIATE_CATALOG,
      runs: [],
      impacts: [],
      rules: [],
      lagMatrix: [],
      sequenceBuckets: [],
      todayForecast: null,
    };
  }

  // Step 1: Fit Global Confounder Baseline Models across ALL valid runs
  const temps = validRuns
    .map(({ act }) => act.average_weather_temp)
    .filter((v): v is number => typeof v === 'number');
  const meanTemp = temps.length > 0 ? mean(temps) : 12;

  const nRunsTotal = validRuns.length;
  const hrDesignX = validRuns.map(({ act, date }, i) => {
    const gap = act.gap || act.average_speed || 3.0;
    const durLog = Math.log(Math.max(300, act.moving_time || 1800));
    const elevKm = ((act.total_elevation_gain || 0) / Math.max(1000, act.distance || 5000)) * 1000;
    const zTimes: number[] = Array.isArray(act.icu_hr_zone_times) ? act.icu_hr_zone_times : [];
    const totZ = zTimes.reduce((a, b) => a + b, 0) || 1;
    const hiShare = zTimes.slice(3).reduce((a, b) => a + b, 0) / totZ;
    // Strictly pre-run yesterday CTL + smooth secular fitness progression (t, t^2)
    const prevDate = new Date(`${date}T12:00:00Z`);
    prevDate.setUTCDate(prevDate.getUTCDate() - 1);
    const wPrev = wellMap.get(prevDate.toISOString().slice(0, 10));
    const preCtl = wPrev?.ctl ?? act.icu_ctl ?? 40;
    const tNorm = (i / Math.max(1, nRunsTotal - 1)) * 2 - 1; // -1..+1
    const tempDiff = typeof act.average_weather_temp === 'number' ? act.average_weather_temp - meanTemp : 0;
    return [1, gap, gap * gap, durLog, elevKm, hiShare, preCtl, tNorm, tNorm * tNorm, tempDiff];
  });
  const actualHrs = validRuns.map(({ act }) => act.average_heartrate as number);
  const { yhat: expectedHrs } = fitRidgeSimple(hrDesignX, actualHrs, 1.5);
  const hrResids = actualHrs.map((hr, i) => expectedHrs[i] - hr); // + = lower HR than expected!
  const hrResidMean = mean(hrResids);
  const hrResidSd = std(hrResids, hrResidMean);

  // Internal-to-External Load Ratio residual
  const rawLoadRatios = validRuns.map(({ act }) => {
    const pLoad = act.pace_load ?? act.icu_training_load ?? 50;
    const hLoad = act.hr_load ?? act.trimp ?? act.icu_training_load ?? 50;
    return Math.log((pLoad + 5) / (hLoad + 5));
  });
  const ierDesignX = validRuns.map(({ act }, i) => {
    const gap = act.gap || act.average_speed || 3.0;
    const durLog = Math.log(Math.max(300, act.moving_time || 1800));
    const tNorm = (i / Math.max(1, nRunsTotal - 1)) * 2 - 1;
    return [1, gap, durLog, tNorm, tNorm * tNorm];
  });
  const { yhat: expectedIer } = fitRidgeSimple(ierDesignX, rawLoadRatios, 1.5);
  const ierResids = rawLoadRatios.map((v, i) => v - expectedIer[i]);
  const ierMean = mean(ierResids);
  const ierSd = std(ierResids, ierMean);

  // Mechanical Stride Efficiency residual
  const rawStrides = validRuns.map(({ act }) => {
    if (typeof act.average_stride === 'number' && act.average_stride > 0.4) return act.average_stride;
    const sp = act.average_speed || 3.0;
    const cad = act.average_cadence ? (act.average_cadence < 120 ? act.average_cadence * 2 : act.average_cadence) : 164;
    return (sp * 60) / cad;
  });
  const serDesignX = validRuns.map(({ act }) => {
    const gap = act.gap || act.average_speed || 3.0;
    const elevKm = ((act.total_elevation_gain || 0) / Math.max(1000, act.distance || 5000)) * 1000;
    return [1, gap, gap * gap, elevKm];
  });
  const { yhat: expectedStride } = fitRidgeSimple(serDesignX, rawStrides, 1.5);
  const serResids = rawStrides.map((v, i) => v - expectedStride[i]);
  const serMean = mean(serResids);
  const serSd = std(serResids, serMean);

  // GAP residual controlling for cohort & CTL trend (for Mechanical Output Axis)
  const rawGaps = validRuns.map(({ act }) => (act.gap || act.average_speed) as number);
  const gapDesignX = validRuns.map(({ act }, i) => {
    const c = classifyCohort(act);
    const tNorm = (i / Math.max(1, nRunsTotal - 1)) * 2 - 1;
    return [
      1,
      c === 'workout' ? 1 : 0,
      c === 'long' ? 1 : 0,
      Math.log(Math.max(1000, act.distance || 5000)),
      tNorm,
      tNorm * tNorm,
    ];
  });
  const { yhat: expectedGap } = fitRidgeSimple(gapDesignX, rawGaps, 1.5);
  const gapResids = rawGaps.map((v, i) => v - expectedGap[i]);
  const gapResMean = mean(gapResids);
  const gapResSd = std(gapResids, gapResMean);

  // Helper to get wellness on date offset (daysOffset <= 0)
  const getWellDay = (dateStr: string, daysOffset: number) => {
    const d = new Date(`${dateStr}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + daysOffset);
    return wellMap.get(d.toISOString().slice(0, 10)) || null;
  };
  const getLatestWellUpTo = (dateStr: string) => {
    for (let i = wellnessList.length - 1; i >= 0; i--) {
      const w = wellnessList[i];
      if (w?.id && w.id <= dateStr && (typeof w.ctl === 'number' || typeof w.atl === 'number')) {
        return w;
      }
    }
    return null;
  };

  // Build full longitudinal rows for every valid run
  const allRunRows = validRuns.map(({ act, ts, date }, idx) => {
    const cerZ = Math.max(-3.2, Math.min(3.2, (hrResids[idx] - hrResidMean) / hrResidSd));
    const ierZ = Math.max(-3.2, Math.min(3.2, (ierResids[idx] - ierMean) / ierSd));
    const serZ = Math.max(-3.2, Math.min(3.2, (serResids[idx] - serMean) / serSd));
    const gapCohortZ = Math.max(-3.2, Math.min(3.2, (gapResids[idx] - gapResMean) / gapResSd));

    const rawFlow = 0.52 * cerZ + 0.28 * ierZ + 0.20 * serZ;
    const cardiacAxis = Number((0.65 * cerZ + 0.35 * ierZ).toFixed(3));
    const mechanicalAxis = Number((0.55 * gapCohortZ + 0.45 * serZ).toFixed(3));

    let phenotype: RunPhenotype;
    if (cardiacAxis >= 0 && mechanicalAxis >= 0) phenotype = 'flow';
    else if (cardiacAxis < 0 && mechanicalAxis >= 0) phenotype = 'forced';
    else if (cardiacAxis >= 0 && mechanicalAxis < 0) phenotype = 'heavy_legs';
    else phenotype = 'depleted';

    const timePart = String(act.start_date_local || '').split('T')[1] || '12:00:00';
    const [hh, mm] = timePart.split(':').map(Number);
    const startHour = Number(((hh || 0) + (mm || 0) / 60).toFixed(2));

    const { covariates, precedingContext, ctlVal } = extractPreRunCovariates({
      date,
      refTs: ts,
      excludeActivityId: act.id,
      startHour,
      weatherTemp: typeof act.average_weather_temp === 'number' ? act.average_weather_temp : null,
      windSpeed: typeof act.average_wind_speed === 'number' ? act.average_wind_speed : null,
      fallbackRhr: typeof act.icu_resting_hr === 'number' ? act.icu_resting_hr : null,
      getWellDay,
      getLatestWellUpTo,
      medianSleepH,
      indexedActs,
    });

    return {
      id: act.id as string,
      date,
      startDateLocal: act.start_date_local as string,
      name: (act.name || 'Run') as string,
      cohort: classifyCohort(act),
      distanceKm: Number(((act.distance || 0) / 1000).toFixed(2)),
      durationMin: Number(((act.moving_time || 0) / 60).toFixed(1)),
      gapSpeed: Number((act.gap || act.average_speed || 0).toFixed(3)),
      avgHr: Math.round(act.average_heartrate),
      expectedHr: Number(expectedHrs[idx].toFixed(1)),
      hrResidualBpm: Number(hrResids[idx].toFixed(1)),
      rawFlow,
      cerZ: Number(cerZ.toFixed(3)),
      ierZ: Number(ierZ.toFixed(3)),
      serZ: Number(serZ.toFixed(3)),
      gapZ: Number(gapCohortZ.toFixed(3)),
      compliance: typeof act.compliance === 'number' ? Number(act.compliance.toFixed(1)) : null,
      ctlVal,
      phenotype,
      cardiacAxis,
      mechanicalAxis,
      precedingContext,
      covariates,
    };
  });

  // Normalize global flowScore to exact N(0, 1) across all runs
  const rawFlows = allRunRows.map((r) => r.rawFlow);
  const rfMean = mean(rawFlows);
  const rfSd = std(rawFlows, rfMean);

  const normalizedRuns = allRunRows.map((r) => {
    const flowScore = Number(((r.rawFlow - rfMean) / rfSd).toFixed(3));
    const flowIndex = Math.round(Math.max(5, Math.min(99, 50 + 16 * flowScore)));
    return { ...r, flowScore, flowIndex };
  });

  const minAvailableDate = normalizedRuns[0].date;
  const maxAvailableDate = normalizedRuns[normalizedRuns.length - 1].date;
  const fromDate = params.from && params.from >= minAvailableDate ? params.from : minAvailableDate;
  const toDate = params.to && params.to <= maxAvailableDate ? params.to : maxAvailableDate;

  // Step 2: Filter to Active Time Window & Cohort
  const getRawTarget = (r: (typeof normalizedRuns)[number]): number | null => {
    switch (target) {
      case 'flow':
        return adjusted ? r.flowScore : Number(((r.gapSpeed / r.avgHr) * 100).toFixed(3));
      case 'cer':
        return adjusted ? r.cerZ : -r.avgHr;
      case 'ier':
        return r.ierZ;
      case 'ser':
        return r.serZ;
      case 'gap':
        return adjusted ? r.gapZ : r.gapSpeed;
      case 'compliance':
        return r.compliance;
    }
  };

  const windowRuns = normalizedRuns.filter((r) => {
    if (r.date < fromDate || r.date > toDate) return false;
    if (cohort !== 'all' && r.cohort !== cohort) return false;
    return getRawTarget(r) !== null;
  });

  const activeCatalog = includeCrossTraining
    ? COVARIATE_CATALOG
    : COVARIATE_CATALOG.filter((c) => c.category !== 'crosstraining');

  const N = windowRuns.length;
  const yRaw = windowRuns.map((r) => getRawTarget(r)!);
  const yMean = mean(yRaw);
  const ySd = std(yRaw, yMean);

  // Step 3: Standardized LOOCV Ridge Regression + Exact Shapley Values
  const eligibleCovs = activeCatalog.filter((c) => {
    const cnt = windowRuns.filter((r) => r.covariates[c.key] !== null).length;
    return cnt >= Math.max(6, Math.floor(N * 0.15));
  });

  const covStats = new Map<
    string,
    { mu: number; sd: number; min: number; max: number; n: number; zCol: number[] }
  >();

  for (const c of eligibleCovs) {
    const validVals = windowRuns
      .map((r) => r.covariates[c.key])
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const mu = mean(validVals);
    const sd = std(validVals, mu);
    const vMin = Math.min(...validVals);
    const vMax = Math.max(...validVals);
    const scale = Math.sqrt(validVals.length / Math.max(1, N));
    const zCol = windowRuns.map((r) => {
      const v = r.covariates[c.key];
      return v !== null && Number.isFinite(v) ? ((v - mu) / sd) * scale : 0;
    });
    covStats.set(c.key, { mu, sd, min: vMin, max: vMax, n: validVals.length, zCol });
  }

  const designX: number[][] = windowRuns.map((_, i) => [
    1,
    ...eligibleCovs.map((c) => covStats.get(c.key)!.zCol[i]),
  ]);
  const mainFit = fitLoocvRidgeModel(designX, yRaw);
  const bestLambda = mainFit.bestLambda;
  const bestLoocvR2 = mainFit.loocvR2;
  const inSampleR2 = mainFit.inSampleR2;
  const ridgeBetas = mainFit.betaVec.slice(1);
  const yPredTargetUnits = mainFit.yhatTargetUnits;

  // Build per-run Shapley attributions in target units
  const runsOut = windowRuns.map((r, i) => {
    const shapley: Record<string, number> = {};
    eligibleCovs.forEach((c, j) => {
      const st = covStats.get(c.key)!;
      if (r.covariates[c.key] !== null) {
        shapley[c.key] = Number((ridgeBetas[j] * st.zCol[i] * ySd).toFixed(3));
      }
    });
    const { rawFlow, ctlVal, ...clean } = r;
    return {
      ...clean,
      predictedTarget: yPredTargetUnits[i],
      shapley,
    };
  });

  // Step 4: Pairwise Spearman, Partial Spearman, LOESS & BH-FDR
  const rawImpacts = activeCatalog.map((meta) => {
    const pairs = windowRuns
      .map((r, i) => ({
        r,
        x: r.covariates[meta.key],
        y: yRaw[i],
        ctl: r.ctlVal,
        dist: r.distanceKm,
        idx: i,
      }))
      .filter((item): item is typeof item & { x: number } => item.x !== null && Number.isFinite(item.x));

    const n = pairs.length;
    if (n < 6) {
      return {
        ...meta,
        n,
        coveragePct: Math.round((n / Math.max(1, N)) * 100),
        ridgeBeta: 0,
        meanAbsShap: 0,
        spearmanRho: 0,
        partialRho: 0,
        pValue: 1,
        qValue: 1,
        significance: 'noise' as const,
        direction: 'positive' as const,
        sweetSpotText: null,
        loess: [],
        beeswarm: [],
      };
    }

    const xs = pairs.map((p) => p.x);
    const ys = pairs.map((p) => p.y);
    const rx = rankArray(xs);
    const ry = rankArray(ys);
    const spearmanRho = pearson(rx, ry);

    let partialRho = spearmanRho;
    if (adjusted && n >= 10) {
      const rCtl = rankArray(pairs.map((p) => p.ctl));
      const rDist = rankArray(pairs.map((p) => p.dist));
      const rxRes = residualize1D(rx, [rCtl, rDist]);
      const ryRes = residualize1D(ry, [rCtl, rDist]);
      partialRho = pearson(rxRes, ryRes);
    }

    const pValue = corrPValue(partialRho, n - (adjusted ? 4 : 2));
    const loessRes = computeLoessWithCI(xs, ys, 24);

    const eligIdx = eligibleCovs.findIndex((c) => c.key === meta.key);
    const ridgeBeta = eligIdx >= 0 ? Number(ridgeBetas[eligIdx].toFixed(3)) : 0;
    const st = covStats.get(meta.key);

    // Beeswarm points
    const xSorted = [...xs].sort((a, b) => a - b);
    const p5 = quantile(xSorted, 0.05);
    const p95 = Math.max(p5 + 1e-6, quantile(xSorted, 0.95));

    const beeswarm = pairs.map((p) => {
      const shap =
        eligIdx >= 0 && st
          ? Number((ridgeBetas[eligIdx] * st.zCol[p.idx] * ySd).toFixed(3))
          : Number((partialRho * ((p.x - mean(xs)) / std(xs)) * 0.25 * ySd).toFixed(3));
      return {
        runId: p.r.id,
        runName: p.r.name,
        date: p.r.date,
        rawVal: p.x,
        normVal: Number(Math.max(0, Math.min(1, (p.x - p5) / (p95 - p5))).toFixed(3)),
        shap,
        targetVal: Number(p.y.toFixed(3)),
      };
    });

    const meanAbsShap = Number(mean(beeswarm.map((b) => Math.abs(b.shap))).toFixed(4));

    return {
      ...meta,
      n,
      coveragePct: Math.round((n / Math.max(1, N)) * 100),
      ridgeBeta,
      meanAbsShap,
      spearmanRho: Number(spearmanRho.toFixed(3)),
      partialRho: Number(partialRho.toFixed(3)),
      pValue,
      qValue: 1,
      significance: 'noise' as 'strong' | 'moderate' | 'suggestive' | 'noise',
      direction: (partialRho >= 0 ? 'positive' : 'negative') as 'positive' | 'negative' | 'nonlinear',
      sweetSpotText: loessRes.sweetSpot ? `${loessRes.sweetSpot} ${meta.unit}` : null,
      loess: loessRes.points,
      beeswarm,
    };
  });

  // Benjamini-Hochberg FDR adjustment across all tested covariates (n >= 6)
  const tested = rawImpacts.filter((imp) => imp.n >= 6).sort((a, b) => a.pValue - b.pValue);
  const M = tested.length;
  let prevQ = 1;
  for (let i = M - 1; i >= 0; i--) {
    const rank = i + 1;
    const q = Math.min(prevQ, (tested[i].pValue * M) / rank);
    prevQ = q;
    tested[i].qValue = Number(Math.min(1, q).toFixed(4));
    if (tested[i].qValue <= 0.08) tested[i].significance = 'strong';
    else if (tested[i].qValue <= 0.20 || tested[i].pValue <= 0.05) tested[i].significance = 'moderate';
    else if (tested[i].pValue <= 0.15) tested[i].significance = 'suggestive';
    else tested[i].significance = 'noise';
  }

  // Sort impacts by composite importance (meanAbsShap + |partialRho|)
  const impacts = [...rawImpacts].sort(
    (a, b) => b.meanAbsShap + Math.abs(b.partialRho) * 0.25 - (a.meanAbsShap + Math.abs(a.partialRho) * 0.25)
  );

  // Step 5: Depth-2 CART Subgroup Discovery ("Peak Flow Recipes & Forced Traps")
  type RulePred = { key: string; op: '>=' | '<='; cut: number };
  const rules: Array<{
    id: string;
    kind: 'flow_recipe' | 'forced_trap';
    conditions: string[];
    keys: string[];
    preds: RulePred[];
    n: number;
    meanTarget: number;
    deltaTarget: number;
    cohenD: number;
    flowPct: number;
    forcedOrDepletedPct: number;
  }> = [];

  if (N >= 14) {
    const minLeaf = Math.max(5, Math.ceil(N * 0.12));
    const topCandidates = impacts.filter((imp) => imp.n >= minLeaf * 2).slice(0, 10);

    type Predicate = { key: string; op: '>=' | '<='; cut: number; text: string; mask: boolean[] };
    const predicates: Predicate[] = [];

    for (const imp of topCandidates) {
      const vals = windowRuns
        .map((r) => r.covariates[imp.key])
        .filter((v): v is number => v !== null)
        .sort((a, b) => a - b);
      if (vals.length < minLeaf * 2) continue;

      const cuts = Array.from(
        new Set([quantile(vals, 0.3), quantile(vals, 0.5), quantile(vals, 0.7)].map((v) => Number(v.toFixed(1))))
      );

      for (const cut of cuts) {
        const fmt = Math.abs(cut) >= 20 ? cut.toFixed(0) : cut.toFixed(1);
        const maskGe = windowRuns.map((r) => r.covariates[imp.key] !== null && r.covariates[imp.key]! >= cut);
        const maskLe = windowRuns.map((r) => r.covariates[imp.key] !== null && r.covariates[imp.key]! <= cut);
        const cntGe = maskGe.filter(Boolean).length;
        const cntLe = maskLe.filter(Boolean).length;
        if (cntGe >= minLeaf && cntGe <= N - minLeaf) {
          predicates.push({ key: imp.key, op: '>=', cut, text: `${imp.shortLabel} ≥ ${fmt} ${imp.unit}`, mask: maskGe });
        }
        if (cntLe >= minLeaf && cntLe <= N - minLeaf) {
          predicates.push({ key: imp.key, op: '<=', cut, text: `${imp.shortLabel} ≤ ${fmt} ${imp.unit}`, mask: maskLe });
        }
      }
    }

    const evaluateMask = (mask: boolean[], conditions: string[], keys: string[], preds: RulePred[]) => {
      const subY: number[] = [];
      let flowCnt = 0;
      let badCnt = 0;
      for (let i = 0; i < N; i++) {
        if (mask[i]) {
          subY.push(yRaw[i]);
          if (windowRuns[i].phenotype === 'flow') flowCnt++;
          if (windowRuns[i].phenotype === 'forced' || windowRuns[i].phenotype === 'depleted') badCnt++;
        }
      }
      const subN = subY.length;
      if (subN < minLeaf || subN > N * 0.72) return;
      const subMean = mean(subY);
      const delta = subMean - yMean;
      const d = delta / ySd;
      if (Math.abs(d) < 0.28) return;

      rules.push({
        id: `${keys.join('+')}-${conditions.join('&')}`,
        kind: d > 0 ? 'flow_recipe' : 'forced_trap',
        conditions,
        keys,
        preds,
        n: subN,
        meanTarget: Number(subMean.toFixed(2)),
        deltaTarget: Number(delta.toFixed(2)),
        cohenD: Number(d.toFixed(2)),
        flowPct: Math.round((flowCnt / subN) * 100),
        forcedOrDepletedPct: Math.round((badCnt / subN) * 100),
      });
    };

    // Single-condition rules
    for (const p1 of predicates) {
      evaluateMask(p1.mask, [p1.text], [p1.key], [{ key: p1.key, op: p1.op, cut: p1.cut }]);
    }
    // Depth-2 conjunctions across distinct covariates
    for (let i = 0; i < predicates.length; i++) {
      for (let j = i + 1; j < predicates.length; j++) {
        if (predicates[i].key === predicates[j].key) continue;
        const conj = predicates[i].mask.map((m, k) => m && predicates[j].mask[k]);
        evaluateMask(
          conj,
          [predicates[i].text, predicates[j].text],
          [predicates[i].key, predicates[j].key],
          [
            { key: predicates[i].key, op: predicates[i].op, cut: predicates[i].cut },
            { key: predicates[j].key, op: predicates[j].op, cut: predicates[j].cut },
          ]
        );
      }
    }
  }

  // Deduplicate rules strictly so each card highlights non-overlapping covariates first
  const pickDistinctRules = (kind: 'flow_recipe' | 'forced_trap', limit = 3) => {
    const candidates = rules
      .filter((r) => r.kind === kind)
      .sort((a, b) => Math.abs(b.cohenD) * Math.sqrt(b.n) - Math.abs(a.cohenD) * Math.sqrt(a.n));
    const chosen: typeof rules = [];
    const usedKeys = new Set<string>();
    // Pass 1: completely disjoint covariates across cards
    for (const c of candidates) {
      if (c.keys.some((k) => usedKeys.has(k))) continue;
      chosen.push(c);
      c.keys.forEach((k) => usedKeys.add(k));
      if (chosen.length >= limit) break;
    }
    // Pass 2: if < limit, allow partial overlap with distinct combination
    if (chosen.length < limit) {
      for (const c of candidates) {
        if (chosen.includes(c)) continue;
        chosen.push(c);
        if (chosen.length >= limit) break;
      }
    }
    return chosen;
  };

  const selectedRuleDefs = [...pickDistinctRules('flow_recipe', 3), ...pickDistinctRules('forced_trap', 3)];
  const selectedRules = selectedRuleDefs.map(({ keys, preds, ...rest }) => rest);

  // Step 6: Distributed Lag Matrix (Lag 0d .. -7d)
  const dailyRunLoad = new Map<string, number>();
  const dailyHiLoad = new Map<string, number>();
  const dailyCrossLoad = new Map<string, number>();
  for (const { act, date } of indexedActs) {
    const ld = act.icu_training_load || 0;
    if (RUNNING_SET.has(act.type)) {
      dailyRunLoad.set(date, (dailyRunLoad.get(date) || 0) + ld);
      if (classifyCohort(act) !== 'easy') {
        dailyHiLoad.set(date, (dailyHiLoad.get(date) || 0) + ld);
      }
    } else if (STRENGTH_SET.has(act.type)) {
      dailyCrossLoad.set(date, (dailyCrossLoad.get(date) || 0) + ld);
    }
  }

  const lagDrivers: Array<{
    key: string;
    label: string;
    cross?: boolean;
    getter: (runDate: string, lag: number) => number | null;
  }> = [
    {
      key: 'sleep',
      label: 'Sleep Duration (h)',
      getter: (d, lag) => {
        const w = getWellDay(d, lag);
        return w && typeof w.sleepSecs === 'number' && w.sleepSecs > 3600 ? w.sleepSecs / 3600 : null;
      },
    },
    {
      key: 'hrv',
      label: 'Overnight HRV (ms)',
      getter: (d, lag) => {
        const w = getWellDay(d, lag);
        return w && typeof w.hrv === 'number' && w.hrv > 0 ? w.hrv : null;
      },
    },
    {
      key: 'rhr',
      label: 'Resting HR (bpm)',
      getter: (d, lag) => {
        const w = getWellDay(d, lag);
        return w && typeof w.restingHR === 'number' && w.restingHR > 25 ? w.restingHR : null;
      },
    },
    {
      key: 'run_load',
      label: 'Running Load',
      getter: (d, lag) => {
        if (lag === 0) return null; // lag 0 run load is today's own run
        const dt = new Date(`${d}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + lag);
        return dailyRunLoad.get(dt.toISOString().slice(0, 10)) || 0;
      },
    },
    {
      key: 'hi_run',
      label: 'Workout / Threshold Load',
      getter: (d, lag) => {
        if (lag === 0) return null;
        const dt = new Date(`${d}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + lag);
        return dailyHiLoad.get(dt.toISOString().slice(0, 10)) || 0;
      },
    },
    {
      key: 'strength_load',
      label: 'Strength / HIIT Load',
      cross: true,
      getter: (d, lag) => {
        const dt = new Date(`${d}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + lag);
        return dailyCrossLoad.get(dt.toISOString().slice(0, 10)) || 0;
      },
    },
  ];

  const lagMatrix = lagDrivers
    .filter((drv) => includeCrossTraining || !drv.cross)
    .map((drv) => {
      const lags = [0, -1, -2, -3, -4, -5, -6, -7].map((lagDays) => {
        const pairs: { x: number; y: number }[] = [];
        for (let i = 0; i < N; i++) {
          const v = drv.getter(windowRuns[i].date, lagDays);
          if (v !== null && Number.isFinite(v)) {
            pairs.push({ x: v, y: yRaw[i] });
          }
        }
        if (pairs.length < 8) return { lagDays, rho: 0, pValue: 1, n: pairs.length };
        const rx = rankArray(pairs.map((p) => p.x));
        const ry = rankArray(pairs.map((p) => p.y));
        const rho = pearson(rx, ry);
        return {
          lagDays,
          rho: Number(rho.toFixed(3)),
          pValue: Number(corrPValue(rho, pairs.length - 2).toFixed(4)),
          n: pairs.length,
        };
      });
      return { driverKey: drv.key, driverLabel: drv.label, lags };
    });

  // Step 7: Preceding-Day Sequence Breakdown
  const seqDefs: Array<{
    key: 'rest' | 'easy_run' | 'strength' | 'hard_run' | 'streak_3plus';
    label: string;
    subtitle: string;
  }> = [
    { key: 'rest', label: 'After Full Rest', subtitle: 'No run or lift in prior 24h' },
    { key: 'easy_run', label: 'After Easy Run', subtitle: '2nd day · aerobic prior run' },
    { key: 'strength', label: 'After Strength / HIIT', subtitle: 'Lift/HIIT within 36h' },
    { key: 'hard_run', label: 'After Hard Workout', subtitle: 'Threshold/Long within 36h' },
    { key: 'streak_3plus', label: '3+ Day Run Streak', subtitle: '3 or more consecutive run days' },
  ];

  const sequenceBuckets = seqDefs
    .filter((s) => includeCrossTraining || s.key !== 'strength')
    .map((s) => {
      const matching = windowRuns
        .map((r, i) => ({ r, y: yRaw[i] }))
        .filter((x) => x.r.precedingContext === s.key);
      const cnt = matching.length;
      if (cnt === 0) {
        return {
          ...s,
          n: 0,
          meanTarget: 0,
          flowPct: 0,
          forcedPct: 0,
          heavyLegsPct: 0,
          depletedPct: 0,
        };
      }
      return {
        ...s,
        n: cnt,
        meanTarget: Number(mean(matching.map((m) => m.y)).toFixed(2)),
        flowPct: Math.round((matching.filter((m) => m.r.phenotype === 'flow').length / cnt) * 100),
        forcedPct: Math.round((matching.filter((m) => m.r.phenotype === 'forced').length / cnt) * 100),
        heavyLegsPct: Math.round((matching.filter((m) => m.r.phenotype === 'heavy_legs').length / cnt) * 100),
        depletedPct: Math.round((matching.filter((m) => m.r.phenotype === 'depleted').length / cnt) * 100),
      };
    });

  const phenotypeCounts: Record<RunPhenotype, number> = {
    flow: windowRuns.filter((r) => r.phenotype === 'flow').length,
    forced: windowRuns.filter((r) => r.phenotype === 'forced').length,
    heavy_legs: windowRuns.filter((r) => r.phenotype === 'heavy_legs').length,
    depleted: windowRuns.filter((r) => r.phenotype === 'depleted').length,
  };

  // Step 8: Out-of-Sample Current / Upcoming Day Run Forecast
  let todayForecast: TodayRunForecast | null = null;
  try {
    const sched = getAthleteScheduleAndTz();
    const todayLocalDate = getLocalTodayDate(sched.timezone);
    const forecastDate = params.forecastDate || todayLocalDate;
    const isToday = forecastDate === todayLocalDate;

    const plannedRow = db
      .prepare(
        `SELECT id, start_date_local, category, type, name, paired_activity_id, event_json
         FROM events
         WHERE substr(start_date_local, 1, 10) = ?
           AND (type IN ('Run','TrailRun','VirtualRun','Track') OR category = 'WORKOUT')
         ORDER BY start_date_local ASC
         LIMIT 1`
      )
      .get(forecastDate) as any;

    let plannedEvent: ForecastPlannedEvent | null = null;
    if (plannedRow) {
      let evJson: any = {};
      try {
        evJson = JSON.parse(plannedRow.event_json || '{}');
      } catch {
        // ignore
      }
      plannedEvent = {
        id: Number(plannedRow.id),
        name: String(plannedRow.name || 'Planned Run'),
        startDateLocal: String(plannedRow.start_date_local || `${forecastDate}T18:00:00`),
        description: String(evJson.description || ''),
        plannedLoad: typeof evJson.icu_training_load === 'number' ? evJson.icu_training_load : null,
        inferredCohort: classifyPlannedEventCohort({ name: plannedRow.name, description: evJson.description }),
        pairedActivityId: plannedRow.paired_activity_id || null,
      };
    }

    const completedMatches = normalizedRuns.filter((r) => r.date === forecastDate);
    const completedRaw = completedMatches.length > 0 ? completedMatches[completedMatches.length - 1] : null;
    const isSimulatedHour = typeof params.forecastHour === 'number' && Number.isFinite(params.forecastHour);
    const status: 'upcoming' | 'completed_today' =
      completedRaw && !isSimulatedHour ? 'completed_today' : 'upcoming';

    const dow = new Date(`${forecastDate}T12:00:00Z`).getUTCDay();
    const defaultTime = dow === 0 || dow === 6 ? sched.weekendRunTime : sched.weekdayRunTime;
    const plannedTimePart = plannedEvent?.startDateLocal?.split('T')[1]?.slice(0, 5) || defaultTime;
    const [defH, defM] = plannedTimePart.split(':').map(Number);
    const defaultHour = Number(((defH || 18) + (defM || 0) / 60).toFixed(2));

    let startHour = defaultHour;
    let referenceStartLocal = `${forecastDate}T${plannedTimePart}:00`;

    if (isSimulatedHour) {
      startHour = Math.max(0, Math.min(23.75, params.forecastHour!));
      const hh = Math.floor(startHour);
      const mm = Math.round((startHour - hh) * 60);
      referenceStartLocal = `${forecastDate}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
    } else if (status === 'completed_today' && completedRaw) {
      referenceStartLocal = completedRaw.startDateLocal;
      const tp = String(completedRaw.startDateLocal).split('T')[1] || '12:00:00';
      const [ch, cm] = tp.split(':').map(Number);
      startHour = Number(((ch || 12) + (cm || 0) / 60).toFixed(2));
    }

    const cachedWeather = readCachedWeatherForDate(forecastDate, startHour);
    const weatherUsed: TodayRunForecast['weatherUsed'] =
      params.weatherOverride &&
      (params.weatherOverride.tempC !== undefined || params.weatherOverride.windSpeedMs !== undefined)
        ? {
            source: params.weatherOverride.source || 'live',
            slotTime: params.weatherOverride.slotTime ?? cachedWeather.weather.slotTime,
            tempC:
              params.weatherOverride.tempC !== undefined
                ? params.weatherOverride.tempC
                : cachedWeather.weather.tempC,
            windSpeedMs:
              params.weatherOverride.windSpeedMs !== undefined
                ? params.weatherOverride.windSpeedMs
                : cachedWeather.weather.windSpeedMs,
            windGustsKmh:
              params.weatherOverride.windGustsKmh !== undefined
                ? params.weatherOverride.windGustsKmh
                : cachedWeather.weather.windGustsKmh,
            precipMm:
              params.weatherOverride.precipMm !== undefined
                ? params.weatherOverride.precipMm
                : cachedWeather.weather.precipMm,
          }
        : cachedWeather.weather;

    const refTs = new Date(referenceStartLocal).getTime();
    const { covariates: fCovs, precedingContext: fCtxKey } = extractPreRunCovariates({
      date: forecastDate,
      refTs: Number.isFinite(refTs) ? refTs : new Date(`${forecastDate}T18:00:00`).getTime(),
      excludeActivityId: completedRaw?.id,
      startHour,
      weatherTemp: weatherUsed.tempC,
      windSpeed: weatherUsed.windSpeedMs,
      getWellDay,
      getLatestWellUpTo,
      medianSleepH,
      indexedActs,
    });

    // Strict out-of-sample training pool (exclude forecastDate so completed run today never leaks)
    let trainRuns = windowRuns.filter((r) => r.date !== forecastDate);
    let cohortUsed: RunCohort = cohort;
    let fallbackNote: string | null = null;
    if (trainRuns.length < 12) {
      const fullPool = normalizedRuns.filter((r) => r.date !== forecastDate && getRawTarget(r) !== null);
      if (fullPool.length >= 12) {
        trainRuns = fullPool;
        cohortUsed = 'all';
        fallbackNote = `Expanded to full run history (${fullPool.length} runs) because active filter had <12 prior runs.`;
      }
    }

    if (trainRuns.length >= 10) {
      const fN = trainRuns.length;
      const fEligible = activeCatalog.filter((c) => {
        const cnt = trainRuns.filter((r) => r.covariates[c.key] !== null).length;
        return cnt >= Math.max(6, Math.floor(fN * 0.15));
      });

      const fStats = new Map<
        string,
        { mu: number; sd: number; scale: number; zCol: number[] }
      >();
      for (const c of fEligible) {
        const vals = trainRuns
          .map((r) => r.covariates[c.key])
          .filter((v): v is number => v !== null && Number.isFinite(v));
        const mu = mean(vals);
        const sd = std(vals, mu);
        const scale = Math.sqrt(vals.length / Math.max(1, fN));
        const zCol = trainRuns.map((r) => {
          const v = r.covariates[c.key];
          return v !== null && Number.isFinite(v) ? ((v - mu) / sd) * scale : 0;
        });
        fStats.set(c.key, { mu, sd, scale, zCol });
      }

      const fDesignX = trainRuns.map((_, i) => [1, ...fEligible.map((c) => fStats.get(c.key)!.zCol[i])]);
      const xNew = [
        1,
        ...fEligible.map((c) => {
          const v = fCovs[c.key];
          const st = fStats.get(c.key)!;
          return v !== null && Number.isFinite(v) ? ((v - st.mu) / st.sd) * st.scale : 0;
        }),
      ];

      const flowModel = fitLoocvRidgeModel(
        fDesignX,
        trainRuns.map((r) => r.flowScore)
      );
      const cardiacModel = fitLoocvRidgeModel(
        fDesignX,
        trainRuns.map((r) => r.cardiacAxis)
      );
      const mechModel = fitLoocvRidgeModel(
        fDesignX,
        trainRuns.map((r) => r.mechanicalAxis)
      );
      const cerModel = fitLoocvRidgeModel(
        fDesignX,
        trainRuns.map((r) => r.cerZ)
      );
      const activeModel =
        target === 'flow' && adjusted
          ? flowModel
          : fitLoocvRidgeModel(
              fDesignX,
              trainRuns.map((r) => getRawTarget(r)!)
            );

      const flowPred = predictWithRidge(flowModel, xNew);
      const cardiacPred = predictWithRidge(cardiacModel, xNew);
      const mechPred = predictWithRidge(mechModel, xNew);
      const cerPred = predictWithRidge(cerModel, xNew);
      const activePred = predictWithRidge(activeModel, xNew);

      const toFlowIndex = (fs: number) => Math.round(Math.max(5, Math.min(99, 50 + 16 * fs)));
      const predictedFlowScore = Number(flowPred.pred.toFixed(3));
      const flowScoreCI80: [number, number] = [
        Number(flowPred.ci80[0].toFixed(3)),
        Number(flowPred.ci80[1].toFixed(3)),
      ];
      const predictedFlowIndex = toFlowIndex(predictedFlowScore);
      const flowIndexCI80: [number, number] = [
        toFlowIndex(flowScoreCI80[0]),
        toFlowIndex(flowScoreCI80[1]),
      ];

      const predictedCerZ = Number(cerPred.pred.toFixed(3));
      const predictedHrResidualBpm = Number((predictedCerZ * hrResidSd).toFixed(1));
      const predictedCardiacAxis = Number(cardiacPred.pred.toFixed(3));
      const predictedMechanicalAxis = Number(mechPred.pred.toFixed(3));

      const rhoCM = pearson(cardiacModel.looResiduals, mechModel.looResiduals);
      const phenotypeProbabilities = bivariateQuadrantProbs(
        cardiacPred.pred,
        cardiacPred.se,
        mechPred.pred,
        mechPred.se,
        rhoCM
      );
      const phenoOrder: RunPhenotype[] = ['flow', 'heavy_legs', 'forced', 'depleted'];
      const mostLikelyPhenotype = [...phenoOrder].sort(
        (a, b) => phenotypeProbabilities[b] - phenotypeProbabilities[a]
      )[0];

      // Shapley drivers (non-null eligible covariates today)
      const drivers: ForecastShapleyDriver[] = [];
      const missingCovariates: string[] = [];
      fEligible.forEach((c, j) => {
        const val = fCovs[c.key];
        const st = fStats.get(c.key)!;
        if (val === null || !Number.isFinite(val)) {
          missingCovariates.push(c.shortLabel);
          return;
        }
        const shap = Number((flowModel.betaVec[j + 1] * xNew[j + 1] * flowModel.ySd).toFixed(3));
        const activeTargetShap = Number(
          (activeModel.betaVec[j + 1] * xNew[j + 1] * activeModel.ySd).toFixed(3)
        );
        drivers.push({
          key: c.key,
          label: c.label,
          shortLabel: c.shortLabel,
          unit: c.unit,
          category: c.category,
          value: Number(val.toFixed(2)),
          baselineMean: Number(st.mu.toFixed(2)),
          shap,
          activeTargetShap,
        });
      });
      drivers.sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap));
      const topBoosters = drivers.filter((d) => d.shap > 0.01).slice(0, 3);
      const topDrags = drivers.filter((d) => d.shap < -0.01).slice(0, 3);

      // Active CART Rules matching today's covariates
      const matchedRules: ForecastMatchedRule[] = selectedRuleDefs
        .filter((r) =>
          r.preds.every((pr) => {
            const v = fCovs[pr.key];
            if (v === null || !Number.isFinite(v)) return false;
            return pr.op === '>=' ? v >= pr.cut : v <= pr.cut;
          })
        )
        .map((r) => ({
          id: r.id,
          kind: r.kind,
          conditions: r.conditions,
          n: r.n,
          cohenD: r.cohenD,
          flowPct: r.flowPct,
          forcedOrDepletedPct: r.forcedOrDepletedPct,
        }));

      // Nearest Historical Twins
      const twinScored: Array<{ run: (typeof trainRuns)[number]; dist: number; sim: number }> = [];
      for (const r of trainRuns) {
        let wSum = 0;
        let sqSum = 0;
        let shared = 0;
        fEligible.forEach((c, j) => {
          const vToday = fCovs[c.key];
          const vHist = r.covariates[c.key];
          if (vToday !== null && vHist !== null && Number.isFinite(vToday) && Number.isFinite(vHist)) {
            const st = fStats.get(c.key)!;
            const diffZ = (vToday - vHist) / st.sd;
            const w = 0.35 + Math.abs(flowModel.betaVec[j + 1]);
            sqSum += w * diffZ * diffZ;
            wSum += w;
            shared++;
          }
        });
        if (shared >= 4 && wSum > 0) {
          const dist = Math.sqrt(sqSum / wSum);
          const sim = Math.round(100 * Math.exp(-dist / 2.2));
          twinScored.push({ run: r, dist, sim });
        }
      }
      twinScored.sort((a, b) => a.dist - b.dist);
      const top8 = twinScored.slice(0, 8);
      const historicalTwins: ForecastTwinRun[] = twinScored.slice(0, 5).map(({ run, sim }) => ({
        id: run.id,
        date: run.date,
        name: run.name,
        cohort: run.cohort,
        phenotype: run.phenotype,
        flowIndex: run.flowIndex,
        flowScore: run.flowScore,
        hrResidualBpm: run.hrResidualBpm,
        similarityPct: sim,
      }));
      const neighborSummary = {
        k: top8.length,
        flowPct:
          top8.length > 0
            ? Math.round((top8.filter((x) => x.run.phenotype === 'flow').length / top8.length) * 100)
            : 0,
        forcedOrDepletedPct:
          top8.length > 0
            ? Math.round(
                (top8.filter(
                  (x) => x.run.phenotype === 'forced' || x.run.phenotype === 'depleted'
                ).length /
                  top8.length) *
                  100
              )
            : 0,
        meanFlowIndex:
          top8.length > 0 ? Math.round(mean(top8.map((x) => x.run.flowIndex))) : 50,
      };

      const ctxDef = seqDefs.find((s) => s.key === fCtxKey) || seqDefs[0];
      const ctxMatches = trainRuns.filter((r) => r.precedingContext === fCtxKey);
      const precedingContext = {
        key: fCtxKey,
        label: ctxDef.label,
        subtitle: ctxDef.subtitle,
        historicalN: ctxMatches.length,
        historicalFlowPct:
          ctxMatches.length > 0
            ? Math.round((ctxMatches.filter((r) => r.phenotype === 'flow').length / ctxMatches.length) * 100)
            : 0,
        historicalForcedOrDepletedPct:
          ctxMatches.length > 0
            ? Math.round(
                (ctxMatches.filter((r) => r.phenotype === 'forced' || r.phenotype === 'depleted').length /
                  ctxMatches.length) *
                  100
              )
            : 0,
      };

      const outlook: TodayRunForecast['outlook'] =
        predictedFlowIndex >= 60
          ? 'prime'
          : predictedFlowIndex >= 53
          ? 'favorable'
          : predictedFlowIndex >= 46
          ? 'neutral'
          : predictedFlowIndex >= 39
          ? 'caution'
          : 'strained';

      const badProb = phenotypeProbabilities.forced + phenotypeProbabilities.depleted;
      const qualitySessionSuitability: TodayRunForecast['qualitySessionSuitability'] =
        predictedFlowIndex >= 52 && badProb < 45
          ? 'green'
          : predictedFlowIndex < 42 || badProb >= 60
          ? 'red'
          : 'amber';

      const covRatio = drivers.length / Math.max(1, fEligible.length);
      const confidenceTier: TodayRunForecast['confidenceTier'] =
        flowModel.loocvR2 >= 0.12 && covRatio >= 0.75
          ? 'high'
          : flowModel.loocvR2 >= 0.05 && covRatio >= 0.5
          ? 'moderate'
          : 'low';

      const hourOptionsMap = new Map<
        number,
        { hour: number; label: string; tempC: number | null; windSpeedMs: number | null; isPlanned?: boolean }
      >();
      const addHourOpt = (
        h: number,
        lbl: string,
        tempC: number | null,
        windSpeedMs: number | null,
        isPlanned = false
      ) => {
        const key = Math.round(h * 4) / 4;
        const existing = hourOptionsMap.get(key);
        if (!existing || isPlanned || tempC !== null) {
          hourOptionsMap.set(key, {
            hour: Number(h.toFixed(2)),
            label: lbl,
            tempC: tempC ?? existing?.tempC ?? null,
            windSpeedMs: windSpeedMs ?? existing?.windSpeedMs ?? null,
            isPlanned: isPlanned || existing?.isPlanned,
          });
        }
      };
      addHourOpt(defaultHour, `${plannedTimePart} (Planned)`, weatherUsed.tempC, weatherUsed.windSpeedMs, true);
      for (const opt of cachedWeather.hourOptions) {
        addHourOpt(opt.hour, opt.label, opt.tempC, opt.windSpeedMs, false);
      }
      for (const presetH of [7, 12, 16, 18, 20]) {
        if (![...hourOptionsMap.keys()].some((k) => Math.abs(k - presetH) < 0.6)) {
          addHourOpt(presetH, `${String(presetH).padStart(2, '0')}:00`, null, null, false);
        }
      }
      const availableHourOptions = [...hourOptionsMap.values()].sort((a, b) => a.hour - b.hour);

      const boosterTxt = topBoosters[0]
        ? `${topBoosters[0].shortLabel} (${topBoosters[0].value} ${topBoosters[0].unit}, +${topBoosters[0].shap.toFixed(2)}σ)`
        : null;
      const dragTxt = topDrags[0]
        ? `${topDrags[0].shortLabel} (${topDrags[0].value} ${topDrags[0].unit}, ${topDrags[0].shap.toFixed(2)}σ)`
        : null;
      const hrTxt =
        predictedHrResidualBpm >= 0.4
          ? `~${predictedHrResidualBpm.toFixed(1)} bpm cooler HR than normal`
          : predictedHrResidualBpm <= -0.4
          ? `~${Math.abs(predictedHrResidualBpm).toFixed(1)} bpm higher HR cost than normal`
          : 'neutral cardiac cost vs baseline';
      const guidanceParts = [
        `Predicted Flow ${predictedFlowIndex}/100 (80% CI ${flowIndexCI80[0]}–${flowIndexCI80[1]}) with ${hrTxt}.`,
      ];
      if (boosterTxt) guidanceParts.push(`Top tailwind: ${boosterTxt}.`);
      if (dragTxt) guidanceParts.push(`Primary drag: ${dragTxt}.`);
      if (qualitySessionSuitability === 'red') {
        guidanceParts.push('High strain risk — keep effort strictly aerobic (≤151 bpm) or shift quality work.');
      } else if (qualitySessionSuitability === 'amber') {
        guidanceParts.push('Moderate readiness — start conservatively and respect HR/effort caps.');
      } else {
        guidanceParts.push('Favorable physiological window for planned pace or quality work.');
      }

      todayForecast = {
        date: forecastDate,
        todayDate: todayLocalDate,
        isToday,
        status,
        referenceStartLocal,
        startHour,
        cohortUsed,
        fallbackNote,
        plannedEvent,
        completedRunOnDate: completedRaw
          ? {
              id: completedRaw.id,
              name: completedRaw.name,
              startDateLocal: completedRaw.startDateLocal,
              distanceKm: completedRaw.distanceKm,
              durationMin: completedRaw.durationMin,
              avgHr: completedRaw.avgHr,
              expectedHr: completedRaw.expectedHr,
              hrResidualBpm: completedRaw.hrResidualBpm,
              flowScore: completedRaw.flowScore,
              flowIndex: completedRaw.flowIndex,
              phenotype: completedRaw.phenotype,
              cohort: completedRaw.cohort,
            }
          : null,
        outlook,
        qualitySessionSuitability,
        confidenceTier,
        trainingRunCount: fN,
        flowModelLoocvR2: flowModel.loocvR2,
        activeTargetLoocvR2: activeModel.loocvR2,
        availableCovariatesCount: drivers.length,
        eligibleCovariatesCount: fEligible.length,
        missingCovariates,
        predictedFlowIndex,
        flowIndexCI80,
        predictedFlowScore,
        flowScoreCI80,
        predictedActiveTarget: Number(activePred.pred.toFixed(3)),
        activeTargetCI80: [
          Number(activePred.ci80[0].toFixed(3)),
          Number(activePred.ci80[1].toFixed(3)),
        ],
        predictedCerZ,
        predictedHrResidualBpm,
        predictedCardiacAxis,
        predictedMechanicalAxis,
        phenotypeProbabilities,
        mostLikelyPhenotype,
        precedingContext,
        drivers,
        topBoosters,
        topDrags,
        matchedRules,
        historicalTwins,
        neighborSummary,
        weatherUsed,
        availableHourOptions,
        planningGuidance: guidanceParts.join(' '),
      };
    }
  } catch {
    todayForecast = null;
  }

  return {
    meta: {
      totalRunsAvailable: normalizedRuns.length,
      filteredRunCount: N,
      fromDate,
      toDate,
      minAvailableDate,
      maxAvailableDate,
      cohort,
      target,
      adjusted,
      includeCrossTraining,
      modelR2InSample: inSampleR2,
      modelR2Loocv: bestLoocvR2,
      optimalLambda: bestLambda,
      baselineMean: Number(yMean.toFixed(3)),
      phenotypeCounts,
    },
    covariateCatalog: activeCatalog,
    runs: runsOut,
    impacts,
    rules: selectedRules,
    lagMatrix,
    sequenceBuckets,
    todayForecast,
  };
}

export function buildRunForecastForDate(params?: {
  forecastDate?: string;
  forecastHour?: number;
  cohort?: RunCohort;
  days?: number;
  includeCrossTraining?: boolean;
  weatherOverride?: ForecastWeatherOverride | null;
}) {
  const days = Math.min(365, Math.max(30, Number(params?.days) || 180));
  const maxRow = db
    .prepare(
      "SELECT MAX(substr(start_date_local, 1, 10)) as d FROM activities WHERE type IN ('Run','TrailRun','VirtualRun','Track')"
    )
    .get() as { d: string | null };
  const to = maxRow?.d || new Date().toISOString().slice(0, 10);
  const dt = new Date(`${to}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - days);
  const from = dt.toISOString().slice(0, 10);

  const res = buildPatternAnalysis({
    from,
    to,
    cohort: params?.cohort || 'all',
    target: 'flow',
    adjusted: true,
    includeCrossTraining: params?.includeCrossTraining ?? true,
    forecastDate: params?.forecastDate,
    forecastHour: params?.forecastHour,
    weatherOverride: params?.weatherOverride ?? null,
  });

  return {
    forecast: res.todayForecast,
    meta: res.meta,
  };
}
