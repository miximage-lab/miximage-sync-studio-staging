import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { ArchitectureGuideView } from './components/ArchitectureGuideView';
import { CloudPipelineView } from './components/CloudPipelineView';
import { ControlRail } from './components/ControlRail';
import { GoogleDriveView } from './components/GoogleDriveView';
import { PinLoginGate } from './components/PinLoginGate';
import { RenderExportModal } from './components/RenderExportModal';
import { StudioStage } from './components/StudioStage';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { googleSignIn, initDriveAuth, logoutDrive } from './engine/googleDrive';
import {
  DspAnalysisResult,
  analyzeAudioSamples,
  generateDemoBassTrack,
  sampleDspAtTime,
} from './engine/dsp';
import {
  ASPECT_RATIOS,
  AspectRatioKey,
  ColorThemeKey,
  FitMode,
  FpsOption,
  MediaInputType,
  MvAestheticPreset,
  Overlay3dConfig,
  VideoAudioMode,
  VideoLoopMode,
  WaveformColorMix,
  WaveformLayoutConfig,
  WaveformStyle,
  clampWaveformLayout,
  getDefaultOverlay3dConfig,
  getDefaultWaveformLayout,
  getThemeColorMix,
  resolveAudioTrimRange,
} from './engine/presets';
import { DEMO_ARTWORKS } from './engine/demoArtworks';
import {
  RenderSurface,
  createRenderSurface,
  renderStudioFrame,
  updateRenderSurfaceBase,
} from './engine/renderer';
import {
  VideoLoopFrameCache,
  extractVideoLoopFrames,
  loadVideoElementFromUrl,
  mapTimelineToVideoTime,
} from './engine/videoLoop';

function getPreviewDimensions(ratio: AspectRatioKey): { w: number; h: number } {
  const spec = ASPECT_RATIOS[ratio];
  return {
    w: spec.width,
    h: spec.height,
  };
}

function mixAudioBufferToMono(buffer: AudioBuffer): Float32Array {
  const length = buffer.length;
  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(length);
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += data[i] / channels;
    }
  }
  return mono;
}

function StudioWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [isRenderModalOpen, setIsRenderModalOpen] = useState(false);

  // Google Drive Auth state (access token kept in memory only via engine/googleDrive.ts)
  const [driveNeedsAuth, setDriveNeedsAuth] = useState<boolean>(true);
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [isDriveSigningIn, setIsDriveSigningIn] = useState<boolean>(false);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (user, token) => {
        setDriveUser(user);
        setDriveAccessToken(token);
        setDriveNeedsAuth(false);
        setDriveAuthError(null);
      },
      () => {
        setDriveUser(null);
        setDriveAccessToken(null);
        setDriveNeedsAuth(true);
      }
    );
    return unsubscribe;
  }, []);

  const handleDriveSignIn = useCallback(async () => {
    setIsDriveSigningIn(true);
    setDriveAuthError(null);
    try {
      const result = await googleSignIn();
      setDriveUser(result.user);
      setDriveAccessToken(result.accessToken);
      setDriveNeedsAuth(false);
    } catch (err) {
      setDriveAuthError(
        err instanceof Error ? err.message : 'เข้าสู่ระบบ Google Drive ไม่สำเร็จ'
      );
    } finally {
      setIsDriveSigningIn(false);
    }
  }, []);

  const handleDriveSignOut = useCallback(async () => {
    await logoutDrive();
    setDriveUser(null);
    setDriveAccessToken(null);
    setDriveNeedsAuth(true);
  }, []);

  const handleDriveRequireReauth = useCallback(() => {
    setDriveAccessToken(null);
    setDriveNeedsAuth(true);
  }, []);

  // Visual media state (Image or Video)
  const [mediaType, setMediaType] = useState<MediaInputType>('image');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string>(DEMO_ARTWORKS[0].id);
  const [customImageName, setCustomImageName] = useState<string | null>(null);
  const [imageSrc, setImageSrc] = useState<string>(DEMO_ARTWORKS[0].src);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);

  // Video loop state
  const [videoName, setVideoName] = useState<string | null>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(10);
  const [loadedVideo, setLoadedVideo] = useState<HTMLVideoElement | null>(null);
  const [videoLoopMode, setVideoLoopMode] = useState<VideoLoopMode>('repeat');
  const [videoSpeed, setVideoSpeed] = useState<number>(1.0);
  const [videoAudioMode, setVideoAudioMode] = useState<VideoAudioMode>('mute');
  const [isExtractingVideoAudio, setIsExtractingVideoAudio] = useState<boolean>(false);
  const [videoAudioError, setVideoAudioError] = useState<string | null>(null);

  // Optional 3D Overlay Loop state (from Google Drive / local MP4 Screen or WebM Alpha)
  const [overlayVideoName, setOverlayVideoName] = useState<string | null>(null);
  const [overlayVideoSrc, setOverlayVideoSrc] = useState<string | null>(null);
  const [overlayVideoDuration, setOverlayVideoDuration] = useState<number>(0);
  const [overlayVideoEl, setOverlayVideoEl] = useState<HTMLVideoElement | null>(null);
  const [overlayConfig, setOverlayConfig] = useState<Overlay3dConfig>(() =>
    getDefaultOverlay3dConfig()
  );
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const overlayVideoUrlRef = useRef<string | null>(null);

  // Render trim & length state (starts at 0, full song by default)
  const [startTime, setStartTime] = useState<number>(0);
  const [customDuration, setCustomDuration] = useState<number | null>(null);

  const [audioName, setAudioName] = useState<string>('Demo Bass Track (128 BPM · 16s)');
  const [isDemoAudio, setIsDemoAudio] = useState<boolean>(true);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(true);

  const [ratio, setRatio] = useState<AspectRatioKey>('16:9');
  const [fitMode, setFitMode] = useState<FitMode>('center');
  const [style, setStyle] = useState<WaveformStyle>('bars_3d');
  const [showWaveform, setShowWaveform] = useState<boolean>(true);
  const [theme, setTheme] = useState<ColorThemeKey>('cyberpunk');
  const [colorMix, setColorMix] = useState<WaveformColorMix>(() =>
    getThemeColorMix('cyberpunk')
  );
  const [bassIntensity, setBassIntensity] = useState<number>(1.0);
  const [fps, setFps] = useState<FpsOption>(60);
  const [waveformLayout, setWaveformLayout] = useState<WaveformLayoutConfig>(() =>
    getDefaultWaveformLayout('bars_3d')
  );
  const hasCustomPosRef = useRef<boolean>(false);

  // Audio + DSP Data
  const [audioSamples, setAudioSamples] = useState<Float32Array | null>(null);
  const [audioSampleRate, setAudioSampleRate] = useState<number>(44100);
  const [audioBufferForRender, setAudioBufferForRender] = useState<AudioBuffer | null>(null);
  const [dspResult, setDspResult] = useState<DspAnalysisResult | null>(null);

  // Song duration, start trim & active render duration (default: 0s -> full song)
  const songDuration = useMemo(() => {
    return dspResult?.durationSec ?? (audioSamples ? audioSamples.length / audioSampleRate : 16);
  }, [dspResult?.durationSec, audioSamples, audioSampleRate]);

  const trimRange = useMemo(
    () => resolveAudioTrimRange(songDuration, startTime, customDuration),
    [songDuration, startTime, customDuration]
  );
  const clampedStartTime = trimRange.startTime;
  const effectiveDuration = trimRange.effectiveDuration;

  const startTimeRef = useRef<number>(clampedStartTime);
  startTimeRef.current = clampedStartTime;

  // Playback UI State
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [currentBassVal, setCurrentBassVal] = useState<number>(0);
  const [currentOnsetFlux, setCurrentOnsetFlux] = useState<number>(0);

  // Refs for smooth animation & Web Audio playback
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceRef = useRef<RenderSurface | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);

  const playStateRef = useRef({
    isPlaying: false,
    startedAtCtxTime: 0,
    startedAtPerfTime: 0,
    offsetSec: 0,
    durationSec: 16,
  });

  useEffect(() => {
    playStateRef.current.durationSec = effectiveDuration;
  }, [effectiveDuration]);

  const paramsRef = useRef({
    mediaType,
    fitMode,
    loadedVideo,
    videoDuration,
    videoLoopMode,
    videoSpeed,
    style,
    theme,
    colorMix,
    bassIntensity,
    fps,
    dspResult,
    waveformLayout,
    showWaveform,
    overlayVideoEl,
    overlayVideoDuration,
    overlayConfig,
  });

  paramsRef.current = {
    mediaType,
    fitMode,
    loadedVideo,
    videoDuration,
    videoLoopMode,
    videoSpeed,
    style,
    theme,
    colorMix,
    bassIntensity,
    fps,
    dspResult,
    waveformLayout,
    showWaveform,
    overlayVideoEl,
    overlayVideoDuration,
    overlayConfig,
  };

  const customImgUrlRef = useRef<string | null>(null);
  const customVideoUrlRef = useRef<string | null>(null);
  const videoFileRef = useRef<File | null>(null);
  const previewCacheRef = useRef<VideoLoopFrameCache | null>(null);
  const previewBitmapsRef = useRef<Map<number, ImageBitmap>>(new Map());
  const previewDecodingRef = useRef<Set<number>>(new Set());
  const savedSeparateAudioRef = useRef<{
    samples: Float32Array;
    sampleRate: number;
    buffer: AudioBuffer | null;
    name: string;
    isDemo: boolean;
  } | null>(null);

  const clearPreviewVideoCache = useCallback(() => {
    for (const bmp of previewBitmapsRef.current.values()) {
      bmp.close();
    }
    previewBitmapsRef.current.clear();
    previewDecodingRef.current.clear();
    if (previewCacheRef.current) {
      previewCacheRef.current.blobs.length = 0;
      previewCacheRef.current = null;
    }
  }, []);

  const prefetchPreviewBitmap = useCallback((idx: number) => {
    const cache = previewCacheRef.current;
    if (!cache || idx < 0 || idx >= cache.blobs.length) return;
    if (previewBitmapsRef.current.has(idx) || previewDecodingRef.current.has(idx)) return;
    previewDecodingRef.current.add(idx);
    createImageBitmap(cache.blobs[idx])
      .then((bmp) => {
        if (previewCacheRef.current !== cache) {
          bmp.close();
          return;
        }
        previewBitmapsRef.current.set(idx, bmp);
        if (previewBitmapsRef.current.size > 10) {
          const oldestKey = previewBitmapsRef.current.keys().next().value;
          if (oldestKey !== undefined && oldestKey !== idx) {
            const oldBmp = previewBitmapsRef.current.get(oldestKey);
            oldBmp?.close();
            previewBitmapsRef.current.delete(oldestKey);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        previewDecodingRef.current.delete(idx);
      });
  }, []);

  // 1. Load artwork image into HTMLImageElement
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        setLoadedImage(img);
      }
    };
    img.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [imageSrc]);

  // 1b. Build lightweight background preview cache for smooth Ping-Pong reverse playback on short loops
  useEffect(() => {
    clearPreviewVideoCache();
    if (mediaType !== 'video' || !videoSrc || videoDuration > 18) return;

    const controller = new AbortController();
    extractVideoLoopFrames({
      videoUrl: videoSrc,
      fps: 20,
      maxDim: 560,
      quality: 0.8,
      signal: controller.signal,
    })
      .then((cache) => {
        if (!controller.signal.aborted) {
          previewCacheRef.current = cache;
        } else {
          cache.blobs.length = 0;
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
      clearPreviewVideoCache();
    };
  }, [mediaType, videoSrc, videoDuration, clearPreviewVideoCache]);

  // 2. Rebuild preview RenderSurface when image/video, ratio, or fitMode changes
  useEffect(() => {
    if (!canvasRef.current) return;
    const { w, h } = getPreviewDimensions(ratio);
    canvasRef.current.width = w;
    canvasRef.current.height = h;

    if (mediaType === 'video') {
      if (loadedVideo) {
        const blank = document.createElement('canvas');
        blank.width = w;
        blank.height = h;
        const surf = createRenderSurface(blank, w, h, fitMode);
        updateRenderSurfaceBase(
          surf,
          loadedVideo,
          loadedVideo.videoWidth || w,
          loadedVideo.videoHeight || h,
          fitMode
        );
        surfaceRef.current = surf;
      }
      return;
    }

    if (!loadedImage) return;
    surfaceRef.current = createRenderSurface(loadedImage, w, h, fitMode);
  }, [mediaType, loadedImage, loadedVideo, ratio, fitMode, activeTab]);

  // 3. Helper to stop Web Audio playback cleanly
  const stopAudioSource = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
      sourceNodeRef.current = null;
    }
  }, []);

  // 4. Load deterministic Demo Bass Track on initial mount
  const loadDemoAudio = useCallback(() => {
    stopAudioSource();
    setAudioBufferForRender(null);
    startTimeRef.current = 0;
    setStartTime(0);
    setCustomDuration(null);
    setIsPlaying(false);
    playStateRef.current.isPlaying = false;
    playStateRef.current.offsetSec = 0;
    setCurrentTime(0);
    setAudioError(null);
    setIsAnalyzing(true);

    setTimeout(() => {
      const sr = 44100;
      const samples = generateDemoBassTrack(16, sr);

      audioBufferRef.current = null;
      setAudioSamples(samples);
      setAudioSampleRate(sr);
      setAudioName('Demo Bass Track (128 BPM · 16s)');
      setIsDemoAudio(true);
      setVideoAudioMode('mute');
      setVideoAudioError(null);
      setIsAnalyzing(false);
    }, 20);
  }, [stopAudioSource]);

  useEffect(() => {
    loadDemoAudio();
    return () => {
      stopAudioSource();
      clearPreviewVideoCache();
      if (customImgUrlRef.current) URL.revokeObjectURL(customImgUrlRef.current);
      if (customVideoUrlRef.current) URL.revokeObjectURL(customVideoUrlRef.current);
      if (overlayVideoUrlRef.current) URL.revokeObjectURL(overlayVideoUrlRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [loadDemoAudio, stopAudioSource, clearPreviewVideoCache]);

  // 5. Re-run DSP analysis whenever audioSamples, sampleRate, or fps changes
  useEffect(() => {
    if (!audioSamples) return;
    setIsAnalyzing(true);
    const timer = setTimeout(() => {
      const result = analyzeAudioSamples(audioSamples, audioSampleRate, fps, 64);
      setDspResult(result);
      setIsAnalyzing(false);
    }, 10);
    return () => clearTimeout(timer);
  }, [audioSamples, audioSampleRate, fps]);

  // 6. Render a single frame for a given playback time
  const drawFrameAtTime = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      const surface = surfaceRef.current;
      const {
        mediaType: activeMedia,
        fitMode: activeFit,
        loadedVideo: vidEl,
        videoDuration: vDur,
        videoLoopMode: vLoop,
        videoSpeed: vSpeed,
        dspResult: dsp,
        style: s,
        theme: t,
        colorMix: cMix,
        bassIntensity: bInt,
        waveformLayout: wfLayout,
        showWaveform: isWfVisible,
        overlayVideoEl: ovEl,
        overlayVideoDuration: ovDur,
        overlayConfig: ovCfg,
      } = paramsRef.current;
      if (!canvas || !surface || !dsp) return { bassVal: 0, onsetFlux: 0 };

      const ctx = canvas.getContext('2d');
      if (!ctx) return { bassVal: 0, onsetFlux: 0 };

      if (activeMedia === 'video' && vidEl) {
        const { videoTime, isReverse } = mapTimelineToVideoTime(
          timeSec,
          vDur,
          vLoop,
          vSpeed
        );
        const vW = vidEl.videoWidth || surface.width;
        const vH = vidEl.videoHeight || surface.height;

        if (playStateRef.current.isPlaying) {
          if (!isReverse) {
            if (Math.abs(vidEl.playbackRate - vSpeed) > 0.01) {
              vidEl.playbackRate = vSpeed;
            }
            if (vidEl.paused) {
              vidEl.play().catch(() => {});
            }
            if (!vidEl.seeking && Math.abs(vidEl.currentTime - videoTime) > 0.22) {
              vidEl.currentTime = videoTime;
            }
            updateRenderSurfaceBase(surface, vidEl, vW, vH, activeFit);
          } else {
            if (!vidEl.paused) {
              vidEl.pause();
            }
            const cache = previewCacheRef.current;
            let drewFromCache = false;
            if (cache && cache.blobs.length > 0) {
              const idx = Math.max(
                0,
                Math.min(cache.blobs.length - 1, Math.round(videoTime * cache.fps))
              );
              const cachedBmp = previewBitmapsRef.current.get(idx);
              prefetchPreviewBitmap(idx);
              prefetchPreviewBitmap(idx - 1);
              prefetchPreviewBitmap(idx - 2);
              if (cachedBmp) {
                updateRenderSurfaceBase(
                  surface,
                  cachedBmp,
                  cachedBmp.width,
                  cachedBmp.height,
                  activeFit
                );
                drewFromCache = true;
              }
            }
            if (!drewFromCache) {
              if (!vidEl.seeking && Math.abs(vidEl.currentTime - videoTime) > 0.035) {
                vidEl.currentTime = videoTime;
              }
              updateRenderSurfaceBase(surface, vidEl, vW, vH, activeFit);
            }
          }
        } else {
          if (!vidEl.paused) {
            vidEl.pause();
          }
          if (!vidEl.seeking && Math.abs(vidEl.currentTime - videoTime) > 0.025) {
            vidEl.currentTime = videoTime;
          }
          updateRenderSurfaceBase(surface, vidEl, vW, vH, activeFit);
        }
      }

      const songPos = startTimeRef.current + timeSec;
      const audioTime = isDemoAudio
        ? songPos % (dsp.durationSec || 16)
        : Math.min(songPos, dsp.durationSec);
      const specCol = new Float32Array(64);
      const animMode = wfLayout.animationMode ?? 'spectrum';
      const { bassVal, onsetFlux, exactFrame, progress } = sampleDspAtTime(
        dsp,
        audioTime,
        specCol,
        animMode,
        startTimeRef.current,
        playStateRef.current.durationSec
      );

      const trailAmt = wfLayout.trailAmount ?? 0.4;
      const trailSpecs =
        isWfVisible && trailAmt > 0.02
          ? [0.066, 0.033].map((lag, idx) => {
              const tSpec = new Float32Array(64);
              const tTime = isDemoAudio
                ? (songPos - lag + (dsp.durationSec || 16) * 4) % (dsp.durationSec || 16)
                : Math.max(0, audioTime - lag);
              sampleDspAtTime(
                dsp,
                tTime,
                tSpec,
                animMode,
                startTimeRef.current,
                playStateRef.current.durationSec
              );
              return { spec: tSpec, timeSec: tTime, alpha: idx === 0 ? 0.16 : 0.30 };
            })
          : undefined;

      let overlayFrameInput;
      if (ovEl && ovCfg.enabled && ovCfg.opacity > 0.005) {
        const { videoTime: ovTime, isReverse: ovRev } = mapTimelineToVideoTime(
          timeSec,
          ovDur,
          ovCfg.loopMode,
          ovCfg.speed
        );
        if (playStateRef.current.isPlaying && !ovRev) {
          if (Math.abs(ovEl.playbackRate - ovCfg.speed) > 0.01) {
            ovEl.playbackRate = ovCfg.speed;
          }
          if (ovEl.paused) {
            ovEl.play().catch(() => {});
          }
          if (!ovEl.seeking && Math.abs(ovEl.currentTime - ovTime) > 0.22) {
            ovEl.currentTime = ovTime;
          }
        } else {
          if (!ovEl.paused) ovEl.pause();
          if (!ovEl.seeking && Math.abs(ovEl.currentTime - ovTime) > 0.03) {
            ovEl.currentTime = ovTime;
          }
        }
        const ovW = ovEl.videoWidth || surface.width;
        const ovH = ovEl.videoHeight || surface.height;
        if (ovEl.readyState >= 2) {
          overlayFrameInput = {
            source: ovEl,
            srcW: ovW,
            srcH: ovH,
            config: ovCfg,
          };
        }
      } else if (ovEl && !ovEl.paused) {
        ovEl.pause();
      }

      renderStudioFrame(
        ctx,
        surface,
        specCol,
        bassVal,
        s,
        t,
        bInt,
        exactFrame,
        wfLayout,
        onsetFlux,
        cMix,
        isWfVisible,
        progress,
        audioTime,
        trailSpecs,
        overlayFrameInput
      );
      return { bassVal, onsetFlux };
    },
    [isDemoAudio, prefetchPreviewBitmap]
  );

  // Redraw when an async video seek completes while paused
  useEffect(() => {
    if (!loadedVideo || mediaType !== 'video') return;
    const onSeeked = () => {
      if (playStateRef.current.isPlaying || activeTab !== 'studio') return;
      const { bassVal, onsetFlux } = drawFrameAtTime(playStateRef.current.offsetSec);
      setCurrentBassVal(bassVal);
      setCurrentOnsetFlux(onsetFlux);
    };
    loadedVideo.addEventListener('seeked', onSeeked);
    return () => {
      loadedVideo.removeEventListener('seeked', onSeeked);
    };
  }, [loadedVideo, mediaType, activeTab, drawFrameAtTime]);

  // Re-draw static preview immediately whenever parameters, surface, or seek time change while paused
  useEffect(() => {
    if (activeTab !== 'studio' || playStateRef.current.isPlaying) return;
    const { bassVal, onsetFlux } = drawFrameAtTime(playStateRef.current.offsetSec);
    setCurrentBassVal(bassVal);
    setCurrentOnsetFlux(onsetFlux);
  }, [
    activeTab,
    mediaType,
    loadedImage,
    loadedVideo,
    videoLoopMode,
    videoSpeed,
    ratio,
    fitMode,
    style,
    showWaveform,
    theme,
    colorMix,
    bassIntensity,
    fps,
    waveformLayout,
    dspResult,
    clampedStartTime,
    currentTime,
    overlayVideoEl,
    overlayVideoDuration,
    overlayConfig,
    drawFrameAtTime,
  ]);

  // Helper: computes exact speaker-synced playback position compensating for AudioContext output/base latency
  const getSyncedPlaybackPos = useCallback((state: typeof playStateRef.current) => {
    const wallElapsed =
      state.offsetSec + (performance.now() - state.startedAtPerfTime) / 1000;
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === 'running' && audioBufferRef.current) {
      const baseLat = typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0;
      const outLat = typeof ctx.outputLatency === 'number' && Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0;
      const totalLat = Math.min(0.25, Math.max(0, baseLat + outLat));

      let ctxTime = ctx.currentTime - totalLat;
      if (typeof ctx.getOutputTimestamp === 'function') {
        const ts = ctx.getOutputTimestamp();
        if (ts && typeof ts.contextTime === 'number' && ts.contextTime > 0) {
          const perfDelta =
            typeof ts.performanceTime === 'number' && ts.performanceTime > 0
              ? (performance.now() - ts.performanceTime) / 1000
              : 0;
          if (Math.abs(perfDelta) < 0.25) {
            ctxTime = ts.contextTime + perfDelta;
          }
        }
      }

      const audioElapsed = state.offsetSec + (ctxTime - state.startedAtCtxTime);
      if (audioElapsed >= -0.05 && Math.abs(audioElapsed - wallElapsed) < 0.8) {
        return Math.max(0, audioElapsed);
      }
    }
    return Math.max(0, wallElapsed);
  }, []);

  // 7. Continuous animation loop when playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastUiSync = 0;

    const tick = (now: number) => {
      const state = playStateRef.current;
      if (!state.isPlaying) return;

      const elapsed = getSyncedPlaybackPos(state);

      if (elapsed >= state.durationSec) {
        stopAudioSource();
        if (paramsRef.current.loadedVideo && !paramsRef.current.loadedVideo.paused) {
          paramsRef.current.loadedVideo.pause();
        }
        if (paramsRef.current.overlayVideoEl && !paramsRef.current.overlayVideoEl.paused) {
          paramsRef.current.overlayVideoEl.pause();
        }
        state.isPlaying = false;
        state.offsetSec = 0;
        setIsPlaying(false);
        setCurrentTime(0);
        const { bassVal, onsetFlux } = drawFrameAtTime(0);
        setCurrentBassVal(bassVal);
        setCurrentOnsetFlux(onsetFlux);
        return;
      }

      const { bassVal, onsetFlux } = drawFrameAtTime(elapsed);

      if (now - lastUiSync > 60) {
        lastUiSync = now;
        setCurrentTime(elapsed);
        setCurrentBassVal(bassVal);
        setCurrentOnsetFlux(onsetFlux);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, drawFrameAtTime, getSyncedPlaybackPos, stopAudioSource]);

  // 8. Ensure AudioContext + AudioBuffer exist for playback
  const ensureAudioReady = useCallback(async () => {
    if (!audioSamples) return null;
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new Ctx();
      gainNodeRef.current = audioCtxRef.current.createGain();
      gainNodeRef.current.gain.value = isMuted ? 0 : 1;
      gainNodeRef.current.connect(audioCtxRef.current.destination);
    }

    if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume().catch(() => {});
    }

    if (!audioBufferRef.current) {
      const buf = audioCtxRef.current.createBuffer(
        1,
        audioSamples.length,
        audioSampleRate
      );
      buf.getChannelData(0).set(audioSamples);
      audioBufferRef.current = buf;
    }

    return audioCtxRef.current;
  }, [audioSamples, audioSampleRate, isMuted]);

  const startPlaybackAt = useCallback(
    async (offsetSec: number) => {
      const ctx = await ensureAudioReady();
      stopAudioSource();

      playStateRef.current.offsetSec = offsetSec;

      if (ctx && audioBufferRef.current && gainNodeRef.current) {
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const src = ctx.createBufferSource();
        src.buffer = audioBufferRef.current;
        src.loop = isDemoAudio;
        src.connect(gainNodeRef.current);
        const absoluteOffset = startTimeRef.current + offsetSec;
        const clamped = Math.max(
          0,
          Math.min(absoluteOffset, Math.max(0, audioBufferRef.current.duration - 0.05))
        );
        const remainingClipSec = Math.max(0.05, playStateRef.current.durationSec - offsetSec);
        const scheduleAheadSec = 0.02;
        const scheduledAt = ctx.currentTime + scheduleAheadSec;
        src.start(
          scheduledAt,
          isDemoAudio ? absoluteOffset % audioBufferRef.current.duration : clamped,
          remainingClipSec
        );
        sourceNodeRef.current = src;
        playStateRef.current.startedAtCtxTime = scheduledAt;
        playStateRef.current.startedAtPerfTime = performance.now() + scheduleAheadSec * 1000;
      } else {
        playStateRef.current.startedAtPerfTime = performance.now();
      }

      playStateRef.current.isPlaying = true;
      setIsPlaying(true);
    },
    [ensureAudioReady, isDemoAudio, stopAudioSource]
  );

  const handleTogglePlay = useCallback(() => {
    if (!dspResult) return;
    if (playStateRef.current.isPlaying) {
      const currentPos = getSyncedPlaybackPos(playStateRef.current);
      stopAudioSource();
      if (loadedVideo && !loadedVideo.paused) {
        loadedVideo.pause();
      }
      if (overlayVideoEl && !overlayVideoEl.paused) {
        overlayVideoEl.pause();
      }
      playStateRef.current.isPlaying = false;
      playStateRef.current.offsetSec = Math.min(currentPos, effectiveDuration);
      setIsPlaying(false);
      setCurrentTime(playStateRef.current.offsetSec);
    } else {
      const startAt =
        playStateRef.current.offsetSec >= effectiveDuration - 0.1
          ? 0
          : playStateRef.current.offsetSec;
      startPlaybackAt(startAt);
    }
  }, [dspResult, effectiveDuration, getSyncedPlaybackPos, loadedVideo, overlayVideoEl, startPlaybackAt, stopAudioSource]);

  const handleRestart = useCallback(() => {
    if (playStateRef.current.isPlaying) {
      startPlaybackAt(0);
    } else {
      playStateRef.current.offsetSec = 0;
      setCurrentTime(0);
      const { bassVal, onsetFlux } = drawFrameAtTime(0);
      setCurrentBassVal(bassVal);
      setCurrentOnsetFlux(onsetFlux);
    }
  }, [drawFrameAtTime, startPlaybackAt]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(timeSec, effectiveDuration));
      playStateRef.current.offsetSec = clamped;
      setCurrentTime(clamped);
      if (playStateRef.current.isPlaying) {
        startPlaybackAt(clamped);
      } else {
        const { bassVal, onsetFlux } = drawFrameAtTime(clamped);
        setCurrentBassVal(bassVal);
        setCurrentOnsetFlux(onsetFlux);
      }
    },
    [drawFrameAtTime, effectiveDuration, startPlaybackAt]
  );

  const handleToggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = next ? 0 : 1;
    }
  }, [isMuted]);

  // 9. Handle Image, Video & Audio Uploads
  const decodeMediaFileAudio = useCallback(
    async (file: File): Promise<AudioBuffer> => {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const decodeCtx = audioCtxRef.current || new Ctx();
      if (!audioCtxRef.current) {
        audioCtxRef.current = decodeCtx;
        gainNodeRef.current = decodeCtx.createGain();
        gainNodeRef.current.gain.value = isMuted ? 0 : 1;
        gainNodeRef.current.connect(decodeCtx.destination);
      }

      let decodedBuffer: AudioBuffer | null = null;
      try {
        const rawBytes = await file.arrayBuffer();
        decodedBuffer = await decodeCtx.decodeAudioData(rawBytes.slice(0));
      } catch {
        const form = new FormData();
        form.append('audio', file);
        const decodeUrl = new URL('api/decode-audio', window.location.href);
        const res = await fetch(decodeUrl, {
          method: 'POST',
          body: form,
        });
        if (!res.ok) {
          throw new Error('ไม่สามารถถอดรหัสแทร็กเสียงจากไฟล์นี้ได้');
        }
        const wavBytes = await res.arrayBuffer();
        decodedBuffer = await decodeCtx.decodeAudioData(wavBytes);
      }

      if (!decodedBuffer || !decodedBuffer.length || decodedBuffer.duration <= 0) {
        throw new Error('ไฟล์ไม่มีข้อมูลเสียง');
      }
      return decodedBuffer;
    },
    [isMuted]
  );

  const handleSelectDemoArtwork = useCallback((id: string) => {
    const found = DEMO_ARTWORKS.find((a) => a.id === id);
    if (!found) return;
    if (loadedVideo && !loadedVideo.paused) {
      loadedVideo.pause();
    }
    setMediaType('image');
    setSelectedArtworkId(id);
    setCustomImageName(null);
    setFitMode('center');
    setImageSrc(found.src);
  }, [loadedVideo]);

  const handleUploadImage = useCallback((file: File) => {
    if (customImgUrlRef.current) {
      URL.revokeObjectURL(customImgUrlRef.current);
    }
    if (loadedVideo && !loadedVideo.paused) {
      loadedVideo.pause();
    }
    const url = URL.createObjectURL(file);
    customImgUrlRef.current = url;
    setMediaType('image');
    setSelectedArtworkId('custom');
    setCustomImageName(file.name);
    setImageSrc(url);
  }, [loadedVideo]);

  const handleUploadVideo = useCallback(async (file: File) => {
    setVideoAudioError(null);
    setAudioError(null);

    if (loadedVideo) {
      loadedVideo.pause();
      loadedVideo.removeAttribute('src');
      loadedVideo.load();
    }
    if (customVideoUrlRef.current) {
      URL.revokeObjectURL(customVideoUrlRef.current);
    }

    const url = URL.createObjectURL(file);
    customVideoUrlRef.current = url;
    videoFileRef.current = file;

    try {
      const { video, duration } = await loadVideoElementFromUrl(url);
      setLoadedVideo(video);
      setVideoSrc(url);
      setVideoName(file.name);
      setVideoDuration(duration);
      setMediaType('video');
      setFitMode('cover');

      // If previous video was supplying extracted audio, restore separate track or stay muted on new video
      if (videoAudioMode === 'extract') {
        if (savedSeparateAudioRef.current) {
          const prev = savedSeparateAudioRef.current;
          savedSeparateAudioRef.current = null;
          stopAudioSource();
          audioBufferRef.current = prev.buffer;
          setAudioBufferForRender(prev.buffer);
          setAudioSamples(prev.samples);
          setAudioSampleRate(prev.sampleRate);
          setAudioName(prev.name);
          setIsDemoAudio(prev.isDemo);
        } else {
          loadDemoAudio();
        }
        setVideoAudioMode('mute');
      }
    } catch (err) {
      URL.revokeObjectURL(url);
      if (customVideoUrlRef.current === url) {
        customVideoUrlRef.current = null;
      }
      setVideoAudioError(
        err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์วิดีโอนี้ได้'
      );
    }
  }, [loadDemoAudio, loadedVideo, stopAudioSource, videoAudioMode]);

  const handleChangeVideoAudioMode = useCallback(async (nextMode: VideoAudioMode) => {
    if (nextMode === videoAudioMode) return;
    setVideoAudioError(null);

    if (nextMode === 'mute') {
      setVideoAudioMode('mute');
      stopAudioSource();
      setIsPlaying(false);
      playStateRef.current.isPlaying = false;
      playStateRef.current.offsetSec = 0;
      setCurrentTime(0);
      startTimeRef.current = 0;
      setStartTime(0);
      setCustomDuration(null);

      if (savedSeparateAudioRef.current) {
        const prev = savedSeparateAudioRef.current;
        savedSeparateAudioRef.current = null;
        audioBufferRef.current = prev.buffer;
        setAudioBufferForRender(prev.buffer);
        setAudioSamples(prev.samples);
        setAudioSampleRate(prev.sampleRate);
        setAudioName(prev.name);
        setIsDemoAudio(prev.isDemo);
      } else {
        loadDemoAudio();
      }
      return;
    }

    const vFile = videoFileRef.current;
    if (!vFile) return;

    const snapshot =
      audioSamples && videoAudioMode === 'mute'
        ? {
            samples: audioSamples,
            sampleRate: audioSampleRate,
            buffer: audioBufferForRender,
            name: audioName,
            isDemo: isDemoAudio,
          }
        : null;

    setIsExtractingVideoAudio(true);
    try {
      const decodedBuffer = await decodeMediaFileAudio(vFile);
      if (snapshot) {
        savedSeparateAudioRef.current = snapshot;
      }

      stopAudioSource();
      setIsPlaying(false);
      playStateRef.current.isPlaying = false;
      playStateRef.current.offsetSec = 0;
      setCurrentTime(0);
      startTimeRef.current = 0;
      setStartTime(0);
      setCustomDuration(null);

      const mono = mixAudioBufferToMono(decodedBuffer);
      audioBufferRef.current = decodedBuffer;
      setAudioBufferForRender(decodedBuffer);
      setAudioSamples(mono);
      setAudioSampleRate(decodedBuffer.sampleRate);
      setAudioName(`${vFile.name} (เสียงจากวิดีโอ)`);
      setIsDemoAudio(false);
      setVideoAudioMode('extract');
    } catch {
      setVideoAudioError(
        'ไฟล์วิดีโอนี้ไม่มีแทร็กเสียง หรือเบราว์เซอร์ถอดรหัสไม่ได้ (ใช้งานแบบปิดเสียงคู่กับเพลงแยกได้)'
      );
      setVideoAudioMode('mute');
    } finally {
      setIsExtractingVideoAudio(false);
    }
  }, [audioBufferForRender, audioName, audioSampleRate, audioSamples, decodeMediaFileAudio, isDemoAudio, loadDemoAudio, stopAudioSource, videoAudioMode]);

  const handleUploadAudio = useCallback(async (file: File) => {
    stopAudioSource();
    savedSeparateAudioRef.current = null;
    setVideoAudioMode('mute');
    setVideoAudioError(null);
    setAudioBufferForRender(null);
    audioBufferRef.current = null;
    setAudioSamples(null);
    setDspResult(null);
    setIsPlaying(false);
    playStateRef.current.isPlaying = false;
    playStateRef.current.offsetSec = 0;
    setCurrentTime(0);
    startTimeRef.current = 0;
    setStartTime(0);
    setCustomDuration(null); // Always default to full song length!
    setAudioError(null);
    setIsAnalyzing(true);

    try {
      const decodedBuffer = await decodeMediaFileAudio(file);
      const mono = mixAudioBufferToMono(decodedBuffer);
      audioBufferRef.current = decodedBuffer;
      setAudioBufferForRender(decodedBuffer);
      setAudioSamples(mono);
      setAudioSampleRate(decodedBuffer.sampleRate);
      setAudioName(file.name);
      setIsDemoAudio(false);
    } catch (err) {
      setAudioError(
        err instanceof Error
          ? err.message
          : 'เบราว์เซอร์อ่านไฟล์เสียงนี้ไม่ได้ กรุณาใช้ MP3 หรือ WAV PCM ที่รองรับ'
      );
      setIsAnalyzing(false);
    }
  }, [decodeMediaFileAudio, stopAudioSource]);

  const handleChangeStyle = useCallback((nextStyle: WaveformStyle) => {
    setStyle(nextStyle);
    if (!hasCustomPosRef.current) {
      const def = getDefaultWaveformLayout(nextStyle);
      setWaveformLayout((prev) => ({ ...prev, posX: def.posX, posY: def.posY }));
    }
  }, []);

  const handleChangeTheme = useCallback((nextTheme: ColorThemeKey) => {
    setTheme(nextTheme);
    setColorMix(getThemeColorMix(nextTheme));
  }, []);

  const handleChangeWaveformLayout = useCallback((next: WaveformLayoutConfig) => {
    hasCustomPosRef.current = true;
    setWaveformLayout(next);
  }, []);

  const handleApplyMvPreset = useCallback((preset: MvAestheticPreset) => {
    setShowWaveform(true);
    setStyle(preset.style);
    setTheme(preset.theme);
    setColorMix(getThemeColorMix(preset.theme));
    setBassIntensity(preset.bassIntensity);
    setWaveformLayout((prev) =>
      clampWaveformLayout({
        ...prev,
        animationMode: preset.animationMode,
        smoothness: preset.smoothness,
        trailAmount: preset.trailAmount,
        glowIntensity: preset.glowIntensity,
      })
    );
  }, []);

  const handleResetWaveformLayout = useCallback(() => {
    hasCustomPosRef.current = false;
    setWaveformLayout((prev) => ({
      ...getDefaultWaveformLayout(style),
      animationMode: prev.animationMode ?? 'spectrum',
    }));
  }, [style]);

  const handleClearOverlayVideo = useCallback(() => {
    if (overlayVideoEl) {
      overlayVideoEl.pause();
      overlayVideoEl.removeAttribute('src');
      overlayVideoEl.load();
    }
    if (overlayVideoUrlRef.current) {
      URL.revokeObjectURL(overlayVideoUrlRef.current);
      overlayVideoUrlRef.current = null;
    }
    setOverlayVideoEl(null);
    setOverlayVideoSrc(null);
    setOverlayVideoName(null);
    setOverlayVideoDuration(0);
    setOverlayError(null);
    setOverlayConfig((prev) => ({ ...prev, enabled: false }));
  }, [overlayVideoEl]);

  const handleUploadOverlayVideo = useCallback(
    async (file: File) => {
      setOverlayError(null);
      if (overlayVideoEl) {
        overlayVideoEl.pause();
        overlayVideoEl.removeAttribute('src');
        overlayVideoEl.load();
      }
      if (overlayVideoUrlRef.current) {
        URL.revokeObjectURL(overlayVideoUrlRef.current);
        overlayVideoUrlRef.current = null;
      }

      const url = URL.createObjectURL(file);
      overlayVideoUrlRef.current = url;
      try {
        const { video, duration } = await loadVideoElementFromUrl(url);
        const lower = file.name.toLowerCase();
        const looksAlpha = lower.includes('alpha') || lower.includes('transparent');
        setOverlayVideoEl(video);
        setOverlayVideoSrc(url);
        setOverlayVideoName(file.name);
        setOverlayVideoDuration(duration);
        setOverlayConfig((prev) => ({
          ...prev,
          enabled: true,
          blendMode: looksAlpha ? 'normal' : prev.blendMode === 'normal' ? 'screen' : prev.blendMode,
        }));
      } catch (err) {
        URL.revokeObjectURL(url);
        if (overlayVideoUrlRef.current === url) {
          overlayVideoUrlRef.current = null;
        }
        setOverlayError(
          err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์วิดีโอ 3D Overlay นี้ได้'
        );
      }
    },
    [overlayVideoEl]
  );

  useEffect(() => {
    if (!overlayVideoEl) return;
    const onSeeked = () => {
      if (playStateRef.current.isPlaying || activeTab !== 'studio') return;
      const { bassVal, onsetFlux } = drawFrameAtTime(playStateRef.current.offsetSec);
      setCurrentBassVal(bassVal);
      setCurrentOnsetFlux(onsetFlux);
    };
    overlayVideoEl.addEventListener('seeked', onSeeked);
    return () => {
      overlayVideoEl.removeEventListener('seeked', onSeeked);
    };
  }, [overlayVideoEl, activeTab, drawFrameAtTime]);

  const handleOpenRenderModal = useCallback(() => {
    // Pause live preview playback so export gets full GPU/CPU bandwidth
    if (playStateRef.current.isPlaying) {
      const syncedPos = getSyncedPlaybackPos(playStateRef.current);
      stopAudioSource();
      if (loadedVideo && !loadedVideo.paused) {
        loadedVideo.pause();
      }
      if (overlayVideoEl && !overlayVideoEl.paused) {
        overlayVideoEl.pause();
      }
      playStateRef.current.isPlaying = false;
      playStateRef.current.offsetSec = Math.min(syncedPos, effectiveDuration);
      setIsPlaying(false);
      setCurrentTime(playStateRef.current.offsetSec);
    }
    setIsRenderModalOpen(true);
  }, [effectiveDuration, getSyncedPlaybackPos, loadedVideo, overlayVideoEl, stopAudioSource]);
  const handleCloseRenderModal = useCallback(() => setIsRenderModalOpen(false), []);
  const handleOpenGoogleDrive = useCallback(() => setActiveTab('drive'), []);

  const handleChangeStartTime = useCallback(
    (nextStart: number) => {
      const nextRange = resolveAudioTrimRange(songDuration, nextStart, customDuration);
      startTimeRef.current = nextRange.startTime;
      playStateRef.current.durationSec = nextRange.effectiveDuration;
      setStartTime(nextRange.startTime);
      playStateRef.current.offsetSec = 0;
      setCurrentTime(0);
      if (playStateRef.current.isPlaying) {
        startPlaybackAt(0);
      } else {
        const { bassVal, onsetFlux } = drawFrameAtTime(0);
        setCurrentBassVal(bassVal);
        setCurrentOnsetFlux(onsetFlux);
      }
    },
    [customDuration, drawFrameAtTime, songDuration, startPlaybackAt]
  );

  const workflowDefaults = useMemo(
    () => ({
      ratio,
      style,
      theme,
      bass: bassIntensity,
      fit: fitMode,
      fps,
      layout: waveformLayout,
    }),
    [ratio, style, theme, bassIntensity, fitMode, fps, waveformLayout]
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden metal-canvas-bg text-[#11161E] flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenRenderModal={handleOpenRenderModal}
        isRendering={false}
        canRender={
          !isAnalyzing &&
          (mediaType === 'video' ? Boolean(loadedVideo) : Boolean(loadedImage)) &&
          Boolean(audioSamples)
        }
      />

      <main
        className={`flex-1 min-h-0 w-full max-w-[1440px] mx-auto px-4 sm:px-6 ${
          activeTab === 'studio'
            ? 'py-3 lg:py-3.5 lg:overflow-hidden'
            : 'py-6 lg:overflow-y-auto'
        }`}
      >
        {activeTab === 'studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_520px] xl:grid-cols-[minmax(0,1fr)_560px] gap-4 lg:h-full min-h-0 items-stretch">
            <div className="min-h-0 lg:h-full flex flex-col">
              <StudioStage
                canvasRef={canvasRef}
                ratio={ratio}
                fitMode={fitMode}
                style={style}
                showWaveform={showWaveform}
                theme={theme}
                fps={fps}
                bassIntensity={bassIntensity}
                waveformLayout={waveformLayout}
                isPlaying={isPlaying}
                isMuted={isMuted}
                isAnalyzing={isAnalyzing}
                audioName={audioName}
                currentTime={currentTime}
                duration={effectiveDuration}
                currentBassVal={currentBassVal}
                currentOnsetFlux={currentOnsetFlux}
                totalFrames={Math.max(1, Math.round(effectiveDuration * fps))}
                peakBassFrames={dspResult?.peakBassFrames ?? 0}
                onTogglePlay={handleTogglePlay}
                onRestart={handleRestart}
                onToggleMute={handleToggleMute}
                onSeek={handleSeek}
                onChangeWaveformLayout={handleChangeWaveformLayout}
              />
            </div>

            <div className="min-h-0 lg:h-full flex flex-col">
              <ControlRail
                mediaType={mediaType}
                selectedArtworkId={selectedArtworkId}
                customImageName={customImageName}
                videoName={videoName}
                videoDuration={videoDuration}
                videoLoopMode={videoLoopMode}
                videoSpeed={videoSpeed}
                videoAudioMode={videoAudioMode}
                isExtractingVideoAudio={isExtractingVideoAudio}
                videoAudioError={videoAudioError}
                startTime={clampedStartTime}
                customDuration={customDuration}
                audioName={audioName}
                isDemoAudio={isDemoAudio}
                songDuration={songDuration}
                ratio={ratio}
                fitMode={fitMode}
                style={style}
                showWaveform={showWaveform}
                theme={theme}
                colorMix={colorMix}
                bassIntensity={bassIntensity}
                fps={fps}
                waveformLayout={waveformLayout}
                audioError={audioError}
                onSelectDemoArtwork={handleSelectDemoArtwork}
                onUploadImage={handleUploadImage}
                onUploadVideo={handleUploadVideo}
                onChangeVideoLoopMode={setVideoLoopMode}
                onChangeVideoSpeed={setVideoSpeed}
                onChangeVideoAudioMode={handleChangeVideoAudioMode}
                onChangeStartTime={handleChangeStartTime}
                onChangeCustomDuration={setCustomDuration}
                onUseDemoAudio={loadDemoAudio}
                onUploadAudio={handleUploadAudio}
                onChangeRatio={setRatio}
                onChangeFitMode={setFitMode}
                onChangeStyle={handleChangeStyle}
                onChangeShowWaveform={setShowWaveform}
                onChangeTheme={handleChangeTheme}
                onChangeColorMix={setColorMix}
                onChangeBassIntensity={setBassIntensity}
                onChangeFps={setFps}
                onChangeWaveformLayout={handleChangeWaveformLayout}
                onResetWaveformLayout={handleResetWaveformLayout}
                onApplyMvPreset={handleApplyMvPreset}
                onOpenGoogleDrive={handleOpenGoogleDrive}
                overlayVideoName={overlayVideoName}
                overlayVideoDuration={overlayVideoDuration}
                overlayConfig={overlayConfig}
                overlayError={overlayError}
                onUploadOverlayVideo={handleUploadOverlayVideo}
                onClearOverlayVideo={handleClearOverlayVideo}
                onChangeOverlayConfig={setOverlayConfig}
              />
            </div>
          </div>
        )}

        {activeTab === 'drive' && (
          <GoogleDriveView
            needsAuth={driveNeedsAuth}
            isSigningIn={isDriveSigningIn}
            user={driveUser}
            accessToken={driveAccessToken}
            authError={driveAuthError}
            onSignIn={handleDriveSignIn}
            onSignOut={handleDriveSignOut}
            onRequireReauth={handleDriveRequireReauth}
            onImportToStudio={async (file, kind) => {
              if (kind === 'image') {
                handleUploadImage(file);
              } else if (kind === 'video') {
                await handleUploadVideo(file);
              } else {
                await handleUploadAudio(file);
              }
              setActiveTab('studio');
            }}
            onImportOverlay={async (file) => {
              await handleUploadOverlayVideo(file);
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'code' && <CloudPipelineView defaults={workflowDefaults} />}

        {(activeTab === 'architecture' || activeTab === 'guide') && (
          <ArchitectureGuideView
            mode={activeTab}
            onSwitchToCode={() => setActiveTab('code')}
          />
        )}
      </main>

      <RenderExportModal
        isOpen={isRenderModalOpen}
        onClose={handleCloseRenderModal}
        mediaType={mediaType}
        imageEl={loadedImage}
        videoSrc={videoSrc}
        videoDuration={videoDuration}
        videoLoopMode={videoLoopMode}
        videoSpeed={videoSpeed}
        startTime={clampedStartTime}
        renderDuration={effectiveDuration}
        songDuration={songDuration}
        showWaveform={showWaveform}
        fps={fps}
        audioSamples={audioSamples}
        audioBuffer={audioBufferForRender}
        audioSampleRate={audioSampleRate}
        cachedDsp={dspResult}
        ratio={ratio}
        fitMode={fitMode}
        style={style}
        theme={theme}
        colorMix={colorMix}
        bassIntensity={bassIntensity}
        waveformLayout={waveformLayout}
        overlayVideoSrc={overlayVideoSrc}
        overlayVideoDuration={overlayVideoDuration}
        overlayConfig={overlayConfig}
        driveNeedsAuth={driveNeedsAuth}
        driveAccessToken={driveAccessToken}
        driveIsSigningIn={isDriveSigningIn}
        onDriveSignIn={handleDriveSignIn}
        onDriveRequireReauth={handleDriveRequireReauth}
      />
    </div>
  );
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  if (!isAuthenticated) {
    return <PinLoginGate onAuthenticated={() => setIsAuthenticated(true)} />;
  }

  return <StudioWorkspace />;
}
