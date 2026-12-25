import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLAB_3D_OVERLAY_NOTEBOOK_URL,
  OVERLAY_3D_PALETTES,
  OVERLAY_3D_STYLES,
  OVERLAY_WAVE_STYLES,
  generate3dOverlayNotebookJson,
  generate3dOverlayPython,
} from './colab3dOverlay';
import {
  clampOverlay3dConfig,
  getDefaultOverlay3dConfig,
  getDefaultWaveformLayout,
} from './presets';
import { renderStudioFrame, RenderSurface } from './renderer';

function createMockCanvas() {
  const ctx = {
    clearRect: () => {},
    fillRect: () => {},
    drawImage: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    setLineDash: () => {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 640,
    height: 360,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, ctx };
}

test('OVERLAY_3D_STYLES defines 6 seamless ambient styles, 6 waveform styles, and 5 palettes', () => {
  assert.equal(OVERLAY_3D_STYLES.length, 6);
  assert.equal(OVERLAY_WAVE_STYLES.length, 6);
  assert.equal(OVERLAY_3D_PALETTES.length, 5);
});

test('generate3dOverlayPython includes all 12 styles, NVENC/libx264, and VP9 alpha flags', () => {
  const py = generate3dOverlayPython();
  for (const st of [...OVERLAY_3D_STYLES, ...OVERLAY_WAVE_STYLES]) {
    assert.ok(py.includes(st.key), `Missing style ${st.key}`);
  }
  for (const pal of OVERLAY_3D_PALETTES) {
    assert.ok(py.includes(pal), `Missing palette ${pal}`);
  }
  assert.ok(py.includes('h264_nvenc'));
  assert.ok(py.includes('libx264'));
  assert.ok(py.includes('libvpx-vp9'));
  assert.ok(py.includes('yuva420p'));
  assert.ok(py.includes('"-auto-alt-ref", "0"'));
  assert.ok(py.includes('_aces_filmic'));
  assert.ok(py.includes('s_prev * 0.24 + s_curr * 0.52 + s_next * 0.24'));
  assert.ok(py.includes('((sheet * 0.42 * shimmer + core * 0.55) * edge_fade).unsqueeze(-1)'));
  assert.ok(py.includes('indexing="ij"'));
});

test('generate3dOverlayNotebookJson produces valid nbformat 4 matching disk copy', () => {
  const nbJson = generate3dOverlayNotebookJson();
  const nb = JSON.parse(nbJson) as {
    nbformat: number;
    metadata?: { accelerator?: string; colab?: { gpuType?: string } };
    cells: Array<{ cell_type: string; source: string[] }>;
  };

  assert.equal(nb.nbformat, 4);
  assert.equal(nb.metadata?.accelerator, 'GPU');
  assert.equal(nb.cells.length, 3);
  const combined = nb.cells.map((c) => c.source.join('')).join('\n');
  assert.ok(combined.includes('MixImage_3D_Overlays'));
  assert.ok(combined.includes('drive.mount'));
  assert.ok(combined.includes('waveform_6_styles'));
  assert.ok(combined.includes('WAVE_STYLE_KEYS'));
  assert.ok(
    COLAB_3D_OVERLAY_NOTEBOOK_URL.includes('colab/MixImage_3D_Overlay_Generator.ipynb')
  );

  const diskPath = path.resolve(process.cwd(), 'colab/MixImage_3D_Overlay_Generator.ipynb');
  assert.ok(fs.existsSync(diskPath), 'colab/MixImage_3D_Overlay_Generator.ipynb should exist');
  const diskJson = fs.readFileSync(diskPath, 'utf8');
  assert.equal(diskJson.replace(/\r\n/g, '\n'), nbJson.replace(/\r\n/g, '\n'));
});

test('clampOverlay3dConfig enforces valid bounds and defaults', () => {
  const def = getDefaultOverlay3dConfig();
  assert.equal(def.enabled, false);
  assert.equal(def.blendMode, 'screen');
  const clamped = clampOverlay3dConfig({
    enabled: true,
    blendMode: 'normal',
    opacity: 9.5,
    scale: 0.1,
    speed: 9,
    loopMode: 'pingpong',
    fitMode: 'center',
  });
  assert.equal(clamped.opacity, 1.0);
  assert.equal(clamped.scale, 0.5);
  assert.equal(clamped.speed, 2.5);
  assert.equal(clamped.blendMode, 'normal');
  assert.equal(clamped.loopMode, 'pingpong');
  assert.equal(clamped.fitMode, 'center');
});

test('renderStudioFrame composites overlayFrame cleanly across screen, lighter, and normal blend modes', () => {
  const base = createMockCanvas();
  const ov = createMockCanvas();
  const glow = createMockCanvas();
  const work = createMockCanvas();
  const target = createMockCanvas();
  const overlaySrc = createMockCanvas();

  const surface: RenderSurface = {
    baseCanvas: base.canvas,
    overlayCanvas: ov.canvas,
    glowCanvas: glow.canvas,
    workCanvas: work.canvas,
    baseCtx: base.ctx,
    overlayCtx: ov.ctx,
    glowCtx: glow.ctx,
    workCtx: work.ctx,
    width: 640,
    height: 360,
  };

  const compositeOps: string[] = [];
  let drawCount = 0;
  const origDraw = target.ctx.drawImage;
  (target.ctx as unknown as { drawImage: (...args: unknown[]) => void }).drawImage = (
    ...args: unknown[]
  ) => {
    compositeOps.push(String(target.ctx.globalCompositeOperation));
    drawCount++;
    return (origDraw as unknown as (...a: unknown[]) => void)(...args);
  };

  const spec = new Float32Array(64).fill(0.4);
  for (const mode of ['screen', 'lighter', 'normal'] as const) {
    compositeOps.length = 0;
    renderStudioFrame(
      target.ctx,
      surface,
      spec,
      0.35,
      'silk_ribbon_flow',
      'cyberpunk',
      0.8,
      10,
      getDefaultWaveformLayout('silk_ribbon_flow'),
      0.2,
      undefined,
      true,
      0.5,
      1.2,
      undefined,
      {
        source: overlaySrc.canvas,
        srcW: 640,
        srcH: 360,
        config: {
          enabled: true,
          blendMode: mode,
          opacity: 0.75,
          scale: 1.1,
          speed: 1.0,
          loopMode: 'repeat',
          fitMode: 'cover',
        },
      }
    );
    const expectedOp = mode === 'normal' ? 'source-over' : mode;
    assert.ok(
      compositeOps.includes(expectedOp),
      `Expected composite op ${expectedOp} for blend mode ${mode}`
    );
  }
  assert.ok(drawCount > 0);
});
