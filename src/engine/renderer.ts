import { computeFitGeometry, RECORDER_WINDOW_SEC } from './dsp';
import {
  COLOR_THEMES,
  ColorThemeKey,
  FitMode,
  Overlay3dConfig,
  WaveformColorMix,
  WaveformLayoutConfig,
  WaveformStyle,
  getDefaultWaveformLayout,
  hexToRgb,
} from './presets';

export interface RenderSurface {
  baseCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
  glowCanvas: HTMLCanvasElement;
  workCanvas: HTMLCanvasElement;
  baseCtx?: CanvasRenderingContext2D;
  overlayCtx?: CanvasRenderingContext2D;
  glowCtx?: CanvasRenderingContext2D;
  workCtx?: CanvasRenderingContext2D;
  width: number;
  height: number;
}

function rgbStr(c: [number, number, number], alpha = 1): string {
  return alpha >= 1
    ? `rgb(${c[0]}, ${c[1]}, ${c[2]})`
    : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

function lerpColor(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(c1[0] * (1 - t) + c2[0] * t),
    Math.round(c1[1] * (1 - t) + c2[1] * t),
    Math.round(c1[2] * (1 - t) + c2[2] * t),
  ];
}

function sampleColor3(
  c1: [number, number, number],
  cMid: [number, number, number],
  c2: [number, number, number],
  u: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, u));
  if (t <= 0.5) {
    return lerpColor(c1, cMid, t * 2);
  }
  return lerpColor(cMid, c2, (t - 0.5) * 2);
}

/**
 * Updates the base canvas background with an image or canvas,
 * implementing `center`, `cover`, and `blur_pad` modes.
 */
export function updateRenderSurfaceBase(
  surface: RenderSurface,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  fitMode: FitMode
): void {
  const { baseCanvas, glowCanvas, width: targetW, height: targetH } = surface;
  const ctx = surface.baseCtx ?? baseCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, targetW, targetH);
  const geom = computeFitGeometry(srcW, srcH, targetW, targetH);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Studio dark radial backdrop ensures transparent PNG artwork renders with rich depth
  const drawDarkBackdrop = () => {
    const bgGrad = ctx.createRadialGradient(
      targetW * 0.5,
      targetH * 0.48,
      Math.min(targetW, targetH) * 0.05,
      targetW * 0.5,
      targetH * 0.5,
      Math.max(targetW, targetH) * 0.72
    );
    bgGrad.addColorStop(0, '#131C33');
    bgGrad.addColorStop(0.55, '#090D16');
    bgGrad.addColorStop(1, '#050810');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, targetW, targetH);
  };

  if (fitMode === 'center') {
    drawDarkBackdrop();
    ctx.drawImage(
      source,
      geom.center.x,
      geom.center.y,
      geom.center.w,
      geom.center.h
    );
  } else if (fitMode === 'cover') {
    drawDarkBackdrop();
    ctx.drawImage(source, geom.cover.x, geom.cover.y, geom.cover.w, geom.cover.h);
  } else {
    // blur_pad: fast bilinear-blurred cover background dimmed by ~55% + centered full image
    drawDarkBackdrop();
    const gCtx = surface.glowCtx ?? glowCanvas.getContext('2d')!;
    const gw = glowCanvas.width;
    const gh = glowCanvas.height;
    gCtx.clearRect(0, 0, gw, gh);
    gCtx.imageSmoothingEnabled = true;
    gCtx.imageSmoothingQuality = 'medium';
    const scaleX = gw / targetW;
    const scaleY = gh / targetH;
    gCtx.drawImage(
      source,
      geom.cover.x * scaleX,
      geom.cover.y * scaleY,
      geom.cover.w * scaleX,
      geom.cover.h * scaleY
    );

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(glowCanvas, 0, 0, targetW, targetH);
    ctx.restore();

    ctx.fillStyle = 'rgba(5, 8, 16, 0.56)';
    ctx.fillRect(0, 0, targetW, targetH);

    ctx.drawImage(
      source,
      geom.contain.x,
      geom.contain.y,
      geom.contain.w,
      geom.contain.h
    );
  }
}

/**
 * Prepares the offscreen base canvas implementing `center`, `cover`, and `blur_pad` modes.
 */
export function createRenderSurface(
  img: HTMLImageElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  fitMode: FitMode
): RenderSurface {
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = targetW;
  baseCanvas.height = targetH;

  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = targetW;
  overlayCanvas.height = targetH;

  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = Math.max(48, Math.round(targetW / 10));
  glowCanvas.height = Math.max(48, Math.round(targetH / 10));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = Math.max(96, Math.round(targetW / 4));
  workCanvas.height = Math.max(96, Math.round(targetH / 4));

  const surface: RenderSurface = {
    baseCanvas,
    overlayCanvas,
    glowCanvas,
    workCanvas,
    baseCtx: baseCanvas.getContext('2d')!,
    overlayCtx: overlayCanvas.getContext('2d')!,
    glowCtx: glowCanvas.getContext('2d')!,
    workCtx: workCanvas.getContext('2d')!,
    width: targetW,
    height: targetH,
  };

  const srcW =
    ('naturalWidth' in img && img.naturalWidth ? img.naturalWidth : 0) ||
    img.width ||
    targetW;
  const srcH =
    ('naturalHeight' in img && img.naturalHeight ? img.naturalHeight : 0) ||
    img.height ||
    targetH;

  updateRenderSurfaceBase(surface, img, srcW, srcH, fitMode);

  return surface;
}

function sampleSpec(specCol: Float32Array | number[], u: number): number {
  const n = specCol.length;
  if (n === 0) return 0;
  const clamped = Math.max(0, Math.min(1, u));
  const pos = clamped * (n - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(n - 1, i0 + 1);
  const t = pos - i0;
  const smoothT = t * t * (3 - 2 * t);
  return (specCol[i0] ?? 0) * (1 - smoothT) + (specCol[i1] ?? 0) * smoothT;
}

/**
 * True Pitch & Beat Spectrum Sampler:
 * Samples the 64-band musical Mel spectrogram directly (without artificial timers or bass overrides).
 * When `symmetric = true`, maps low-to-mid fundamental beats/vocals at the center (u = 0.5)
 * and mid-to-high harmonics toward the left/right wings with subtle stereo offset.
 */
function sampleMusicalSpec(
  specCol: Float32Array | number[],
  u: number,
  symmetric = false
): number {
  const clampedU = Math.max(0, Math.min(1, u));
  if (!symmetric) {
    // Full-range musical pitch mapping (30Hz -> 10kHz active musical range)
    const bandPos = Math.pow(clampedU, 0.92) * 0.92;
    return sampleSpec(specCol, bandPos);
  }
  // Center-outward pitch mapping for symmetrical styles
  const distFromCenter = Math.abs(clampedU - 0.5) * 2; // 0 at center, 1 at wings
  const stereoOffset = clampedU < 0.5 ? 0.0 : 0.035;
  const symBandPos = Math.min(0.94, Math.pow(distFromCenter, 0.9) * 0.88 + stereoOffset);
  return sampleSpec(specCol, symBandPos);
}

/**
 * Converts a polyline into a silky C1-continuous Catmull-Rom Cubic Bezier curve.
 * Eliminates sharp corners on peaks and valleys across every ribbon, silk, and glass waveform.
 */
export function drawCatmullRomCurve(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number] | [number, number, ...number[]]>,
  closed = false,
  tension = 0.5
): void {
  const n = pts.length;
  if (n === 0) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (n === 1) return;
  if (n === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
    if (closed) ctx.closePath();
    return;
  }

  const k = tension / 3;
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const p3 = pts[closed ? (i + 2) % n : Math.min(n - 1, i + 2)];

    const cp1x = p1[0] + (p2[0] - p0[0]) * k;
    const cp1y = p1[1] + (p2[1] - p0[1]) * k;
    const cp2x = p2[0] - (p3[0] - p1[0]) * k;
    const cp2y = p2[1] - (p3[1] - p1[1]) * k;

    if (typeof ctx.bezierCurveTo === 'function') {
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
    } else {
      ctx.quadraticCurveTo(p1[0], p1[1], (p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5);
    }
  }
  if (closed) {
    ctx.closePath();
  }
}

function drawSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number] | [number, number, ...number[]]>
): void {
  drawCatmullRomCurve(ctx, pts, false, 0.5);
}

function taperEnvelope(u: number): number {
  // Gentle edge taper so outer bars still respond clearly while framing the ends cleanly
  const s = Math.sin(Math.max(0, Math.min(1, u)) * Math.PI);
  return Math.pow(s, 0.55) * 0.58 + 0.42;
}

export interface SymmetricProfileOptions {
  bandStart?: number;
  bandSpan?: number;
  gamma?: number;
  smoothPasses?: number;
  edgeFloor?: number;
  curvePower?: number;
}

/**
 * Samples a strictly left-right symmetric (profile[i] === profile[count - 1 - i]),
 * spatially smoothed envelope from the 64-band Mel spectrum.
 * - Zero artificial scrolling/phase wobble (moves strictly with real audio energy)
 * - 5-tap Gaussian Mel-band kernel + symmetric 1-2-1 binomial smoothing eliminates spikes
 * - Smooth cosine bell window tapers both ends cleanly
 */
export function buildSymmetricSmoothProfile(
  specCol: Float32Array | number[],
  count: number,
  options: SymmetricProfileOptions = {}
): Float32Array {
  const {
    bandStart = 0.0,
    bandSpan = 0.86,
    gamma = 1.0,
    smoothPasses = 3,
    edgeFloor = 0.0,
    curvePower = 0.9,
  } = options;

  const out = new Float32Array(count);
  if (count <= 0) return out;
  const half = Math.ceil(count / 2);

  // 1. Sample only center -> outer edge with 5-tap Mel-band Gaussian smoothing
  const halfVals = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    const d = half <= 1 ? 0 : k / (half - 1);
    const bandPos = Math.min(0.95, bandStart + Math.pow(d, curvePower) * bandSpan);
    const s =
      sampleSpec(specCol, Math.max(0, bandPos - 0.05)) * 0.12 +
      sampleSpec(specCol, Math.max(0, bandPos - 0.025)) * 0.22 +
      sampleSpec(specCol, bandPos) * 0.32 +
      sampleSpec(specCol, Math.min(0.98, bandPos + 0.025)) * 0.22 +
      sampleSpec(specCol, Math.min(0.98, bandPos + 0.05)) * 0.12;

    const edgeWindow = edgeFloor + (1 - edgeFloor) * Math.pow(Math.cos(d * Math.PI * 0.5), 0.72);
    halfVals[k] = Math.pow(Math.max(0, s), gamma) * edgeWindow;
  }

  // 2. Mirror with exact floating-point symmetry around center
  for (let i = 0; i < half; i++) {
    const distFromCenter = half - 1 - i;
    const val = halfVals[distFromCenter];
    out[i] = val;
    out[count - 1 - i] = val;
  }

  // 3. Symmetric 1-2-1 binomial spatial smoothing passes (preserving exact mirror equality)
  const tmp = new Float32Array(count);
  for (let p = 0; p < smoothPasses; p++) {
    for (let i = 0; i < half; i++) {
      const v =
        i === 0
          ? out[0] * 0.75 + out[Math.min(1, count - 1)] * 0.25
          : out[i - 1] * 0.25 + out[i] * 0.5 + out[i + 1] * 0.25;
      tmp[i] = v;
      tmp[count - 1 - i] = v;
    }
    out.set(tmp);
  }

  return out;
}

/**
 * Samples a linear time-series profile (left = past/start, right = live/end)
 * for Recorder-style scrolling envelopes and Timeline song progress views.
 */
export function buildLinearTimeProfile(
  specCol: Float32Array | number[],
  count: number,
  options: SymmetricProfileOptions = {}
): Float32Array {
  const {
    gamma = 1.0,
    smoothPasses = 2,
    edgeFloor = 0.0,
  } = options;

  const out = new Float32Array(count);
  if (count <= 0) return out;

  for (let i = 0; i < count; i++) {
    const u = count <= 1 ? 0.5 : i / (count - 1);
    const s =
      sampleSpec(specCol, Math.max(0, u - 0.025)) * 0.2 +
      sampleSpec(specCol, u) * 0.6 +
      sampleSpec(specCol, Math.min(1, u + 0.025)) * 0.2;
    // Gentle outer 6% edge taper so entering/exiting ends feel silky
    const edgeDist = Math.min(u, 1 - u);
    const edgeFade = edgeDist < 0.06 ? edgeFloor + (1 - edgeFloor) * (edgeDist / 0.06) : 1.0;
    out[i] = Math.pow(Math.max(0, s), gamma) * edgeFade;
  }

  const tmp = new Float32Array(count);
  const passes = Math.min(3, Math.max(1, Math.round(smoothPasses * 0.5)));
  for (let p = 0; p < passes; p++) {
    tmp[0] = out[0] * 0.75 + out[Math.min(1, count - 1)] * 0.25;
    tmp[count - 1] = out[count - 1] * 0.75 + out[Math.max(0, count - 2)] * 0.25;
    for (let i = 1; i < count - 1; i++) {
      tmp[i] = out[i - 1] * 0.25 + out[i] * 0.5 + out[i + 1] * 0.25;
    }
    out.set(tmp);
  }

  return out;
}

export interface WaveformTrailSpec {
  spec: Float32Array | number[];
  timeSec: number;
  alpha: number;
}

export interface OverlayFrameInput {
  source: CanvasImageSource;
  srcW: number;
  srcH: number;
  config: Overlay3dConfig;
}

/**
 * Renders a single frame onto `targetCtx`:
 * 1) Background Artwork = Bass-Sync Physics (20Hz-150Hz Sub-bass & Kick Onset Zoom/Bloom ONLY)
 * 2) Optional 3D Overlay Loop (from Drive / local MP4 Screen or WebM Alpha)
 * 3) Foreground Waveform = 26 Styles synced 100% to Spectrum, Timeline, or Recorder-style
 *    with Catmull-Rom Cubic Splines, Deterministic Afterimage Trails, and tunable Glow/Smoothness.
 */
export function renderStudioFrame(
  targetCtx: CanvasRenderingContext2D,
  surface: RenderSurface,
  specCol: Float32Array | number[],
  bassVal: number,
  style: WaveformStyle,
  themeKey: ColorThemeKey,
  intensityMult: number,
  _framePhase = 0,
  layout?: WaveformLayoutConfig,
  onsetFlux?: number,
  customColors?: WaveformColorMix,
  showWaveform = true,
  playbackProgress = 1,
  timeSec = 0,
  trailSpecs?: ReadonlyArray<WaveformTrailSpec>,
  overlayFrame?: OverlayFrameInput
): void {
  const { width: w, height: h, baseCanvas, overlayCanvas, glowCanvas, workCanvas } = surface;
  const theme = COLOR_THEMES[themeKey] ?? COLOR_THEMES.cyberpunk;
  const c1 = customColors ? hexToRgb(customColors.c1, theme.c1Rgb) : theme.c1Rgb;
  const cMid = customColors
    ? hexToRgb(customColors.c2, theme.cMidRgb ?? lerpColor(theme.c1Rgb, theme.c2Rgb, 0.5))
    : (theme.cMidRgb ?? lerpColor(theme.c1Rgb, theme.c2Rgb, 0.5));
  const c2 = customColors ? hexToRgb(customColors.c3, theme.c2Rgb) : theme.c2Rgb;
  const wfLayout = layout ?? getDefaultWaveformLayout(style);
  const scaleFactor = Math.min(w, h) / 1080;

  // 1. Background Screen Bass-Sync Engine (Smooth Velvety Breathing Zoom + Soft Ambient Bloom)
  // Blend sub-bass weight with transient onset to get a cohesive, musical pulse (zero jerky camera shake)
  const rawPunch = onsetFlux !== undefined
    ? bassVal * 0.58 + onsetFlux * 0.42
    : bassVal;

  // Smooth Hermite S-curve easing cushions the bounce and eliminates harsh step changes
  const clampedPunch = Math.min(1.0, Math.max(0.0, rawPunch));
  const smoothPunch = clampedPunch * clampedPunch * (3.0 - 2.0 * clampedPunch);

  // Organic, cushioned breathing zoom: max ~4.8% at 1.0x intensity for a lush, fluid pump
  const zoom = 1.0 + Math.pow(smoothPunch, 1.4) * 0.048 * intensityMult;

  targetCtx.save();

  // Center-anchored zoom with zero jittery screen shake
  targetCtx.translate(w / 2, h / 2);
  targetCtx.scale(zoom, zoom);
  targetCtx.translate(-w / 2, -h / 2);

  targetCtx.drawImage(baseCanvas, 0, 0, w, h);

  // Soft, continuous ambient bloom on heavy bass drops (quadratic falloff without harsh flashing cutoff)
  if (smoothPunch > 0.10 && intensityMult > 0) {
    const bloomAlpha = Math.min(0.22, Math.pow(smoothPunch, 2.2) * 0.28 * intensityMult);
    if (bloomAlpha > 0.005) {
      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.globalAlpha = bloomAlpha;
      targetCtx.drawImage(baseCanvas, 0, 0, w, h);
    }
  }
  targetCtx.restore();

  // 1.5 Optional 3D Overlay Loop Layer (Screen / Add / Alpha WebM) underneath the live audio waveform
  if (
    overlayFrame &&
    overlayFrame.config.enabled &&
    overlayFrame.config.opacity > 0.005 &&
    overlayFrame.srcW > 0 &&
    overlayFrame.srcH > 0
  ) {
    const ovCfg = overlayFrame.config;
    const ovGeom = computeFitGeometry(overlayFrame.srcW, overlayFrame.srcH, w, h);
    const box = ovCfg.fitMode === 'center' ? ovGeom.contain : ovGeom.cover;
    const ovScale = Math.min(2.0, Math.max(0.5, ovCfg.scale));
    targetCtx.save();
    targetCtx.globalCompositeOperation =
      ovCfg.blendMode === 'normal'
        ? 'source-over'
        : ovCfg.blendMode === 'lighter'
          ? 'lighter'
          : 'screen';
    targetCtx.globalAlpha = Math.min(1.0, Math.max(0.0, ovCfg.opacity));
    targetCtx.translate(w / 2, h / 2);
    targetCtx.scale(ovScale, ovScale);
    targetCtx.translate(-w / 2, -h / 2);
    targetCtx.drawImage(overlayFrame.source, box.x, box.y, box.w, box.h);
    targetCtx.restore();
  }

  if (!showWaveform || wfLayout.opacity <= 0.001) {
    return;
  }

  // 2. Draw 20 Waveform Styles synced 100% to the Song's True Pitch & Beat Spectrum (specCol)
  const oCtx = surface.overlayCtx ?? overlayCanvas.getContext('2d')!;
  oCtx.clearRect(0, 0, w, h);
  const anchorX = w * wfLayout.posX;
  const anchorY = h * wfLayout.posY;
  const wfScaleX = wfLayout.scaleX ?? wfLayout.scale;
  const wfScaleY = wfLayout.scaleY ?? wfLayout.scale;
  const animMode = wfLayout.animationMode ?? 'spectrum';
  const isTimeMode = animMode === 'recorder' || animMode === 'timeline';
  const smoothness = Math.min(1.0, Math.max(0.0, wfLayout.smoothness ?? 0.55));
  const trailAmount = Math.min(1.0, Math.max(0.0, wfLayout.trailAmount ?? 0.4));
  const glowIntensity = Math.min(1.8, Math.max(0.2, wfLayout.glowIntensity ?? 1.0));
  const smoothBonus = Math.round((smoothness - 0.35) * 6); // -2 (crisp) .. +4 (ultra-silky)
  const spanW = w * 0.84 * wfScaleX;
  const wfH = h * wfScaleY;
  const xStart = -spanW / 2;
  const xEnd = spanW / 2;

  const makeSpanGrad = (alpha = 1) => {
    const g = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    g.addColorStop(0, rgbStr(c1, alpha));
    g.addColorStop(0.5, rgbStr(cMid, alpha));
    g.addColorStop(1, rgbStr(c2, alpha));
    return g;
  };

  // Symmetric 3-stop horizontal gradient for spectrum mode; linear span gradient for Recorder/Timeline
  const makeSymGrad = (alpha = 1) => {
    if (isTimeMode) return makeSpanGrad(alpha);
    const g = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    g.addColorStop(0, rgbStr(c2, alpha));
    g.addColorStop(0.26, rgbStr(cMid, alpha));
    g.addColorStop(0.5, rgbStr(c1, alpha));
    g.addColorStop(0.74, rgbStr(cMid, alpha));
    g.addColorStop(1, rgbStr(c2, alpha));
    return g;
  };

  const drawWaveformPass = (
    rawSpec: Float32Array | number[],
    passTimeSec: number
  ) => {
    const sampleModeSpec = (u: number, symmetric = false) =>
      isTimeMode ? sampleSpec(rawSpec, u) : sampleMusicalSpec(rawSpec, u, symmetric);

    const buildModeProfile = (count: number, opts?: SymmetricProfileOptions) => {
      const basePasses = opts?.smoothPasses ?? 3;
      const tunedPasses = Math.max(0, Math.min(10, basePasses + smoothBonus));
      const tunedOpts = opts ? { ...opts, smoothPasses: tunedPasses } : { smoothPasses: tunedPasses };
      return isTimeMode
        ? buildLinearTimeProfile(rawSpec, count, tunedOpts)
        : buildSymmetricSmoothProfile(rawSpec, count, tunedOpts);
    };

    const timeSec = passTimeSec;

  if (style === 'bars_3d') {
    // 1. 3D Isometric Extruded Equalizer Bars (True linear pitch spectrum Low -> Mid -> High)
    const count = 36;
    const step = spanW / count;
    const barW = Math.max(4, step * 0.54);
    const depthX = Math.max(2.5, barW * 0.36);
    const depthY = Math.max(2.0, barW * 0.26);
    const maxBarH = wfH * 0.18;
    const baseLineY = maxBarH * 0.15;

    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const val = sampleModeSpec(u, false);
      const col = sampleColor3(c1, cMid, c2, u);
      const sideCol = lerpColor(col, [8, 12, 24], 0.45);
      const topCol = lerpColor(col, [255, 255, 255], 0.62);

      const bh = Math.max(
        4 * scaleFactor,
        Math.pow(val, 1.08) * maxBarH * taperEnvelope(u)
      );
      const x = xStart + i * step + (step - barW) * 0.3;
      const yTop = baseLineY - bh;

      // Soft bottom reflection
      const reflH = bh * 0.36;
      const reflGrad = oCtx.createLinearGradient(0, baseLineY, 0, baseLineY + reflH);
      reflGrad.addColorStop(0, rgbStr(col, 0.36));
      reflGrad.addColorStop(1, rgbStr(col, 0));
      oCtx.fillStyle = reflGrad;
      oCtx.fillRect(x, baseLineY + 2 * scaleFactor, barW, reflH);

      // Right 3D extruded face
      oCtx.fillStyle = rgbStr(sideCol, 0.9);
      oCtx.beginPath();
      oCtx.moveTo(x + barW, yTop);
      oCtx.lineTo(x + barW + depthX, yTop - depthY);
      oCtx.lineTo(x + barW + depthX, baseLineY - depthY);
      oCtx.lineTo(x + barW, baseLineY);
      oCtx.closePath();
      oCtx.fill();

      // Top 3D bevel face
      oCtx.fillStyle = rgbStr(topCol, 0.95);
      oCtx.beginPath();
      oCtx.moveTo(x, yTop);
      oCtx.lineTo(x + depthX, yTop - depthY);
      oCtx.lineTo(x + barW + depthX, yTop - depthY);
      oCtx.lineTo(x + barW, yTop);
      oCtx.closePath();
      oCtx.fill();

      // Front illuminated bar face
      const faceGrad = oCtx.createLinearGradient(0, yTop, 0, baseLineY);
      faceGrad.addColorStop(0, rgbStr(lerpColor(col, [255, 255, 255], 0.22), 0.96));
      faceGrad.addColorStop(1, rgbStr(lerpColor(col, [12, 18, 36], 0.22), 0.92));
      oCtx.fillStyle = faceGrad;
      oCtx.fillRect(x, yTop, barW, bh);
    }
  } else if (style === 'layered_fluid') {
    // 2. Symmetrical Rounded Pill Capsules (batched gradient passes for high-FPS offline render)
    const count = 31;
    const step = spanW / count;
    const barW = Math.max(5 * scaleFactor, step * 0.44);
    const maxHalfH = wfH * 0.175;
    oCtx.lineCap = 'round';
    oCtx.lineWidth = barW;

    const halfHeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const val = sampleModeSpec(u, true);
      halfHeights[i] = Math.max(
        barW * 0.42,
        Math.pow(val, 1.08) * maxHalfH * taperEnvelope(u)
      );
    }

    oCtx.strokeStyle = makeSpanGrad(0.86);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const halfH = halfHeights[i];
      oCtx.moveTo(x, -halfH);
      oCtx.lineTo(x, halfH);
    }
    oCtx.stroke();

    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const coreH = halfHeights[i] * 0.42;
      oCtx.moveTo(x, -coreH);
      oCtx.lineTo(x, coreH);
    }
    oCtx.stroke();
  } else if (style === 'dot_halftone') {
    // 3. Symmetrical Halftone Dot Columns
    const cols = 54;
    const stepX = spanW / cols;
    const maxHalfH = wfH * 0.155;
    const dotStepY = Math.max(4.5, 6.5 * scaleFactor);

    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const val = sampleModeSpec(u, true);
      const col = sampleColor3(c1, cMid, c2, u);
      const halfH = Math.max(
        dotStepY * 0.5,
        Math.pow(val, 1.08) * maxHalfH * taperEnvelope(u)
      );
      const x = xStart + (i + 0.5) * stepX;
      const exactDots = halfH / dotStepY;
      const numDots = Math.max(1, Math.ceil(exactDots));

      for (let d = 0; d <= numDots; d++) {
        const distFrac = d / Math.max(1, numDots);
        const tipFade = d === numDots ? Math.max(0.15, exactDots - Math.floor(exactDots)) : 1;
        const r = Math.max(1.2, 3.3 * (1 - distFrac * 0.58) * scaleFactor);
        oCtx.fillStyle = rgbStr(col, (0.94 - distFrac * 0.42) * tipFade);
        oCtx.beginPath();
        oCtx.arc(x, -d * dotStepY, r, 0, Math.PI * 2);
        if (d > 0) oCtx.arc(x, d * dotStepY, r, 0, Math.PI * 2);
        oCtx.fill();
      }
    }
  } else if (style === 'pixel_grid') {
    // 4. Symmetrical 3D LED Pixel Blocks (with smooth fractional tip alpha)
    const cols = 48;
    const stepX = spanW / cols;
    const cellW = Math.max(3, stepX * 0.62);
    const cellH = Math.max(2.4, cellW * 0.72 * wfScaleY);
    const gapY = Math.max(1.5, cellH * 0.32);
    const maxHalfCells = 8;

    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const val = sampleModeSpec(u, true);
      const col = sampleColor3(c1, cMid, c2, u);
      const hiCol = lerpColor(col, [255, 255, 255], 0.42);
      const exactCells = Math.max(
        0.5,
        Math.min(maxHalfCells, Math.pow(val, 1.08) * maxHalfCells * taperEnvelope(u))
      );
      const count = Math.max(1, Math.ceil(exactCells));
      const x = xStart + i * stepX + (stepX - cellW) / 2;

      for (let b = 0; b < count; b++) {
        const offset = b * (cellH + gapY);
        const isTip = b === count - 1;
        const tipAlpha = isTip ? Math.max(0.18, exactCells - Math.floor(exactCells) || 1) : 1;
        oCtx.fillStyle = isTip ? rgbStr(hiCol, 0.92 * tipAlpha) : rgbStr(col, 0.88);
        oCtx.fillRect(x, -offset - cellH / 2, cellW, cellH);
        if (b > 0) {
          oCtx.fillRect(x, offset - cellH / 2, cellW, cellH);
        }
      }
    }
  } else if (style === 'mesh_ribbon') {
    // 5. 3D Twisted Dotted Mesh Ribbon (Pure audio-synced amplitude without fake fast phase spin)
    const strands = 10;
    const pts = 84;
    const maxAmp = wfH * 0.15;

    for (let s = 0; s < strands; s++) {
      const sFrac = s / (strands - 1);
      const strandPhase = (sFrac - 0.5) * Math.PI * 0.95;
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        const val = sampleModeSpec(u, false);
        const col = sampleColor3(c1, cMid, c2, u);
        // Lock carrier phase to scrolling audio timestamp in Recorder mode so wave glides seamlessly
        const phaseCoord =
          animMode === 'recorder'
            ? ((timeSec + u * RECORDER_WINDOW_SEC) / RECORDER_WINDOW_SEC) * Math.PI * 3.0
            : u * Math.PI * 3.0;
        const twist = Math.sin(phaseCoord + strandPhase);
        const y = twist * Math.pow(val, 1.05) * maxAmp * taperEnvelope(u);
        const dotR = Math.max(1.3, (1.9 + val * 1.5) * scaleFactor);
        oCtx.fillStyle = rgbStr(col, 0.65 + 0.32 * (1 - Math.abs(sFrac - 0.5)));
        oCtx.beginPath();
        oCtx.arc(x, y, dotR, 0, Math.PI * 2);
        oCtx.fill();
      }
    }
  } else if (style === 'smooth_osc') {
    if (isTimeMode) {
      // WaveVisual Recorder-style / Timeline oscillating live-envelope ribbon
      const pts = 240;
      const maxAmp = wfH * 0.175;
      const profile = buildModeProfile(pts, {
        gamma: 0.92,
        smoothPasses: 2,
        edgeFloor: 0.08,
      });

      const windowSec = RECORDER_WINDOW_SEC;
      const carrierHz = 8.2; // ~21 clean smooth oscillations across the 2.6-second tape window
      const wavePts: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        // Lock sine wave crests to exact audio timestamp t(u) = timeSec + u * windowSec
        // so wave glides smoothly right-to-left with zero stationary shimmer
        const phaseRad =
          animMode === 'recorder'
            ? (timeSec + u * windowSec) * Math.PI * 2 * carrierHz
            : u * Math.PI * 2 * (windowSec * carrierHz);
        const env = Math.max(0.03, profile[i]);
        const y = Math.sin(phaseRad) * env * maxAmp;
        wavePts.push([x, y]);
      }

      // Subtle horizontal center baseline
      oCtx.strokeStyle = makeSpanGrad(0.28);
      oCtx.lineWidth = Math.max(1.0, 1.4 * scaleFactor);
      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      oCtx.lineTo(xEnd, 0);
      oCtx.stroke();

      // Soft outer glowing halo behind the oscillating ribbon
      oCtx.lineCap = 'round';
      oCtx.lineJoin = 'round';
      oCtx.strokeStyle = makeSpanGrad(0.32);
      oCtx.lineWidth = Math.max(4.5, 7.2 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, wavePts);
      oCtx.stroke();

      // Primary vivid oscillating ribbon
      oCtx.strokeStyle = makeSpanGrad(0.95);
      oCtx.lineWidth = Math.max(2.0, 3.0 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, wavePts);
      oCtx.stroke();

      // Crisp luminous core highlight
      oCtx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      oCtx.lineWidth = Math.max(1.0, 1.3 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, wavePts);
      oCtx.stroke();
    } else {
      // 6. REDESIGNED: Symmetric Mirror Silk Wave (strictly symmetric L/R & T/B, ultra-smooth, zero jitter)
      const pts = 81;
      const maxAmp = wfH * 0.17;
      const profile = buildModeProfile(pts, {
        bandStart: 0.0,
        bandSpan: 0.84,
        gamma: 1.0,
        smoothPasses: 4,
        edgeFloor: 0.0,
      });

      const topPts: Array<[number, number]> = [];
      const botPts: Array<[number, number]> = [];
      const outerTop: Array<[number, number]> = [];
      const outerBot: Array<[number, number]> = [];

      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        const amp = Math.max(2.0 * scaleFactor, profile[i] * maxAmp);
        topPts.push([x, -amp]);
        botPts.push([x, amp]);
        outerTop.push([x, -amp * 1.18]);
        outerBot.push([x, amp * 1.18]);
      }

      // Translucent mirror silk fill
      const fillGrad = oCtx.createLinearGradient(0, -maxAmp, 0, maxAmp);
      fillGrad.addColorStop(0, rgbStr(c1, 0.32));
      fillGrad.addColorStop(0.5, rgbStr(cMid, 0.12));
      fillGrad.addColorStop(1, rgbStr(c2, 0.32));
      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      drawSmoothCurve(oCtx, topPts);
      for (let i = botPts.length - 1; i >= 0; i--) {
        oCtx.lineTo(botPts[i][0], botPts[i][1]);
      }
      oCtx.closePath();
      oCtx.fillStyle = fillGrad;
      oCtx.fill();

      // Soft twin echo curves
      oCtx.lineCap = 'round';
      oCtx.lineJoin = 'round';
      oCtx.strokeStyle = makeSymGrad(0.32);
      oCtx.lineWidth = Math.max(1.5, 2.2 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, outerTop);
      oCtx.stroke();
      oCtx.beginPath();
      drawSmoothCurve(oCtx, outerBot);
      oCtx.stroke();

      // Primary smooth symmetric contours
      oCtx.strokeStyle = makeSymGrad(0.96);
      oCtx.lineWidth = Math.max(2.4, 3.8 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, topPts);
      oCtx.stroke();
      oCtx.beginPath();
      drawSmoothCurve(oCtx, botPts);
      oCtx.stroke();

      // Luminous white-tinted horizontal symmetry spine
      const spineGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
      spineGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      spineGrad.addColorStop(0.2, rgbStr(cMid, 0.72));
      spineGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.94)');
      spineGrad.addColorStop(0.8, rgbStr(cMid, 0.72));
      spineGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      oCtx.strokeStyle = spineGrad;
      oCtx.lineWidth = Math.max(1.4, 2.0 * scaleFactor);
      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      oCtx.lineTo(xEnd, 0);
      oCtx.stroke();
    }
  } else if (style === 'mirror_needles') {
    // 7. Symmetrical Vertical Needles with Soft Feathered Tips (batched gradient passes)
    const count = 84;
    const step = spanW / count;
    const maxHalfH = wfH * 0.16;
    oCtx.lineWidth = Math.max(1.6, 2.7 * scaleFactor);
    oCtx.lineCap = 'round';

    const halfHeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const val = sampleModeSpec(u, true);
      halfHeights[i] = Math.max(
        2.2 * scaleFactor,
        Math.pow(val, 1.08) * maxHalfH * taperEnvelope(u)
      );
    }

    oCtx.strokeStyle = makeSpanGrad(0.36);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const halfH = halfHeights[i];
      oCtx.moveTo(x, -halfH);
      oCtx.lineTo(x, halfH);
    }
    oCtx.stroke();

    oCtx.strokeStyle = makeSpanGrad(0.88);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const midH = halfHeights[i] * 0.58;
      oCtx.moveTo(x, -midH);
      oCtx.lineTo(x, midH);
    }
    oCtx.stroke();

    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const coreH = halfHeights[i] * 0.24;
      oCtx.moveTo(x, -coreH);
      oCtx.lineTo(x, coreH);
    }
    oCtx.stroke();
  } else if (style === 'silk_aura') {
    // 8. REDESIGNED: Symmetric Aurora Silk Curtain (strictly odd-centered symmetric, velvet-smooth)
    const count = 97;
    const step = spanW / (count - 1);
    const maxHalfH = wfH * 0.18;
    const profile = buildModeProfile(count, {
      bandStart: 0.0,
      bandSpan: 0.85,
      gamma: 0.98,
      smoothPasses: 5,
      edgeFloor: 0.02,
    });

    const halfHeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      halfHeights[i] = Math.max(2.6 * scaleFactor, profile[i] * maxHalfH);
    }

    oCtx.lineCap = 'round';

    // Layer A: Soft gossamer outer silk veil
    oCtx.lineWidth = Math.max(2.4, step * 1.45);
    oCtx.strokeStyle = makeSymGrad(0.24);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + i * step;
      const halfH = halfHeights[i];
      oCtx.moveTo(x, -halfH);
      oCtx.lineTo(x, halfH);
    }
    oCtx.stroke();

    // Layer B: Luminous mid silk curtain
    oCtx.lineWidth = Math.max(1.8, step * 1.05);
    oCtx.strokeStyle = makeSymGrad(0.58);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + i * step;
      const midH = halfHeights[i] * 0.64;
      oCtx.moveTo(x, -midH);
      oCtx.lineTo(x, midH);
    }
    oCtx.stroke();

    // Layer C: Bright alabaster core filament
    oCtx.lineWidth = Math.max(1.4, step * 0.72);
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + i * step;
      const coreH = halfHeights[i] * 0.28;
      oCtx.moveTo(x, -coreH);
      oCtx.lineTo(x, coreH);
    }
    oCtx.stroke();
  } else if (style === 'prism_peaks') {
    // 9. REDESIGNED: Symmetric Split-Core Prism Capsules with Twin Tip Gems
    const count = 35;
    const step = spanW / count;
    const barW = Math.max(5.0 * scaleFactor, step * 0.56);
    const maxHalfH = wfH * 0.175;
    const centerGap = Math.max(3.5 * scaleFactor, barW * 0.45);
    const profile = buildModeProfile(count, {
      bandStart: 0.0,
      bandSpan: 0.86,
      gamma: 1.02,
      smoothPasses: 2,
      edgeFloor: 0.08,
    });

    const halfHeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      halfHeights[i] = Math.max(barW * 0.45, profile[i] * maxHalfH);
    }

    oCtx.lineCap = 'round';

    // Outer prism glow capsules (upper & lower symmetrically split by centerGap)
    oCtx.lineWidth = barW;
    oCtx.strokeStyle = makeSymGrad(0.82);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const bh = halfHeights[i];
      oCtx.moveTo(x, -centerGap);
      oCtx.lineTo(x, -(centerGap + bh));
      oCtx.moveTo(x, centerGap);
      oCtx.lineTo(x, centerGap + bh);
    }
    oCtx.stroke();

    // Inner luminous prism highlight bar
    oCtx.lineWidth = Math.max(2.0, barW * 0.46);
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const bh = halfHeights[i] * 0.72;
      oCtx.moveTo(x, -centerGap);
      oCtx.lineTo(x, -(centerGap + bh));
      oCtx.moveTo(x, centerGap);
      oCtx.lineTo(x, centerGap + bh);
    }
    oCtx.stroke();

    // Symmetrical pinpoint gem dots at outer tips
    const gemR = Math.max(1.6, barW * 0.24);
    const gemOffset = Math.max(5.0 * scaleFactor, barW * 0.72);
    oCtx.fillStyle = rgbStr(lerpColor(c1, [255, 255, 255], 0.55), 0.9);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const tipY = centerGap + halfHeights[i] + gemOffset;
      oCtx.moveTo(x + gemR, -tipY);
      oCtx.arc(x, -tipY, gemR, 0, Math.PI * 2);
      oCtx.moveTo(x + gemR, tipY);
      oCtx.arc(x, tipY, gemR, 0, Math.PI * 2);
    }
    oCtx.fill();
  } else if (style === 'brush_spectrum') {
    // 10. REDESIGNED: Symmetric Zen Calligraphic Brush Wing (smooth tapered symmetric silhouette)
    const pts = 89;
    const maxHalfH = wfH * 0.165;
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.96,
      smoothPasses: 4,
      edgeFloor: 0.0,
    });

    const outerTop: Array<[number, number]> = [];
    const outerBot: Array<[number, number]> = [];
    const innerTop: Array<[number, number]> = [];
    const innerBot: Array<[number, number]> = [];

    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const amp = Math.max(1.5 * scaleFactor, profile[i] * maxHalfH);
      outerTop.push([x, -amp]);
      outerBot.push([x, amp]);
      innerTop.push([x, -amp * 0.48]);
      innerBot.push([x, amp * 0.48]);
    }

    // Outer translucent calligraphic ink wing
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, outerTop);
    for (let i = outerBot.length - 1; i >= 0; i--) {
      oCtx.lineTo(outerBot[i][0], outerBot[i][1]);
    }
    oCtx.closePath();
    oCtx.fillStyle = makeSymGrad(0.42);
    oCtx.fill();

    // Inner vivid brush pigment body
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, innerTop);
    for (let i = innerBot.length - 1; i >= 0; i--) {
      oCtx.lineTo(innerBot[i][0], innerBot[i][1]);
    }
    oCtx.closePath();
    oCtx.fillStyle = makeSymGrad(0.84);
    oCtx.fill();

    // Fine horizontal calligraphy bristle strokes (strictly symmetric)
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.strokeStyle = makeSymGrad(0.95);
    oCtx.lineWidth = Math.max(1.8, 2.8 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, outerTop);
    oCtx.stroke();
    oCtx.beginPath();
    drawSmoothCurve(oCtx, outerBot);
    oCtx.stroke();

    // Soft white brush spine highlight
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    oCtx.lineWidth = Math.max(1.2, 2.0 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, innerTop);
    oCtx.stroke();
    oCtx.beginPath();
    drawSmoothCurve(oCtx, innerBot);
    oCtx.stroke();
  } else if (style === 'harmonic_waves') {
    // 11. REDESIGNED: Symmetric 3-Layer Nested Harmonic Petals (Low / Mid / High, exact mirror symmetry)
    const pts = 77;
    const maxAmp = wfH * 0.175;
    const layers = [
      { bandStart: 0.0, bandSpan: 0.44, scale: 1.0, col: c1, fillA: 0.24, strokeA: 0.92, lw: 2.8 },
      { bandStart: 0.18, bandSpan: 0.52, scale: 0.76, col: cMid, fillA: 0.28, strokeA: 0.95, lw: 2.4 },
      { bandStart: 0.42, bandSpan: 0.48, scale: 0.52, col: c2, fillA: 0.34, strokeA: 0.98, lw: 2.0 },
    ];

    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';

    for (let lIdx = 0; lIdx < layers.length; lIdx++) {
      const lyr = layers[lIdx];
      const profile = buildModeProfile(pts, {
        bandStart: lyr.bandStart,
        bandSpan: lyr.bandSpan,
        gamma: isTimeMode ? 0.92 + lIdx * 0.14 : 1.0,
        smoothPasses: isTimeMode ? 2 + lIdx * 2 : 4,
        edgeFloor: 0.0,
      });

      const top: Array<[number, number]> = [];
      const bot: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        const amp = Math.max(1.5 * scaleFactor, profile[i] * maxAmp * lyr.scale);
        top.push([x, -amp]);
        bot.push([x, amp]);
      }

      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      drawSmoothCurve(oCtx, top);
      for (let i = bot.length - 1; i >= 0; i--) {
        oCtx.lineTo(bot[i][0], bot[i][1]);
      }
      oCtx.closePath();
      oCtx.fillStyle = rgbStr(lyr.col, lyr.fillA);
      oCtx.fill();

      oCtx.strokeStyle = rgbStr(lerpColor(lyr.col, [255, 255, 255], 0.22), lyr.strokeA);
      oCtx.lineWidth = Math.max(1.6, lyr.lw * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, top);
      oCtx.stroke();
      oCtx.beginPath();
      drawSmoothCurve(oCtx, bot);
      oCtx.stroke();
    }
  } else if (style === 'dot_mountains') {
    // 12. Glowing Laser Waveform + Bokeh Sparkles (Image 3: Phase-locked to true musical spectrum, zero fake scrolling)
    const maxAmp = wfH * 0.175;

    // Layer A: Soft out-of-focus bokeh circles in background (glowing brighter when that frequency band hits)
    const bokehCount = 20;
    for (let b = 0; b < bokehCount; b++) {
      const bu = (b + 0.5) / bokehCount;
      const bVal = sampleModeSpec(bu, true);
      const bx = xStart + bu * spanW;
      const by = Math.sin(b * 2.3) * maxAmp * 0.45;
      const br = (11 + (b % 4) * 7.0) * scaleFactor * (0.8 + bVal * 0.45);
      const bCol = sampleColor3(c1, cMid, c2, bu);
      oCtx.fillStyle = rgbStr(bCol, 0.08 + bVal * 0.16);
      oCtx.beginPath();
      oCtx.arc(bx, by, br, 0, Math.PI * 2);
      oCtx.fill();
    }

    // Layer B: Glowing horizontal center laser beam
    const beamGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    beamGrad.addColorStop(0, rgbStr(c1, 0));
    beamGrad.addColorStop(0.12, rgbStr(c1, 0.68));
    beamGrad.addColorStop(0.5, rgbStr(lerpColor(cMid, [255, 255, 255], 0.55), 0.92));
    beamGrad.addColorStop(0.88, rgbStr(c2, 0.68));
    beamGrad.addColorStop(1, rgbStr(c2, 0));
    oCtx.strokeStyle = beamGrad;
    oCtx.lineWidth = Math.max(1.6, 2.6 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();

    // Layer C: Stationary-carrier laser waveform driven 100% by the real audio spectrum at each point
    const pts = 96;
    const waveCoords: Array<[number, number, number]> = [];
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const val = sampleModeSpec(u, true);
      // Lock carrier to scrolling audio time in Recorder mode so wave flows smoothly right-to-left
      const carrierArg =
        animMode === 'recorder'
          ? (timeSec + u * RECORDER_WINDOW_SEC) * 34.0
          : i * 1.55;
      const carrier = Math.sin(carrierArg) * 0.75 + Math.cos(carrierArg * 0.5) * 0.25;
      const y = carrier * Math.pow(val, 1.08) * maxAmp * taperEnvelope(u);
      waveCoords.push([x, y, u]);

      // Soft vertical light flare on active peaks
      if (Math.abs(y) > maxAmp * 0.2) {
        const flareH = Math.abs(y) * 1.28;
        const flareCol = sampleColor3(c1, cMid, c2, u);
        const fGrad = oCtx.createLinearGradient(x, -flareH, x, flareH);
        fGrad.addColorStop(0, rgbStr(flareCol, 0));
        fGrad.addColorStop(0.5, rgbStr(lerpColor(flareCol, [255, 255, 255], 0.35), 0.28));
        fGrad.addColorStop(1, rgbStr(flareCol, 0));
        oCtx.strokeStyle = fGrad;
        oCtx.lineWidth = Math.max(1.2, 2.0 * scaleFactor);
        oCtx.beginPath();
        oCtx.moveTo(x, -flareH);
        oCtx.lineTo(x, flareH);
        oCtx.stroke();
      }
    }

    // Outer colored laser glow stroke (smooth Bezier curve)
    oCtx.beginPath();
    drawSmoothCurve(oCtx, waveCoords);
    oCtx.strokeStyle = makeSpanGrad(0.92);
    oCtx.lineWidth = Math.max(3.0, 4.8 * scaleFactor);
    oCtx.lineJoin = 'round';
    oCtx.lineCap = 'round';
    oCtx.stroke();

    // Inner white-hot core stroke (smooth Bezier curve)
    oCtx.beginPath();
    drawSmoothCurve(oCtx, waveCoords);
    oCtx.strokeStyle = 'rgba(242, 250, 255, 0.92)';
    oCtx.lineWidth = Math.max(1.2, 1.8 * scaleFactor);
    oCtx.stroke();

    // Layer D: Sparkle particles pulsing cleanly with local audio energy
    const sparkCount = 40;
    for (let s = 0; s < sparkCount; s++) {
      const su = (s + 0.3) / sparkCount;
      const sx = xStart + su * spanW;
      const sVal = sampleModeSpec(su, true);
      const sy = Math.sin(s * 3.7) * maxAmp * (0.06 + sVal * 0.55) * taperEnvelope(su);
      const sr = Math.max(1.2, (1.2 + sVal * 2.2) * scaleFactor);
      const sCol = sampleColor3(c1, cMid, c2, su);

      oCtx.fillStyle = rgbStr(sCol, 0.35 + sVal * 0.55);
      oCtx.beginPath();
      oCtx.arc(sx, sy, sr * 1.6, 0, Math.PI * 2);
      oCtx.fill();

      oCtx.fillStyle = `rgba(255, 255, 255, ${0.45 + sVal * 0.5})`;
      oCtx.beginPath();
      oCtx.arc(sx, sy, sr * 0.62, 0, Math.PI * 2);
      oCtx.fill();
    }
  } else if (style === 'double_flame') {
    // 13. Mirrored LED Square Matrix with Center Gap (Image 4: True 52-column spectrum analyzer with smooth fractional tips)
    const cols = 52;
    const stepX = spanW / cols;
    const cellW = Math.max(3.2 * scaleFactor, stepX * 0.68);
    const cellH = Math.max(2.4 * scaleFactor, cellW * 0.86 * wfScaleY);
    const gapY = Math.max(1.4 * scaleFactor, cellH * 0.28);
    const centerGap = Math.max(4.0 * scaleFactor, cellH * 0.85);
    const maxHalfRows = 10;

    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const val = sampleModeSpec(u, false);
      const exactRows = Math.max(
        0.5,
        Math.min(maxHalfRows, Math.pow(val, 1.08) * maxHalfRows * taperEnvelope(u))
      );
      const activeRows = Math.max(1, Math.ceil(exactRows));
      const x = xStart + i * stepX + (stepX - cellW) / 2;

      for (let r = 0; r < activeRows; r++) {
        const vFrac = r / Math.max(1, maxHalfRows - 1);
        const isTip = r === activeRows - 1;
        const tipAlpha = isTip ? Math.max(0.18, exactRows - Math.floor(exactRows) || 1) : 1;
        const rowCol = sampleColor3(c1, cMid, c2, vFrac);
        const yTop = -centerGap / 2 - (r + 1) * cellH - r * gapY;
        const yBot = centerGap / 2 + r * (cellH + gapY);

        oCtx.fillStyle = rgbStr(rowCol, 0.94 * tipAlpha);
        oCtx.fillRect(x, yTop, cellW, cellH);

        oCtx.fillStyle = rgbStr(rowCol, 0.86 * tipAlpha);
        oCtx.fillRect(x, yBot, cellW, cellH);
      }
    }
  } else if (style === 'triple_sine') {
    // 14. REDESIGNED: Symmetric 3-Ribbon Harmonic Braid (even-symmetric cosine modulation, rock-steady & mirrored)
    const pts = 85;
    const maxAmp = wfH * 0.16;
    const ribbons = [
      { cycles: 1.5, bandStart: 0.0, bandSpan: 0.55, mult: 1.0, col: c1, lw: 3.4, alpha: 0.95 },
      { cycles: 2.5, bandStart: 0.18, bandSpan: 0.55, mult: 0.82, col: cMid, lw: 2.8, alpha: 0.9 },
      { cycles: 3.5, bandStart: 0.36, bandSpan: 0.54, mult: 0.66, col: c2, lw: 2.4, alpha: 0.88 },
    ];

    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';

    for (const r of ribbons) {
      const profile = buildModeProfile(pts, {
        bandStart: r.bandStart,
        bandSpan: r.bandSpan,
        gamma: 1.0,
        smoothPasses: 4,
        edgeFloor: 0.0,
      });

      const posCurve: Array<[number, number]> = [];
      const negCurve: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        // In Recorder mode lock ribbon phase to audio time so braids glide smoothly right-to-left;
        // in Spectrum/Timeline keep exact left-right symmetry
        const carrier =
          animMode === 'recorder'
            ? Math.cos(((timeSec + u * RECORDER_WINDOW_SEC) / RECORDER_WINDOW_SEC) * Math.PI * 2 * r.cycles)
            : Math.cos(Math.abs(u - 0.5) * 2 * Math.PI * r.cycles);
        const y = carrier * profile[i] * maxAmp * r.mult;
        posCurve.push([x, y]);
        negCurve.push([x, -y]);
      }

      oCtx.strokeStyle = rgbStr(r.col, r.alpha);
      oCtx.lineWidth = Math.max(1.8, r.lw * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, posCurve);
      oCtx.stroke();

      oCtx.strokeStyle = rgbStr(lerpColor(r.col, [255, 255, 255], 0.25), r.alpha * 0.72);
      oCtx.lineWidth = Math.max(1.4, r.lw * 0.72 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, negCurve);
      oCtx.stroke();
    }
  } else if (style === 'seismic_line') {
    // 15. Equalizer Bars with Floating Peak Caps & Water Reflection (Image 5: True 18-band equalizer without fake pulse timer)
    const count = 18;
    const step = spanW / count;
    const barW = Math.max(6 * scaleFactor, step * 0.58);
    const capH = Math.max(3.2 * scaleFactor, barW * 0.15);
    const maxBarH = wfH * 0.16;
    const lineThickness = Math.max(2.2 * scaleFactor, 3.2 * scaleFactor);

    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const val = sampleModeSpec(u, true);
      const col = sampleColor3(c1, cMid, c2, u);
      const barH = Math.max(
        4 * scaleFactor,
        Math.pow(val, 1.08) * maxBarH * taperEnvelope(u)
      );
      const capGap = Math.max(5 * scaleFactor, (5 + val * 14) * scaleFactor);
      const x = xStart + i * step + (step - barW) / 2;

      // Upper main equalizer bar with soft top glow gradient
      const barGrad = oCtx.createLinearGradient(0, -lineThickness / 2 - barH, 0, -lineThickness / 2);
      barGrad.addColorStop(0, rgbStr(lerpColor(col, [255, 255, 255], 0.18), 0.94));
      barGrad.addColorStop(1, rgbStr(col, 0.98));
      oCtx.fillStyle = barGrad;
      oCtx.fillRect(x, -lineThickness / 2 - barH, barW, barH);

      // Upper floating peak-hold cap
      oCtx.fillStyle = rgbStr(lerpColor(col, [255, 255, 255], 0.25), 0.96);
      oCtx.fillRect(x, -lineThickness / 2 - barH - capGap - capH, barW, capH);

      // Lower mirrored water reflection bar
      const reflBarH = barH * 0.88;
      const reflGrad = oCtx.createLinearGradient(0, lineThickness / 2, 0, lineThickness / 2 + reflBarH);
      reflGrad.addColorStop(0, rgbStr(col, 0.38));
      reflGrad.addColorStop(1, rgbStr(col, 0.08));
      oCtx.fillStyle = reflGrad;
      oCtx.fillRect(x, lineThickness / 2, barW, reflBarH);

      // Lower mirrored floating peak-hold cap
      oCtx.fillStyle = rgbStr(col, 0.24);
      oCtx.fillRect(x, lineThickness / 2 + reflBarH + capGap * 0.85, barW, capH);
    }

    // Continuous glowing horizontal center line across the full span
    oCtx.fillStyle = makeSpanGrad(0.98);
    oCtx.fillRect(xStart, -lineThickness / 2, spanW, lineThickness);
  } else if (style === 'dj_dual_deck') {
    // 16. REDESIGNED: Symmetric DJ Stereo Dual-Deck Mirror (zero fake wobble, crisp cue rail + beat ticks)
    const pts = 89;
    const maxAmp = wfH * 0.165;
    const railGap = Math.max(2.5 * scaleFactor, 3.5 * scaleFactor);
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.86,
      gamma: 0.98,
      smoothPasses: 4,
      edgeFloor: 0.0,
    });

    const topDeck: Array<[number, number]> = [];
    const botDeck: Array<[number, number]> = [];
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const amp = Math.max(2.0 * scaleFactor, profile[i] * maxAmp);
      topDeck.push([x, -(railGap + amp)]);
      botDeck.push([x, railGap + amp]);
    }

    // Upper stereo deck translucent gradient fill
    const topFill = oCtx.createLinearGradient(0, -(railGap + maxAmp), 0, -railGap);
    topFill.addColorStop(0, rgbStr(c1, 0.78));
    topFill.addColorStop(0.55, rgbStr(cMid, 0.36));
    topFill.addColorStop(1, rgbStr(cMid, 0.08));
    oCtx.beginPath();
    oCtx.moveTo(xStart, -railGap);
    drawSmoothCurve(oCtx, topDeck);
    oCtx.lineTo(xEnd, -railGap);
    oCtx.closePath();
    oCtx.fillStyle = topFill;
    oCtx.fill();

    // Lower stereo deck exact mirror gradient fill
    const botFill = oCtx.createLinearGradient(0, railGap, 0, railGap + maxAmp);
    botFill.addColorStop(0, rgbStr(cMid, 0.08));
    botFill.addColorStop(0.45, rgbStr(cMid, 0.36));
    botFill.addColorStop(1, rgbStr(c2, 0.78));
    oCtx.beginPath();
    oCtx.moveTo(xStart, railGap);
    drawSmoothCurve(oCtx, botDeck);
    oCtx.lineTo(xEnd, railGap);
    oCtx.closePath();
    oCtx.fillStyle = botFill;
    oCtx.fill();

    // Crisp symmetric outer contour strokes
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.lineWidth = Math.max(2.2, 3.4 * scaleFactor);
    oCtx.strokeStyle = makeSymGrad(0.96);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, topDeck);
    oCtx.stroke();
    oCtx.beginPath();
    drawSmoothCurve(oCtx, botDeck);
    oCtx.stroke();

    // Luminous center cue rail + symmetric beat-grid tick markers
    const railGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    railGrad.addColorStop(0, rgbStr(c2, 0));
    railGrad.addColorStop(0.12, rgbStr(cMid, 0.78));
    railGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.96)');
    railGrad.addColorStop(0.88, rgbStr(cMid, 0.78));
    railGrad.addColorStop(1, rgbStr(c2, 0));
    oCtx.strokeStyle = railGrad;
    oCtx.lineWidth = Math.max(1.6, 2.2 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();

    const tickCount = 17;
    const tickH = Math.max(3.0, 5.0 * scaleFactor);
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    oCtx.lineWidth = Math.max(1.2, 1.6 * scaleFactor);
    oCtx.beginPath();
    for (let t = 1; t < tickCount - 1; t++) {
      const tx = xStart + (t / (tickCount - 1)) * spanW;
      oCtx.moveTo(tx, -tickH);
      oCtx.lineTo(tx, tickH);
    }
    oCtx.stroke();
  } else if (style === 'dj_club_eq') {
    // 17. REDESIGNED: Symmetric Velvet Club EQ (exact odd center, smooth mirrored reflection + floating orbs)
    const count = 31;
    const step = spanW / count;
    const barW = Math.max(5.5 * scaleFactor, step * 0.56);
    const maxBarH = wfH * 0.18;
    const baselineY = maxBarH * 0.16;
    const profile = buildModeProfile(count, {
      bandStart: 0.0,
      bandSpan: 0.86,
      gamma: 1.0,
      smoothPasses: 2,
      edgeFloor: 0.08,
    });

    const barHeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      barHeights[i] = Math.max(barW * 0.55, profile[i] * maxBarH);
    }

    oCtx.lineCap = 'round';

    // Lower soft mirrored reflection bars (batched)
    oCtx.lineWidth = barW;
    oCtx.strokeStyle = makeSymGrad(0.28);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const reflH = barHeights[i] * 0.46;
      oCtx.moveTo(x, baselineY + 3 * scaleFactor);
      oCtx.lineTo(x, baselineY + 3 * scaleFactor + reflH);
    }
    oCtx.stroke();

    // Main silky rounded upper EQ columns (batched)
    oCtx.lineWidth = barW;
    oCtx.strokeStyle = makeSymGrad(0.92);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      oCtx.moveTo(x, baselineY);
      oCtx.lineTo(x, baselineY - barHeights[i]);
    }
    oCtx.stroke();

    // Bright inner club core streak
    oCtx.lineWidth = Math.max(2.0, barW * 0.38);
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      oCtx.moveTo(x, baselineY - barHeights[i] * 0.12);
      oCtx.lineTo(x, baselineY - barHeights[i] * 0.88);
    }
    oCtx.stroke();

    // Symmetric floating luminous orbs hovering steadily above each bar
    const orbR = Math.max(2.0, barW * 0.3);
    oCtx.fillStyle = rgbStr(lerpColor(c1, [255, 255, 255], 0.55), 0.94);
    oCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xStart + (i + 0.5) * step;
      const orbGap = Math.max(6 * scaleFactor, (6 + profile[i] * 10) * scaleFactor);
      const oy = baselineY - barHeights[i] - orbGap;
      oCtx.moveTo(x + orbR, oy);
      oCtx.arc(x, oy, orbR, 0, Math.PI * 2);
    }
    oCtx.fill();

    // Clean luminous club baseline
    const baseGrad = oCtx.createLinearGradient(xStart, baselineY, xEnd, baselineY);
    baseGrad.addColorStop(0, rgbStr(c2, 0));
    baseGrad.addColorStop(0.15, rgbStr(cMid, 0.72));
    baseGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.85)');
    baseGrad.addColorStop(0.85, rgbStr(cMid, 0.72));
    baseGrad.addColorStop(1, rgbStr(c2, 0));
    oCtx.strokeStyle = baseGrad;
    oCtx.lineWidth = Math.max(1.4, 2.0 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, baselineY);
    oCtx.lineTo(xEnd, baselineY);
    oCtx.stroke();
  } else if (style === 'dj_liquid_plasma') {
    // 18. REDESIGNED: Symmetric Velvet Plasma Lotus (3 ultra-smooth concentric mirrored silk shells)
    const pts = 85;
    const maxAmp = wfH * 0.175;
    const shells = [
      { bandStart: 0.0, bandSpan: 0.85, scale: 1.0, smooth: 6, col: c1, fillA: 0.24, strokeA: 0.86, lw: 2.6 },
      { bandStart: 0.12, bandSpan: 0.76, scale: 0.72, smooth: 5, col: cMid, fillA: 0.3, strokeA: 0.92, lw: 2.2 },
      { bandStart: 0.26, bandSpan: 0.66, scale: 0.44, smooth: 4, col: c2, fillA: 0.36, strokeA: 0.96, lw: 1.8 },
    ];

    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';

    for (const shell of shells) {
      const profile = buildModeProfile(pts, {
        bandStart: shell.bandStart,
        bandSpan: shell.bandSpan,
        gamma: 0.94,
        smoothPasses: shell.smooth,
        edgeFloor: 0.0,
      });

      const topPts: Array<[number, number]> = [];
      const botPts: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        const amp = Math.max(1.8 * scaleFactor, profile[i] * maxAmp * shell.scale);
        topPts.push([x, -amp]);
        botPts.push([x, amp]);
      }

      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      drawSmoothCurve(oCtx, topPts);
      for (let i = botPts.length - 1; i >= 0; i--) {
        oCtx.lineTo(botPts[i][0], botPts[i][1]);
      }
      oCtx.closePath();
      oCtx.fillStyle = rgbStr(shell.col, shell.fillA);
      oCtx.fill();

      oCtx.strokeStyle = rgbStr(lerpColor(shell.col, [255, 255, 255], 0.34), shell.strokeA);
      oCtx.lineWidth = Math.max(1.5, shell.lw * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, topPts);
      oCtx.stroke();
      oCtx.beginPath();
      drawSmoothCurve(oCtx, botPts);
      oCtx.stroke();
    }

    // Soft glowing center plasma filament
    const coreGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    coreGrad.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
    coreGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.92)');
    coreGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.55)');
    coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    oCtx.strokeStyle = coreGrad;
    oCtx.lineWidth = Math.max(1.4, 2.2 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();
  } else if (style === 'dj_pulse_horizon') {
    // 19. REDESIGNED: Symmetric Sub-Bass Cathedral Horizon (calm symmetric dome + serene lake shimmer)
    const pts = 93;
    const maxAmp = wfH * 0.185;
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.82,
      gamma: 0.96,
      smoothPasses: 5,
      edgeFloor: 0.0,
    });

    const upper: Array<[number, number]> = [];
    const innerUpper: Array<[number, number]> = [];
    const lower: Array<[number, number]> = [];
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const dome = Math.max(1.8 * scaleFactor, profile[i] * maxAmp);
      upper.push([x, -dome]);
      innerUpper.push([x, -dome * 0.56]);
      lower.push([x, dome * 0.55]);
    }

    // Upper glowing sub-bass cathedral dome
    const skyGrad = oCtx.createLinearGradient(0, -maxAmp, 0, 0);
    skyGrad.addColorStop(0, rgbStr(c1, 0.84));
    skyGrad.addColorStop(0.52, rgbStr(cMid, 0.44));
    skyGrad.addColorStop(1, rgbStr(c2, 0.08));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, upper);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = skyGrad;
    oCtx.fill();

    // Inner bright core dome
    const innerSkyGrad = oCtx.createLinearGradient(0, -maxAmp * 0.56, 0, 0);
    innerSkyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
    innerSkyGrad.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, innerUpper);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = innerSkyGrad;
    oCtx.fill();

    // Calm symmetrical lake reflection
    const waterGrad = oCtx.createLinearGradient(0, 0, 0, maxAmp * 0.55);
    waterGrad.addColorStop(0, rgbStr(cMid, 0.42));
    waterGrad.addColorStop(0.55, rgbStr(c2, 0.2));
    waterGrad.addColorStop(1, rgbStr(c2, 0.02));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, lower);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = waterGrad;
    oCtx.fill();

    // Crisp symmetric upper ridge stroke
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.strokeStyle = makeSymGrad(0.98);
    oCtx.lineWidth = Math.max(2.4, 3.6 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, upper);
    oCtx.stroke();

    // Soft reflected lower ridge stroke
    oCtx.strokeStyle = makeSymGrad(0.38);
    oCtx.lineWidth = Math.max(1.4, 2.0 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, lower);
    oCtx.stroke();

    // Razor-sharp luminous horizon laser line
    const hGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    hGrad.addColorStop(0, rgbStr(c2, 0));
    hGrad.addColorStop(0.14, rgbStr(cMid, 0.88));
    hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.98)');
    hGrad.addColorStop(0.86, rgbStr(cMid, 0.88));
    hGrad.addColorStop(1, rgbStr(c2, 0));
    oCtx.strokeStyle = hGrad;
    oCtx.lineWidth = Math.max(2.0, 2.8 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();
  } else if (style === 'dj_vinyl_arc') {
    // 20. REDESIGNED: Symmetric Winged Vinyl Arch (3 nested symmetric arches + paired luminous pearls)
    const pts = 85;
    const maxAmp = wfH * 0.165;
    const archBase = wfH * 0.032;
    const strands = [
      { mult: 1.0, bandStart: 0.0, bandSpan: 0.82, col: c1, lw: 3.4, alpha: 0.96 },
      { mult: 0.72, bandStart: 0.16, bandSpan: 0.72, col: cMid, lw: 2.6, alpha: 0.88 },
      { mult: 0.46, bandStart: 0.34, bandSpan: 0.6, col: c2, lw: 2.0, alpha: 0.82 },
    ];

    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';

    for (let sIdx = 0; sIdx < strands.length; sIdx++) {
      const sCfg = strands[sIdx];
      const profile = buildModeProfile(pts, {
        bandStart: sCfg.bandStart,
        bandSpan: sCfg.bandSpan,
        gamma: 0.96,
        smoothPasses: 5,
        edgeFloor: 0.0,
      });

      const upperArc: Array<[number, number]> = [];
      const lowerArc: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        // Gentle symmetric arch envelope: sin(u * PI) is strictly mirror-symmetric
        const arch = Math.sin(u * Math.PI) * archBase * sCfg.mult;
        const lift = profile[i] * maxAmp * sCfg.mult;
        upperArc.push([x, -(arch + lift)]);
        lowerArc.push([x, arch + lift]);
      }

      oCtx.strokeStyle = rgbStr(sCfg.col, sCfg.alpha);
      oCtx.lineWidth = Math.max(1.8, sCfg.lw * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, upperArc);
      oCtx.stroke();

      oCtx.strokeStyle = rgbStr(sCfg.col, sCfg.alpha * 0.75);
      oCtx.lineWidth = Math.max(1.5, sCfg.lw * 0.82 * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, lowerArc);
      oCtx.stroke();

      // Strictly symmetric luminous pearls paired around the exact center on the primary arch
      if (sIdx === 0) {
        const beadCol = lerpColor(c1, [255, 255, 255], 0.56);
        const beadR = Math.max(2.0, 3.3 * scaleFactor);
        const midIdx = Math.floor(pts / 2);
        oCtx.fillStyle = rgbStr(beadCol, 0.95);
        oCtx.beginPath();
        for (let offset = 0; offset <= midIdx - 6; offset += 8) {
          const leftIdx = midIdx - offset;
          const rightIdx = midIdx + offset;
          const drawPair = (idx: number) => {
            const [ux, uy] = upperArc[idx];
            const [lx, ly] = lowerArc[idx];
            oCtx.moveTo(ux + beadR, uy);
            oCtx.arc(ux, uy, beadR, 0, Math.PI * 2);
            oCtx.moveTo(lx + beadR, ly);
            oCtx.arc(lx, ly, beadR, 0, Math.PI * 2);
          };
          drawPair(leftIdx);
          if (rightIdx !== leftIdx) drawPair(rightIdx);
        }
        oCtx.fill();
      }
    }
  } else if (style === 'silk_ribbon_flow') {
    // 21. SILKY FLOW: 4-Layer Aurora Translucent Silk Ribbons with Luminous Center Filament
    const pts = 97;
    const maxAmp = wfH * 0.19;
    const layers = [
      { bandStart: 0.0, bandSpan: 0.78, scale: 1.0, cycles: 1.5, col: c1, alpha: 0.24, strokeA: 0.85, lw: 2.8, smooth: 6 },
      { bandStart: 0.1, bandSpan: 0.74, scale: 0.82, cycles: 2.0, col: cMid, alpha: 0.26, strokeA: 0.9, lw: 2.3, smooth: 5 },
      { bandStart: 0.22, bandSpan: 0.7, scale: 0.62, cycles: 2.5, col: c2, alpha: 0.3, strokeA: 0.94, lw: 1.9, smooth: 5 },
      { bandStart: 0.35, bandSpan: 0.62, scale: 0.42, cycles: 3.0, col: lerpColor(c1, [255, 255, 255], 0.55), alpha: 0.28, strokeA: 0.96, lw: 1.5, smooth: 4 },
    ];

    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';

    for (let lIdx = 0; lIdx < layers.length; lIdx++) {
      const lyr = layers[lIdx];
      const profile = buildModeProfile(pts, {
        bandStart: lyr.bandStart,
        bandSpan: lyr.bandSpan,
        gamma: isTimeMode ? 0.9 + lIdx * 0.08 : 0.95,
        smoothPasses: lyr.smooth,
        edgeFloor: 0.0,
      });

      const top: Array<[number, number]> = [];
      const bot: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = xStart + u * spanW;
        const breathe =
          animMode === 'recorder'
            ? 0.78 + 0.22 * Math.sin(((timeSec + u * RECORDER_WINDOW_SEC) / RECORDER_WINDOW_SEC) * Math.PI * 2 * lyr.cycles + lIdx * 0.9)
            : 0.8 + 0.2 * Math.cos(Math.abs(u - 0.5) * Math.PI * 2 * lyr.cycles * 0.5 + lIdx * 0.6);
        const amp = Math.max(1.8 * scaleFactor, profile[i] * maxAmp * lyr.scale * breathe);
        top.push([x, -amp]);
        bot.push([x, amp]);
      }

      const bodyGrad = oCtx.createLinearGradient(0, -maxAmp * lyr.scale, 0, maxAmp * lyr.scale);
      bodyGrad.addColorStop(0, rgbStr(lyr.col, lyr.alpha));
      bodyGrad.addColorStop(0.5, rgbStr(lyr.col, lyr.alpha * 0.25));
      bodyGrad.addColorStop(1, rgbStr(lyr.col, lyr.alpha));
      oCtx.beginPath();
      oCtx.moveTo(xStart, 0);
      drawSmoothCurve(oCtx, top);
      for (let i = bot.length - 1; i >= 0; i--) {
        oCtx.lineTo(bot[i][0], bot[i][1]);
      }
      oCtx.closePath();
      oCtx.fillStyle = bodyGrad;
      oCtx.fill();

      oCtx.strokeStyle = rgbStr(lerpColor(lyr.col, [255, 255, 255], 0.28), lyr.strokeA);
      oCtx.lineWidth = Math.max(1.4, lyr.lw * scaleFactor);
      oCtx.beginPath();
      drawSmoothCurve(oCtx, top);
      oCtx.stroke();
      oCtx.beginPath();
      drawSmoothCurve(oCtx, bot);
      oCtx.stroke();
    }

    const filament = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    filament.addColorStop(0, 'rgba(255, 255, 255, 0)');
    filament.addColorStop(0.18, 'rgba(255, 255, 255, 0.55)');
    filament.addColorStop(0.5, 'rgba(255, 255, 255, 0.96)');
    filament.addColorStop(0.82, 'rgba(255, 255, 255, 0.55)');
    filament.addColorStop(1, 'rgba(255, 255, 255, 0)');
    oCtx.strokeStyle = filament;
    oCtx.lineWidth = Math.max(1.2, 2.0 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();
  } else if (style === 'liquid_glass_wave') {
    // 22. SILKY FLOW: Liquid Glass Translucent Wave with Specular White Crest & Soft Reflection
    const pts = 97;
    const maxAmp = wfH * 0.19;
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.86,
      gamma: 0.94,
      smoothPasses: 7,
      edgeFloor: 0.0,
    });

    const crest: Array<[number, number]> = [];
    const innerCaustic: Array<[number, number]> = [];
    const reflection: Array<[number, number]> = [];
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const waveRipple =
        animMode === 'recorder'
          ? 0.84 + 0.16 * Math.sin(((timeSec + u * RECORDER_WINDOW_SEC) / RECORDER_WINDOW_SEC) * Math.PI * 6)
          : 1.0;
      const amp = Math.max(2.5 * scaleFactor, profile[i] * maxAmp * waveRipple);
      crest.push([x, -amp]);
      innerCaustic.push([x, -amp * 0.54]);
      reflection.push([x, amp * 0.5]);
    }

    // Translucent liquid glass body
    const glassGrad = oCtx.createLinearGradient(0, -maxAmp, 0, maxAmp * 0.12);
    glassGrad.addColorStop(0, rgbStr(lerpColor(c1, [255, 255, 255], 0.25), 0.72));
    glassGrad.addColorStop(0.42, rgbStr(cMid, 0.36));
    glassGrad.addColorStop(0.88, rgbStr(c2, 0.16));
    glassGrad.addColorStop(1, rgbStr(c2, 0.04));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, crest);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = glassGrad;
    oCtx.fill();

    // Inner caustic gloss highlight
    const causticGrad = oCtx.createLinearGradient(0, -maxAmp * 0.54, 0, 0);
    causticGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    causticGrad.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, innerCaustic);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = causticGrad;
    oCtx.fill();

    // Soft glass reflection beneath baseline
    const reflGrad = oCtx.createLinearGradient(0, 0, 0, maxAmp * 0.5);
    reflGrad.addColorStop(0, rgbStr(cMid, 0.3));
    reflGrad.addColorStop(1, rgbStr(c2, 0.02));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, reflection);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = reflGrad;
    oCtx.fill();

    // Outer colored glass edge + razor-sharp white specular highlight
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.strokeStyle = makeSymGrad(0.95);
    oCtx.lineWidth = Math.max(2.6, 4.2 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, crest);
    oCtx.stroke();

    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    oCtx.lineWidth = Math.max(1.2, 1.8 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, crest);
    oCtx.stroke();

    oCtx.strokeStyle = makeSymGrad(0.32);
    oCtx.lineWidth = Math.max(1.2, 1.8 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, reflection);
    oCtx.stroke();

    // Crisp hairline water horizon
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    oCtx.lineWidth = Math.max(1.0, 1.5 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();
  } else if (style === 'velvet_nebula') {
    // 23. SILKY FLOW: Velvet Nebula Soft Cloud Aura (zero harsh strokes, pure dreamy breathing mist)
    const lobes = 29;
    const maxAmp = wfH * 0.21;
    const profile = buildModeProfile(lobes, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.9,
      smoothPasses: 6,
      edgeFloor: 0.06,
    });

    for (let i = 0; i < lobes; i++) {
      const u = i / (lobes - 1);
      const x = xStart + u * spanW;
      const val = profile[i];
      const col = isTimeMode
        ? sampleColor3(c1, cMid, c2, u)
        : sampleColor3(c2, cMid, c1, 1 - Math.abs(u - 0.5) * 2);
      const r = Math.max(10 * scaleFactor, (spanW / lobes) * (1.2 + val * 1.45));
      const yOff = val * maxAmp * 0.38;

      const drawCloud = (cy: number, radius: number, alpha: number) => {
        const g = oCtx.createRadialGradient(x, cy, 0, x, cy, radius);
        g.addColorStop(0, rgbStr(lerpColor(col, [255, 255, 255], 0.38), alpha));
        g.addColorStop(0.4, rgbStr(col, alpha * 0.62));
        g.addColorStop(1, rgbStr(col, 0));
        oCtx.fillStyle = g;
        oCtx.beginPath();
        oCtx.arc(x, cy, radius, 0, Math.PI * 2);
        oCtx.fill();
      };

      drawCloud(-yOff, r * 0.92, 0.26 + val * 0.34);
      drawCloud(yOff * 0.72, r * 0.78, 0.18 + val * 0.24);
    }

    // Whisper-soft glowing core mist line
    const coreGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    coreGrad.addColorStop(0.25, rgbStr(c1, 0.5));
    coreGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.85)');
    coreGrad.addColorStop(0.75, rgbStr(c2, 0.5));
    coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    oCtx.strokeStyle = coreGrad;
    oCtx.lineWidth = Math.max(1.8, 3.0 * scaleFactor);
    oCtx.lineCap = 'round';
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();
  } else if (style === 'liquid_pearls') {
    // 24. SILKY FLOW: Liquid Pearls — Luminous Graded Beads Gliding Along Silky Harmonic Curves
    const beads = 43;
    const maxAmp = wfH * 0.175;
    const profile = buildModeProfile(beads, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.95,
      smoothPasses: 5,
      edgeFloor: 0.05,
    });

    const upperPts: Array<[number, number]> = [];
    const lowerPts: Array<[number, number]> = [];
    for (let i = 0; i < beads; i++) {
      const u = i / (beads - 1);
      const x = xStart + u * spanW;
      const carrier =
        animMode === 'recorder'
          ? 0.55 + 0.45 * Math.sin(((timeSec + u * RECORDER_WINDOW_SEC) / RECORDER_WINDOW_SEC) * Math.PI * 10)
          : 0.72 + 0.28 * Math.cos(Math.abs(u - 0.5) * Math.PI * 5);
      const amp = Math.max(2.5 * scaleFactor, profile[i] * maxAmp * carrier);
      upperPts.push([x, -amp]);
      lowerPts.push([x, amp]);
    }

    // Gossamer guiding silk threads connecting the pearls
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.strokeStyle = makeSymGrad(0.45);
    oCtx.lineWidth = Math.max(1.2, 2.0 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, upperPts);
    oCtx.stroke();
    oCtx.beginPath();
    drawSmoothCurve(oCtx, lowerPts);
    oCtx.stroke();

    // Subtle soft glowing baseline
    oCtx.strokeStyle = makeSymGrad(0.22);
    oCtx.lineWidth = Math.max(1.0, 1.4 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();

    // Render luminous pearls with bright white inner specular dots
    for (let i = 0; i < beads; i++) {
      const u = i / (beads - 1);
      const v = profile[i];
      const col = isTimeMode
        ? sampleColor3(c1, cMid, c2, u)
        : sampleColor3(c2, cMid, c1, 1 - Math.abs(u - 0.5) * 2);
      const r = Math.max(1.8, (2.2 + v * 5.2) * scaleFactor);
      const [ux, uy] = upperPts[i];
      const [lx, ly] = lowerPts[i];

      oCtx.fillStyle = rgbStr(col, 0.34 + v * 0.4);
      oCtx.beginPath();
      oCtx.arc(ux, uy, r * 1.45, 0, Math.PI * 2);
      oCtx.moveTo(lx + r * 1.45, ly);
      oCtx.arc(lx, ly, r * 1.45, 0, Math.PI * 2);
      oCtx.fill();

      oCtx.fillStyle = rgbStr(lerpColor(col, [255, 255, 255], 0.38), 0.94);
      oCtx.beginPath();
      oCtx.arc(ux, uy, r, 0, Math.PI * 2);
      oCtx.moveTo(lx + r, ly);
      oCtx.arc(lx, ly, r, 0, Math.PI * 2);
      oCtx.fill();

      oCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      oCtx.beginPath();
      oCtx.arc(ux, uy, r * 0.38, 0, Math.PI * 2);
      oCtx.moveTo(lx + r * 0.38, ly);
      oCtx.arc(lx, ly, r * 0.38, 0, Math.PI * 2);
      oCtx.fill();
    }
  } else if (style === 'cinematic_horizon') {
    // 25. SILKY FLOW: Cinematic Anamorphic Horizon (film-grade thin beam + vertical silky light curtains)
    const pts = 97;
    const maxAmp = wfH * 0.21;
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.84,
      gamma: 0.95,
      smoothPasses: 7,
      edgeFloor: 0.0,
    });

    const upper: Array<[number, number]> = [];
    const lower: Array<[number, number]> = [];
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const amp = Math.max(1.4 * scaleFactor, profile[i] * maxAmp);
      upper.push([x, -amp]);
      lower.push([x, amp * 0.62]);
    }

    // Soft vertical mist above & below the anamorphic horizon
    const upGrad = oCtx.createLinearGradient(0, -maxAmp, 0, 0);
    upGrad.addColorStop(0, rgbStr(c1, 0.04));
    upGrad.addColorStop(0.6, rgbStr(cMid, 0.34));
    upGrad.addColorStop(1, rgbStr(c1, 0.82));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, upper);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = upGrad;
    oCtx.fill();

    const dnGrad = oCtx.createLinearGradient(0, 0, 0, maxAmp * 0.62);
    dnGrad.addColorStop(0, rgbStr(cMid, 0.56));
    dnGrad.addColorStop(1, rgbStr(c2, 0.02));
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    drawSmoothCurve(oCtx, lower);
    oCtx.lineTo(xEnd, 0);
    oCtx.closePath();
    oCtx.fillStyle = dnGrad;
    oCtx.fill();

    // Subtle vertical anamorphic light flares on active crests
    const flareStep = 4;
    for (let i = 2; i < pts - 2; i += flareStep) {
      const v = profile[i];
      if (v < 0.25) continue;
      const u = i / (pts - 1);
      const x = xStart + u * spanW;
      const fH = v * maxAmp * 1.15;
      const fCol = isTimeMode
        ? sampleColor3(c1, cMid, c2, u)
        : sampleColor3(c2, cMid, c1, 1 - Math.abs(u - 0.5) * 2);
      const fGrad = oCtx.createLinearGradient(x, -fH, x, fH * 0.72);
      fGrad.addColorStop(0, rgbStr(fCol, 0));
      fGrad.addColorStop(0.58, rgbStr(lerpColor(fCol, [255, 255, 255], 0.45), v * 0.42));
      fGrad.addColorStop(1, rgbStr(fCol, 0));
      oCtx.strokeStyle = fGrad;
      oCtx.lineWidth = Math.max(1.2, 2.2 * scaleFactor);
      oCtx.beginPath();
      oCtx.moveTo(x, -fH);
      oCtx.lineTo(x, fH * 0.72);
      oCtx.stroke();
    }

    // Primary razor-thin cinema ridge + blazing horizontal anamorphic flare beam
    oCtx.lineCap = 'round';
    oCtx.strokeStyle = makeSymGrad(0.95);
    oCtx.lineWidth = Math.max(1.6, 2.5 * scaleFactor);
    oCtx.beginPath();
    drawSmoothCurve(oCtx, upper);
    oCtx.stroke();

    const beamGrad = oCtx.createLinearGradient(xStart, 0, xEnd, 0);
    beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    beamGrad.addColorStop(0.14, rgbStr(c1, 0.72));
    beamGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    beamGrad.addColorStop(0.86, rgbStr(c2, 0.72));
    beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    oCtx.strokeStyle = beamGrad;
    oCtx.lineWidth = Math.max(2.2, 3.6 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, 0);
    oCtx.lineTo(xEnd, 0);
    oCtx.stroke();

    const wideFlare = oCtx.createLinearGradient(xStart * 1.1, 0, xEnd * 1.1, 0);
    wideFlare.addColorStop(0, rgbStr(c1, 0));
    wideFlare.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
    wideFlare.addColorStop(1, rgbStr(c2, 0));
    oCtx.strokeStyle = wideFlare;
    oCtx.lineWidth = Math.max(8, 16 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart * 1.06, 0);
    oCtx.lineTo(xEnd * 1.06, 0);
    oCtx.stroke();
  } else if (style === 'orbital_silk_ring') {
    // 26. SILKY FLOW: Orbital Silk Ring (symmetric closed Catmull-Rom dual halo scaling independently with X/Y)
    const pts = 96;
    const baseRx = Math.min(w, h) * 0.24 * wfScaleX;
    const baseRy = Math.min(w, h) * 0.24 * wfScaleY;
    const maxDisp = Math.min(w, h) * 0.085 * ((wfScaleX + wfScaleY) * 0.5);
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.85,
      gamma: 0.96,
      smoothPasses: 6,
      edgeFloor: 0.22,
    });

    const outerPts: Array<[number, number]> = [];
    const midPts: Array<[number, number]> = [];
    const innerPts: Array<[number, number]> = [];

    for (let i = 0; i < pts; i++) {
      const frac = i / pts;
      const angle = frac * Math.PI * 2 - Math.PI / 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const val = profile[i];
      const mod =
        animMode === 'recorder'
          ? 0.85 + 0.15 * Math.sin(frac * Math.PI * 6 + timeSec * 4.5)
          : 1.0;
      const d = val * maxDisp * mod;
      outerPts.push([cosA * (baseRx + d), sinA * (baseRy + d)]);
      midPts.push([cosA * (baseRx + d * 0.35), sinA * (baseRy + d * 0.35)]);
      innerPts.push([cosA * Math.max(8, baseRx - d * 0.55), sinA * Math.max(8, baseRy - d * 0.55)]);
    }

    const ringGrad = oCtx.createLinearGradient(-baseRx, -baseRy, baseRx, baseRy);
    ringGrad.addColorStop(0, rgbStr(c1, 0.96));
    ringGrad.addColorStop(0.5, rgbStr(cMid, 0.94));
    ringGrad.addColorStop(1, rgbStr(c2, 0.96));

    // Faint inner silk aura fill
    oCtx.beginPath();
    drawCatmullRomCurve(oCtx, outerPts, true, 0.5);
    oCtx.fillStyle = rgbStr(cMid, 0.09);
    oCtx.fill();

    // Inner mirrored silk ring
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    oCtx.strokeStyle = rgbStr(c2, 0.56);
    oCtx.lineWidth = Math.max(1.5, 2.4 * scaleFactor);
    oCtx.beginPath();
    drawCatmullRomCurve(oCtx, innerPts, true, 0.5);
    oCtx.stroke();

    // Mid core ring
    oCtx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    oCtx.lineWidth = Math.max(1.2, 1.9 * scaleFactor);
    oCtx.beginPath();
    drawCatmullRomCurve(oCtx, midPts, true, 0.5);
    oCtx.stroke();

    // Primary outer silky ring
    oCtx.strokeStyle = ringGrad;
    oCtx.lineWidth = Math.max(2.6, 4.2 * scaleFactor);
    oCtx.beginPath();
    drawCatmullRomCurve(oCtx, outerPts, true, 0.5);
    oCtx.stroke();

    // Soft glowing pearl accents on top/bottom/left/right cardinal points
    const cardinalR = Math.max(2.4, 3.8 * scaleFactor);
    oCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    oCtx.beginPath();
    for (let k = 0; k < 4; k++) {
      const idx = Math.floor((k * pts) / 4);
      const [px, py] = outerPts[idx];
      oCtx.moveTo(px + cardinalR, py);
      oCtx.arc(px, py, cardinalR, 0, Math.PI * 2);
    }
    oCtx.fill();
  } else if (style === '3d_horizon_wave') {
    // 27. TRUE 3D Audio-Reactive Neon Horizon Wave Mesh
    const cols = 30;
    const rows = 16;
    const profile = buildModeProfile(cols, {
      bandStart: 0.0,
      bandSpan: 0.9,
      gamma: 0.92,
      smoothPasses: 3,
      edgeFloor: 0.08,
    });
    const avgE = profile.reduce((acc, v) => acc + v, 0) / Math.max(1, cols);
    const fov = Math.min(w, h) * 0.56 * ((wfScaleX + wfScaleY) * 0.5);
    const scrollFrac = ((timeSec * (animMode === 'recorder' ? 1.15 : 0.72)) % 1 + 1) % 1;
    const grid: Array<Array<[number, number, number]>> = [];
    for (let r = 0; r < rows; r++) {
      const z = 1.05 + (r + (1 - scrollFrac)) * 0.28;
      const depthFade = Math.max(0.08, Math.min(1, 1 - (z - 1.05) / 4.8));
      const rowPts: Array<[number, number, number]> = [];
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const x3 = (u - 0.5) * 4.4 * wfScaleX;
        const ripple = Math.sin(u * Math.PI * 4 - r * 0.55 + timeSec * 2.8) * 0.14;
        const specH = profile[c] * (0.55 + 0.65 * depthFade) * 1.12 * wfScaleY;
        const y3 = 0.52 - specH - ripple * (0.35 + avgE * 0.65);
        const sc = fov / z;
        rowPts.push([x3 * sc, y3 * sc, depthFade]);
      }
      grid.push(rowPts);
    }
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    for (let r = rows - 1; r >= 0; r--) {
      const fade = grid[r][0][2];
      const rowCol = sampleColor3(c2, cMid, c1, fade);
      oCtx.strokeStyle = rgbStr(rowCol, Math.min(0.96, 0.22 + fade * 0.82));
      oCtx.lineWidth = Math.max(1.0, (1.1 + fade * 2.6) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, grid[r], false, 0.5);
      oCtx.stroke();
      if (r < rows - 1) {
        oCtx.lineWidth = Math.max(0.8, (0.8 + fade * 1.4) * scaleFactor);
        oCtx.beginPath();
        for (let c = 0; c < cols; c += 2) {
          oCtx.moveTo(grid[r][c][0], grid[r][c][1]);
          oCtx.lineTo(grid[r + 1][c][0], grid[r + 1][c][1]);
        }
        oCtx.stroke();
      }
    }
    // Crisp glowing horizon base line
    oCtx.strokeStyle = rgbStr(c1, 0.55 + avgE * 0.35);
    oCtx.lineWidth = Math.max(1.2, 2.0 * scaleFactor);
    oCtx.beginPath();
    oCtx.moveTo(xStart, -Math.min(w, h) * 0.04 * wfScaleY);
    oCtx.lineTo(xEnd, -Math.min(w, h) * 0.04 * wfScaleY);
    oCtx.stroke();
  } else if (style === '3d_chrome_torus') {
    // 28. TRUE 3D Audio-Reactive Liquid Chrome Torus Knot
    const segs = 132;
    const profile = buildModeProfile(segs, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.94,
      smoothPasses: 5,
      edgeFloor: 0.16,
    });
    const avgE = profile.reduce((acc, v) => acc + v, 0) / Math.max(1, segs);
    const fov = Math.min(w, h) * 0.52;
    const ay = timeSec * 0.85;
    const ax = 0.42 * Math.sin(timeSec * 0.6);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const nodes: Array<{ x: number; y: number; z: number; u: number; val: number }> = [];
    for (let i = 0; i < segs; i++) {
      const u = i / segs;
      const t = u * Math.PI * 2;
      const val = profile[i];
      const rad = (0.58 + 0.22 * Math.cos(2 * t + timeSec * 1.4)) * (0.82 + val * 0.42 + avgE * 0.16);
      const x0 = rad * Math.cos(3 * t) * wfScaleX;
      const y0 = rad * Math.sin(3 * t) * wfScaleY;
      const z0 = 0.34 * Math.sin(2 * t - timeSec * 1.1);
      const xr = x0 * cy + z0 * sy;
      const zr = -x0 * sy + z0 * cy;
      const yr = y0 * cx - zr * sx;
      const z2 = y0 * sx + zr * cx + 2.35;
      const sc = fov / Math.max(0.6, z2);
      nodes.push({ x: xr * sc, y: yr * sc, z: z2, u, val });
    }
    const drawOrder = nodes.map((_, i) => i).sort((a, b) => nodes[b].z - nodes[a].z);
    oCtx.lineCap = 'round';
    for (const i of drawOrder) {
      const a = nodes[i];
      const b = nodes[(i + 1) % segs];
      const depthT = Math.max(0.08, Math.min(1, (3.2 - a.z) / 1.75));
      const col = sampleColor3(c1, cMid, c2, (a.u + timeSec * 0.12) % 1);
      oCtx.strokeStyle = rgbStr(col, 0.26 + 0.72 * depthT);
      oCtx.lineWidth = Math.max(2, (5.2 + a.val * 9.5) * depthT * scaleFactor);
      oCtx.beginPath();
      oCtx.moveTo(a.x, a.y);
      oCtx.lineTo(b.x, b.y);
      oCtx.stroke();
      oCtx.strokeStyle = `rgba(255, 255, 255, ${(0.2 + 0.65 * depthT).toFixed(2)})`;
      oCtx.lineWidth = Math.max(1, (1.6 + a.val * 2.2) * depthT * scaleFactor);
      oCtx.beginPath();
      oCtx.moveTo(a.x, a.y);
      oCtx.lineTo(b.x, b.y);
      oCtx.stroke();
    }
  } else if (style === '3d_aurora_ribbons') {
    // 29. TRUE 3D Stacked Perspective Aurora Silk Ribbons
    const layers = 5;
    const pts = 76;
    const profile = buildModeProfile(pts, {
      bandStart: 0.0,
      bandSpan: 0.9,
      gamma: 0.92,
      smoothPasses: 6,
      edgeFloor: 0.06,
    });
    const maxHh = wfH * 0.19;
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    for (let li = layers - 1; li >= 0; li--) {
      const lf = li / Math.max(1, layers - 1);
      const depthScale = 1.0 - lf * 0.26;
      const yOffset = (lf - 0.5) * maxHh * 0.72;
      const ribbonPts: Array<[number, number]> = [];
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const x = (u - 0.5) * spanW * depthScale;
        const pIdx = Math.min(pts - 1, Math.max(0, Math.round((u + lf * 0.08) * (pts - 1)) % pts));
        const wave =
          Math.sin(u * Math.PI * 2.8 + timeSec * 1.9 + li * 0.85) * 0.22 +
          Math.cos(u * Math.PI * 5.0 - timeSec * 1.2 + li * 1.3) * 0.11;
        const y = yOffset - (profile[pIdx] * maxHh * (0.95 - lf * 0.18) + wave * maxHh * 0.65);
        ribbonPts.push([x, y]);
      }
      const col = sampleColor3(c1, cMid, c2, lf);
      oCtx.strokeStyle = rgbStr(col, 0.28 + (1 - lf) * 0.36);
      oCtx.lineWidth = Math.max(4, (14 - lf * 2.1) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ribbonPts, false, 0.5);
      oCtx.stroke();
      oCtx.strokeStyle = rgbStr(col, 0.65 + (1 - lf) * 0.3);
      oCtx.lineWidth = Math.max(2, (4.2 - lf * 0.55) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ribbonPts, false, 0.5);
      oCtx.stroke();
      oCtx.strokeStyle = `rgba(255, 255, 255, ${(0.72 - lf * 0.12).toFixed(2)})`;
      oCtx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ribbonPts, false, 0.5);
      oCtx.stroke();
    }
  } else if (style === '3d_particle_tunnel') {
    // 30. TRUE 3D Silky Concentric Energy Ring & Star Tunnel (smooth ellipses, zero noodle wrap)
    const rings = 9;
    const avgProfile = buildModeProfile(32, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.94,
      smoothPasses: 7,
      edgeFloor: 0.16,
    });
    const avgE = avgProfile.reduce((acc, v) => acc + v, 0) / 32;
    const baseR = Math.min(w, h) * 0.34;
    const travel = ((timeSec * (0.42 + avgE * 0.28)) % 1 + 1) % 1;
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    const segs = 72;
    for (let r = rings - 1; r >= 0; r--) {
      const depth = (r + (1 - travel)) / rings; // 0 = near, 1 = far
      const inv = 1 - depth;
      const sc = 0.20 + Math.pow(inv, 1.5) * 1.18;
      const smoothPulse = 0.92 + avgE * 0.26 * Math.pow(inv, 0.7);
      const rx = baseR * sc * wfScaleX * smoothPulse;
      const ry = baseR * sc * wfScaleY * smoothPulse;
      const col = sampleColor3(c2, cMid, c1, inv);
      const rPts: Array<[number, number]> = [];
      for (let sIdx = 0; sIdx < segs; sIdx++) {
        const ang = (sIdx / segs) * Math.PI * 2;
        const gentleBreath = 1 + avgE * 0.035 * Math.cos(ang * 2 - timeSec * 1.6 + r * 0.5);
        rPts.push([Math.cos(ang) * rx * gentleBreath, Math.sin(ang) * ry * gentleBreath]);
      }
      // Soft wide halo ring
      oCtx.strokeStyle = rgbStr(col, Math.min(0.45, 0.08 + inv * 0.30));
      oCtx.lineWidth = Math.max(3, (4.5 + inv * 10.5) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, rPts, true, 0.5);
      oCtx.stroke();
      // Crisp glowing core ring
      oCtx.strokeStyle = rgbStr(lerpColor(col, [255, 255, 255], 0.35), Math.min(0.95, 0.16 + inv * 0.78));
      oCtx.lineWidth = Math.max(1.2, (1.4 + inv * 3.0) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, rPts, true, 0.5);
      oCtx.stroke();

      // Soft floating parallax starlight motes around each ring
      const dotR = Math.max(1.3, (1.3 + inv * 3.0) * scaleFactor);
      oCtx.fillStyle = rgbStr(lerpColor(col, [255, 255, 255], 0.55), Math.min(0.92, 0.18 + inv * 0.72));
      oCtx.beginPath();
      for (let p = 0; p < 12; p++) {
        const ang = (p / 12) * Math.PI * 2 + r * 0.52 - timeSec * 0.35;
        const px = Math.cos(ang) * rx * 1.12;
        const py = Math.sin(ang) * ry * 1.12;
        oCtx.moveTo(px + dotR, py);
        oCtx.arc(px, py, dotR, 0, Math.PI * 2);
      }
      oCtx.fill();
    }
  } else if (style === '3d_prism_gyro') {
    // 31. TRUE 3D Nested Chromatic Prism Gyroscope Rings (silky periodic deformation)
    const rings = 4;
    const segs = 96;
    const profile = buildModeProfile(segs, {
      bandStart: 0.0,
      bandSpan: 0.88,
      gamma: 0.96,
      smoothPasses: 8,
      edgeFloor: 0.20,
    });
    const avgE = profile.reduce((acc, v) => acc + v, 0) / Math.max(1, segs);
    const fov = Math.min(w, h) * 0.54;
    oCtx.lineCap = 'round';
    oCtx.lineJoin = 'round';
    for (let ri = 0; ri < rings; ri++) {
      const rf = ri / Math.max(1, rings - 1);
      const radius = (0.46 + ri * 0.16) * (0.90 + avgE * 0.22);
      const ax = timeSec * (ri % 2 === 0 ? 0.65 : -0.55) + ri * 0.68;
      const ay = timeSec * (ri < 2 ? 0.48 : -0.78) + ri * 1.05;
      const cx = Math.cos(ax), sx = Math.sin(ax);
      const cy = Math.cos(ay), sy = Math.sin(ay);
      const ringPts: Array<[number, number]> = [];
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const smoothMod = 1 + avgE * 0.08 * Math.cos(ang * 2 + timeSec * 1.4 + ri);
        const rMod = radius * smoothMod;
        const x0 = Math.cos(ang) * rMod * wfScaleX;
        const y0 = Math.sin(ang) * rMod * wfScaleY;
        const y1 = y0 * cx;
        const z1 = y0 * sx;
        const x2 = x0 * cy + z1 * sy;
        const z2 = -x0 * sy + z1 * cy + 2.35;
        const sc = fov / Math.max(0.7, z2);
        ringPts.push([x2 * sc, y1 * sc]);
      }
      const col = sampleColor3(c1, cMid, c2, rf);
      // Chromatic prism shift left/right scaled by audio energy
      const disp = (2.2 + avgE * 5.0) * scaleFactor;
      oCtx.strokeStyle = rgbStr(c1, 0.36);
      oCtx.lineWidth = Math.max(1.8, (4.2 - ri * 0.45) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ringPts.map(([px, py]) => [px - disp, py]), true, 0.5);
      oCtx.stroke();
      oCtx.strokeStyle = rgbStr(c2, 0.36);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ringPts.map(([px, py]) => [px + disp, py]), true, 0.5);
      oCtx.stroke();
      oCtx.strokeStyle = rgbStr(col, 0.92);
      oCtx.lineWidth = Math.max(2.0, (4.4 - ri * 0.45) * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ringPts, true, 0.5);
      oCtx.stroke();
      oCtx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      oCtx.lineWidth = Math.max(1.0, 1.5 * scaleFactor);
      oCtx.beginPath();
      drawCatmullRomCurve(oCtx, ringPts, true, 0.5);
      oCtx.stroke();
    }
  } else if (style === '3d_spectrum_city') {
    // 32. TRUE 3D Multi-Row Isometric Glass Spectrum City
    const rows = 4;
    const cols = 22;
    const profile = buildModeProfile(cols, {
      bandStart: 0.0,
      bandSpan: 0.9,
      gamma: 0.92,
      smoothPasses: 2,
      edgeFloor: 0.06,
    });
    const maxHh = wfH * 0.22;
    for (let r = rows - 1; r >= 0; r--) {
      const rf = r / Math.max(1, rows - 1); // 1 = far, 0 = front
      const rowScale = 1.0 - rf * 0.26;
      const rowY = -rf * maxHh * 0.44 + maxHh * 0.36;
      const rowW = spanW * rowScale;
      const cellW = rowW / cols;
      const barW = Math.max(3, cellW * 0.62);
      const startX = -rowW / 2;
      const dX = Math.max(2, barW * 0.28);
      const dY = Math.max(2, barW * 0.22);
      const alphaRow = 1.0 - rf * 0.48;
      for (let c = 0; c < cols; c++) {
        const u = c / Math.max(1, cols - 1);
        const shiftIdx = Math.min(cols - 1, Math.max(0, c - (r % 2)));
        const val = Math.max(0.06, profile[shiftIdx] * (0.98 - rf * 0.2));
        const bh = Math.max(4 * scaleFactor, val * maxHh * rowScale);
        const bx = startX + c * cellW + (cellW - barW) * 0.5;
        const bt = rowY - bh;
        const col = sampleColor3(c1, cMid, c2, u);
        // Right extruded 3D side
        oCtx.fillStyle = rgbStr(lerpColor(col, [0, 0, 0], 0.52), alphaRow);
        oCtx.beginPath();
        oCtx.moveTo(bx + barW, bt);
        oCtx.lineTo(bx + barW + dX, bt - dY);
        oCtx.lineTo(bx + barW + dX, rowY - dY);
        oCtx.lineTo(bx + barW, rowY);
        oCtx.closePath();
        oCtx.fill();
        // Top lit cap
        oCtx.fillStyle = rgbStr(lerpColor(col, [255, 255, 255], 0.42), alphaRow);
        oCtx.beginPath();
        oCtx.moveTo(bx, bt);
        oCtx.lineTo(bx + dX, bt - dY);
        oCtx.lineTo(bx + barW + dX, bt - dY);
        oCtx.lineTo(bx + barW, bt);
        oCtx.closePath();
        oCtx.fill();
        // Front glowing glass face
        const fGrad = oCtx.createLinearGradient(bx, bt, bx, rowY);
        fGrad.addColorStop(0, rgbStr(lerpColor(col, [255, 255, 255], 0.22), alphaRow * 0.96));
        fGrad.addColorStop(1, rgbStr(col, alphaRow * 0.42));
        oCtx.fillStyle = fGrad;
        oCtx.fillRect(bx, bt, barW, bh);
      }
    }
  }
  };

  oCtx.save();
  oCtx.translate(anchorX, anchorY);

  // Deterministic Ghost Afterimage Trails (-66ms / -33ms) strictly from real audio history
  if (trailAmount > 0.02 && trailSpecs && trailSpecs.length > 0) {
    for (const tr of trailSpecs) {
      const trailAlpha = Math.min(0.45, Math.max(0.0, tr.alpha * trailAmount));
      if (trailAlpha <= 0.015) continue;
      oCtx.save();
      oCtx.globalAlpha = trailAlpha;
      drawWaveformPass(tr.spec, tr.timeSec);
      oCtx.restore();
    }
  }

  // Primary exact-timestamp live waveform (alpha = 1.0)
  drawWaveformPass(specCol, timeSec);

  oCtx.restore();

  // 3. Fast 2-Stage Hardware Bilinear Pyramid Bloom (zero CSS ctx.filter blur overhead)
  // In Timeline mode: render unplayed right side as a subtle frosted silhouette (no heavy bloom),
  // then keep 100% vivid neon + luminous leading edge + full 2-stage bloom strictly on the played left side!
  if (animMode === 'timeline') {
    const clampedProg = Math.min(1, Math.max(0, playbackProgress));
    const playheadCanvasX = Math.max(
      0,
      Math.min(w, anchorX + xStart + clampedProg * spanW)
    );

    // 3A-Timeline: Subtle unplayed right-hand silhouette (clearly distinct from blazing played left side)
    const rightW = w - playheadCanvasX;
    if (rightW > 1) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'screen';
      targetCtx.globalAlpha = 0.24 * wfLayout.opacity;
      targetCtx.drawImage(
        overlayCanvas,
        playheadCanvasX,
        0,
        rightW,
        h,
        playheadCanvasX,
        0,
        rightW,
        h
      );
      targetCtx.restore();

      // Clear unplayed portion on overlayCanvas so 2-stage neon bloom applies strictly to played progress
      oCtx.clearRect(playheadCanvasX, 0, rightW, h);
    }

    // 3B-Timeline: Luminous white-hot leading edge clipped strictly to the waveform pixels (no awkward poking stick)
    if (clampedProg > 0.002 && clampedProg < 0.999) {
      const edgeW = Math.max(14 * scaleFactor, spanW * 0.028);
      oCtx.save();
      oCtx.globalCompositeOperation = 'source-atop';
      const leadGrad = oCtx.createLinearGradient(
        playheadCanvasX - edgeW,
        0,
        playheadCanvasX,
        0
      );
      leadGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      leadGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.55)');
      leadGrad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
      oCtx.fillStyle = leadGrad;
      oCtx.fillRect(playheadCanvasX - edgeW, 0, edgeW + 2, h);
      oCtx.restore();
    }
  }

  // Stage 3A: Quarter-res medium neon halo (workCanvas)
  const wCtx = surface.workCtx ?? workCanvas.getContext('2d')!;
  wCtx.clearRect(0, 0, workCanvas.width, workCanvas.height);
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = 'medium';
  wCtx.drawImage(overlayCanvas, 0, 0, workCanvas.width, workCanvas.height);

  // Stage 3B: Tenth-res wide dreamy atmospheric aura (glowCanvas, chained from workCanvas)
  const gCtx = surface.glowCtx ?? glowCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, glowCanvas.width, glowCanvas.height);
  gCtx.imageSmoothingEnabled = true;
  gCtx.imageSmoothingQuality = 'medium';
  gCtx.drawImage(workCanvas, 0, 0, glowCanvas.width, glowCanvas.height);

  targetCtx.save();
  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = 'medium';
  targetCtx.globalCompositeOperation = 'lighter';
  // Wide atmospheric bloom (scaled smoothly by glowIntensity)
  targetCtx.globalAlpha = Math.min(1.0, 0.88 * wfLayout.opacity * glowIntensity);
  targetCtx.drawImage(glowCanvas, 0, 0, w, h);
  // Medium silky halo
  targetCtx.globalAlpha = Math.min(1.0, 0.62 * wfLayout.opacity * glowIntensity);
  targetCtx.drawImage(workCanvas, 0, 0, w, h);
  // Crisp core waveform
  targetCtx.globalAlpha = Math.min(1.0, 0.92 * wfLayout.opacity);
  targetCtx.drawImage(overlayCanvas, 0, 0, w, h);
  targetCtx.restore();
}
