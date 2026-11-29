# Biegatak — God's Eye Running Telemetry

A local-first 3D topographic running command center and replay telemetry app powered by your **Intervals.icu** data.

## Features

- **Dual-Mode Command Center:**
  - Interactive 3D/2D global route map of your cached Intervals.icu GPS runs with hover preview and click-to-launch replay.
  - 90-day Fitness & Readiness dashboard (`CTL`, `ATL`, `TSB`, Ramp Rate, `HRV`, Resting HR, Sleep).
  - Weekly & Monthly volume/elevation/load rollups + Intervals.icu planned workouts & compliance scores.
  - All-time Best Efforts / PR pace curve leaderboard, HR zone breakdown, gear/shoes, and searchable responsive activity log.
- **Pattern Lab (`#/patterns` — Diagnostics & Covariate Intelligence):**
  - Confounder-adjusted physiological modeling (Cardiac Efficiency Residual, Internal/External Load Divergence, Stride Mechanics Residual, and 4-State Run Phenotypes: *Flow*, *Forced / High HR*, *Heavy Legs*, *Depleted*).
  - Sub-40ms statistical engine: LOOCV-regularized Ridge regression + exact additive Shapley attributions, Partial Spearman rank correlations with Benjamini–Hochberg FDR (`q-value`) control, 1D/2D Tricube LOESS curves with 90% bootstrap confidence bands & tertile summaries, Depth-2 CART subgroup discovery (*Peak Flow Recipes* vs *Forced-Effort Triggers*), 0–7d Distributed Lag heatmaps, and Preceding Micro-Cycle Sequence breakdowns (including cross-training interference from strength/HIIT).
  - Interactive sticky hypothesis toolbar (`30d`–`All` + custom date bounds, cohort filter, target metric selector, `De-Confounded` and `+Cross-Training` toggles) and 1-click deep-linking from any run's Shapley Waterfall directly into its **3D God's Eye** replay.
- **3D "God's Eye" Run View:**
  - Free open 3D DEM topographic terrain (AWS Terrarium) with hillshading, elevation contour lines, and instant **Topo 3D / Satellite / Dark Slate** basemap switching.
  - Color-coded GPS track selectable across **Pace, GAP, Heart Rate, HR Zones, Elevation, Gradient, Cadence, or Power**.
  - Smooth 3D replay (`1x–100x`), timeline & multi-stream chart scrubbing, 4 camera modes (**Free Orbit, God's Eye Follow, Chase Cam, Top-Down**), 3D route pins (splits, climbs, intervals, fastest segments), and a live **Ghost Pacer** marker.
  - Read-only **Intervals.icu Targets & Intervals** comparison (planned workout steps vs actual pace/HR with `HIT` / `FAST` / `SLOW` / `OVER` / `UNDER` badges), splits & auto-detected climbs, HR/GAP zone distributions, negative split & aerobic decoupling badges.
  - **Select What You See:** Curated view presets (*Scenic*, *Targets*, *All Data*) plus a slide-out modular selector drawer to toggle every HUD card, chart stream, and map overlay (saved locally).

## Setup & Running Locally

1. Copy `.env.example` to `.env` (already configured if set up during onboarding):
   ```env
   INTERVALS_ATHLETE_ID=iXXXXXX
   INTERVALS_API_KEY=your_api_key_here
   PORT=3001
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start both the local API/SQLite cache server (`:3001`) and Vite frontend (`:5173`):
   ```bash
   npm run dev
   ```
4. Open [http://localhost:5173](http://localhost:5173).

> Your Intervals.icu API key stays strictly on your machine in `.env` (gitignored) and local SQLite cache (`data/biegatak.db`, also gitignored).
