import type { WaveformAnimationMode } from './presets';

export interface DspAnalysisResult {
  bassEnv: Float32Array;
  bassOnsetFlux: Float32Array;
  ampEnv: Float32Array; // full-band RMS loudness envelope per frame (0..1) for Recorder-style & Timeline
  melSpec: Float32Array[]; // length = nBars (64), each Float32Array length = totalFrames
  totalFrames: number;
  fps: number;
  durationSec: number;
  peakBassFrames: number;
}

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT.
 * `re` and `im` must have length equal to a power of 2.
 */
export function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let k = 0; k < halfLen; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfLen;
        const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
        const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];
        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

function hzToMel(hz: number): number {
  return 2595.0 * Math.log10(1.0 + hz / 700.0);
}

function melToHz(mel: number): number {
  return 700.0 * (Math.pow(10.0, mel / 2595.0) - 1.0);
}

/**
 * Builds triangular Mel filterbank weights matching librosa.filters.mel(fmin=30, fmax=12000).
 */
function buildMelFilterbank(
  sampleRate: number,
  nFft: number,
  nMels: number,
  fMin: number,
  fMax: number
): Array<{ indices: number[]; weights: number[] }> {
  const nBins = nFft / 2 + 1;
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(Math.min(fMax, sampleRate / 2));

  const melPoints = new Float64Array(nMels + 2);
  for (let i = 0; i < nMels + 2; i++) {
    melPoints[i] = melMin + (i * (melMax - melMin)) / (nMels + 1);
  }

  const hzPoints = Array.from(melPoints, melToHz);
  const binFreqStep = sampleRate / nFft;

  const filters: Array<{ indices: number[]; weights: number[] }> = [];
  for (let m = 0; m < nMels; m++) {
    const fLeft = hzPoints[m];
    const fCenter = hzPoints[m + 1];
    const fRight = hzPoints[m + 2];

    const indices: number[] = [];
    const weights: number[] = [];

    for (let k = 0; k < nBins; k++) {
      const freq = k * binFreqStep;
      let w = 0;
      if (freq >= fLeft && freq <= fCenter && fCenter > fLeft) {
        w = (freq - fLeft) / (fCenter - fLeft);
      } else if (freq > fCenter && freq <= fRight && fRight > fCenter) {
        w = (fRight - freq) / (fRight - fCenter);
      }
      if (w > 0) {
        // Slaney-style area normalization approximation for balanced high/low bands
        const enorm = 2.0 / Math.max(1e-6, fRight - fLeft);
        indices.push(k);
        weights.push(w * enorm);
      }
    }

    // Fallback: ensure every band maps to at least the nearest FFT bin
    if (indices.length === 0) {
      const nearest = Math.min(nBins - 1, Math.max(0, Math.round(fCenter / binFreqStep)));
      indices.push(nearest);
      weights.push(1.0);
    }

    filters.push({ indices, weights });
  }

  return filters;
}

/**
 * 1D Gaussian smoothing along the time axis (matches scipy.ndimage.gaussian_filter1d).
 */
function gaussianFilter1dRow(data: Float32Array, sigma: number): Float32Array {
  const n = data.length;
  if (n <= 1 || sigma <= 0) return data;

  const radius = Math.ceil(4 * sigma);
  const kernel = new Float64Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const val = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = val;
    sum += val;
  }
  for (let i = 0; i < kernel.length; i++) {
    kernel[i] /= sum;
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) {
      // Reflect boundary handling
      let idx = i + k;
      if (idx < 0) idx = Math.min(n - 1, -idx);
      if (idx >= n) idx = Math.max(0, 2 * n - 2 - idx);
      acc += data[idx] * kernel[k + radius];
    }
    out[i] = acc;
  }
  return out;
}

/**
 * Analyzes mono PCM audio samples into:
 * 1) Bass-Sync Physics Envelope (20Hz - 150Hz, Fast Attack 0.80, Quick Release 0.28, power 1.35)
 * 2) Onset Flux (current frame bass energy minus moving average of previous 8 frames, clamped >= 0)
 * 3) 64-band Mel Spectrogram (30Hz - 12,000Hz, normalized 0..1, smoothed with sigma=0.65)
 */
export function analyzeAudioSamples(
  samples: Float32Array,
  sampleRate: number,
  fps: number,
  nBars = 64
): DspAnalysisResult {
  const nFft = 2048;
  const durationSec = samples.length / sampleRate;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const nBins = nFft / 2 + 1;

  // Precompute Hann windows:
  // - 2048-sample centered window for high-resolution FFT / bass (20-150Hz) / Mel spectrum
  // - 1024-sample centered Hann-weighted window for pinpoint RMS loudness (Recorder-style & Timeline)
  const hann = new Float64Array(nFft);
  for (let i = 0; i < nFft; i++) {
    hann[i] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / nFft));
  }
  const rmsWin = 1024;
  const rmsHann = new Float64Array(rmsWin);
  let rmsHannSum = 0;
  for (let i = 0; i < rmsWin; i++) {
    const w = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / rmsWin));
    rmsHann[i] = w;
    rmsHannSum += w;
  }
  const rmsHalfOffset = (nFft - rmsWin) / 2;

  // Bass bin indices (20Hz - 150Hz)
  const bassBinIndices: number[] = [];
  for (let k = 0; k < nBins; k++) {
    const freq = (k * sampleRate) / nFft;
    if (freq >= 20 && freq <= 150) {
      bassBinIndices.push(k);
    }
  }

  const melFilters = buildMelFilterbank(sampleRate, nFft, nBars, 30, 12000);
  const bassRaw = new Float32Array(totalFrames);
  const ampRaw = new Float32Array(totalFrames);
  const melPower: Float32Array[] = Array.from({ length: nBars }, () => new Float32Array(totalFrames));

  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const mag = new Float64Array(nBins);
  const power = new Float64Array(nBins);

  let maxBassRaw = 0;
  let maxAmpRaw = 1e-8;
  let maxMelPower = 1e-10;

  for (let f = 0; f < totalFrames; f++) {
    const center = Math.round((f / fps) * sampleRate);
    const start = center - nFft / 2;

    let sumSq = 0;
    for (let i = 0; i < nFft; i++) {
      const sampleIdx = start + i;
      const s = sampleIdx >= 0 && sampleIdx < samples.length ? samples[sampleIdx] : 0;
      re[i] = s * hann[i];
      im[i] = 0;
      const rIdx = i - rmsHalfOffset;
      if (rIdx >= 0 && rIdx < rmsWin) {
        sumSq += s * s * rmsHann[rIdx];
      }
    }
    // Tight Hann-weighted RMS centered at exact t = f / fps (zero transient smear)
    const rms = Math.sqrt(sumSq / Math.max(1e-8, rmsHannSum));
    ampRaw[f] = rms;
    if (rms > maxAmpRaw) maxAmpRaw = rms;

    fftRadix2(re, im);

    for (let k = 0; k < nBins; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      power[k] = p;
      mag[k] = Math.sqrt(p);
    }

    // Extract 20Hz - 150Hz mean magnitude
    let bassSum = 0;
    for (let i = 0; i < bassBinIndices.length; i++) {
      bassSum += mag[bassBinIndices[i]];
    }
    const bassMean = bassBinIndices.length > 0 ? bassSum / bassBinIndices.length : 0;
    bassRaw[f] = bassMean;
    if (bassMean > maxBassRaw) maxBassRaw = bassMean;

    // Extract 64 Mel bands (normalized by filter weight sum + perceptual frequency balance)
    for (let m = 0; m < nBars; m++) {
      const filter = melFilters[m];
      let bandEnergy = 0;
      let weightSum = 0;
      for (let idx = 0; idx < filter.indices.length; idx++) {
        const w = filter.weights[idx];
        bandEnergy += power[filter.indices[idx]] * w;
        weightSum += w;
      }
      if (weightSum > 0) {
        bandEnergy /= weightSum;
      }
      // Perceptual frequency tilt (+4.5 dB/octave equivalent) so mid/vocal/snare/high bands balance naturally with low bands
      const freqTilt = 1.0 + Math.pow(m / Math.max(1, nBars - 1), 1.15) * 8.5;
      const weightedEnergy = bandEnergy * freqTilt;
      melPower[m][f] = weightedEnergy;
      if (weightedEnergy > maxMelPower) maxMelPower = weightedEnergy;
    }
  }

  // Normalize bass_raw & apply FPS-invariant Attack/Release Envelope (dedicated to Background Image Bass-Sync ONLY)
  if (maxBassRaw > 0) {
    for (let f = 0; f < totalFrames; f++) {
      bassRaw[f] /= maxBassRaw;
    }
  }

  const fpsScale = 30.0 / Math.max(15, fps);
  const bassAttack = 1.0 - Math.pow(1.0 - 0.82, fpsScale);
  const bassRelease = 1.0 - Math.pow(1.0 - 0.28, fpsScale);
  const bassEnvRaw = new Float32Array(totalFrames);
  bassEnvRaw[0] = Math.pow(bassRaw[0] * bassAttack, 1.35);

  let envPrev = bassRaw[0] * bassAttack;
  for (let f = 1; f < totalFrames; f++) {
    if (bassRaw[f] > envPrev) {
      envPrev = bassAttack * bassRaw[f] + (1.0 - bassAttack) * envPrev;
    } else {
      envPrev = bassRelease * bassRaw[f] + (1.0 - bassRelease) * envPrev;
    }
    bassEnvRaw[f] = Math.pow(Math.max(0, envPrev), 1.35);
  }
  const bassEnv = gaussianFilter1dRow(bassEnvRaw, 0.7 / fpsScale);

  // Onset Flux: FPS-invariant ~267ms moving average baseline (8 frames @ 30fps, 16 frames @ 60fps)
  const onsetWinFrames = Math.max(4, Math.round(8 / fpsScale));
  const bassOnsetFluxRaw = new Float32Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    const winStart = Math.max(0, f - onsetWinFrames);
    const count = f - winStart;
    let sum = 0;
    for (let k = winStart; k < f; k++) {
      sum += bassEnv[k];
    }
    const prevAvg = count > 0 ? sum / count : 0;
    bassOnsetFluxRaw[f] = Math.min(1.0, Math.max(0, bassEnv[f] - prevAvg));
  }
  const bassOnsetFlux = gaussianFilter1dRow(bassOnsetFluxRaw, 0.55 / fpsScale);

  let peakBassFrames = 0;
  for (let f = 0; f < totalFrames; f++) {
    if (bassEnv[f] > 0.45) peakBassFrames++;
  }

  // Compute per-band peak reference blended with global peak so all musical pitches (bass, vocals, snare, melody, highs) register accurately
  const bandRefMax = new Float32Array(nBars);
  for (let m = 0; m < nBars; m++) {
    let localMax = 0;
    for (let f = 0; f < totalFrames; f++) {
      if (melPower[m][f] > localMax) localMax = melPower[m][f];
    }
    bandRefMax[m] = Math.max(maxMelPower * 0.06, localMax * 0.68 + maxMelPower * 0.32);
  }

  // Zero-lag Beat/Pitch Envelope:
  // Fast attack (hits on the exact millisecond of the beat/note) + smooth exponential gravity decay (glides down fluidly without jitter)
  const melAttack = 1.0 - Math.pow(1.0 - 0.88, fpsScale);
  const melRelease = 1.0 - Math.pow(1.0 - 0.24, fpsScale);

  const tempMel: Float32Array[] = [];
  for (let m = 0; m < nBars; m++) {
    const envRow = new Float32Array(totalFrames);
    const refMax = Math.max(1e-10, bandRefMax[m]);
    let prevVal = 0;
    for (let f = 0; f < totalFrames; f++) {
      const ratio = Math.max(1e-10, melPower[m][f] / refMax);
      const db = 10.0 * Math.log10(ratio);
      // Clean [-42 dB, 0 dB] noise-gated musical window (eliminates background FFT noise jitter)
      const rawNorm = Math.min(1.0, Math.max(0.0, (db + 42.0) / 42.0));
      const smoothNorm = rawNorm * rawNorm * (3.0 - 2.0 * rawNorm);
      const shaped = Math.pow(smoothNorm, 1.18);
      if (f === 0) {
        prevVal = shaped;
      } else if (shaped > prevVal) {
        prevVal = melAttack * shaped + (1.0 - melAttack) * prevVal;
      } else {
        prevVal = melRelease * shaped + (1.0 - melRelease) * prevVal;
      }
      envRow[f] = prevVal;
    }
    // Tight zero-phase smoothing (sigma=0.82) rounds peaks smoothly while keeping 0ms beat alignment
    tempMel.push(gaussianFilter1dRow(envRow, 0.82 / fpsScale));
  }

  // Smooth 5-tap spatial blending across adjacent Mel bands for cohesive, liquid wave motion
  const melSpec: Float32Array[] = Array.from({ length: nBars }, () => new Float32Array(totalFrames));
  for (let m = 0; m < nBars; m++) {
    const rM2 = tempMel[Math.max(0, m - 2)];
    const rM1 = tempMel[Math.max(0, m - 1)];
    const r0 = tempMel[m];
    const rP1 = tempMel[Math.min(nBars - 1, m + 1)];
    const rP2 = tempMel[Math.min(nBars - 1, m + 2)];
    for (let f = 0; f < totalFrames; f++) {
      const blended =
        rM2[f] * 0.09 +
        rM1[f] * 0.23 +
        r0[f] * 0.36 +
        rP1[f] * 0.23 +
        rP2[f] * 0.09;
      melSpec[m][f] = Math.min(1.0, Math.max(0.0, blended));
    }
  }

  // Normalize full-band RMS amplitude envelope with adaptive floor/ceiling expansion
  // so mastered loud tracks still have crisp, expressive peaks & valleys in Timeline and Recorder-style modes
  const sortedAmp = Float32Array.from(ampRaw).sort();
  const p10 = sortedAmp[Math.floor(sortedAmp.length * 0.1)] ?? 0;
  const p98 = sortedAmp[Math.min(sortedAmp.length - 1, Math.floor(sortedAmp.length * 0.98))] ?? maxAmpRaw;
  const dynFloor = p10 * 0.65;
  const dynSpan = Math.max(maxAmpRaw * 0.15, p98 - dynFloor, 1e-8);

  const ampFpsScale = 30.0 / Math.max(15, fps);
  const ampAttack = 1.0 - Math.pow(1.0 - 0.86, ampFpsScale);
  const ampRelease = 1.0 - Math.pow(1.0 - 0.34, ampFpsScale);
  const ampEnvRaw = new Float32Array(totalFrames);
  let ampPrev = 0;
  for (let f = 0; f < totalFrames; f++) {
    const linear = Math.min(1.0, Math.max(0.0, (ampRaw[f] - dynFloor) / dynSpan));
    // Gentle S-curve + dynamic expansion gives clear rhythm contrast without clipping quiet parts to zero
    const shaped = Math.pow(linear, 1.28);
    if (f === 0) {
      ampPrev = shaped;
    } else if (shaped > ampPrev) {
      ampPrev = ampAttack * shaped + (1.0 - ampAttack) * ampPrev;
    } else {
      ampPrev = ampRelease * shaped + (1.0 - ampRelease) * ampPrev;
    }
    ampEnvRaw[f] = ampPrev;
  }
  const ampEnv = gaussianFilter1dRow(ampEnvRaw, 0.55 / ampFpsScale);

  return {
    bassEnv,
    bassOnsetFlux,
    ampEnv,
    melSpec,
    totalFrames,
    fps,
    durationSec,
    peakBassFrames,
  };
}

function sampleFloatArrayLinear(arr: Float32Array, exactIndex: number): number {
  const n = arr.length;
  if (n === 0) return 0;
  if (exactIndex < 0) return 0;
  const clamped = Math.min(n - 1, exactIndex);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(n - 1, i0 + 1);
  const frac = clamped - i0;
  const smoothFrac = frac * frac * (3 - 2 * frac);
  return (arr[i0] ?? 0) * (1 - smoothFrac) + (arr[i1] ?? 0) * smoothFrac;
}

export const RECORDER_WINDOW_SEC = 2.6;

/**
 * Samples interpolated DSP values (bassEnv, bassOnsetFlux, and 64-band spec/envelope) at exact time `timeSec`.
 * Supports 3 animation modes:
 * - 'spectrum': 64-band Mel frequency spectrum at `timeSec`
 * - 'recorder': Live scrolling 2.6-second audio envelope flowing smoothly right-to-left (already full at t=0!)
 * - 'timeline': Full-clip waveform envelope overview across [clipStartSec .. clipStartSec + clipDurationSec] with 0..1 progress
 */
export function sampleDspAtTime(
  dsp: DspAnalysisResult,
  timeSec: number,
  specOut: Float32Array,
  animationMode: WaveformAnimationMode = 'spectrum',
  clipStartSec = 0,
  clipDurationSec?: number
): { bassVal: number; onsetFlux: number; exactFrame: number; progress: number } {
  const exactFrame = Math.min(
    dsp.totalFrames - 1,
    Math.max(0, timeSec * dsp.fps)
  );
  const f0 = Math.floor(exactFrame);
  const f1 = Math.min(dsp.totalFrames - 1, f0 + 1);
  const frac = exactFrame - f0;
  const smoothFrac = frac * frac * (3 - 2 * frac);

  const bassVal =
    (dsp.bassEnv[f0] ?? 0) * (1 - smoothFrac) +
    (dsp.bassEnv[f1] ?? 0) * smoothFrac;
  const onsetFlux =
    (dsp.bassOnsetFlux[f0] ?? 0) * (1 - smoothFrac) +
    (dsp.bassOnsetFlux[f1] ?? 0) * smoothFrac;

  const safeClipStart = Math.max(0, Math.min(dsp.durationSec, clipStartSec));
  const safeClipDur =
    clipDurationSec && clipDurationSec > 0
      ? Math.min(clipDurationSec, Math.max(0.001, dsp.durationSec - safeClipStart))
      : Math.max(0.001, dsp.durationSec - safeClipStart);
  const progress = Math.min(1, Math.max(0, (timeSec - safeClipStart) / safeClipDur));
  const bands = specOut.length;

  if (animationMode === 'recorder') {
    // Rolling 2.6-second live tape window flowing right-to-left:
    // Left (u=0) = current live moment `timeSec`, Right (u=1) = upcoming `timeSec + 2.6s`
    // So the waveform is immediately vivid and full at 00:00 and glides right-to-left seamlessly during playback!
    const windowFrames = Math.max(12, dsp.fps * RECORDER_WINDOW_SEC);
    const ampArr = dsp.ampEnv;
    const maxIdx = Math.max(0, ampArr.length - 1);
    for (let i = 0; i < bands; i++) {
      const u = bands <= 1 ? 0 : i / (bands - 1);
      const sampleFrame = exactFrame + u * windowFrames;
      if (sampleFrame > maxIdx) {
        // Gentle fade out at the very tail of the song
        const over = (sampleFrame - maxIdx) / Math.max(1, windowFrames * 0.15);
        specOut[i] = over >= 1 ? 0 : sampleFloatArrayLinear(ampArr, maxIdx) * (1 - over);
      } else {
        specOut[i] = sampleFloatArrayLinear(ampArr, sampleFrame);
      }
    }
  } else if (animationMode === 'timeline') {
    // Full-clip overview envelope across [safeClipStart .. safeClipStart + safeClipDur]
    // Uses contrast-preserving local RMS/peak buckets so beat phrases & chorus drops stand out clearly
    const ampArr = dsp.ampEnv;
    const total = ampArr.length;
    const rangeStartFrame = Math.min(Math.max(0, total - 1), Math.floor(safeClipStart * dsp.fps));
    const rangeEndFrame = Math.min(
      total,
      Math.max(rangeStartFrame + 1, Math.ceil((safeClipStart + safeClipDur) * dsp.fps))
    );
    const rangeLen = Math.max(1, rangeEndFrame - rangeStartFrame);
    const bucketSize = Math.max(1, rangeLen / Math.max(1, bands));

    let minBucket = 1;
    let maxBucket = 0;
    for (let i = 0; i < bands; i++) {
      const startIdx = rangeStartFrame + Math.floor(i * bucketSize);
      const endIdx = Math.min(
        rangeEndFrame,
        Math.max(startIdx + 1, rangeStartFrame + Math.ceil((i + 1) * bucketSize))
      );
      let sum = 0;
      let peak = 0;
      let cnt = 0;
      for (let k = startIdx; k < endIdx; k++) {
        const v = ampArr[k] ?? 0;
        sum += v;
        if (v > peak) peak = v;
        cnt++;
      }
      const mean = cnt > 0 ? sum / cnt : 0;
      const val = Math.min(1, mean * 0.5 + peak * 0.5);
      specOut[i] = val;
      if (val < minBucket) minBucket = val;
      if (val > maxBucket) maxBucket = val;
    }

    // Preserve dynamic visual contour across the timeline (avoid flat wall on loud tracks)
    const span = maxBucket - minBucket;
    if (span > 0.04) {
      for (let i = 0; i < bands; i++) {
        const rel = (specOut[i] - minBucket) / span;
        specOut[i] = Math.min(1, Math.max(0, 0.14 + Math.pow(rel, 1.15) * 0.80));
      }
    }

    // Modulate the ENTIRE Timeline waveform live with real musical rhythm (full-band RMS loudness + live Mel bands)
    // Strictly NO bassVal injection — bass remains dedicated to the background image punch!
    const liveAmp = sampleFloatArrayLinear(ampArr, exactFrame);
    const melBands = Math.min(bands, dsp.melSpec.length);
    for (let i = 0; i < bands; i++) {
      const u = bands <= 1 ? 0 : i / (bands - 1);
      // Symmetric frequency mapping so left/right timeline ends stay balanced while every bar dances live to the music
      const dist = Math.abs(u - 0.5) * 2;
      const bandIdx = Math.min(melBands - 1, Math.max(0, Math.round(dist * (melBands - 1) * 0.9)));
      const liveBand =
        (dsp.melSpec[bandIdx]?.[f0] ?? 0) * (1 - smoothFrac) +
        (dsp.melSpec[bandIdx]?.[f1] ?? 0) * smoothFrac;
      const rhythmMod = 0.42 + 0.52 * liveAmp + 0.16 * liveBand;
      specOut[i] = Math.min(1, Math.max(0, specOut[i] * rhythmMod));
    }
  } else {
    const melBands = Math.min(bands, dsp.melSpec.length);
    for (let band = 0; band < melBands; band++) {
      const v0 = dsp.melSpec[band][f0] ?? 0;
      const v1 = dsp.melSpec[band][f1] ?? 0;
      specOut[band] = v0 * (1 - smoothFrac) + v1 * smoothFrac;
    }
  }

  return { bassVal, onsetFlux, exactFrame, progress };
}

/**
 * Generates a deterministic 128 BPM electronic bass-heavy demo track (kick + sub-bass + arp + hats)
 * so users can immediately test Bass-Sync Physics and Neon Waveforms without uploading an MP3 first.
 */
export function generateDemoBassTrack(durationSec = 16, sampleRate = 44100): Float32Array {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(totalSamples);
  const bpm = 128;
  const beatDur = 60.0 / bpm;

  // Deterministic pseudo-random noise for hats/snare
  let seed = 133742;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  // Minor scale bassline notes (Hz)
  const bassNotes = [55.0, 55.0, 65.41, 73.42, 55.0, 49.0, 65.41, 82.41];
  const arpNotes = [220.0, 261.63, 329.63, 392.0, 440.0, 523.25, 659.25, 783.99];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatFloat = t / beatDur;
    const beatIndex = Math.floor(beatFloat);
    const beatPhase = beatFloat - beatIndex;
    const sixteenthFloat = t / (beatDur / 4);
    const sixteenthIdx = Math.floor(sixteenthFloat);
    const sixteenthPhase = sixteenthFloat - sixteenthIdx;

    // 1. Punchy 808 Kick on every beat (sweeps 135Hz -> 46Hz)
    let kick = 0;
    if (beatPhase < 0.55) {
      const kEnv = Math.exp(-beatPhase * 8.5);
      const kFreq = 46 + 90 * Math.exp(-beatPhase * 28);
      kick = Math.sin(2 * Math.PI * kFreq * (beatPhase * beatDur)) * kEnv * 0.65;
    }

    // 2. Sub-bass groove on off-beats and bar starts
    const bassFreq = bassNotes[beatIndex % bassNotes.length];
    const subGate = beatPhase > 0.35 && beatPhase < 0.92 ? 1.0 : 0.28;
    const subBass =
      (Math.sin(2 * Math.PI * bassFreq * t) * 0.7 +
        Math.sin(2 * Math.PI * bassFreq * 2 * t) * 0.25) *
      subGate *
      0.32;

    // 3. Crisp Synth Arp (16th notes across mid/high spectrum 220Hz - 3200Hz)
    const arpFreq = arpNotes[sixteenthIdx % arpNotes.length] * (sixteenthIdx % 8 === 7 ? 2 : 1);
    const arpEnv = Math.exp(-sixteenthPhase * 6.0);
    const arp =
      (Math.sin(2 * Math.PI * arpFreq * t) +
        0.4 * Math.sin(2 * Math.PI * arpFreq * 2 * t) +
        0.2 * Math.sin(2 * Math.PI * arpFreq * 3 * t)) *
      arpEnv *
      0.16;

    // 4. Hi-hat on off-beats & snare clap on beats 2 & 4
    const noise = nextRand();
    const hatEnv = sixteenthIdx % 2 === 1 ? Math.exp(-sixteenthPhase * 18) : 0;
    const hat = noise * hatEnv * 0.08;

    const snareEnv = beatIndex % 2 === 1 && beatPhase < 0.25 ? Math.exp(-beatPhase * 16) : 0;
    const snare = (noise * 0.7 + Math.sin(2 * Math.PI * 195 * t) * 0.3) * snareEnv * 0.28;

    // Soft limiter
    const mixed = kick + subBass + arp + hat + snare;
    out[i] = Math.tanh(mixed * 0.95);
  }

  return out;
}

/**
 * Encodes mono Float32Array samples [-1, 1] into a standard 16-bit PCM WAV byte array.
 */
export function encodeWav(samples: Float32Array, sampleRate = 44100): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Computes cover crop, blur_pad contain, and center padded geometry for given source and target sizes.
 */
export function computeFitGeometry(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number
) {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);

  const scaleCover = Math.max(targetW / safeSrcW, targetH / safeSrcH);
  const coverW = Math.round(safeSrcW * scaleCover);
  const coverH = Math.round(safeSrcH * scaleCover);
  const coverX = Math.floor((targetW - coverW) / 2);
  const coverY = Math.floor((targetH - coverH) / 2);

  const scaleContain = Math.min(targetW / safeSrcW, targetH / safeSrcH);
  const containW = Math.round(safeSrcW * scaleContain);
  const containH = Math.round(safeSrcH * scaleContain);
  const containX = Math.floor((targetW - containW) / 2);
  const containY = Math.floor((targetH - containH) / 2);

  const scaleCenter = Math.min((targetW * 0.64) / safeSrcW, (targetH * 0.56) / safeSrcH);
  const centerW = Math.round(safeSrcW * scaleCenter);
  const centerH = Math.round(safeSrcH * scaleCenter);
  const centerX = Math.floor((targetW - centerW) / 2);
  const centerY = Math.floor((targetH - centerH) / 2);

  return {
    cover: { x: coverX, y: coverY, w: coverW, h: coverH },
    contain: { x: containX, y: containY, w: containW, h: containH },
    center: { x: centerX, y: centerY, w: centerW, h: centerH },
  };
}
