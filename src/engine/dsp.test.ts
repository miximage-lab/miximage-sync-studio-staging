import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeAudioSamples,
  computeFitGeometry,
  encodeWav,
  generateDemoBassTrack,
  sampleDspAtTime,
} from './dsp';
import {
  ASPECT_RATIOS,
  AspectRatioKey,
  BASS_INTENSITY_PRESETS,
  COLOR_THEMES,
  SUPPORTED_AUDIO_EXTENSIONS,
  SUPPORTED_IMAGE_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
  MV_AESTHETIC_PRESETS,
  WAVEFORM_STYLES,
  clampWaveformLayout,
  formatTime,
  getDefaultWaveformLayout,
  getThemeColorMix,
  hexToRgb,
  resolveAudioTrimRange,
  rgbToHex,
} from './presets';
import { mapTimelineToVideoTime } from './videoLoop';
import { buildSymmetricSmoothProfile, renderStudioFrame } from './renderer';
import {
  generateCloudRenderYaml,
  generateRenderEnginePy,
  generateRequirementsTxt,
} from './codeTemplates';
import { DEMO_ARTWORKS, STUDIO_LOGO_URL } from './demoArtworks';

test('ASPECT_RATIOS defines all 7 required 1080p Full HD ratios', () => {
  const keys = Object.keys(ASPECT_RATIOS);
  assert.deepEqual(keys, ['1:1', '2:3', '3:2', '4:5', '5:4', '16:9', '9:16']);
  assert.equal(ASPECT_RATIOS['1:1'].width, 1080);
  assert.equal(ASPECT_RATIOS['1:1'].height, 1080);
  assert.equal(ASPECT_RATIOS['16:9'].width, 1920);
  assert.equal(ASPECT_RATIOS['16:9'].height, 1080);
  assert.equal(ASPECT_RATIOS['9:16'].width, 1080);
  assert.equal(ASPECT_RATIOS['9:16'].height, 1920);
  assert.equal(ASPECT_RATIOS['4:5'].width, 1080);
  assert.equal(ASPECT_RATIOS['4:5'].height, 1350);
  assert.equal(ASPECT_RATIOS['5:4'].width, 1350);
  assert.equal(ASPECT_RATIOS['5:4'].height, 1080);
  assert.equal(ASPECT_RATIOS['2:3'].width, 1080);
  assert.equal(ASPECT_RATIOS['2:3'].height, 1620);
  assert.equal(ASPECT_RATIOS['3:2'].width, 1620);
  assert.equal(ASPECT_RATIOS['3:2'].height, 1080);
});

test('WAVEFORM_STYLES defines 32 styles (incl. 5 DJ smooth + 6 Silky Flow + 6 3D GPU) and COLOR_THEMES defines 4 classic + 5 two-tone + 5 gradient presets', () => {
  assert.equal(WAVEFORM_STYLES.length, 32);
  const djStyles = WAVEFORM_STYLES.filter((s) => s.isDjSmooth);
  assert.equal(djStyles.length, 5);
  assert.deepEqual(
    djStyles.map((s) => s.key),
    ['dj_dual_deck', 'dj_club_eq', 'dj_liquid_plasma', 'dj_pulse_horizon', 'dj_vinyl_arc']
  );

  const silkyStyles = WAVEFORM_STYLES.filter((s) => s.isSilkyFlow);
  assert.equal(silkyStyles.length, 6);
  const gpu3dStyles = WAVEFORM_STYLES.filter((s) => s.is3dGpu);
  assert.equal(gpu3dStyles.length, 6);
  assert.deepEqual(
    gpu3dStyles.map((s) => s.key),
    [
      '3d_horizon_wave',
      '3d_chrome_torus',
      '3d_aurora_ribbons',
      '3d_particle_tunnel',
      '3d_prism_gyro',
      '3d_spectrum_city',
    ]
  );
  assert.deepEqual(
    silkyStyles.map((s) => s.key),
    [
      'silk_ribbon_flow',
      'liquid_glass_wave',
      'velvet_nebula',
      'liquid_pearls',
      'cinematic_horizon',
      'orbital_silk_ring',
    ]
  );

  assert.equal(MV_AESTHETIC_PRESETS.length, 5);
  for (const p of MV_AESTHETIC_PRESETS) {
    assert.ok(WAVEFORM_STYLES.some((s) => s.key === p.style), `Preset ${p.key} references unknown style ${p.style}`);
    assert.ok(p.theme in COLOR_THEMES, `Preset ${p.key} references unknown theme ${p.theme}`);
  }

  assert.deepEqual(
    BASS_INTENSITY_PRESETS.map((p) => p.value),
    [0.0, 0.2, 0.5, 1.0, 1.5, 2.0]
  );

  const allThemes = Object.values(COLOR_THEMES);
  assert.equal(allThemes.filter((t) => t.category === 'classic').length, 4);
  assert.equal(allThemes.filter((t) => t.category === 'twotone').length, 5);
  assert.equal(allThemes.filter((t) => t.category === 'gradient').length, 5);
  assert.equal(allThemes.length, 14);

  const mix = getThemeColorMix('cyberpunk');
  assert.equal(mix.c1, '#00F0FF');
  assert.equal(mix.c2, '#8A2BE2');
  assert.equal(mix.c3, '#FF00A0');
  assert.deepEqual(hexToRgb('#FF8000'), [255, 128, 0]);
  assert.equal(rgbToHex([255, 128, 0]), '#FF8000');
});

test('WaveformLayoutConfig defaults and clamping enforce valid ranges', () => {
  const def = getDefaultWaveformLayout('bars_3d');
  assert.equal(def.posX, 0.5);
  assert.equal(def.posY, 0.82);
  assert.equal(def.scaleX, 1.0);
  assert.equal(def.scaleY, 1.0);

  const clamped = clampWaveformLayout({
    posX: -0.5,
    posY: 1.5,
    scale: 4.0,
    opacity: -0.2,
  });
  assert.equal(clamped.posX, 0.1);
  assert.equal(clamped.posY, 0.9);
  assert.equal(clamped.scale, 2.0);
  assert.equal(clamped.scaleX, 2.0);
  assert.equal(clamped.scaleY, 2.0);
  assert.equal(clamped.opacity, 0.0);

  const independent = clampWaveformLayout({
    posX: 0.5,
    posY: 0.5,
    scale: 1.0,
    scaleX: 0.1,
    scaleY: 3.5,
    opacity: 0.8,
    animationMode: 'recorder',
    smoothness: 1.5,
    trailAmount: -0.5,
    glowIntensity: 3.0,
  });
  assert.equal(independent.scaleX, 0.3);
  assert.equal(independent.scaleY, 2.5);
  assert.equal(independent.animationMode, 'recorder');
  assert.equal(independent.smoothness, 1.0);
  assert.equal(independent.trailAmount, 0.0);
  assert.equal(independent.glowIntensity, 1.8);
});

test('sampleDspAtTime supports spectrum, recorder, and timeline animation modes', () => {
  const samples = generateDemoBassTrack(6, 22050);
  const dsp = analyzeAudioSamples(samples, 22050, 30, 64);
  assert.equal(dsp.ampEnv.length, dsp.totalFrames);

  // Recorder-style must already show full live waveform at t=0 (not flat zeros) and scroll smoothly
  const specAt0 = new Float32Array(64);
  const recAt0 = sampleDspAtTime(dsp, 0.0, specAt0, 'recorder');
  assert.equal(recAt0.progress, 0);
  assert.ok(specAt0.some((v) => v > 0.15), 'Recorder-style at t=0 must have active live signal');

  const specLater = new Float32Array(64);
  sampleDspAtTime(dsp, 0.8, specLater, 'recorder');
  assert.ok(
    specAt0.some((v, idx) => Math.abs(v - specLater[idx]) > 0.01),
    'Recorder-style waveform must scroll over time'
  );

  // Timeline supports both full-song and trimmed clip progress (0..1 within [clipStartSec, clipStartSec + clipDurationSec])
  // AND modulates the ENTIRE waveform live with real music rhythm (including far ends away from playhead!)
  const specTlLoud = new Float32Array(64);
  const specTlQuiet = new Float32Array(64);
  const tlMid = sampleDspAtTime(dsp, 0.05, specTlLoud, 'timeline');
  sampleDspAtTime(dsp, 0.38, specTlQuiet, 'timeline'); // between kicks — quieter overall
  assert.ok(tlMid.progress < 0.1);
  assert.ok(specTlLoud.some((v) => v > 0.1));

  // Bars far away from playhead (e.g. indices 50..60 near the end of the song) must still move with real rhythm
  const loudFarAvg = specTlLoud.slice(50, 60).reduce((a, b) => a + b, 0) / 10;
  const quietFarAvg = specTlQuiet.slice(50, 60).reduce((a, b) => a + b, 0) / 10;
  assert.ok(
    Math.abs(loudFarAvg - quietFarAvg) > 0.05,
    `Timeline far bars must dance with real music rhythm (loud=${loudFarAvg.toFixed(3)}, quiet=${quietFarAvg.toFixed(3)})`
  );

  // Bass isolation: mutating bassEnv must NOT alter timeline/spectrum/recorder waveform output
  const dspNoBass: typeof dsp = {
    ...dsp,
    bassEnv: new Float32Array(dsp.bassEnv.length),
    bassOnsetFlux: new Float32Array(dsp.bassOnsetFlux.length),
  };
  for (const mode of ['spectrum', 'timeline', 'recorder'] as const) {
    const a = new Float32Array(64);
    const b = new Float32Array(64);
    sampleDspAtTime(dsp, 1.5, a, mode);
    sampleDspAtTime(dspNoBass, 1.5, b, mode);
    assert.deepEqual(Array.from(a), Array.from(b), `${mode} waveform must not depend on bassEnv`);
  }

  // FPS-invariance: 30 FPS and 60 FPS analysis peak at the exact same beat timestamp
  const dsp60 = analyzeAudioSamples(samples, 22050, 60, 64);
  const spec30 = new Float32Array(64);
  const spec60 = new Float32Array(64);
  sampleDspAtTime(dsp, 0.5, spec30, 'spectrum');
  sampleDspAtTime(dsp60, 0.5, spec60, 'spectrum');
  const maxDiff = spec30.reduce((m, v, idx) => Math.max(m, Math.abs(v - spec60[idx])), 0);
  assert.ok(maxDiff < 0.08, `30 FPS vs 60 FPS spectrum mismatch too large: ${maxDiff.toFixed(3)}`);

  const specOut = new Float32Array(64);
  const tlTrimmed = sampleDspAtTime(dsp, 3.0, specOut, 'timeline', 2.0, 2.0);
  assert.ok(Math.abs(tlTrimmed.progress - 0.5) < 0.05, 'Trimmed timeline progress should be 50% at 3s of [2s..4s]');
});

test('buildSymmetricSmoothProfile guarantees exact left-right symmetry and smoothness', () => {
  const spikySpec = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    spikySpec[i] = i % 3 === 0 ? 0.95 : 0.15;
  }

  for (const count of [31, 35, 84, 97]) {
    const profile = buildSymmetricSmoothProfile(spikySpec, count, { smoothPasses: 4 });
    assert.equal(profile.length, count);
    for (let i = 0; i < count; i++) {
      assert.equal(
        profile[i],
        profile[count - 1 - i],
        `Expected exact mirror symmetry at index ${i} for count=${count}`
      );
      assert.ok(Number.isFinite(profile[i]) && profile[i] >= 0);
    }
  }
});

test('Bass-Sync bandpass (20Hz-150Hz) reacts strongly to 60Hz sub-bass and ignores 4kHz tone', () => {
  const sr = 44100;
  const duration = 2;
  const n = sr * duration;
  const samples = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    samples[i] = t < 1.0 ? Math.sin(2 * Math.PI * 60 * t) : Math.sin(2 * Math.PI * 4000 * t);
  }

  const result = analyzeAudioSamples(samples, sr, 30, 64);
  assert.equal(result.melSpec.length, 64);
  assert.equal(result.bassEnv.length, result.totalFrames);

  const firstHalfMax = Math.max(...Array.from(result.bassEnv.slice(5, 25)));
  const secondHalfTail = result.bassEnv[result.totalFrames - 2];

  assert.ok(firstHalfMax > 0.7, `Expected bass peak > 0.7, got ${firstHalfMax}`);
  assert.ok(secondHalfTail < 0.15, `Expected high-freq bass tail < 0.15, got ${secondHalfTail}`);
});

test('64-band Mel spectrogram values remain clamped in [0, 1]', () => {
  const track = generateDemoBassTrack(2, 44100);
  const analysis = analyzeAudioSamples(track, 44100, 30, 64);

  assert.equal(analysis.melSpec.length, 64);
  for (let b = 0; b < 64; b++) {
    assert.equal(analysis.melSpec[b].length, analysis.totalFrames);
    for (let f = 0; f < analysis.totalFrames; f++) {
      const v = analysis.melSpec[b][f];
      assert.ok(v >= 0 && v <= 1, `Mel value out of range [0,1]: ${v}`);
    }
  }
  assert.ok(analysis.peakBassFrames > 0, 'Demo track should produce bass peaks > 0.45');
  assert.equal(analysis.bassOnsetFlux.length, analysis.totalFrames);
  const maxFlux = Math.max(...Array.from(analysis.bassOnsetFlux));
  assert.ok(maxFlux > 0.15, `Demo kick hits should trigger Onset Flux > 0.15, got ${maxFlux}`);
  for (let f = 0; f < analysis.totalFrames; f++) {
    assert.ok(
      analysis.bassOnsetFlux[f] >= 0 && analysis.bassOnsetFlux[f] <= 1,
      `Onset flux out of range [0, 1]: ${analysis.bassOnsetFlux[f]}`
    );
  }

  const specOut = new Float32Array(64);
  const sampled = sampleDspAtTime(analysis, 0.5, specOut);
  assert.ok(sampled.bassVal >= 0 && sampled.bassVal <= 1);
  assert.ok(sampled.onsetFlux >= 0 && sampled.onsetFlux <= 1);
});

test('Onset Flux stays near zero on sustained steady 60Hz bass and spikes on kick onset', () => {
  const sr = 44100;
  const duration = 2;
  const n = sr * duration;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (t < 1.0 || t >= 1.4) {
      samples[i] = Math.sin(2 * Math.PI * 60 * t);
    }
  }
  const res = analyzeAudioSamples(samples, sr, 30, 64);
  const sustainedMax = Math.max(...Array.from(res.bassOnsetFlux.slice(15, 25)));
  const onsetMax = Math.max(...Array.from(res.bassOnsetFlux.slice(41, 47)));
  assert.ok(sustainedMax < 0.05, `Sustained bass should not trigger shake flux, got ${sustainedMax}`);
  assert.ok(onsetMax > 0.25, `Kick onset should trigger zoom punch flux > 0.25, got ${onsetMax}`);
});

test('encodeWav creates valid RIFF/WAVE header', () => {
  const samples = generateDemoBassTrack(0.5, 44100);
  const wav = encodeWav(samples, 44100);
  const header = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
  const format = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
  assert.equal(header, 'RIFF');
  assert.equal(format, 'WAVE');
  assert.equal(wav.length, 44 + samples.length * 2);
});

test('computeFitGeometry scales PNG proportionally centered across all 7 aspect ratios without overflowing', () => {
  const srcW = 1024;
  const srcH = 1024;

  for (const key of Object.keys(ASPECT_RATIOS) as AspectRatioKey[]) {
    const spec = ASPECT_RATIOS[key];
    const geom = computeFitGeometry(srcW, srcH, spec.width, spec.height);

    // Center mode: padded neatly inside frame (not huge edge-to-edge) and dead-centered
    assert.ok(geom.center.w > 0 && geom.center.w < spec.width * 0.7);
    assert.ok(geom.center.h > 0 && geom.center.h < spec.height * 0.65);
    assert.equal(geom.center.w, geom.center.h, `1:1 PNG aspect preserved on ${key}`);
    assert.ok(geom.center.x > 0 && geom.center.y > 0, `Centered with margin on ${key}`);
    assert.ok(
      Math.abs(geom.center.x * 2 + geom.center.w - spec.width) <= 2,
      `Horizontally centered on ${key}`
    );
    assert.ok(
      Math.abs(geom.center.y * 2 + geom.center.h - spec.height) <= 2,
      `Vertically centered on ${key}`
    );
  }

  const rectGeom = computeFitGeometry(1920, 1080, 1080, 1920);
  assert.ok(rectGeom.cover.w >= 1080 && rectGeom.cover.h >= 1920);
  assert.equal(rectGeom.contain.w, 1080);
  assert.ok(rectGeom.contain.h < 1920);
});

test('Code templates inject studio defaults and 20 styles cleanly into cloud_render.yml', () => {
  const reqs = generateRequirementsTxt();
  const py = generateRenderEnginePy();
  const yml = generateCloudRenderYaml({
    ratio: '9:16',
    style: 'dj_dual_deck',
    theme: 'tt_crimson_cyan',
    bass: 0.2,
    fit: 'center',
    fps: 60,
    layout: { posX: 0.35, posY: 0.42, scale: 1.35, opacity: 0.75 },
  });

  assert.match(reqs, /librosa>=0\.10\.1/);
  assert.match(py, /def apply_bass_transform/);
  assert.match(py, /bars_3d/);
  assert.match(py, /dj_dual_deck/);
  assert.match(py, /dj_vinyl_arc/);
  assert.doesNotMatch(py, /circular_core/);
  assert.match(py, /--pos-x/);
  assert.match(py, /--opacity/);
  assert.match(yml, /default: '9:16'/);
  assert.match(yml, /default: 'dj_dual_deck'/);
  assert.match(yml, /default: 'tt_crimson_cyan'/);
  assert.match(yml, /default: '0\.2'/);
  assert.match(yml, /default: 'center'/);
  assert.match(yml, /default: '60'/);
  assert.match(yml, /default: '0\.35'/);
  assert.match(yml, /default: '0\.42'/);
  assert.match(yml, /default: '1\.35'/);
  assert.match(yml, /default: '0\.75'/);
  assert.match(yml, /\.opus/);
  assert.match(yml, /\.aiff/);
});

test('Supported extensions restrict uploads to image and audio only (no video) and formatTime works', () => {
  assert.ok(SUPPORTED_IMAGE_EXTENSIONS.includes('.png'));
  assert.ok(SUPPORTED_IMAGE_EXTENSIONS.includes('.jpg'));
  assert.ok(SUPPORTED_AUDIO_EXTENSIONS.includes('.mp3'));
  assert.ok(SUPPORTED_AUDIO_EXTENSIONS.includes('.wav'));
  assert.ok(!SUPPORTED_IMAGE_EXTENSIONS.includes('.mp4'));
  assert.ok(!SUPPORTED_AUDIO_EXTENSIONS.includes('.mp4'));

  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(15), '00:15');
  assert.equal(formatTime(75), '01:15');
  assert.equal(formatTime(3665), '61:05');
});

test('renderStudioFrame executes without errors across all 26 styles (incl. 5 DJ smooth + 6 Silky Flow) with trails', () => {
  const createMockCanvas = () => {
    const ctx = {
      save: () => {},
      restore: () => {},
      fillRect: () => {},
      clearRect: () => {},
      drawImage: () => {},
      translate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      filter: 'none',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      shadowBlur: 0,
      shadowColor: '',
    };
    return {
      width: 1920,
      height: 1080,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;
  };

  const targetCanvas = createMockCanvas();
  const surface = {
    width: 1920,
    height: 1080,
    baseCanvas: createMockCanvas(),
    overlayCanvas: createMockCanvas(),
    glowCanvas: createMockCanvas(),
    workCanvas: createMockCanvas(),
  };
  const specCol = new Float32Array(64).fill(0.5);
  const trailSpecs = [
    { spec: new Float32Array(64).fill(0.38), timeSec: 2.434, alpha: 0.16 },
    { spec: new Float32Array(64).fill(0.44), timeSec: 2.467, alpha: 0.30 },
  ];

  for (const animMode of ['spectrum', 'recorder', 'timeline'] as const) {
    for (const style of WAVEFORM_STYLES) {
      assert.doesNotThrow(() => {
        renderStudioFrame(
          targetCanvas.getContext('2d') as any,
          surface as any,
          specCol,
          0.5,
          style.key,
          'cyberpunk',
          1.0,
          12,
          {
            ...getDefaultWaveformLayout(style.key),
            scaleX: 1.55,
            scaleY: 0.7,
            animationMode: animMode,
            smoothness: 0.8,
            trailAmount: 0.65,
            glowIntensity: 1.35,
          },
          0.5,
          undefined,
          true,
          0.45,
          2.5,
          trailSpecs
        );
      }, `renderStudioFrame threw on style ${style.key} in mode ${animMode}`);
    }
  }

  assert.doesNotThrow(() => {
    renderStudioFrame(
      targetCanvas.getContext('2d') as any,
      surface as any,
      specCol,
      0.8,
      'dj_dual_deck',
      'gr_sunset_synth',
      1.0,
      0,
      getDefaultWaveformLayout('dj_dual_deck'),
      0.8,
      undefined,
      false
    );
  }, 'renderStudioFrame failed when showWaveform is false');

  assert.doesNotThrow(() => {
    renderStudioFrame(
      targetCanvas.getContext('2d') as any,
      surface as any,
      specCol,
      0.9,
      'dj_liquid_plasma',
      'tt_gold_violet',
      0.0,
      0,
      getDefaultWaveformLayout('dj_liquid_plasma'),
      0.9,
      undefined,
      true
    );
  }, 'renderStudioFrame failed when bassIntensity is 0.0');
});

test('duration resolution defaults to full song length and supports manual adjustments', () => {
  const songDuration = 215.5;
  const customDuration: number | null = null;
  const effectiveDuration =
    customDuration !== null && customDuration > 0
      ? Math.max(0.5, Math.min(customDuration, songDuration))
      : Math.max(0.5, songDuration);
  assert.equal(effectiveDuration, 215.5);

  const shortsDuration = 15.0;
  assert.equal(Math.max(0.5, Math.min(shortsDuration, songDuration)), 15.0);

  const overflowDuration = 999.0;
  assert.equal(Math.max(0.5, Math.min(overflowDuration, songDuration)), 215.5);

  const trimmedDefault = resolveAudioTrimRange(215.5, 30, null);
  assert.equal(trimmedDefault.startTime, 30);
  assert.equal(trimmedDefault.maxAvailableDuration, 185.5);
  assert.equal(trimmedDefault.effectiveDuration, 185.5);

  const trimmedOverflow = resolveAudioTrimRange(16, 12, 15);
  assert.equal(trimmedOverflow.startTime, 12);
  assert.equal(trimmedOverflow.maxAvailableDuration, 4);
  assert.equal(trimmedOverflow.effectiveDuration, 4);

  const clampedStart = resolveAudioTrimRange(16, 99, null);
  assert.equal(clampedStart.startTime, 15);
  assert.equal(clampedStart.maxAvailableDuration, 1);
});

test('mapTimelineToVideoTime handles repeat and ping-pong loops anchored to audio timeline', () => {
  assert.ok(SUPPORTED_VIDEO_EXTENSIONS.includes('.mp4'));
  assert.ok(SUPPORTED_VIDEO_EXTENSIONS.includes('.mov'));

  // Repeat mode: 10s video over 25s song
  const rep0 = mapTimelineToVideoTime(0, 10, 'repeat', 1.0);
  assert.equal(rep0.videoTime, 0);
  assert.equal(rep0.isReverse, false);

  const rep12 = mapTimelineToVideoTime(12.5, 10, 'repeat', 1.0);
  assert.ok(Math.abs(rep12.videoTime - 2.5) < 0.001);
  assert.equal(rep12.isReverse, false);

  // Ping-Pong mode: 0 -> 10 -> 0 -> 10
  const ppForward = mapTimelineToVideoTime(4, 10, 'pingpong', 1.0);
  assert.ok(Math.abs(ppForward.videoTime - 4) < 0.001);
  assert.equal(ppForward.isReverse, false);

  const ppReverse = mapTimelineToVideoTime(13, 10, 'pingpong', 1.0);
  assert.ok(Math.abs(ppReverse.videoTime - 7) < 0.001);
  assert.equal(ppReverse.isReverse, true);

  const ppSecondCycle = mapTimelineToVideoTime(22, 10, 'pingpong', 1.0);
  assert.ok(Math.abs(ppSecondCycle.videoTime - 2) < 0.001);
  assert.equal(ppSecondCycle.isReverse, false);

  // Speed multiplier 2x: at t=3s -> 6s videoTime
  const ppFast = mapTimelineToVideoTime(3, 10, 'pingpong', 2.0);
  assert.ok(Math.abs(ppFast.videoTime - 6) < 0.001);
  assert.equal(ppFast.isReverse, false);
});

test('DEMO_ARTWORKS and STUDIO_LOGO_URL use relative paths for GitHub Pages subpath hosting', () => {
  assert.ok(STUDIO_LOGO_URL.startsWith('./'), `Expected relative path, got ${STUDIO_LOGO_URL}`);
  assert.ok(DEMO_ARTWORKS.length >= 1);
  for (const art of DEMO_ARTWORKS) {
    assert.ok(art.src.startsWith('./'), `Expected relative artwork src, got ${art.src}`);
  }
});
