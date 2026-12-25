import React, { useRef } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Clock,
  Download,
  ExternalLink,
  EyeOff,
  Film,
  HardDrive,
  ImagePlus,
  Layers,
  Music2,
  Repeat,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  COLAB_3D_OVERLAY_NOTEBOOK_URL,
  generate3dOverlayNotebookJson,
} from '../engine/colab3dOverlay';
import {
  ASPECT_RATIOS,
  AspectRatioKey,
  BASS_INTENSITY_PRESETS,
  COLOR_THEMES,
  ColorThemeKey,
  ColorThemeSpec,
  FIT_MODES,
  FitMode,
  FpsOption,
  MV_AESTHETIC_PRESETS,
  MediaInputType,
  MvAestheticPreset,
  OVERLAY_BLEND_MODES,
  Overlay3dConfig,
  SUPPORTED_AUDIO_EXTENSIONS,
  SUPPORTED_IMAGE_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
  VideoAudioMode,
  VideoLoopMode,
  WAVEFORM_ANIMATION_MODES,
  WAVEFORM_STYLES,
  WaveformColorMix,
  WaveformLayoutConfig,
  WaveformStyle,
  clampOverlay3dConfig,
  clampWaveformLayout,
  formatTime,
  getDefaultOverlay3dConfig,
  getThemeColorMix,
  resolveAudioTrimRange,
} from '../engine/presets';
import { DEMO_ARTWORKS } from '../engine/demoArtworks';

interface ControlRailProps {
  mediaType: MediaInputType;
  selectedArtworkId: string;
  customImageName: string | null;
  videoName: string | null;
  videoDuration: number;
  videoLoopMode: VideoLoopMode;
  videoSpeed: number;
  videoAudioMode: VideoAudioMode;
  isExtractingVideoAudio: boolean;
  videoAudioError: string | null;
  startTime: number;
  customDuration: number | null;
  audioName: string;
  isDemoAudio: boolean;
  songDuration?: number;
  ratio: AspectRatioKey;
  fitMode: FitMode;
  style: WaveformStyle;
  showWaveform: boolean;
  theme: ColorThemeKey;
  colorMix: WaveformColorMix;
  bassIntensity: number;
  fps: FpsOption;
  waveformLayout: WaveformLayoutConfig;
  audioError: string | null;
  onSelectDemoArtwork: (id: string) => void;
  onUploadImage: (file: File) => void;
  onUploadVideo: (file: File) => void;
  onChangeVideoLoopMode: (mode: VideoLoopMode) => void;
  onChangeVideoSpeed: (speed: number) => void;
  onChangeVideoAudioMode: (mode: VideoAudioMode) => void;
  onChangeStartTime: (startSec: number) => void;
  onChangeCustomDuration: (dur: number | null) => void;
  onUseDemoAudio: () => void;
  onUploadAudio: (file: File) => void;
  onChangeRatio: (ratio: AspectRatioKey) => void;
  onChangeFitMode: (fit: FitMode) => void;
  onChangeStyle: (style: WaveformStyle) => void;
  onChangeShowWaveform: (show: boolean) => void;
  onChangeTheme: (theme: ColorThemeKey) => void;
  onChangeColorMix: (next: WaveformColorMix) => void;
  onChangeBassIntensity: (val: number) => void;
  onChangeFps: (fps: FpsOption) => void;
  onChangeWaveformLayout: (next: WaveformLayoutConfig) => void;
  onResetWaveformLayout: () => void;
  onApplyMvPreset?: (preset: MvAestheticPreset) => void;
  onOpenGoogleDrive?: () => void;
  overlayVideoName?: string | null;
  overlayVideoDuration?: number;
  overlayConfig?: Overlay3dConfig;
  overlayError?: string | null;
  onUploadOverlayVideo?: (file: File) => void;
  onClearOverlayVideo?: () => void;
  onChangeOverlayConfig?: (next: Overlay3dConfig) => void;
  children?: React.ReactNode;
}

const ALL_THEME_LIST = Object.values(COLOR_THEMES) as ColorThemeSpec[];
const CLASSIC_THEMES = ALL_THEME_LIST.filter((t) => t.category === 'classic');
const TWOTONE_THEMES = ALL_THEME_LIST.filter((t) => t.category === 'twotone');
const GRADIENT_THEMES = ALL_THEME_LIST.filter((t) => t.category === 'gradient');

export const ControlRail = React.memo<ControlRailProps>(({
  mediaType,
  selectedArtworkId,
  customImageName,
  videoName,
  videoDuration,
  videoLoopMode,
  videoSpeed,
  videoAudioMode,
  isExtractingVideoAudio,
  videoAudioError,
  startTime,
  customDuration,
  audioName,
  isDemoAudio,
  songDuration = 16,
  ratio,
  fitMode,
  style,
  showWaveform,
  theme,
  colorMix,
  bassIntensity,
  fps,
  waveformLayout,
  audioError,
  onSelectDemoArtwork,
  onUploadImage,
  onUploadVideo,
  onChangeVideoLoopMode,
  onChangeVideoSpeed,
  onChangeVideoAudioMode,
  onChangeStartTime,
  onChangeCustomDuration,
  onUseDemoAudio,
  onUploadAudio,
  onChangeRatio,
  onChangeFitMode,
  onChangeStyle,
  onChangeShowWaveform,
  onChangeTheme,
  onChangeColorMix,
  onChangeBassIntensity,
  onChangeFps,
  onChangeWaveformLayout,
  onResetWaveformLayout,
  onApplyMvPreset,
  onOpenGoogleDrive,
  overlayVideoName = null,
  overlayVideoDuration = 0,
  overlayConfig,
  overlayError = null,
  onUploadOverlayVideo,
  onClearOverlayVideo,
  onChangeOverlayConfig,
  children,
}) => {
  const imgInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const lastNonZeroBassRef = useRef<number>(bassIntensity > 0 ? bassIntensity : 1.0);

  const activeOverlayCfg = overlayConfig ?? getDefaultOverlay3dConfig();
  const updateOverlay = (patch: Partial<Overlay3dConfig>) => {
    onChangeOverlayConfig?.(clampOverlay3dConfig({ ...activeOverlayCfg, ...patch }));
  };
  const handleDownload3dOverlayNotebook = () => {
    const json = generate3dOverlayNotebookJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'MixImage_3D_Overlay_Generator.ipynb';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const updateLayout = (patch: Partial<WaveformLayoutConfig>) => {
    onChangeWaveformLayout(clampWaveformLayout({ ...waveformLayout, ...patch }));
  };

  const targetSongDur = songDuration > 0 ? songDuration : 16;
  const trimRange = resolveAudioTrimRange(targetSongDur, startTime, customDuration);
  const maxStartTime = trimRange.maxStartTime;
  const activeStartTime = trimRange.startTime;
  const maxAvailableDuration = trimRange.maxAvailableDuration;
  const activeDuration = trimRange.effectiveDuration;

  const renderThemeButtons = (items: ColorThemeSpec[], isTwoTone = false) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
      {items.map((item) => {
        const active = theme === item.key;
        const c1 = `rgb(${item.c1Rgb.join(',')})`;
        const cMid = `rgb(${item.cMidRgb.join(',')})`;
        const c2 = `rgb(${item.c2Rgb.join(',')})`;
        const swatchBg = isTwoTone
          ? `linear-gradient(90deg, ${c1} 0%, ${c1} 48%, ${c2} 52%, ${c2} 100%)`
          : `linear-gradient(90deg, ${c1}, ${cMid}, ${c2})`;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onChangeTheme(item.key)}
            aria-pressed={active}
            title={item.description}
            className={`px-2 py-1.5 rounded-xl text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              active ? 'metal-btn-active' : 'metal-btn-3d'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-4 h-2.5 rounded-xs shrink-0 border border-black/30"
                style={{ background: swatchBg }}
              />
              <span className="text-[11px] font-semibold truncate">{item.label}</span>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <aside
      aria-label="แผงควบคุมพารามิเตอร์เรนเดอร์"
      className="metal-panel-3d rounded-[24px] p-3.5 lg:p-4 flex flex-col gap-2.5 lg:h-full lg:overflow-y-auto lg:justify-between"
    >
      {/* 1. Media Inputs (Image / Video & Audio) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <h2 className="text-xs sm:text-sm font-bold text-engraved">
            1. สื่อต้นฉบับ (ภาพ / วิดีโอ และเพลง)
          </h2>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => imgInputRef.current?.click()}
              className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded-lg px-2.5 py-1 transition-all ${
                mediaType === 'image' ? 'metal-btn-active' : 'metal-btn-3d'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>เลือกรูปภาพ</span>
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded-lg px-2.5 py-1 transition-all ${
                mediaType === 'video' ? 'metal-btn-active' : 'metal-btn-3d'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>เลือกวิดีโอ (.mp4, .mov)</span>
            </button>
            {onOpenGoogleDrive && (
              <button
                type="button"
                onClick={onOpenGoogleDrive}
                className="inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded-lg px-2.5 py-1 metal-btn-3d transition-all"
              >
                <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Google Drive</span>
              </button>
            )}
          </div>
          <input
            ref={imgInputRef}
            type="file"
            aria-label="อัปโหลดไฟล์รูปภาพ"
            accept={SUPPORTED_IMAGE_EXTENSIONS.join(',')}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadImage(f);
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            aria-label="อัปโหลดไฟล์วิดีโอ"
            accept={SUPPORTED_VIDEO_EXTENSIONS.join(',')}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadVideo(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {DEMO_ARTWORKS.map((art) => {
            const active = mediaType === 'image' && selectedArtworkId === art.id;
            return (
              <button
                key={art.id}
                type="button"
                onClick={() => onSelectDemoArtwork(art.id)}
                className={`group relative rounded-xl overflow-hidden text-left transition-all flex items-center gap-2.5 p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active ? 'metal-chip-selected' : 'metal-btn-3d'
                }`}
              >
                <div className="w-12 h-9 rounded-lg bg-white/95 border border-slate-400/70 overflow-hidden shrink-0 flex items-center justify-center p-1 shadow-inner">
                  <img
                    src={art.src}
                    alt={art.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-engraved truncate">
                    {art.title}
                  </p>
                  <p className="text-[10px] text-engraved-sub font-mono">
                    {art.aspectHint}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Video Mode Loop & Audio Controls */}
        {mediaType === 'video' && (
          <div className="metal-well-3d rounded-xl p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-engraved font-bold min-w-0">
                <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate" title={videoName || 'วิดีโอที่เลือก'}>
                  {videoName || 'โหมดวิดีโอลูป'}
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-engraved shrink-0 tabular-nums">
                คลิป {formatTime(videoDuration)} · ยึดเวลาเพลง
              </span>
            </div>

            {/* Video Audio Source: Mute Video OR Extract/Use Video Audio */}
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold text-engraved-sub">
                เสียงของไฟล์วิดีโอ:
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl metal-well-3d">
                <button
                  type="button"
                  onClick={() => onChangeVideoAudioMode('mute')}
                  disabled={isExtractingVideoAudio}
                  aria-pressed={videoAudioMode === 'mute'}
                  className={`py-1 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                    videoAudioMode === 'mute'
                      ? 'metal-btn-active'
                      : 'text-engraved-sub hover:text-engraved'
                  }`}
                >
                  <VolumeX className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">ปิดเสียงวิดีโอ (ใช้เพลงแยก)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeVideoAudioMode('extract')}
                  disabled={isExtractingVideoAudio}
                  aria-pressed={videoAudioMode === 'extract'}
                  className={`py-1 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                    videoAudioMode === 'extract'
                      ? 'metal-btn-active'
                      : 'text-engraved-sub hover:text-engraved'
                  }`}
                >
                  <Volume2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {isExtractingVideoAudio ? 'กำลังดึงเสียง...' : 'ใช้เสียงจากวิดีโอ'}
                  </span>
                </button>
              </div>
              {videoAudioError && (
                <p role="alert" className="text-[11px] font-medium text-amber-950">
                  {videoAudioError}
                </p>
              )}
            </div>

            {/* Loop Playback Mode: Repeat vs Ping-Pong */}
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold text-engraved-sub">
                รูปแบบการวนลูปจนจบเพลง ({formatTime(activeDuration)}):
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeVideoLoopMode('repeat')}
                  aria-pressed={videoLoopMode === 'repeat'}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    videoLoopMode === 'repeat' ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>เล่นวนซ้ำ (Repeat)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeVideoLoopMode('pingpong')}
                  aria-pressed={videoLoopMode === 'pingpong'}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    videoLoopMode === 'pingpong' ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>ไปแล้วย้อนกลับ</span>
                </button>
              </div>
            </div>

            {/* Video Speed Slider */}
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[11px] text-engraved-sub">
                <label htmlFor="video-loop-speed-slider" className="font-semibold">
                  ความเร็วการเล่นวิดีโอลูป:
                </label>
                <span className="font-mono text-engraved font-bold tabular-nums">
                  {videoSpeed.toFixed(2)}x
                </span>
              </div>
              <input
                id="video-loop-speed-slider"
                type="range"
                min={0.5}
                max={2.0}
                step={0.25}
                value={videoSpeed}
                onChange={(e) => onChangeVideoSpeed(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
              />
            </div>
          </div>
        )}

        {/* Render Duration Control (Defaults to Full Song) */}
        <div className="metal-well-3d rounded-xl p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 text-engraved font-bold">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ความยาวคลิปที่จะเรนเดอร์</span>
            </div>
            <span className="font-mono text-engraved font-bold text-xs tabular-nums">
              {formatTime(activeDuration)} / {formatTime(targetSongDur)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onChangeCustomDuration(null)}
              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all ${
                customDuration === null || Math.abs(activeDuration - maxAvailableDuration) < 0.2
                  ? 'metal-btn-active'
                  : 'metal-btn-3d'
              }`}
            >
              เต็มเพลง ({formatTime(maxAvailableDuration)})
            </button>
            {maxAvailableDuration > 15 && (
              <button
                type="button"
                onClick={() => onChangeCustomDuration(15)}
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all ${
                  Math.abs(activeDuration - 15) < 0.2
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                15 วิ (Shorts)
              </button>
            )}
            {maxAvailableDuration > 30 && (
              <button
                type="button"
                onClick={() => onChangeCustomDuration(30)}
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all ${
                  Math.abs(activeDuration - 30) < 0.2
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                30 วิ (Reels/TikTok)
              </button>
            )}
            {maxAvailableDuration > 60 && (
              <button
                type="button"
                onClick={() => onChangeCustomDuration(60)}
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all ${
                  Math.abs(activeDuration - 60) < 0.2
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                60 วิ (1 นาที)
              </button>
            )}
          </div>

          <div className="flex flex-col gap-1 pt-1 border-t border-slate-500/35">
            <div className="flex items-center justify-between gap-2 text-[11px] text-engraved-sub">
              <label htmlFor="audio-start-time-slider" className="font-semibold">
                จุดเริ่มต้นเพลง (Trim Start):
              </label>
              <div className="flex items-center gap-1.5">
                {activeStartTime > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeStartTime(0)}
                    className="text-[10px] font-bold text-engraved underline hover:opacity-75 transition-opacity"
                  >
                    รีเซ็ต 00:00
                  </button>
                )}
                <span
                  data-testid="audio-start-time-value"
                  className="font-mono text-engraved font-bold tabular-nums"
                >
                  {formatTime(activeStartTime)}
                </span>
                <span className="font-mono text-engraved-sub tabular-nums">
                  ({activeStartTime.toFixed(1)} วิ)
                </span>
              </div>
            </div>
            <input
              id="audio-start-time-slider"
              type="range"
              aria-label="กำหนดจุดเริ่มต้นเพลง (วินาที)"
              min={0}
              max={maxStartTime}
              step={0.5}
              disabled={maxStartTime <= 0}
              value={activeStartTime}
              onChange={(e) => onChangeStartTime(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900 disabled:opacity-40 disabled:cursor-not-allowed"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-engraved-sub">
              <label htmlFor="clip-duration-slider" className="font-semibold">
                ปรับความยาวเอง (วินาที):
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="clip-duration-number"
                  type="number"
                  aria-label="กำหนดความยาวคลิปเป็นวินาที"
                  min={1}
                  max={Math.max(1, Number(maxAvailableDuration.toFixed(1)))}
                  step={0.5}
                  value={Number(activeDuration.toFixed(1))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      onChangeCustomDuration(Math.max(1, Math.min(v, maxAvailableDuration)));
                    }
                  }}
                  className="w-16 px-1.5 py-0.5 rounded-md metal-well-3d text-right font-mono font-bold text-engraved text-[11px] focus:outline-none focus:border-slate-900"
                />
                <span className="font-mono text-engraved-sub">วิ</span>
              </div>
            </div>
            <input
              id="clip-duration-slider"
              type="range"
              min={1}
              max={Math.max(1, maxAvailableDuration)}
              step={0.5}
              value={activeDuration}
              onChange={(e) => onChangeCustomDuration(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl metal-btn-3d text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <Upload className="w-3.5 h-3.5 text-slate-900 shrink-0" aria-hidden="true" />
            <span className="truncate">เลือกไฟล์เสียง (.mp3, .wav, .flac...)</span>
          </button>
          <button
            type="button"
            onClick={onUseDemoAudio}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              isDemoAudio ? 'metal-btn-active' : 'metal-btn-3d'
            }`}
          >
            <Music2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>เพลงตัวอย่าง</span>
          </button>
          <input
            ref={audioInputRef}
            type="file"
            aria-label="อัปโหลดไฟล์เสียง"
            accept={SUPPORTED_AUDIO_EXTENSIONS.join(',')}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadAudio(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-engraved-sub">
          <p className="truncate">
            เสียง: <span className="text-engraved font-semibold">{audioName}</span>
          </p>
          {customImageName && (
            <p className="text-engraved font-semibold truncate shrink-0 max-w-[180px]">
              ภาพ: {customImageName}
            </p>
          )}
        </div>
        <p className="text-[11px] text-engraved-sub">
          ถอดรหัสเสียงในเบราว์เซอร์โดยตรง รูปแบบที่ใช้ได้ขึ้นกับเบราว์เซอร์ แนะนำ MP3 หรือ WAV PCM
        </p>

        {audioError && (
          <p role="alert" className="text-xs font-medium text-rose-900">
            {audioError}
          </p>
        )}
      </div>

      {children && (
        <>
          <hr className="metal-divider" />
          {children}
        </>
      )}

      {/* 1.5 Optional 3D Overlay Loop Library (Google Drive / Colab GPU) */}
      {onUploadOverlayVideo && onChangeOverlayConfig && (
        <>
          <hr className="metal-divider" />
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-engraved flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>✦ 3D Overlay Loop (คลัง Drive / Colab)</span>
              </h2>
              {overlayVideoName && (
                <button
                  type="button"
                  onClick={() => updateOverlay({ enabled: !activeOverlayCfg.enabled })}
                  aria-pressed={activeOverlayCfg.enabled}
                  className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold transition-all ${
                    activeOverlayCfg.enabled ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  {activeOverlayCfg.enabled ? 'เปิดซ้อนอยู่' : 'ปิดไว้'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => overlayInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl metal-btn-3d text-[11px] font-semibold whitespace-nowrap"
              >
                <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{overlayVideoName ? 'เปลี่ยนไฟล์ Overlay' : 'เลือกคลิป .MP4/.WebM'}</span>
              </button>
              <input
                ref={overlayInputRef}
                type="file"
                aria-label="อัปโหลดคลิป 3D Overlay Loop"
                accept={SUPPORTED_VIDEO_EXTENSIONS.join(',')}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadOverlayVideo(f);
                  e.target.value = '';
                }}
              />
              {onOpenGoogleDrive && (
                <button
                  type="button"
                  onClick={onOpenGoogleDrive}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl metal-btn-3d text-[11px] font-semibold whitespace-nowrap"
                >
                  <HardDrive className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>ดึงจาก Drive</span>
                </button>
              )}
              {overlayVideoName && onClearOverlayVideo && (
                <button
                  type="button"
                  onClick={onClearOverlayVideo}
                  aria-label="ลบคลิป 3D Overlay ออก"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl metal-btn-3d text-[11px] font-semibold text-rose-900 whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>ลบ</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href={COLAB_3D_OVERLAY_NOTEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl metal-btn-active text-[10.5px] font-bold whitespace-nowrap"
              >
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>เปิด Colab เจน 3D Overlay เก็บ Drive</span>
              </a>
              <button
                type="button"
                onClick={handleDownload3dOverlayNotebook}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl metal-btn-3d text-[10.5px] font-semibold whitespace-nowrap"
              >
                <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>.ipynb</span>
              </button>
            </div>

            {overlayError && (
              <p role="alert" className="text-[11px] font-medium text-rose-900">
                {overlayError}
              </p>
            )}

            {overlayVideoName ? (
              <div className="metal-well-3d rounded-xl p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-engraved truncate">
                    ซ้อนอยู่: {overlayVideoName}
                  </span>
                  <span className="font-mono text-engraved-sub shrink-0">
                    {formatTime(overlayVideoDuration)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {OVERLAY_BLEND_MODES.map((bm) => {
                    const active = activeOverlayCfg.blendMode === bm.key;
                    return (
                      <button
                        key={bm.key}
                        type="button"
                        title={bm.description}
                        onClick={() => updateOverlay({ blendMode: bm.key })}
                        aria-pressed={active}
                        className={`px-1.5 py-1 rounded-lg text-[10.5px] font-semibold truncate transition-all ${
                          active ? 'metal-btn-active' : 'metal-btn-3d'
                        }`}
                      >
                        {bm.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => updateOverlay({ loopMode: 'repeat' })}
                      aria-pressed={activeOverlayCfg.loopMode === 'repeat'}
                      className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold ${
                        activeOverlayCfg.loopMode === 'repeat' ? 'metal-btn-active' : 'metal-btn-3d'
                      }`}
                    >
                      วนซ้ำ
                    </button>
                    <button
                      type="button"
                      onClick={() => updateOverlay({ loopMode: 'pingpong' })}
                      aria-pressed={activeOverlayCfg.loopMode === 'pingpong'}
                      className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold ${
                        activeOverlayCfg.loopMode === 'pingpong' ? 'metal-btn-active' : 'metal-btn-3d'
                      }`}
                    >
                      ไป-กลับ
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => updateOverlay({ fitMode: 'cover' })}
                      aria-pressed={activeOverlayCfg.fitMode === 'cover'}
                      className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold ${
                        activeOverlayCfg.fitMode === 'cover' ? 'metal-btn-active' : 'metal-btn-3d'
                      }`}
                    >
                      เต็มกรอบ
                    </button>
                    <button
                      type="button"
                      onClick={() => updateOverlay({ fitMode: 'center' })}
                      aria-pressed={activeOverlayCfg.fitMode === 'center'}
                      className={`px-1.5 py-1 rounded-lg text-[10px] font-semibold ${
                        activeOverlayCfg.fitMode === 'center' ? 'metal-btn-active' : 'metal-btn-3d'
                      }`}
                    >
                      พอดีกลาง
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-1.5">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <label htmlFor="ov-opacity" className="text-engraved-sub font-semibold">
                        โปร่งแสง
                      </label>
                      <span className="font-mono tabular-nums font-bold text-engraved">
                        {Math.round(activeOverlayCfg.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="ov-opacity"
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeOverlayCfg.opacity}
                      onChange={(e) => updateOverlay({ opacity: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <label htmlFor="ov-scale" className="text-engraved-sub font-semibold">
                        ขนาด
                      </label>
                      <span className="font-mono tabular-nums font-bold text-engraved">
                        {Math.round(activeOverlayCfg.scale * 100)}%
                      </span>
                    </div>
                    <input
                      id="ov-scale"
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={activeOverlayCfg.scale}
                      onChange={(e) => updateOverlay({ scale: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <label htmlFor="ov-speed" className="text-engraved-sub font-semibold">
                        ความเร็ว
                      </label>
                      <span className="font-mono tabular-nums font-bold text-engraved">
                        {activeOverlayCfg.speed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      id="ov-speed"
                      type="range"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={activeOverlayCfg.speed}
                      onChange={(e) => updateOverlay({ speed: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[10.5px] text-engraved-sub leading-relaxed">
                สร้างคลิปแสง/คลื่น 3D วนลูป 60fps บน Colab เก็บไว้ที่{' '}
                <span className="font-mono text-engraved">MyDrive/MixImage_3D_Overlays</span>{' '}
                แล้วเลือกมาซ้อนใต้คลื่นเสียงซิงก์เพลงจริงได้ทุกเพลง
              </p>
            )}
          </div>
        </>
      )}

      <hr className="metal-divider" />

      {/* 2. Aspect Ratio & Fit Mode */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-bold text-engraved whitespace-nowrap">
            2. อัตราส่วนภาพ (1080p) และโหมดจัดวาง
          </h2>
          <span className="text-[11px] text-engraved-sub truncate hidden sm:inline">
            {ASPECT_RATIOS[ratio].usage}
          </span>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
          {(Object.keys(ASPECT_RATIOS) as AspectRatioKey[]).map((key) => {
            const active = ratio === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChangeRatio(key)}
                aria-pressed={active}
                className={`px-1.5 py-1.5 rounded-xl text-xs font-mono font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active ? 'metal-btn-active' : 'metal-btn-3d'
                }`}
              >
                {key}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {FIT_MODES.map((m) => {
            const active = fitMode === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => onChangeFitMode(m.key)}
                aria-pressed={active}
                title={m.description}
                className={`px-2 py-1.5 rounded-xl flex items-center justify-between gap-1.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active ? 'metal-btn-active' : 'metal-btn-3d'
                }`}
              >
                <span className="text-[11px] font-semibold truncate">{m.label}</span>
                <span
                  className={`text-[9px] font-mono shrink-0 ${
                    active ? 'text-slate-300' : 'text-engraved-sub'
                  }`}
                >
                  {m.key}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <hr className="metal-divider" />

      {/* 3. Waveform Style (20 styles incl. 5 DJ Smooth) & Color Themes */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-bold text-engraved">
            3. รูปแบบคลื่นเสียง ({WAVEFORM_STYLES.length} แบบ) และโทนสี
          </h2>
          <span className="text-[11px] font-mono font-medium text-engraved-sub">
            {showWaveform ? style : 'ไม่ใส่คลื่นเสียง (ปิด)'}
          </span>
        </div>

        {/* Toggle UI ใส่ หรือ ไม่ใส่ คลื่นเสียง */}
        <div className="grid grid-cols-2 p-1 metal-well-3d rounded-xl gap-1">
          <button
            type="button"
            onClick={() => onChangeShowWaveform(true)}
            aria-pressed={showWaveform}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              showWaveform
                ? 'metal-btn-active'
                : 'text-engraved-sub hover:text-engraved'
            }`}
          >
            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            <span>✓ ใส่คลื่นเสียง (เปิด)</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeShowWaveform(false)}
            aria-pressed={!showWaveform}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              !showWaveform
                ? 'metal-btn-active'
                : 'text-engraved-sub hover:text-engraved'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>✕ ไม่ใส่คลื่นเสียง (ปิด)</span>
          </button>
        </div>

        {!showWaveform && (
          <div className="text-[11px] font-medium text-amber-950 bg-amber-200/75 border border-amber-700/45 rounded-xl p-2 leading-relaxed">
            ℹ️ <strong>กำลังปิดคลื่นเสียง:</strong> วิดีโอจะเน้นเฉพาะภาพพื้นหลัง (คลิกเลือกรูปแบบคลื่นด้านล่างเพื่อเปิดได้ทันที)
          </div>
        )}

        <div
          className={`grid grid-cols-3 sm:grid-cols-5 gap-1 transition-opacity ${
            !showWaveform ? 'opacity-50' : 'opacity-100'
          }`}
        >
          {WAVEFORM_STYLES.map((item) => {
            const active = showWaveform && style === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onChangeShowWaveform(true);
                  onChangeStyle(item.key);
                }}
                aria-pressed={active}
                title={`${item.label} (${item.key}) — ${item.description}`}
                className={`px-1.5 py-1.5 rounded-lg text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active
                    ? 'metal-btn-active'
                    : item.is3dGpu
                      ? 'metal-btn-3d border-violet-700/60'
                      : item.isSilkyFlow
                        ? 'metal-btn-3d border-sky-700/55'
                        : item.isDjSmooth
                          ? 'metal-btn-3d border-slate-700/70'
                          : 'metal-btn-3d'
                }`}
              >
                <div className="text-[11px] font-semibold truncate">
                  {item.is3dGpu
                    ? `🧊 ${item.label}`
                    : item.isSilkyFlow
                      ? `✦ ${item.label}`
                      : item.label}
                </div>
              </button>
            );
          })}
        </div>

        {/* Animation Style Picker (Spectrum / Timeline / Recorder-style) */}
        <div
          className={`flex flex-col gap-1.5 pt-1 transition-opacity ${
            !showWaveform ? 'opacity-50' : 'opacity-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold tracking-wider text-engraved-sub">
              รูปแบบการเคลื่อนไหวคลื่น (Animation Style)
            </span>
            <span className="text-[10px] font-mono font-semibold text-engraved">
              {WAVEFORM_ANIMATION_MODES.find(
                (m) => m.key === (waveformLayout.animationMode ?? 'spectrum')
              )?.enLabel ?? 'Spectrum'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {WAVEFORM_ANIMATION_MODES.map((mode) => {
              const active = (waveformLayout.animationMode ?? 'spectrum') === mode.key;
              return (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => {
                    onChangeShowWaveform(true);
                    updateLayout({ animationMode: mode.key });
                  }}
                  aria-pressed={active}
                  title={`${mode.enLabel} — ${mode.description}`}
                  className={`p-2 rounded-xl text-left flex flex-col gap-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                    active ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <div
                    className={`w-full h-7 rounded-lg flex items-center justify-center px-1.5 ${
                      active ? 'bg-white/15' : 'bg-slate-900/10'
                    }`}
                  >
                    {mode.key === 'spectrum' && (
                      <svg
                        viewBox="0 0 64 20"
                        className="w-full h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <line x1="6" y1="8" x2="6" y2="12" />
                        <line x1="12" y1="5" x2="12" y2="15" />
                        <line x1="18" y1="7" x2="18" y2="13" />
                        <line x1="24" y1="3" x2="24" y2="17" />
                        <line x1="32" y1="2" x2="32" y2="18" />
                        <line x1="40" y1="3" x2="40" y2="17" />
                        <line x1="46" y1="7" x2="46" y2="13" />
                        <line x1="52" y1="5" x2="52" y2="15" />
                        <line x1="58" y1="8" x2="58" y2="12" />
                      </svg>
                    )}
                    {mode.key === 'timeline' && (
                      <svg
                        viewBox="0 0 64 20"
                        className="w-full h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M2 10 L7 7 L11 14 L16 4 L21 15 L26 6 L31 12 L34 10" />
                        <line x1="35" y1="2" x2="35" y2="18" strokeWidth="2.2" />
                        <path
                          d="M37 10 L42 6 L47 14 L52 7 L57 12 L62 10"
                          opacity="0.38"
                        />
                      </svg>
                    )}
                    {mode.key === 'recorder' && (
                      <svg
                        viewBox="0 0 64 20"
                        className="w-full h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M2 10 Q5 7 8 10 T14 10 T20 10 Q23 4 26 10 T32 10 Q36 2 40 10 T48 10 Q52 3 56 10 T62 10" />
                      </svg>
                    )}
                  </div>
                  <div className="text-[11px] font-bold leading-tight truncate">
                    {mode.enLabel}
                  </div>
                  <div
                    className={`text-[9.5px] leading-tight line-clamp-2 ${
                      active ? 'text-slate-200' : 'text-engraved-sub'
                    }`}
                  >
                    {mode.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Click Silky MV Aesthetic Presets */}
        {onApplyMvPreset && (
          <div className="flex flex-col gap-1 pt-1">
            <span className="text-[10px] font-bold tracking-wider text-engraved-sub">
              ✦ พรีเซ็ต MV สายละมุน (1 คลิก จับคู่คลื่น+สี+ความนุ่มให้สวยจบ)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {MV_AESTHETIC_PRESETS.map((preset) => {
                const isActive =
                  showWaveform &&
                  style === preset.style &&
                  theme === preset.theme &&
                  (waveformLayout.animationMode ?? 'spectrum') === preset.animationMode;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => onApplyMvPreset(preset)}
                    aria-pressed={isActive}
                    title={preset.description}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                      isActive ? 'metal-btn-active' : 'metal-btn-3d'
                    }`}
                  >
                    ✦ {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Preset Color Themes: Classic (4), Two-Tone (5), Gradient (5) */}
        <div className="flex flex-col gap-2 pt-1">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold tracking-wider text-engraved-sub">
              ชุดสีหลัก ({CLASSIC_THEMES.length} แบบ)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {CLASSIC_THEMES.map((item) => {
                const active = theme === item.key;
                const c1 = `rgb(${item.c1Rgb.join(',')})`;
                const cMid = `rgb(${item.cMidRgb.join(',')})`;
                const c2 = `rgb(${item.c2Rgb.join(',')})`;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onChangeTheme(item.key)}
                    aria-pressed={active}
                    title={item.description}
                    className={`px-2 py-1.5 rounded-xl text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                      active ? 'metal-btn-active' : 'metal-btn-3d'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-3.5 h-2.5 rounded-xs shrink-0 border border-black/30"
                        style={{ background: `linear-gradient(90deg, ${c1}, ${cMid}, ${c2})` }}
                      />
                      <span className="text-[11px] font-semibold truncate">{item.label}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold tracking-wider text-engraved-sub">
              เฉดสีทูโทนสำเร็จรูป ({TWOTONE_THEMES.length} เฉด)
            </span>
            {renderThemeButtons(TWOTONE_THEMES, true)}
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold tracking-wider text-engraved-sub">
              เฉดสีไล่เฉดสำเร็จรูป ({GRADIENT_THEMES.length} เฉด)
            </span>
            {renderThemeButtons(GRADIENT_THEMES, false)}
          </div>
        </div>

        {/* 3-Color Custom Mixer */}
        <div className="mt-1 rounded-xl metal-well-3d p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-engraved">
              มิกซ์สีคลื่นเอง (ผสม 3 สี)
            </span>
            <button
              type="button"
              onClick={() => onChangeColorMix(getThemeColorMix(theme))}
              className="text-[10px] font-bold text-engraved underline hover:opacity-75 transition-opacity"
            >
              รีเซ็ตตามธีม
            </button>
          </div>

          <div
            aria-hidden="true"
            className="h-2.5 w-full rounded-full border border-slate-600/60 shadow-inner"
            style={{
              background: `linear-gradient(90deg, ${colorMix.c1} 0%, ${colorMix.c2} 50%, ${colorMix.c3} 100%)`,
            }}
          />

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { slot: 'c1', label: 'สีที่ 1 (ต้น)', val: colorMix.c1 },
                { slot: 'c2', label: 'สีที่ 2 (กลาง)', val: colorMix.c2 },
                { slot: 'c3', label: 'สีที่ 3 (ปลาย)', val: colorMix.c3 },
              ] as const
            ).map(({ slot, label, val }) => (
              <label
                key={slot}
                className="flex items-center gap-1.5 rounded-xl metal-btn-3d px-2 py-1 cursor-pointer transition-all"
              >
                <input
                  type="color"
                  aria-label={label}
                  value={val}
                  onChange={(e) =>
                    onChangeColorMix({
                      ...colorMix,
                      [slot]: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold text-engraved truncate">{label}</div>
                  <div className="text-[9px] font-mono text-engraved-sub uppercase truncate">{val}</div>
                </div>
              </label>
            ))}
          </div>
        </div>
      </div>

      <hr className="metal-divider" />

      {/* 4. Waveform Position, Scale & Opacity */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-bold text-engraved">
            4. ตำแหน่ง ขนาด และความโปร่งใสคลื่นเสียง
          </h2>
          <button
            type="button"
            onClick={onResetWaveformLayout}
            className="inline-flex items-center gap-1 text-xs font-bold text-engraved hover:opacity-75 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded px-1.5 py-0.5"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>รีเซ็ตค่าเริ่มต้น</span>
          </button>
        </div>

        {/* Quick vertical position presets */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => updateLayout({ posX: 0.5, posY: 0.2 })}
            className="px-2 py-1 rounded-xl metal-btn-3d text-[11px] font-semibold whitespace-nowrap transition-all"
          >
            ด้านบน (20%)
          </button>
          <button
            type="button"
            onClick={() => updateLayout({ posX: 0.5, posY: 0.5 })}
            className="px-2 py-1 rounded-xl metal-btn-3d text-[11px] font-semibold whitespace-nowrap transition-all"
          >
            กึ่งกลาง (50%)
          </button>
          <button
            type="button"
            onClick={() => updateLayout({ posX: 0.5, posY: 0.82 })}
            className="px-2 py-1 rounded-xl metal-btn-3d text-[11px] font-semibold whitespace-nowrap transition-all"
          >
            ด้านล่าง (82%)
          </button>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="wf-pos-x" className="text-engraved-sub font-semibold">
                ตำแหน่ง X
              </label>
              <span className="font-mono tabular-nums font-bold text-engraved">
                {Math.round(waveformLayout.posX * 100)}%
              </span>
            </div>
            <input
              id="wf-pos-x"
              type="range"
              min={0.1}
              max={0.9}
              step={0.01}
              value={waveformLayout.posX}
              onChange={(e) => updateLayout({ posX: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="wf-pos-y" className="text-engraved-sub font-semibold">
                ตำแหน่ง Y
              </label>
              <span className="font-mono tabular-nums font-bold text-engraved">
                {Math.round(waveformLayout.posY * 100)}%
              </span>
            </div>
            <input
              id="wf-pos-y"
              type="range"
              min={0.1}
              max={0.9}
              step={0.01}
              value={waveformLayout.posY}
              onChange={(e) => updateLayout({ posY: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="wf-scale-x" className="text-engraved-sub font-semibold">
                ความกว้างคลื่น
              </label>
              <span className="font-mono tabular-nums font-bold text-engraved">
                {Math.round((waveformLayout.scaleX ?? waveformLayout.scale) * 100)}%
              </span>
            </div>
            <input
              id="wf-scale-x"
              type="range"
              min={0.3}
              max={2.0}
              step={0.05}
              value={waveformLayout.scaleX ?? waveformLayout.scale}
              onChange={(e) => {
                const nextX = parseFloat(e.target.value);
                const curY = waveformLayout.scaleY ?? waveformLayout.scale;
                updateLayout({
                  scaleX: nextX,
                  scaleY: curY,
                  scale: Number(((nextX + curY) / 2).toFixed(2)),
                });
              }}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="wf-scale-y" className="text-engraved-sub font-semibold">
                ความสูงคลื่น
              </label>
              <span className="font-mono tabular-nums font-bold text-engraved">
                {Math.round((waveformLayout.scaleY ?? waveformLayout.scale) * 100)}%
              </span>
            </div>
            <input
              id="wf-scale-y"
              type="range"
              min={0.3}
              max={2.5}
              step={0.05}
              value={waveformLayout.scaleY ?? waveformLayout.scale}
              onChange={(e) => {
                const nextY = parseFloat(e.target.value);
                const curX = waveformLayout.scaleX ?? waveformLayout.scale;
                updateLayout({
                  scaleX: curX,
                  scaleY: nextY,
                  scale: Number(((curX + nextY) / 2).toFixed(2)),
                });
              }}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>

          <div className="flex flex-col gap-0.5 col-span-2">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="wf-opacity" className="text-engraved-sub font-semibold">
                ความโปร่งใส
              </label>
              <span className="font-mono tabular-nums font-bold text-engraved">
                {Math.round(waveformLayout.opacity * 100)}%
              </span>
            </div>
            <input
              id="wf-opacity"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={waveformLayout.opacity}
              onChange={(e) => updateLayout({ opacity: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
            <div className="flex items-center gap-1 mt-1 flex-wrap">
              <button
                type="button"
                onClick={() => updateLayout({ opacity: 1.0 })}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-all ${
                  Math.abs(waveformLayout.opacity - 1.0) < 0.05
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                ทึบ 100%
              </button>
              <button
                type="button"
                onClick={() => updateLayout({ opacity: 0.7 })}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-all ${
                  Math.abs(waveformLayout.opacity - 0.7) < 0.05
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                ใส 70%
              </button>
              <button
                type="button"
                onClick={() => updateLayout({ opacity: 0.4 })}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-all ${
                  Math.abs(waveformLayout.opacity - 0.4) < 0.05
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                ใส 40%
              </button>
              <button
                type="button"
                onClick={() => updateLayout({ opacity: 0.0 })}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-all ${
                  waveformLayout.opacity <= 0.05
                    ? 'metal-btn-active'
                    : 'metal-btn-3d'
                }`}
              >
                ใส 0% (ซ่อน)
              </button>
            </div>
          </div>

          {/* Liquid Smooth Flow Controls */}
          <div className="col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-2 pt-2 mt-1 border-t border-slate-500/30">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="wf-smoothness" className="text-engraved-sub font-semibold">
                  ความนุ่มนวล
                </label>
                <span className="font-mono tabular-nums font-bold text-engraved">
                  {Math.round((waveformLayout.smoothness ?? 0.55) * 100)}%
                </span>
              </div>
              <input
                id="wf-smoothness"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={waveformLayout.smoothness ?? 0.55}
                onChange={(e) => updateLayout({ smoothness: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
              />
            </div>

            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="wf-trail" className="text-engraved-sub font-semibold">
                  หางแสงพริ้ว
                </label>
                <span className="font-mono tabular-nums font-bold text-engraved">
                  {Math.round((waveformLayout.trailAmount ?? 0.4) * 100)}%
                </span>
              </div>
              <input
                id="wf-trail"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={waveformLayout.trailAmount ?? 0.4}
                onChange={(e) => updateLayout({ trailAmount: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
              />
            </div>

            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="wf-glow" className="text-engraved-sub font-semibold">
                  ความฟุ้งแสง
                </label>
                <span className="font-mono tabular-nums font-bold text-engraved">
                  {Math.round((waveformLayout.glowIntensity ?? 1.0) * 100)}%
                </span>
              </div>
              <input
                id="wf-glow"
                type="range"
                min={0.2}
                max={1.8}
                step={0.05}
                value={waveformLayout.glowIntensity ?? 1.0}
                onChange={(e) => updateLayout({ glowIntensity: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
              />
            </div>
          </div>
        </div>
      </div>

      <hr className="metal-divider" />

      {/* 5. Bass Intensity & FPS */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-bold text-engraved">
            5. แรงกระตุกเบส (20–150Hz) และ FPS
          </h2>
          <span
            data-testid="bass-intensity-value"
            className="text-xs font-mono font-bold tabular-nums text-engraved"
          >
            {bassIntensity > 0 ? `${bassIntensity.toFixed(2)}x` : 'ไม่ใส่กระตุก (ปิด)'}
          </span>
        </div>

        {/* Toggle UI ใส่ หรือ ไม่ใส่ กระตุกตามเบส */}
        <div className="grid grid-cols-2 p-1 metal-well-3d rounded-xl gap-1">
          <button
            type="button"
            onClick={() => {
              if (bassIntensity === 0) {
                onChangeBassIntensity(lastNonZeroBassRef.current || 1.0);
              }
            }}
            aria-pressed={bassIntensity > 0}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              bassIntensity > 0
                ? 'metal-btn-active'
                : 'text-engraved-sub hover:text-engraved'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>✓ ใส่กระตุกตามเบส (เปิด)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (bassIntensity > 0) {
                lastNonZeroBassRef.current = bassIntensity;
              }
              onChangeBassIntensity(0.0);
            }}
            aria-pressed={bassIntensity === 0}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              bassIntensity === 0
                ? 'metal-btn-active'
                : 'text-engraved-sub hover:text-engraved'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            <span>✕ ไม่ใส่กระตุก (ภาพนิ่ง 0.0x)</span>
          </button>
        </div>

        {bassIntensity === 0 ? (
          <div className="text-[11px] font-medium text-amber-950 bg-amber-200/75 border border-amber-700/45 rounded-xl p-2 leading-relaxed">
            ℹ️ <strong>ปิดแรงกระตุกเบสอยู่:</strong> ภาพพื้นหลังจะอยู่นิ่งสนิท ไม่มีการซูมหรือสั่นไหวตามจังหวะเบส
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[11px] text-engraved-sub">
              <label htmlFor="bass-intensity-slider" className="font-semibold">
                ปรับความแรงการกระตุกตามเบส:
              </label>
              <span className="font-mono text-engraved font-bold">
                {bassIntensity.toFixed(2)}x
              </span>
            </div>
            <input
              id="bass-intensity-slider"
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={bassIntensity}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (val > 0) lastNonZeroBassRef.current = val;
                onChangeBassIntensity(val);
              }}
              className="w-full h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
            <div className="flex justify-between text-[10px] font-mono text-engraved-sub">
              <span>0.00x (นิ่ง)</span>
              <span>0.25x (นุ่มนวล)</span>
              <span>1.00x (มาตรฐาน)</span>
              <span>2.00x (แรงสุด)</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {BASS_INTENSITY_PRESETS.map((preset) => {
            const active = Math.abs(bassIntensity - preset.value) < 0.025;
            return (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  if (preset.value > 0) lastNonZeroBassRef.current = preset.value;
                  onChangeBassIntensity(preset.value);
                }}
                aria-pressed={active}
                className={`px-1.5 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active ? 'metal-btn-active' : 'metal-btn-3d'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {([30, 60] as FpsOption[]).map((f) => {
            const active = fps === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => onChangeFps(f)}
                aria-pressed={active}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-mono font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active ? 'metal-btn-active' : 'metal-btn-3d'
                }`}
              >
                {f} FPS {f === 30 ? '(มาตรฐาน)' : '(ลื่นพิเศษ)'}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
});
