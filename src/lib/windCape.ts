/**
 * Physics-simulated 3D superhero wind cape rendered onto a 220x220 HiDPI canvas
 * attached to the MapLibre runner marker. Locked to real-world wind direction
 * (`windDeg`, meteorological blowing-FROM) compensated by live camera bearing & pitch,
 * and shaded using the headwind/tailwind color scale.
 */

import { sampleWindColorRgb } from './colorScales';

const CANVAS_SIZE = 220;
const CENTER = CANVAS_SIZE / 2;
const COLS = 18;
const ROWS = 6;

export class WindCapeRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private dpr: number;
  private rafId: number | null = null;
  private enabled = false;
  private reducedMotion = false;

  // Target wind/camera inputs
  private targetSpeedMs = 0;
  private targetGustMs = 0;
  private targetWindToDeg = 90;
  private targetHeadwindMs = 0;
  private headwindScaleMs = 4;
  private hasWindData = false;
  private hasHeadwindData = false;
  private cameraBearing = 0;
  private cameraPitch = 0;

  // Smoothly damped state
  private curSpeedMs = 0;
  private curGustMs = 0;
  private curWindToDeg = 90;
  private curHeadwindMs = 0;
  private phase = 0;
  private lastTimeMs = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    this.canvas.width = CANVAS_SIZE * this.dpr;
    this.canvas.height = CANVAS_SIZE * this.dpr;
    this.ctx = canvas.getContext('2d');
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.canvas.style.display = enabled ? 'block' : 'none';
    if (!enabled) {
      this.stopLoop();
      return;
    }
    if (this.reducedMotion) {
      this.renderFrame(0.016);
    } else {
      this.startLoop();
    }
  }

  setWind(
    windSpeedMs: number | null | undefined,
    windGustMs: number | null | undefined,
    windDeg: number | null | undefined,
    headwindMs?: number | null,
    headwindScaleMs = 4
  ) {
    if (windSpeedMs == null || windDeg == null || !Number.isFinite(windSpeedMs) || !Number.isFinite(windDeg)) {
      this.hasWindData = false;
      this.hasHeadwindData = false;
      this.targetSpeedMs = 0;
      this.targetGustMs = 0;
      this.targetHeadwindMs = 0;
      if (this.enabled && this.reducedMotion) this.renderFrame(0.016);
      return;
    }

    const windTo = ((windDeg + 180) % 360 + 360) % 360;
    if (!this.hasWindData) {
      this.curSpeedMs = Math.max(0, windSpeedMs);
      this.curGustMs = Math.max(this.curSpeedMs, windGustMs ?? windSpeedMs);
      this.curWindToDeg = windTo;
    }
    this.hasWindData = true;
    this.targetSpeedMs = Math.max(0, windSpeedMs);
    this.targetGustMs = Math.max(this.targetSpeedMs, windGustMs ?? windSpeedMs);
    this.targetWindToDeg = windTo;
    this.headwindScaleMs = Math.max(1, headwindScaleMs);

    if (headwindMs != null && Number.isFinite(headwindMs)) {
      if (!this.hasHeadwindData) {
        this.curHeadwindMs = headwindMs;
        this.hasHeadwindData = true;
      }
      this.targetHeadwindMs = headwindMs;
    } else {
      this.targetHeadwindMs = 0;
    }

    if (this.enabled && this.reducedMotion) {
      this.curSpeedMs = this.targetSpeedMs;
      this.curGustMs = this.targetGustMs;
      this.curWindToDeg = this.targetWindToDeg;
      this.curHeadwindMs = this.targetHeadwindMs;
      this.renderFrame(0.016);
    }
  }

  setCamera(bearingDeg: number, pitchDeg: number) {
    this.cameraBearing = bearingDeg;
    this.cameraPitch = Math.max(0, Math.min(80, pitchDeg));
    if (this.enabled && this.reducedMotion) {
      this.renderFrame(0.016);
    }
  }

  destroy() {
    this.stopLoop();
  }

  private startLoop() {
    if (this.rafId !== null) return;
    this.lastTimeMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;
      this.renderFrame(dt);
      if (this.enabled) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderFrame(dt: number) {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    if (!this.enabled || !this.hasWindData) return;

    // Smoothly damp wind speed, gusts, headwind/tailwind balance, and shortest-arc direction
    const damp = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 7.5);
    this.curSpeedMs += (this.targetSpeedMs - this.curSpeedMs) * damp;
    this.curGustMs += (this.targetGustMs - this.curGustMs) * damp;
    this.curHeadwindMs += (this.targetHeadwindMs - this.curHeadwindMs) * damp;
    const degDelta = ((this.targetWindToDeg - this.curWindToDeg + 540) % 360) - 180;
    this.curWindToDeg = ((this.curWindToDeg + degDelta * damp) % 360 + 360) % 360;
    const [baseR, baseG, baseB] = sampleWindColorRgb(this.curHeadwindMs, this.headwindScaleMs);

    // Organic gust turbulence
    const gustHeadroom = Math.max(0, this.curGustMs - this.curSpeedMs);
    const gustPulse = this.reducedMotion
      ? 0.25
      : 0.5 + 0.5 * Math.sin(this.phase * 0.42) * Math.sin(this.phase * 1.13 + 1.2);
    const effectiveWind = Math.max(0, this.curSpeedMs + gustHeadroom * 0.45 * gustPulse);

    // Advance traveling wave phase faster in stronger wind
    const waveSpeed = 2.6 + effectiveWind * 1.15;
    if (!this.reducedMotion) {
      this.phase += dt * waveSpeed;
    }

    // Wind-driven cape reach (16px calm drape -> ~92px gale stream)
    const speedNorm = Math.min(1, effectiveWind / 14);
    const capeLen = 16 + Math.pow(speedNorm, 0.85) * 76;
    const collarHalfW = 4.6;
    const hemHalfW = 10 + speedNorm * 16;

    // Screen angle: 0° geographic North = -90° canvas angle (upwards)
    const screenAngle = ((this.curWindToDeg - this.cameraBearing - 90) * Math.PI) / 180;

    // Subtle 3D pitch foreshortening & billowing lift
    const pitchRad = (this.cameraPitch * Math.PI) / 180;
    const foreshorten = 1 - Math.sin(pitchRad) * 0.16;

    // Build deformed cloth grid in local cape coordinates (x = downwind, y = crosswind)
    const gridX: number[][] = [];
    const gridY: number[][] = [];
    const gridZ: number[][] = [];

    const primaryAmp = 1.1 + effectiveWind * 0.88;
    const secondaryAmp = 0.35 + effectiveWind * 0.36;
    const snapAmp = Math.max(0, effectiveWind - 4.5) * 0.32;

    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS;
      const env = Math.pow(u, 1.35); // collar pinned, hem whips freely
      const rowX: number[] = [];
      const rowY: number[] = [];
      const rowZ: number[] = [];

      // Trailing-edge scallop & aerodynamic lift
      const liftZ = Math.sin(u * Math.PI * 0.85) * (3 + speedNorm * 9) * Math.sin(pitchRad * 0.9);

      for (let r = 0; r <= ROWS; r++) {
        const v = (r / ROWS) * 2 - 1; // -1 (left edge) .. +1 (right edge)
        const halfW = collarHalfW + (hemHalfW - collarHalfW) * Math.pow(u, 0.78);
        const scallop = u > 0.85 ? Math.cos(v * Math.PI * 0.5) * 2.5 * ((u - 0.85) / 0.15) : 0;

        const w1 = Math.sin(u * 5.6 - this.phase + v * 0.65) * primaryAmp * env;
        const w2 = Math.sin(u * 10.4 - this.phase * 1.48 - v * 1.15) * secondaryAmp * env;
        const w3 =
          u > 0.45
            ? Math.cos(u * 17.0 - this.phase * 2.25 + v * 1.8) * snapAmp * Math.pow((u - 0.45) / 0.55, 1.4)
            : 0;

        // Lateral billow & slight streamwise foreshortening from wave curvature
        const waveY = (w1 + w2 * 0.75 + w3) * (0.65 + 0.35 * Math.abs(v));
        const waveZ =
          Math.cos(u * 5.6 - this.phase + v * 0.7) * primaryAmp * 0.65 * env +
          liftZ -
          Math.abs(v) * 1.6 * u;
        const shorten = Math.abs(w1) * 0.16;

        const lx = (7 + u * capeLen - scallop - shorten) * foreshorten;
        const ly = v * halfW + waveY;

        rowX.push(lx);
        rowY.push(ly);
        rowZ.push(waveZ);
      }

      gridX.push(rowX);
      gridY.push(rowY);
      gridZ.push(rowZ);
    }

    ctx.save();
    ctx.translate(CENTER, CENTER);
    ctx.rotate(screenAngle);

    // 1. Soft Ground Shadow beneath the cape
    ctx.save();
    ctx.beginPath();
    const shadowOffX = 4 + speedNorm * 4;
    const shadowOffY = 5 + speedNorm * 4;
    for (let c = 0; c <= COLS; c++) {
      const sx = gridX[c][0] + shadowOffX;
      const sy = gridY[c][0] + shadowOffY;
      if (c === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let r = 1; r <= ROWS; r++) {
      ctx.lineTo(gridX[COLS][r] + shadowOffX, gridY[COLS][r] + shadowOffY);
    }
    for (let c = COLS - 1; c >= 0; c--) {
      ctx.lineTo(gridX[c][ROWS] + shadowOffX, gridY[c][ROWS] + shadowOffY);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.filter = 'blur(3.5px)';
    ctx.fill();
    ctx.restore();

    // 2. Shaded Crimson Superhero Fabric Mesh (per-quad directional lighting + specular crests)
    for (let c = 0; c < COLS; c++) {
      const uMid = (c + 0.5) / COLS;
      for (let r = 0; r < ROWS; r++) {
        const x00 = gridX[c][r];
        const y00 = gridY[c][r];
        const z00 = gridZ[c][r];

        const x10 = gridX[c + 1][r];
        const y10 = gridY[c + 1][r];
        const z10 = gridZ[c + 1][r];

        const x11 = gridX[c + 1][r + 1];
        const y11 = gridY[c + 1][r + 1];
        const z11 = gridZ[c + 1][r + 1];

        const x01 = gridX[c][r + 1];
        const y01 = gridY[c][r + 1];
        const z01 = gridZ[c][r + 1];

        // Approximate surface normal from finite differences for crisp fold shading
        const dzU = (z10 + z11 - z00 - z01) * 0.5;
        const dzV = (z01 + z11 - z00 - z10) * 0.5;
        const dyU = (y10 + y11 - y00 - y01) * 0.5;
        const light =
          0.62 +
          Math.max(-0.34, Math.min(0.38, dzU * 0.085 - dzV * 0.065 + dyU * 0.028)) -
          (1 - uMid) * 0.08;

        const crest = Math.max(0, light - 0.78) * 2.2;
        const shade = Math.max(0.32, Math.min(1.18, light));
        const red = Math.round(Math.max(18, Math.min(255, baseR * shade + crest * (255 - baseR) * 0.55)));
        const green = Math.round(Math.max(18, Math.min(255, baseG * shade + crest * (255 - baseG) * 0.55)));
        const blue = Math.round(Math.max(22, Math.min(255, baseB * shade + crest * (255 - baseB) * 0.55)));

        ctx.beginPath();
        ctx.moveTo(x00, y00);
        ctx.lineTo(x10, y10);
        ctx.lineTo(x11, y11);
        ctx.lineTo(x01, y01);
        ctx.closePath();
        ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
        ctx.fill();
        // Micro-stroke prevents subpixel hairline seams between quads
        ctx.strokeStyle = `rgb(${red}, ${green}, ${blue})`;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }

    // 3. Harmonious Highlight Trim along outer edges
    const trimR = Math.round(baseR + (255 - baseR) * 0.55);
    const trimG = Math.round(baseG + (255 - baseG) * 0.55);
    const trimB = Math.round(baseB + (255 - baseB) * 0.55);
    ctx.strokeStyle = `rgba(${trimR}, ${trimG}, ${trimB}, 0.78)`;
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) {
      if (c === 0) ctx.moveTo(gridX[c][0], gridY[c][0]);
      else ctx.lineTo(gridX[c][0], gridY[c][0]);
    }
    ctx.stroke();

    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) {
      if (c === 0) ctx.moveTo(gridX[c][ROWS], gridY[c][ROWS]);
      else ctx.lineTo(gridX[c][ROWS], gridY[c][ROWS]);
    }
    ctx.stroke();

    // 4. Crisp Metallic Collar Clasp at runner dot attachment
    ctx.beginPath();
    ctx.moveTo(gridX[0][0], gridY[0][0]);
    ctx.lineTo(gridX[0][ROWS], gridY[0][ROWS]);
    ctx.strokeStyle = `rgb(${Math.min(255, trimR + 18)}, ${Math.min(255, trimG + 18)}, ${Math.min(255, trimB + 18)})`;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 5. High-Wind Air Streamlines when wind >= 5.5 m/s
    if (effectiveWind >= 5.5) {
      const wispAlpha = Math.min(0.42, (effectiveWind - 5.5) * 0.055);
      ctx.strokeStyle = `rgba(244, 239, 230, ${wispAlpha.toFixed(2)})`;
      ctx.lineWidth = 1;
      for (let w = 0; w < 3; w++) {
        const travel = ((this.phase * (10 + w * 3) + w * 29) % 68);
        const sx = 12 + travel;
        const sy = (w - 1) * (hemHalfW * 0.75) + Math.sin(this.phase + w * 2) * 3;
        const len = 12 + speedNorm * 16;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + len, sy + Math.sin(this.phase * 1.3 + w) * 1.5);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}
