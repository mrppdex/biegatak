export interface GlossaryEntry {
  key: string;
  title: string;
  subtitle?: string;
  summary: string;
  howToRead?: string;
}

export const PATTERN_GLOSSARY: Record<string, GlossaryEntry> = {
  // ---------------- 22 Covariates ----------------
  sleep_hours: {
    key: 'sleep_hours',
    title: 'Last Night Sleep',
    subtitle: 'Overnight Duration (hours)',
    summary: 'Total sleep time recorded by your wearable the night immediately before this run.',
    howToRead: 'Most runners show an inflection drop below ~7.0h and peak aerobic efficiency around 7.5–8.5h.',
  },
  sleep_debt_3d: {
    key: 'sleep_debt_3d',
    title: '3-Night Sleep Balance',
    subtitle: 'Cumulative Deficit / Surplus (hours)',
    summary: 'Sum of the last 3 nights of sleep minus your personal median sleep duration.',
    howToRead: 'Negative values indicate multi-night sleep debt even if last night alone looked okay; positive = banked recovery.',
  },
  sleep_score: {
    key: 'sleep_score',
    title: 'Sleep Quality Score',
    subtitle: 'Wearable Composite (0–100)',
    summary: 'Your wearable’s morning sleep quality index combining duration, sleep stages, and restlessness.',
    howToRead: 'Higher scores generally align with lower cardiac cost and steadier pacing.',
  },
  hrv_z_28d: {
    key: 'hrv_z_28d',
    title: 'Overnight HRV (vs 28d Baseline)',
    subtitle: 'Autonomic Readiness z-score (σ)',
    summary: 'Morning Heart Rate Variability expressed as standard deviations from your rolling 28-day personal baseline.',
    howToRead: 'Near 0 to +1σ = well recovered; drops below -1σ often precede sympathetic strain or heavy legs.',
  },
  hrv_stability_7d: {
    key: 'hrv_stability_7d',
    title: '7d Autonomic Stability',
    subtitle: 'Inverse HRV Coefficient of Variation (%)',
    summary: 'Measures how steady your overnight HRV has been over the past 7 days (100 minus CV%).',
    howToRead: 'Higher stability indicates smooth adaptation to training; volatile swings signal unresolved stress.',
  },
  rhr_delta_28d: {
    key: 'rhr_delta_28d',
    title: 'Resting HR Δ (vs 28d Baseline)',
    subtitle: 'Morning Cardiac Drift (bpm)',
    summary: 'Run-morning Resting Heart Rate minus your rolling 28-day average.',
    howToRead: 'Spikes of +2 to +5 bpm above baseline are a classic early warning of fatigue, poor sleep, or fighting an illness.',
  },
  hours_since_prev_run: {
    key: 'hours_since_prev_run',
    title: 'Rest Since Previous Run',
    subtitle: 'Inter-Run Recovery Window (hours)',
    summary: 'Exact elapsed hours between the start of your previous run and this run (capped at 144h).',
    howToRead: 'Too short (<20h) can leave glycogen/muscles depleted; very long (>96h) can occasionally feel rusty on the first run back.',
  },
  run_streak_days: {
    key: 'run_streak_days',
    title: 'Consecutive Run Streak',
    subtitle: 'Back-to-Back Running Days',
    summary: 'How many consecutive calendar days you have run entering this session (1 = ran after a rest day).',
    howToRead: 'Streaks of 3+ days often increase cardiovascular drift ("Forced" runs) unless easy days are kept strictly aerobic.',
  },
  prev_24h_run_load: {
    key: 'prev_24h_run_load',
    title: 'Prior 24h Running Load',
    subtitle: 'Acute Running Stress',
    summary: 'Total Intervals.icu running training load accumulated in the 24 hours immediately before this run.',
    howToRead: 'High 24h load tests how well you absorb back-to-back running volume.',
  },
  prev_48h_hi_mins: {
    key: 'prev_48h_hi_mins',
    title: 'Prior 48h Z4+ Intensity',
    subtitle: 'Threshold / VO2max Exposure (min)',
    summary: 'Minutes spent in Heart Rate Zones 4 through 7 across the preceding 48 hours.',
    howToRead: 'Hard anaerobic/threshold work typically takes 36–48h for full neuromuscular and glycogen clearance.',
  },
  prev_48h_max_km: {
    key: 'prev_48h_max_km',
    title: 'Longest Run in Prior 48h',
    subtitle: 'Recent Long-Run Carryover (km)',
    summary: 'Distance of the single longest run completed in the 48 hours before this session.',
    howToRead: 'Long runs (≥14 km) often cause delayed heavy legs 24–48h later even when resting HR looks normal.',
  },
  grey_zone_7d_pct: {
    key: 'grey_zone_7d_pct',
    title: '7d Grey-Zone (Z3) Share',
    subtitle: 'Moderate-Intensity Creep (%)',
    summary: 'Percentage of your last 7 days of running spent in moderate Zone 3 ("tempo/grey zone") rather than easy Z1–Z2.',
    howToRead: 'Too much Z3 on easy days accumulates fatigue without the peak stimulus of Z4/Z5 workouts.',
  },
  prev_24h_strength_load: {
    key: 'prev_24h_strength_load',
    title: 'Prior 24h Strength / HIIT Load',
    subtitle: 'Cross-Training Interference',
    summary: 'Training load from WeightTraining or HIIT completed in the 24 hours before running.',
    howToRead: 'Heavy lower-body lifting or HIIT within 24h can depress running economy and shorten stride length.',
  },
  prev_48h_strength_sessions: {
    key: 'prev_48h_strength_sessions',
    title: 'Strength Sessions (Prior 48h)',
    subtitle: 'Recent Lifting / HIIT Count',
    summary: 'Number of WeightTraining or HIIT sessions logged in the 48 hours before this run.',
    howToRead: 'Helps separate DOMS (delayed muscle soreness peaking 24–48h post-lift) from aerobic fatigue.',
  },
  prev_3d_cross_load: {
    key: 'prev_3d_cross_load',
    title: '3-Day Cross-Training Load',
    subtitle: 'Total Non-Running Load (72h)',
    summary: 'Combined training load from all non-running sports (Strength, HIIT, Swim, Walk, Climb) over the prior 72 hours.',
    howToRead: 'High cross-training load stacked on top of running volume often explains unexplained heavy legs.',
  },
  tsb: {
    key: 'tsb',
    title: 'TSB — Form / Freshness',
    subtitle: 'Training Stress Balance (CTL − ATL)',
    summary: 'Pre-run chronic fitness (CTL) minus acute fatigue (ATL) from the day before the run.',
    howToRead: 'Positive (+5 to +20) = tapered/fresh; -5 to -20 = productive building block; below -25 = high overreaching risk.',
  },
  acwr: {
    key: 'acwr',
    title: 'ACWR — Acute:Chronic Workload Ratio',
    subtitle: 'Pre-Run Fatigue-to-Fitness Ratio (ATL ÷ CTL)',
    summary: 'Compares your short-term 7-day load (ATL) against your 42-day baseline fitness (CTL) entering the run.',
    howToRead: '0.8–1.25x is the classic adaptation sweet spot; >1.4x indicates a rapid training ramp; <0.8x signals tapering or downtime.',
  },
  ramp_rate: {
    key: 'ramp_rate',
    title: '7d Fitness Ramp Rate',
    subtitle: 'Weekly CTL Slope (CTL / week)',
    summary: 'How rapidly your chronic training load (CTL) has been climbing over the prior 7 days.',
    howToRead: '+2 to +5 CTL/wk is a strong sustainable build; sustained >+7/wk raises injury and fatigue risk.',
  },
  monotony_7d: {
    key: 'monotony_7d',
    title: '7d Load Monotony',
    subtitle: 'Foster Training Monotony (Mean ÷ SD)',
    summary: 'Mean daily training load divided by its standard deviation over the prior 7 days.',
    howToRead: 'Low (<1.5) = well-polarized hard/easy variety; high (>2.0) = repetitive medium-hard days with little recovery contrast.',
  },
  start_hour: {
    key: 'start_hour',
    title: 'Hour of Day',
    subtitle: 'Circadian Start Time (0–24h)',
    summary: 'Local decimal hour when your run began (e.g., 7.5 = 07:30 morning, 16.5 = 16:30 afternoon).',
    howToRead: 'Core body temperature and cardiovascular economy typically peak in the late afternoon (15:00–18:00), lowering HR at the same pace.',
  },
  weather_temp: {
    key: 'weather_temp',
    title: 'Ambient Temperature',
    subtitle: 'Outdoor Weather (°C)',
    summary: 'Average ambient temperature recorded during your run.',
    howToRead: 'Cool conditions (6–13 °C) maximize aerobic efficiency; heat (>18 °C) elevates cardiac drift for the same pace.',
  },
  wind_speed: {
    key: 'wind_speed',
    title: 'Wind Speed',
    subtitle: 'Outdoor Wind (m/s)',
    summary: 'Average wind speed during your session.',
    howToRead: 'Strong headwinds increase metabolic energy cost per km even on flat terrain.',
  },

  // ---------------- Phenotypes & Performance Targets ----------------
  flow: {
    key: 'flow',
    title: 'Flow State',
    subtitle: 'Optimal Cardiac + Mechanical Quadrant',
    summary: 'Runs where your heart rate stayed lower than expected for the pace/duration AND your stride/GAP output was crisp.',
    howToRead: 'These are your "everything clicked, vitals effortless" days.',
  },
  forced: {
    key: 'forced',
    title: 'Forced / High HR',
    subtitle: 'Sympathetic / Cardiovascular Strain Quadrant',
    summary: 'You held solid pace/mechanical output, but paid an unusually high heart-rate tax (elevated HR vs expected and high HR-to-pace load).',
    howToRead: 'Classic "forcing the pace" days driven by sleep debt, heat, stress, or incomplete recovery.',
  },
  heavy_legs: {
    key: 'heavy_legs',
    title: 'Heavy Legs',
    subtitle: 'Mechanical / Neuromuscular Drag Quadrant',
    summary: 'Heart rate stayed normal or blunted, yet grade-adjusted pace and stride length were suppressed.',
    howToRead: 'Frequently occurs 24–48h after heavy strength training, hills, or a long run (local muscular fatigue).',
  },
  depleted: {
    key: 'depleted',
    title: 'Depleted',
    subtitle: 'Systemic Fatigue Quadrant',
    summary: 'Both cardiovascular efficiency (elevated HR cost) and mechanical output (suppressed pace/stride) dropped simultaneously.',
    howToRead: 'Strong signal of systemic under-recovery — prioritize sleep, fueling, or an easy/rest day.',
  },
  de_confounded: {
    key: 'de_confounded',
    title: 'De-Confounded Modeling',
    subtitle: 'Workout Demand & Fitness Adjustment',
    summary: 'Removes workout intent (fast intervals vs easy jogs), run duration, climb density, and long-term fitness progression so day-to-day readiness is isolated cleanly.',
    howToRead: 'Keep ON to compare apples-to-apples across Easy, Long, and Threshold sessions.',
  },
  cross_training: {
    key: 'cross_training',
    title: 'Cross-Training Covariates',
    subtitle: 'Strength, HIIT, Swim & Walk Interference',
    summary: 'Includes preceding load and session counts from your non-running workouts (especially WeightTraining and HIIT) in the model.',
    howToRead: 'Toggle OFF to inspect pure running + sleep/wellness patterns alone.',
  },

  // ---------------- Statistical & Model Terms ----------------
  loocv_r2: {
    key: 'loocv_r2',
    title: 'Explained Variance & LOOCV R²',
    subtitle: 'Honest Out-of-Sample Accuracy',
    summary: 'In-sample R² shows how much performance variation the covariates explain; Leave-One-Out Cross-Validation (LOOCV R²) tests prediction on held-out runs to prevent overfitting.',
    howToRead: 'λ (lambda) is the automatically tuned Ridge regularization penalty. 15–30% LOOCV R² is strong for noisy human physiology.',
  },
  cart_rules: {
    key: 'cart_rules',
    title: 'CART Subgroup Discovery',
    subtitle: 'Automated Multi-Factor Rule Mining',
    summary: 'Scans single and paired covariate thresholds (enforcing minimum sample support) to find exact combinations that separate your best Flow runs from Forced runs.',
    howToRead: 'Effect size is reported in Cohen’s d (σ): ±0.5σ is a moderate shift, ±0.8σ+ is a large real-world effect.',
  },
  shapley: {
    key: 'shapley',
    title: 'Shapley Attribution (SHAP)',
    subtitle: 'Exact Additive Feature Contribution',
    summary: 'Decomposes each run’s predicted performance into exact +/- contributions from every covariate, summing identically to the model prediction.',
    howToRead: 'In the beeswarm, dots right of zero boosted efficiency; dot color shows whether that feature was low (blue) or high (orange).',
  },
  partial_rho: {
    key: 'partial_rho',
    title: 'Partial Spearman ρ & BH-FDR',
    subtitle: 'Outlier-Robust Rank Correlation',
    summary: 'Measures monotonic relationship between a covariate and run efficiency while holding chronic fitness (CTL) and run distance constant.',
    howToRead: 'FDR q-value applies Benjamini–Hochberg false-discovery control across all 22 tests so small-sample noise is flagged honestly.',
  },
  loess: {
    key: 'loess',
    title: 'Tricube LOESS + 90% Bootstrap CI',
    subtitle: 'Non-Linear Dose–Response Curve',
    summary: 'Fits a smooth locally weighted curve with a 90% bootstrap confidence ribbon to expose thresholds and U-shaped sweet spots that linear correlations miss.',
    howToRead: 'Where the curve rises above the 0.0 dashed line marks your personal optimal range ("Sweet Spot").',
  },
  lag_heatmap: {
    key: 'lag_heatmap',
    title: 'Distributed Lag Impulse (0d to -7d)',
    subtitle: 'Multi-Day Recovery & DOMS Ripple',
    summary: 'Cross-correlates daily Sleep, HRV, RHR, Running Load, and Strength Load from 0 to 7 days prior against today’s run efficiency.',
    howToRead: 'Reveals delayed effects (e.g., strength soreness peaking at -2d, or 2-night-ago sleep affecting today). * marks p ≤ 0.05.',
  },
  flow_index: {
    key: 'flow_index',
    title: 'Flow Index (0–100)',
    subtitle: 'Composite Physiological Efficiency Score',
    summary: 'Combines Cardiac Efficiency Residual (52%), Internal/External Load Ratio (28%), and Stride Mechanics Residual (20%), centered at 50.',
    howToRead: '65+ = standout effortless run; 40–60 = typical baseline; <35 = heavy strain or forced effort.',
  },
  hr_vs_expected: {
    key: 'hr_vs_expected',
    title: 'HR vs Expected (Cardiac Residual)',
    subtitle: 'Confounder-Adjusted Heart Rate Cost',
    summary: 'Compares your actual average HR against what our baseline model predicted for that exact GAP, duration, climb, intensity, and fitness block.',
    howToRead: 'Negative ("cooler") means your heart worked less than expected; positive ("hotter") signals elevated cardiac strain.',
  },
  gap: {
    key: 'gap',
    title: 'Grade-Adjusted Pace (GAP)',
    subtitle: 'Flat-Equivalent Running Speed',
    summary: 'Normalizes uphill and downhill terrain energy cost into an equivalent flat-ground pace.',
    howToRead: 'Allows fair comparison between hilly trails and flat park loops.',
  },
  run_forecast: {
    key: 'run_forecast',
    title: 'Out-of-Sample Run Forecast',
    subtitle: 'Pre-Run LOOCV Ridge + Bivariate Phenotype Model',
    summary: 'Predicts today’s or tomorrow’s Flow Index, expected HR delta, and 4-state phenotype probabilities using only strictly pre-run wellness, load, micro-cycle, circadian, and weather covariates.',
    howToRead: 'Today’s completed run is always held out from the training pool so the prediction stays honest.',
  },
  prediction_interval: {
    key: 'prediction_interval',
    title: '80% Prediction Interval',
    subtitle: 'Leverage-Adjusted Uncertainty Band',
    summary: 'Estimated 10th–90th percentile outcome range combining out-of-sample LOOCV residual error and how unusual today’s covariate combination is (leverage).',
    howToRead: 'Narrower bands mean today looks like familiar training days; wide bands mean fewer historical precedents.',
  },
  historical_twins: {
    key: 'historical_twins',
    title: 'Nearest Historical Twins',
    subtitle: 'Beta-Weighted Covariate Analogues',
    summary: 'Finds your past runs with the most similar pre-run sleep, HRV, load, cross-training, and timing profile, weighted by each feature’s Ridge importance.',
    howToRead: 'Shows how your body actually responded on the most comparable days in your history.',
  },
};

const LABEL_MATCHERS: Array<[RegExp, string]> = [
  [/\bACWR\b/i, 'acwr'],
  [/\bTSB\b|Form/i, 'tsb'],
  [/Ramp Rate/i, 'ramp_rate'],
  [/Monotony/i, 'monotony_7d'],
  [/Hour of Day|Time of Day/i, 'start_hour'],
  [/3d Sleep/i, 'sleep_debt_3d'],
  [/Sleep Score/i, 'sleep_score'],
  [/Sleep/i, 'sleep_hours'],
  [/7d HRV|Stability/i, 'hrv_stability_7d'],
  [/\bHRV\b/i, 'hrv_z_28d'],
  [/\bRHR\b|Resting HR/i, 'rhr_delta_28d'],
  [/Rest Hours|Since Previous/i, 'hours_since_prev_run'],
  [/Run Streak/i, 'run_streak_days'],
  [/24h Run Load|Running Load/i, 'prev_24h_run_load'],
  [/48h Z4|Threshold Load|Workout \/ Threshold|High-Intensity/i, 'prev_48h_hi_mins'],
  [/48h Max km|Longest Run/i, 'prev_48h_max_km'],
  [/7d Z3|Grey-Zone/i, 'grey_zone_7d_pct'],
  [/24h Lift|Strength \/ HIIT Load/i, 'prev_24h_strength_load'],
  [/48h Lifts|Strength Sessions/i, 'prev_48h_strength_sessions'],
  [/3d Cross/i, 'prev_3d_cross_load'],
  [/Temp/i, 'weather_temp'],
  [/Wind/i, 'wind_speed'],
];

export function resolveGlossaryEntry(keyOrText: string): GlossaryEntry | null {
  if (PATTERN_GLOSSARY[keyOrText]) return PATTERN_GLOSSARY[keyOrText];
  for (const [re, key] of LABEL_MATCHERS) {
    if (re.test(keyOrText)) return PATTERN_GLOSSARY[key] || null;
  }
  return null;
}
