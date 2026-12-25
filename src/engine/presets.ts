export type AspectRatioKey = '1:1' | '2:3' | '3:2' | '4:5' | '5:4' | '16:9' | '9:16';
export type WaveformStyle =
  | 'bars_3d'
  | 'layered_fluid'
  | 'dot_halftone'
  | 'pixel_grid'
  | 'mesh_ribbon'
  | 'smooth_osc'
  | 'mirror_needles'
  | 'silk_aura'
  | 'prism_peaks'
  | 'brush_spectrum'
  | 'harmonic_waves'
  | 'dot_mountains'
  | 'double_flame'
  | 'triple_sine'
  | 'seismic_line'
  | 'dj_dual_deck'
  | 'dj_club_eq'
  | 'dj_liquid_plasma'
  | 'dj_pulse_horizon'
  | 'dj_vinyl_arc'
  | 'silk_ribbon_flow'
  | 'liquid_glass_wave'
  | 'velvet_nebula'
  | 'liquid_pearls'
  | 'cinematic_horizon'
  | 'orbital_silk_ring'
  | '3d_horizon_wave'
  | '3d_chrome_torus'
  | '3d_aurora_ribbons'
  | '3d_particle_tunnel'
  | '3d_prism_gyro'
  | '3d_spectrum_city';

export type ColorThemeCategory = 'classic' | 'twotone' | 'gradient';

export type ColorThemeKey =
  | 'cyberpunk'
  | 'gold_fire'
  | 'ice_blue'
  | 'emerald'
  | 'tt_crimson_cyan'
  | 'tt_gold_violet'
  | 'tt_pink_lime'
  | 'tt_white_cobalt'
  | 'tt_orange_teal'
  | 'gr_sunset_synth'
  | 'gr_aurora_dream'
  | 'gr_tropical_prism'
  | 'gr_midnight_velvet'
  | 'gr_lava_magma';

export type FitMode = 'cover' | 'blur_pad' | 'center';
export type FpsOption = 30 | 60;
export type MediaInputType = 'image' | 'video';
export type VideoLoopMode = 'repeat' | 'pingpong';
export type VideoAudioMode = 'mute' | 'extract';
export type WaveformAnimationMode = 'spectrum' | 'timeline' | 'recorder';
export type OverlayBlendMode = 'screen' | 'lighter' | 'normal';

export const OVERLAY_BLEND_MODES: Array<{
  key: OverlayBlendMode;
  label: string;
  description: string;
}> = [
  {
    key: 'screen',
    label: 'Screen (แสงนุ่ม)',
    description: 'ตัดพื้นหลังดำของ MP4 ให้ใส ซ้อนแสง 3D นุ่มนวลไม่กลบภาพ',
  },
  {
    key: 'lighter',
    label: 'Add (เรืองแสงจัด)',
    description: 'ตัดพื้นหลังดำและบวกความสว่างให้เส้นแสง 3D พุ่งโดดเด่น',
  },
  {
    key: 'normal',
    label: 'Alpha (พื้นใส WebM)',
    description: 'ใช้ช่องโปร่งใส Alpha แท้สำหรับไฟล์ .webm จาก Colab',
  },
];

export interface Overlay3dConfig {
  enabled: boolean;
  blendMode: OverlayBlendMode;
  opacity: number; // 0.00 .. 1.00
  scale: number; // 0.50 .. 2.00
  speed: number; // 0.25 .. 2.50
  loopMode: VideoLoopMode;
  fitMode: 'cover' | 'center';
}

export function getDefaultOverlay3dConfig(): Overlay3dConfig {
  return {
    enabled: false,
    blendMode: 'screen',
    opacity: 0.72,
    scale: 1.0,
    speed: 1.0,
    loopMode: 'repeat',
    fitMode: 'cover',
  };
}

export function clampOverlay3dConfig(config: Overlay3dConfig): Overlay3dConfig {
  const blendMode: OverlayBlendMode =
    config.blendMode === 'lighter' || config.blendMode === 'normal'
      ? config.blendMode
      : 'screen';
  const loopMode: VideoLoopMode = config.loopMode === 'pingpong' ? 'pingpong' : 'repeat';
  const fitMode: 'cover' | 'center' = config.fitMode === 'center' ? 'center' : 'cover';
  return {
    enabled: Boolean(config.enabled),
    blendMode,
    opacity: Math.min(1.0, Math.max(0.0, Number((config.opacity ?? 0.72).toFixed(2)))),
    scale: Math.min(2.0, Math.max(0.5, Number((config.scale ?? 1.0).toFixed(2)))),
    speed: Math.min(2.5, Math.max(0.25, Number((config.speed ?? 1.0).toFixed(2)))),
    loopMode,
    fitMode,
  };
}

export const WAVEFORM_ANIMATION_MODES: Array<{
  key: WaveformAnimationMode;
  label: string;
  enLabel: string;
  description: string;
}> = [
  {
    key: 'spectrum',
    label: 'สเปกตรัม',
    enLabel: 'Spectrum',
    description: 'คลื่นขยับตามย่านความถี่เสียง',
  },
  {
    key: 'timeline',
    label: 'ไทม์ไลน์เพลง',
    enLabel: 'Timeline',
    description: 'แสดงคลื่นเต็มเพลง แสงวิ่งตามเวลา',
  },
  {
    key: 'recorder',
    label: 'สไตล์เครื่องอัดเสียง',
    enLabel: 'Recorder-style',
    description: 'คลื่นไหลเลื่อนสดตามความดังเสียง',
  },
];

export interface WaveformLayoutConfig {
  posX: number; // normalized 0.10 .. 0.90 (0.50 = center)
  posY: number; // normalized 0.10 .. 0.90
  scale: number; // legacy uniform fallback 0.40 .. 2.00 (1.00 = default)
  scaleX?: number; // independent width multiplier 0.30 .. 2.00 (1.00 = default)
  scaleY?: number; // independent height multiplier 0.30 .. 2.50 (1.00 = default)
  opacity: number; // 0.00 .. 1.00 (1.00 = opaque)
  animationMode?: WaveformAnimationMode; // 'spectrum' | 'timeline' | 'recorder'
  smoothness?: number; // 0.00 (crisp EDM) .. 1.00 (silky R&B / Lo-Fi)
  trailAmount?: number; // 0.00 (off) .. 1.00 (lush deterministic afterimage trail)
  glowIntensity?: number; // 0.20 .. 1.80 (neon pyramid bloom strength)
}

export function getDefaultWaveformLayout(style?: WaveformStyle): WaveformLayoutConfig {
  const isCentered3dOrRing =
    style === 'orbital_silk_ring' ||
    style === '3d_chrome_torus' ||
    style === '3d_particle_tunnel' ||
    style === '3d_prism_gyro';
  const isMidStage3d =
    style === '3d_horizon_wave' ||
    style === '3d_aurora_ribbons' ||
    style === '3d_spectrum_city';
  return {
    posX: 0.5,
    posY: isCentered3dOrRing ? 0.5 : isMidStage3d ? 0.66 : 0.82,
    scale: 1.0,
    scaleX: 1.0,
    scaleY: 1.0,
    opacity: 1.0,
    animationMode: 'spectrum',
    smoothness: 0.72,
    trailAmount: 0.55,
    glowIntensity: 1.1,
  };
}

export function clampWaveformLayout(config: WaveformLayoutConfig): WaveformLayoutConfig {
  const clampedScale = Math.min(2.0, Math.max(0.4, Number(config.scale.toFixed(2))));
  const rawScaleX = config.scaleX ?? clampedScale;
  const rawScaleY = config.scaleY ?? clampedScale;
  const clampedScaleX = Math.min(2.0, Math.max(0.3, Number(rawScaleX.toFixed(2))));
  const clampedScaleY = Math.min(2.5, Math.max(0.3, Number(rawScaleY.toFixed(2))));
  const validMode: WaveformAnimationMode =
    config.animationMode === 'timeline' || config.animationMode === 'recorder'
      ? config.animationMode
      : 'spectrum';
  const rawSmooth = config.smoothness ?? 0.55;
  const rawTrail = config.trailAmount ?? 0.4;
  const rawGlow = config.glowIntensity ?? 1.0;
  return {
    posX: Math.min(0.9, Math.max(0.1, Number(config.posX.toFixed(3)))),
    posY: Math.min(0.9, Math.max(0.1, Number(config.posY.toFixed(3)))),
    scale: clampedScale,
    scaleX: clampedScaleX,
    scaleY: clampedScaleY,
    opacity: Math.min(1.0, Math.max(0.0, Number(config.opacity.toFixed(2)))),
    animationMode: validMode,
    smoothness: Math.min(1.0, Math.max(0.0, Number(rawSmooth.toFixed(2)))),
    trailAmount: Math.min(1.0, Math.max(0.0, Number(rawTrail.toFixed(2)))),
    glowIntensity: Math.min(1.8, Math.max(0.2, Number(rawGlow.toFixed(2)))),
  };
}

export interface MvAestheticPreset {
  key: string;
  label: string;
  description: string;
  style: WaveformStyle;
  theme: ColorThemeKey;
  animationMode: WaveformAnimationMode;
  smoothness: number;
  trailAmount: number;
  glowIntensity: number;
  bassIntensity: number;
}

export const MV_AESTHETIC_PRESETS: MvAestheticPreset[] = [
  {
    key: 'lofi_velvet',
    label: 'Lo-Fi Velvet',
    description: 'คลื่นแก้วเหลว + Aurora Dream ไหลละมุนสบายตา',
    style: 'liquid_glass_wave',
    theme: 'gr_aurora_dream',
    animationMode: 'recorder',
    smoothness: 0.8,
    trailAmount: 0.55,
    glowIntensity: 1.15,
    bassIntensity: 0.35,
  },
  {
    key: 'midnight_rnb',
    label: 'Midnight R&B',
    description: 'ริบบิ้นไหมไหล 4 ชั้น + Midnight Velvet หางแสงพริ้ว',
    style: 'silk_ribbon_flow',
    theme: 'gr_midnight_velvet',
    animationMode: 'spectrum',
    smoothness: 0.72,
    trailAmount: 0.65,
    glowIntensity: 1.25,
    bassIntensity: 0.55,
  },
  {
    key: 'cinema_gold',
    label: 'Cinema Gold',
    description: 'เส้นขอบฟ้าซินีม่า + Gold Fire แสงวิ่งไทม์ไลน์หรูหรา',
    style: 'cinematic_horizon',
    theme: 'gold_fire',
    animationMode: 'timeline',
    smoothness: 0.6,
    trailAmount: 0.4,
    glowIntensity: 1.1,
    bassIntensity: 0.45,
  },
  {
    key: 'aurora_pop',
    label: 'Aurora Pop',
    description: 'สร้อยมุกคลื่นไหล + Tropical Prism สดใสพริ้วไหว',
    style: 'liquid_pearls',
    theme: 'gr_tropical_prism',
    animationMode: 'recorder',
    smoothness: 0.55,
    trailAmount: 0.5,
    glowIntensity: 1.2,
    bassIntensity: 0.75,
  },
  {
    key: 'club_orbit',
    label: 'Club Orbit',
    description: 'วงแหวนคลื่นไหม + Cyberpunk ครอบโลโก้กลางภาพ',
    style: 'orbital_silk_ring',
    theme: 'cyberpunk',
    animationMode: 'spectrum',
    smoothness: 0.45,
    trailAmount: 0.45,
    glowIntensity: 1.45,
    bassIntensity: 1.0,
  },
];

export interface AspectRatioSpec {
  key: AspectRatioKey;
  width: number;
  height: number;
  label: string;
  usage: string;
}

export const ASPECT_RATIOS: Record<AspectRatioKey, AspectRatioSpec> = {
  '1:1': {
    key: '1:1',
    width: 1080,
    height: 1080,
    label: '1:1 จัตุรัส',
    usage: 'หน้าปกซิงเกิล, โพสต์ Facebook & Instagram',
  },
  '2:3': {
    key: '2:3',
    width: 1080,
    height: 1620,
    label: '2:3 แนวตั้ง',
    usage: 'โปสเตอร์ดิจิทัล, Pinterest และงานพิมพ์',
  },
  '3:2': {
    key: '3:2',
    width: 1620,
    height: 1080,
    label: '3:2 แนวนอน',
    usage: 'สัดส่วนมาตรฐานกล้อง DSLR / Mirrorless',
  },
  '4:5': {
    key: '4:5',
    width: 1080,
    height: 1350,
    label: '4:5 ฟีดแนวตั้ง',
    usage: 'ฟีดขนาดใหญ่ Facebook & Instagram',
  },
  '5:4': {
    key: '5:4',
    width: 1350,
    height: 1080,
    label: '5:4 กึ่งจัตุรัส',
    usage: 'งานกราฟิกและภาพอาร์ตเวิร์กแนวนอน',
  },
  '16:9': {
    key: '16:9',
    width: 1920,
    height: 1080,
    label: '16:9 ไวด์สกรีน',
    usage: 'YouTube และมิวสิกวิดีโอ Full HD',
  },
  '9:16': {
    key: '9:16',
    width: 1080,
    height: 1920,
    label: '9:16 เต็มจอมือถือ',
    usage: 'TikTok, YouTube Shorts และ Reels',
  },
};

export interface WaveformColorMix {
  c1: string;
  c2: string;
  c3: string;
}

export function hexToRgb(
  hex: string,
  fallback: [number, number, number] = [0, 240, 255]
): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return fallback;
}

export function rgbToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export interface ColorThemeSpec {
  key: ColorThemeKey;
  category: ColorThemeCategory;
  label: string;
  description: string;
  c1Rgb: [number, number, number];
  cMidRgb: [number, number, number];
  c2Rgb: [number, number, number];
  c1Bgr: [number, number, number];
  c2Bgr: [number, number, number];
}

export const COLOR_THEMES: Record<ColorThemeKey, ColorThemeSpec> = {
  // 1. Classic Themes (4)
  cyberpunk: {
    key: 'cyberpunk',
    category: 'classic',
    label: 'Cyberpunk',
    description: 'ฟ้าไซแอน — ม่วงนีออน — ชมพูมาเจนตา',
    c1Rgb: [0, 240, 255],
    cMidRgb: [138, 43, 226],
    c2Rgb: [255, 0, 160],
    c1Bgr: [255, 240, 0],
    c2Bgr: [160, 0, 255],
  },
  gold_fire: {
    key: 'gold_fire',
    category: 'classic',
    label: 'Gold Fire',
    description: 'ทองคำ — ส้มอำพัน — แดงเพลิง',
    c1Rgb: [255, 215, 0],
    cMidRgb: [255, 128, 0],
    c2Rgb: [255, 45, 0],
    c1Bgr: [0, 215, 255],
    c2Bgr: [0, 45, 255],
  },
  ice_blue: {
    key: 'ice_blue',
    category: 'classic',
    label: 'Ice Blue',
    description: 'ขาวไอซ์บลู — ฟ้าอาร์กติก — น้ำเงินเข้ม',
    c1Rgb: [180, 255, 255],
    cMidRgb: [56, 189, 248],
    c2Rgb: [37, 99, 235],
    c1Bgr: [255, 255, 180],
    c2Bgr: [235, 99, 37],
  },
  emerald: {
    key: 'emerald',
    category: 'classic',
    label: 'Emerald',
    description: 'เขียวนีออน — เขียวมรกต — ฟ้าเทอร์ควอยซ์',
    c1Rgb: [0, 255, 150],
    cMidRgb: [16, 185, 129],
    c2Rgb: [6, 182, 212],
    c1Bgr: [150, 255, 0],
    c2Bgr: [212, 182, 6],
  },

  // 2. Two-Tone Presets (5 เฉดทูโทน)
  tt_crimson_cyan: {
    key: 'tt_crimson_cyan',
    category: 'twotone',
    label: 'แดง-ฟ้า',
    description: 'ทูโทน: ชมพูแดงเข้มตัดฟ้าไซแอน',
    c1Rgb: [255, 30, 86],
    cMidRgb: [240, 48, 108],
    c2Rgb: [0, 229, 255],
    c1Bgr: [86, 30, 255],
    c2Bgr: [255, 229, 0],
  },
  tt_gold_violet: {
    key: 'tt_gold_violet',
    category: 'twotone',
    label: 'ทอง-ม่วง',
    description: 'ทูโทน: เหลืองทองคำตัดม่วงรอยัล',
    c1Rgb: [255, 208, 0],
    cMidRgb: [245, 185, 35],
    c2Rgb: [139, 92, 246],
    c1Bgr: [0, 208, 255],
    c2Bgr: [246, 92, 139],
  },
  tt_pink_lime: {
    key: 'tt_pink_lime',
    category: 'twotone',
    label: 'ชมพู-มะนาว',
    description: 'ทูโทน: ชมพูนีออนตัดเขียวมะนาว',
    c1Rgb: [255, 46, 147],
    cMidRgb: [242, 65, 145],
    c2Rgb: [163, 255, 18],
    c1Bgr: [147, 46, 255],
    c2Bgr: [18, 255, 163],
  },
  tt_white_cobalt: {
    key: 'tt_white_cobalt',
    category: 'twotone',
    label: 'ขาว-น้ำเงิน',
    description: 'ทูโทน: ขาวสว่างตัดน้ำเงินโคบอลต์',
    c1Rgb: [248, 250, 252],
    cMidRgb: [218, 232, 250],
    c2Rgb: [37, 99, 235],
    c1Bgr: [252, 250, 248],
    c2Bgr: [235, 99, 37],
  },
  tt_orange_teal: {
    key: 'tt_orange_teal',
    category: 'twotone',
    label: 'ส้ม-เทอร์ควอยซ์',
    description: 'ทูโทน: ส้มสดตัดเขียวน้ำทะเล',
    c1Rgb: [255, 107, 0],
    cMidRgb: [242, 122, 32],
    c2Rgb: [20, 184, 166],
    c1Bgr: [0, 107, 255],
    c2Bgr: [166, 184, 20],
  },

  // 3. Gradient Presets (5 เฉดไล่เฉด)
  gr_sunset_synth: {
    key: 'gr_sunset_synth',
    category: 'gradient',
    label: 'Sunset Synth',
    description: 'ไล่เฉด: เหลืองอำพัน — ส้มนีออน — ชมพูมาเจนตา',
    c1Rgb: [255, 190, 11],
    cMidRgb: [251, 86, 7],
    c2Rgb: [255, 0, 110],
    c1Bgr: [11, 190, 255],
    c2Bgr: [110, 0, 255],
  },
  gr_aurora_dream: {
    key: 'gr_aurora_dream',
    category: 'gradient',
    label: 'Aurora Dream',
    description: 'ไล่เฉด: เขียวมิ้นต์ — ฟ้าคริสตัล — ม่วงลาเวนเดอร์',
    c1Rgb: [0, 245, 212],
    cMidRgb: [0, 187, 249],
    c2Rgb: [155, 93, 229],
    c1Bgr: [212, 245, 0],
    c2Bgr: [229, 93, 155],
  },
  gr_tropical_prism: {
    key: 'gr_tropical_prism',
    category: 'gradient',
    label: 'Tropical Prism',
    description: 'ไล่เฉด: ปะการัง — เหลืองทอง — เขียวสดใส',
    c1Rgb: [255, 89, 94],
    cMidRgb: [255, 202, 58],
    c2Rgb: [138, 201, 38],
    c1Bgr: [94, 89, 255],
    c2Bgr: [38, 201, 138],
  },
  gr_midnight_velvet: {
    key: 'gr_midnight_velvet',
    category: 'gradient',
    label: 'Midnight Velvet',
    description: 'ไล่เฉด: ฟ้าสกาย — คราม — ม่วงชมพูพาสเทล',
    c1Rgb: [56, 189, 248],
    cMidRgb: [129, 140, 248],
    c2Rgb: [232, 121, 249],
    c1Bgr: [248, 189, 56],
    c2Bgr: [249, 121, 232],
  },
  gr_lava_magma: {
    key: 'gr_lava_magma',
    category: 'gradient',
    label: 'Lava Magma',
    description: 'ไล่เฉด: เหลืองแกนร้อน — ส้มลาวา — แดงเพลิงเข้ม',
    c1Rgb: [255, 243, 176],
    cMidRgb: [247, 127, 0],
    c2Rgb: [214, 40, 40],
    c1Bgr: [176, 243, 255],
    c2Bgr: [40, 40, 214],
  },
};

export function getThemeColorMix(theme: ColorThemeKey): WaveformColorMix {
  const spec = COLOR_THEMES[theme] ?? COLOR_THEMES.cyberpunk;
  return {
    c1: rgbToHex(spec.c1Rgb),
    c2: rgbToHex(spec.cMidRgb),
    c3: rgbToHex(spec.c2Rgb),
  };
}

export const WAVEFORM_STYLES: Array<{
  key: WaveformStyle;
  label: string;
  description: string;
  isDjSmooth?: boolean;
  isSilkyFlow?: boolean;
  is3dGpu?: boolean;
}> = [
  {
    key: 'bars_3d',
    label: 'แท่ง 3D อีควอ',
    description: 'แท่งสเปกตรัม 3 มิติพร้อมสันนูนและเงาสะท้อนนุ่มนวล',
  },
  {
    key: 'layered_fluid',
    label: 'แคปซูลสมมาตร',
    description: 'แท่งคลื่นแคปซูลปลายมนสมมาตรบน-ล่างไล่เฉด 3 สีคมชัด',
  },
  {
    key: 'dot_halftone',
    label: 'จุดแฮฟโทน',
    description: 'แท่งคลื่นจุดสมมาตรไล่ความเข้มจากแกนกลาง',
  },
  {
    key: 'pixel_grid',
    label: 'บล็อก LED 3D',
    description: 'บล็อกพิกเซลสมมาตรสไตล์สตูดิโอ 3 มิติ',
  },
  {
    key: 'mesh_ribbon',
    label: 'ตาข่ายริบบิ้น 3D',
    description: 'เส้นตาข่ายอนุภาค 3 มิติบิดเกลียวพริ้วไหว',
  },
  {
    key: 'smooth_osc',
    label: 'เส้นคลื่นนุ่ม',
    description: 'คลื่นซิลค์สมมาตรบน-ล่างและซ้าย-ขวา เสถียรสมูทพร้อมแกนแสงกลางนุ่มนวล',
  },
  {
    key: 'mirror_needles',
    label: 'เข็มสมมาตร',
    description: 'เข็มความถี่ละเอียดสมมาตรบน-ล่างคมชัด',
  },
  {
    key: 'silk_aura',
    label: 'ม่านแสงซิลค์',
    description: 'ม่านเส้นแสงซิลค์สมมาตรแน่นละเอียด ลื่นไหลไร้รอยหยักและขอบโปร่งฟุ้ง',
  },
  {
    key: 'prism_peaks',
    label: 'แคปซูลไล่แสง',
    description: 'แคปซูลปริซึมสมมาตรบน-ล่างแยกแกนกลางพร้อมเม็ดแสงยอดคมชัดเสถียร',
  },
  {
    key: 'brush_spectrum',
    label: 'พู่กันความถี่',
    description: 'ปีกคลื่นลายพู่กันสมมาตรบน-ล่างโค้งเรียวเนียนตาและเสถียรทุกจังหวะ',
  },
  {
    key: 'harmonic_waves',
    label: 'คลื่นฮาร์มอนิก',
    description: 'กลีบคลื่นฮาร์มอนิก 3 ย่านความถี่ซ้อนสมมาตรโปร่งแสงไร้การแกว่งหลอก',
  },
  {
    key: 'dot_mountains',
    label: 'เลเซอร์ประกายดาว',
    description: 'คลื่นเลเซอร์ความถี่สูงพร้อมเส้นแกนเรืองแสงและละอองโบเก้',
  },
  {
    key: 'double_flame',
    label: 'เมทริกซ์สะท้อนเงา',
    description: 'ตารางบล็อก LED สะท้อนบน-ล่างเว้นร่องกลางไล่เฉด 3 สี',
  },
  {
    key: 'triple_sine',
    label: 'ริบบิ้น 3 เส้น',
    description: 'ริบบิ้นคลื่นฮาร์มอนิกถักเปีย 3 สายสมมาตรซ้าย-ขวาและบน-ล่างอย่างนิ่งเนียน',
  },
  {
    key: 'seismic_line',
    label: 'อีควอขีดลอยสะท้อน',
    description: 'แท่งสเปกตรัมพร้อมขีดยอดลอยตัวและเงาสะท้อนน้ำด้านล่าง',
  },
  // 5 New Smooth DJ Waveforms
  {
    key: 'dj_dual_deck',
    label: 'DJ คลื่นคู่สเตอริโอ',
    description: 'คลื่นเด็ค DJ คู่สมมาตรซ้าย-ขวาและบน-ล่าง พร้อมเส้นรางคิวกลางเรืองแสงนิ่งคม',
    isDjSmooth: true,
  },
  {
    key: 'dj_club_eq',
    label: 'DJ อีควอคลับนุ่ม',
    description: 'อีควอไลเซอร์คลับสมมาตรบน-ล่างปลายมน พร้อมจุดแสงยอดลอยเสถียรสไตล์บูธ DJ',
    isDjSmooth: true,
  },
  {
    key: 'dj_liquid_plasma',
    label: 'DJ พลาสมาไหลลื่น',
    description: 'ม่านคลื่นพลาสมา 3 ชั้นซ้อนสมมาตรโค้งเนียนพิเศษ ลื่นไหลไร้มุมหยัก',
    isDjSmooth: true,
  },
  {
    key: 'dj_pulse_horizon',
    label: 'DJ ขอบฟ้าซับเบส',
    description: 'ภูเขาแสงซับเบสสมมาตรเหนือเส้นขอบฟ้าพร้อมเงาสะท้อนผิวน้ำเรียบเนียน',
    isDjSmooth: true,
  },
  {
    key: 'dj_vinyl_arc',
    label: 'DJ ริบบิ้นโค้งนุ่ม',
    description: 'ซุ้มริบบิ้นโค้ง 3 ชั้นสมมาตรซ้าย-ขวาพร้อมเม็ดแสงนำจังหวะเรียงคู่สมดุล',
    isDjSmooth: true,
  },
  // 6 New Silky Flow Waveforms
  {
    key: 'silk_ribbon_flow',
    label: 'ริบบิ้นไหมไหล',
    description: 'เส้นไหมโปร่งแสง 4 ชั้นซ้อนไล่เฉดแสงเหนือพร้อมหางแสงไหลพริ้วละมุน',
    isSilkyFlow: true,
  },
  {
    key: 'liquid_glass_wave',
    label: 'คลื่นแก้วเหลว',
    description: 'ทรงคลื่นโค้งใสแบบ Liquid Glass เคลือบขอบแสงขาวบางและเงาละลายนุ่ม',
    isSilkyFlow: true,
  },
  {
    key: 'velvet_nebula',
    label: 'หมอกแสงเนบิวลา',
    description: 'กลุ่มหมอกแสงฟุ้งไร้ขอบแข็ง หายใจขยาย-หดละมุนตามเสียงร้องและคอร์ด',
    isSilkyFlow: true,
  },
  {
    key: 'liquid_pearls',
    label: 'สร้อยมุกคลื่นไหล',
    description: 'เม็ดแสงกลมเรืองแสงไล่ขนาดร้อยเรียงบนเส้นคลื่นโค้งพริ้วไหว',
    isSilkyFlow: true,
  },
  {
    key: 'cinematic_horizon',
    label: 'เส้นขอบฟ้าซินีม่า',
    description: 'เส้นแสงบางเฉียบสไตล์หนังโรง แผ่ลำแสง Anamorphic ขึ้น-ลงสุดหรู',
    isSilkyFlow: true,
  },
  {
    key: 'orbital_silk_ring',
    label: 'วงแหวนคลื่นไหม',
    description: 'วงแหวนคลื่นไหมสมมาตรสองชั้น วางครอบโลโก้หรือหน้าปกได้ลงตัว',
    isSilkyFlow: true,
  },
  // 6 New Audio-Reactive TRUE 3D Waveforms (Preview Canvas 3D + Colab L4 GPU)
  {
    key: '3d_horizon_wave',
    label: 'คลื่นทะเล 3D',
    description: 'ตารางคลื่น 3 มิติสไตล์ซินธ์เวฟ กระเพื่อมตามสเปกตรัมเสียงจริงทั้งผืน',
    is3dGpu: true,
  },
  {
    key: '3d_chrome_torus',
    label: 'วงแหวนเกลียว 3D',
    description: 'เงื่อนเกลียว 3 มิติหมุนพริ้ว ขยายตัวและเปล่งแสงตามเสียงดนตรีจริง',
    is3dGpu: true,
  },
  {
    key: '3d_aurora_ribbons',
    label: 'ริบบิ้นแสงเหนือ 3D',
    description: 'ริบบิ้นแสง 3 มิติ 5 ชั้นต่างความลึก พริ้วสลับตามย่านความถี่สด',
    is3dGpu: true,
  },
  {
    key: '3d_particle_tunnel',
    label: 'อุโมงค์ละอองแสง 3D',
    description: 'อุโมงค์วงแหวนพลังงานและละอองดาว 3 มิติขยายตัวตามจังหวะเพลงจริง',
    is3dGpu: true,
  },
  {
    key: '3d_prism_gyro',
    label: 'วงแหวนปริซึม 3D',
    description: 'วงแหวนไจโร 3 มิติ 4 แกนหมุนซ้อน แยกเฉดสีตามความแรงเสียง',
    is3dGpu: true,
  },
  {
    key: '3d_spectrum_city',
    label: 'เมืองแท่งแก้ว 3D',
    description: 'เสาแก้วสเปกตรัม 3 มิติเรียงซ้อนหลายแถวมีมิติความลึกและแสงสะท้อน',
    is3dGpu: true,
  },
];

export const FIT_MODES: Array<{
  key: FitMode;
  label: string;
  description: string;
}> = [
  {
    key: 'center',
    label: 'วางกึ่งกลางพอดี',
    description: 'จัดวางภาพกึ่งกลางพอดีทุกสัดส่วน ไม่ล้นเต็มกรอบ (เหมาะกับโลโก้ PNG)',
  },
  {
    key: 'cover',
    label: 'Cover เต็มกรอบ',
    description: 'ขยายและครอปจากจุดกึ่งกลางพอดีกรอบ ไม่มีขอบดำ',
  },
  {
    key: 'blur_pad',
    label: 'Blur Pad ภาพเต็มใบ',
    description: 'พื้นหลังเบลอฟุ้งลดสว่าง 55% + ภาพต้นฉบับเต็มใบตรงกลาง',
  },
];

export const BASS_INTENSITY_PRESETS = [
  { value: 0.0, label: '0.0x ปิด' },
  { value: 0.2, label: '0.2x เบามาก' },
  { value: 0.5, label: '0.5x เบา' },
  { value: 1.0, label: '1.0x มาตรฐาน' },
  { value: 1.5, label: '1.5x แรง' },
  { value: 2.0, label: '2.0x โหด' },
];

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function resolveAudioTrimRange(
  songDuration: number,
  startTime: number,
  customDuration: number | null
): {
  maxStartTime: number;
  startTime: number;
  maxAvailableDuration: number;
  effectiveDuration: number;
} {
  const safeSongDuration = Number.isFinite(songDuration) && songDuration > 0 ? songDuration : 16;
  const maxStartTime = Math.max(0, safeSongDuration - 1);
  const clampedStartTime = Number.isFinite(startTime)
    ? Math.max(0, Math.min(startTime, maxStartTime))
    : 0;
  const maxAvailableDuration = Math.max(0.5, safeSongDuration - clampedStartTime);
  const effectiveDuration =
    customDuration !== null && Number.isFinite(customDuration) && customDuration > 0
      ? Math.max(0.5, Math.min(customDuration, maxAvailableDuration))
      : maxAvailableDuration;

  return {
    maxStartTime,
    startTime: clampedStartTime,
    maxAvailableDuration,
    effectiveDuration,
  };
}

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.wma',
  '.aiff',
];

export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.bmp',
];

export const SUPPORTED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
];

export const SUPPORTED_VISUAL_MEDIA_EXTENSIONS = [
  ...SUPPORTED_IMAGE_EXTENSIONS,
  ...SUPPORTED_VIDEO_EXTENSIONS,
];

export interface DemoArtwork {
  id: string;
  title: string;
  aspectHint: string;
  src: string;
}
