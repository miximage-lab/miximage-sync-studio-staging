import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Film,
  HardDrive,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import { DspAnalysisResult, analyzeAudioSamples, sampleDspAtTime } from '../engine/dsp';
import {
  COLAB_GITHUB_NOTEBOOK_URL,
  ColabHealthStatus,
  ColabUnavailableError,
  RenderEngineMode,
  checkColabHealth,
  generateColabNotebookJson,
  getSavedColabUrl,
  getSavedRenderEngineMode,
  renderVideoOnColab,
  saveColabUrl,
  saveRenderEngineMode,
} from '../engine/colabBridge';
import {
  DriveFileItem,
  findDriveFileByExactName,
  uploadBlobToDrive,
} from '../engine/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';
import { isWebCodecsAvailable, exportVideoWithWebCodecs } from '../engine/mp4Encoder';
import {
  ASPECT_RATIOS,
  AspectRatioKey,
  ColorThemeKey,
  FitMode,
  FpsOption,
  MediaInputType,
  Overlay3dConfig,
  VideoLoopMode,
  WaveformColorMix,
  WaveformLayoutConfig,
  WaveformStyle,
  formatTime,
  resolveAudioTrimRange,
} from '../engine/presets';
import {
  createRenderSurface,
  renderStudioFrame,
  updateRenderSurfaceBase,
} from '../engine/renderer';
import {
  LoopBlobFrameSampler,
  createLoopBlobFrameSampler,
  extractVideoLoopFrames,
  loadVideoElementFromUrl,
  mapTimelineToVideoTime,
  seekVideoToTime,
} from '../engine/videoLoop';
import {
  findSupportedRecordingFormat,
  RecordingFormat,
  resolveRecordingFormat,
} from '../engine/recordingFormat';

export interface RenderExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaType?: MediaInputType;
  imageEl: HTMLImageElement | null;
  videoSrc?: string | null;
  videoDuration?: number;
  videoLoopMode?: VideoLoopMode;
  videoSpeed?: number;
  startTime?: number;
  renderDuration?: number;
  songDuration?: number;
  showWaveform?: boolean;
  audioSamples: Float32Array | null;
  audioBuffer: AudioBuffer | null;
  audioSampleRate: number;
  cachedDsp: DspAnalysisResult | null;
  ratio: AspectRatioKey;
  fps: FpsOption;
  fitMode: FitMode;
  style: WaveformStyle;
  theme: ColorThemeKey;
  colorMix: WaveformColorMix;
  bassIntensity: number;
  waveformLayout: WaveformLayoutConfig;
  overlayVideoSrc?: string | null;
  overlayVideoDuration?: number;
  overlayConfig?: Overlay3dConfig;
  driveNeedsAuth?: boolean;
  driveAccessToken?: string | null;
  driveIsSigningIn?: boolean;
  onDriveSignIn?: () => Promise<void>;
  onDriveRequireReauth?: () => void;
}

type RenderStatus = 'idle' | 'rendering' | 'done' | 'error';

function getBrowserRecordingFormat(): RecordingFormat | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  return findSupportedRecordingFormat((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

function getAudioContextConstructor(): typeof AudioContext | null {
  const browserWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext || browserWindow.webkitAudioContext || null;
}

export const RenderExportModal = React.memo<RenderExportModalProps>(({
  isOpen,
  onClose,
  mediaType = 'image',
  imageEl,
  videoSrc = null,
  videoDuration = 10,
  videoLoopMode = 'repeat',
  videoSpeed = 1.0,
  startTime = 0,
  renderDuration,
  songDuration,
  showWaveform = true,
  fps,
  audioSamples,
  audioBuffer,
  audioSampleRate,
  cachedDsp,
  ratio,
  fitMode,
  style,
  theme,
  colorMix,
  bassIntensity,
  waveformLayout,
  overlayVideoSrc = null,
  overlayVideoDuration = 10,
  overlayConfig,
  driveNeedsAuth = true,
  driveAccessToken = null,
  driveIsSigningIn = false,
  onDriveSignIn,
  onDriveRequireReauth,
}) => {
  const [resolutionScale, setResolutionScale] = useState<'1080p' | '720p'>('1080p');
  const [renderFps, setRenderFps] = useState<FpsOption>(fps);
  const [engineMode, setEngineMode] = useState<RenderEngineMode>(() => getSavedRenderEngineMode());
  const [colabUrl, setColabUrl] = useState<string>(() => getSavedColabUrl());
  const [colabHealth, setColabHealth] = useState<ColabHealthStatus | null>(null);
  const [isCheckingColab, setIsCheckingColab] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [colabDirectUrl, setColabDirectUrl] = useState<string | null>(null);
  const [saveToColabDrive, setSaveToColabDrive] = useState<boolean>(true);
  const [colabSavedDrivePath, setColabSavedDrivePath] = useState<string | null>(null);
  const [status, setStatus] = useState<RenderStatus>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoFormat, setVideoFormat] = useState<RecordingFormat | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [driveSavedName, setDriveSavedName] = useState<string | null>(null);
  const [driveSaveError, setDriveSaveError] = useState<string | null>(null);
  const [overwriteCandidate, setOverwriteCandidate] = useState<{
    existing: DriveFileItem;
    fileName: string;
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const renderedBlobRef = useRef<Blob | null>(null);

  const webCodecsAvailable = isWebCodecsAvailable();
  const supportedFallbackFormat = getBrowserRecordingFormat();
  const captureStreamSupported =
    typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  const canExport =
    webCodecsAvailable ||
    (Boolean(supportedFallbackFormat) && captureStreamSupported) ||
    (engineMode === 'colab' && Boolean(colabUrl.trim()));

  const handleChangeEngineMode = useCallback((nextMode: RenderEngineMode) => {
    setEngineMode(nextMode);
    saveRenderEngineMode(nextMode);
  }, []);

  const handleCheckColab = useCallback(
    async (rawInput?: string) => {
      const target = rawInput !== undefined ? rawInput : colabUrl;
      const saved = saveColabUrl(target);
      setColabUrl(saved);
      if (!saved) {
        setColabHealth(null);
        return;
      }
      setIsCheckingColab(true);
      try {
        const res = await checkColabHealth(saved, 5000);
        setColabHealth(res);
      } finally {
        setIsCheckingColab(false);
      }
    },
    [colabUrl]
  );

  const handleDownloadColabNotebook = useCallback(() => {
    const json = generateColabNotebookJson();
    const blob = new Blob([json], { type: 'application/x-ipynb+json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'MixImage_Studio_Colab_GPU.ipynb';
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const fullSongSec = useMemo(() => {
    if (songDuration && songDuration > 0) return songDuration;
    if (cachedDsp?.durationSec && cachedDsp.durationSec > 0) return cachedDsp.durationSec;
    if (audioBuffer?.duration && audioBuffer.duration > 0) return audioBuffer.duration;
    if (audioSamples && audioSampleRate > 0) return audioSamples.length / audioSampleRate;
    return 16;
  }, [songDuration, cachedDsp?.durationSec, audioBuffer?.duration, audioSamples, audioSampleRate]);

  const trimInfo = useMemo(
    () => resolveAudioTrimRange(fullSongSec, startTime, renderDuration ?? null),
    [fullSongSec, startTime, renderDuration]
  );
  const clampedStartTime = trimInfo.startTime;
  const actualSongSec = trimInfo.maxAvailableDuration;

  const [selectedDuration, setSelectedDuration] = useState<number>(() => {
    return trimInfo.effectiveDuration;
  });

  useEffect(() => {
    if (!isOpen) return;
    setSelectedDuration(trimInfo.effectiveDuration);
    setResolutionScale('1080p');
    setRenderFps(fps);
    setFallbackNotice(null);

    const savedUrl = getSavedColabUrl();
    if (savedUrl && engineMode !== 'local') {
      let cancelled = false;
      setIsCheckingColab(true);
      checkColabHealth(savedUrl, 4500)
        .then((res) => {
          if (!cancelled) setColabHealth(res);
        })
        .finally(() => {
          if (!cancelled) setIsCheckingColab(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [isOpen, trimInfo.effectiveDuration, fps, engineMode]);

  if (!isOpen) return null;

  const baseSpec = ASPECT_RATIOS[ratio];
  const scale = resolutionScale === '1080p' ? 1 : 2 / 3;
  const outW = Math.floor((baseSpec.width * scale) / 2) * 2;
  const outH = Math.floor((baseSpec.height * scale) / 2) * 2;

  const handleCancelRender = () => {
    abortControllerRef.current?.abort();
  };

  const handleClose = () => {
    if (status === 'rendering' || isSavingToDrive) return;
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
      setVideoUrl(null);
    }
    renderedBlobRef.current = null;
    setVideoFormat(null);
    setStatus('idle');
    setProgressPct(0);
    setStatusText('');
    setErrorMsg(null);
    setFallbackNotice(null);
    setColabDirectUrl(null);
    setColabSavedDrivePath(null);
    setDriveSavedName(null);
    setDriveSaveError(null);
    setOverwriteCandidate(null);
    onClose();
  };

  const getOutputFileName = (ext: string) =>
    `miximage_${ratio.replace(':', 'x')}_${showWaveform ? style : 'no_wave'}_${renderFps}fps.${ext}`;

  const handleSaveToDrive = async (mode: 'check' | 'new' | 'overwrite' = 'check') => {
    const blob = renderedBlobRef.current;
    if (!blob || !videoFormat) return;
    if (!driveAccessToken) {
      onDriveRequireReauth?.();
      return;
    }

    const baseName = getOutputFileName(videoFormat.extension);
    setIsSavingToDrive(true);
    setDriveSaveError(null);

    try {
      if (mode === 'check') {
        const existing = await findDriveFileByExactName(baseName, driveAccessToken);
        if (existing) {
          setOverwriteCandidate({ existing, fileName: baseName });
          setIsSavingToDrive(false);
          return;
        }
      }

      const finalName =
        mode === 'new'
          ? `miximage_${ratio.replace(':', 'x')}_${Date.now()}.${videoFormat.extension}`
          : baseName;

      const uploaded = await uploadBlobToDrive({
        blob,
        fileName: finalName,
        mimeType: videoFormat.mimeType || blob.type,
        overwriteFileId: mode === 'overwrite' ? overwriteCandidate?.existing.id : undefined,
        accessToken: driveAccessToken,
      });

      setOverwriteCandidate(null);
      setDriveSavedName(uploaded.name);
    } catch (err) {
      if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
        setOverwriteCandidate(null);
        onDriveRequireReauth?.();
      } else {
        setDriveSaveError(
          err instanceof Error ? err.message : 'ไม่สามารถบันทึกลง Google Drive ได้'
        );
      }
    } finally {
      setIsSavingToDrive(false);
    }
  };

  const renderWithMediaRecorderFallback = async (
    renderCanvas: HTMLCanvasElement,
    drawFrameAt: (sec: number) => void | Promise<void>,
    durationSec: number,
    signal: AbortSignal
  ): Promise<{ blob: Blob; format: RecordingFormat }> => {
    if (!supportedFallbackFormat || !captureStreamSupported) {
      throw new Error('เบราว์เซอร์นี้ไม่รองรับการบันทึกวิดีโอทั้ง WebCodecs และ MediaRecorder');
    }
    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) {
      throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Audio API สำหรับรวมเพลงลงในวิดีโอ');
    }

    // Mount canvas inside hidden DOM container so Chrome does not throttle captureStream
    const domMount = document.createElement('div');
    domMount.setAttribute('aria-hidden', 'true');
    Object.assign(domMount.style, {
      position: 'fixed',
      top: '-9999px',
      left: '-9999px',
      width: '2px',
      height: '2px',
      opacity: '0.001',
      pointerEvents: 'none',
      overflow: 'hidden',
    });
    domMount.appendChild(renderCanvas);
    document.body.appendChild(domMount);

    let audioContext: AudioContext | null = null;
    let source: AudioBufferSourceNode | null = null;
    let recordingStream: MediaStream | null = null;
    let frameTimerId: number | null = null;

    try {
      await drawFrameAt(0);
      const canvasStream = renderCanvas.captureStream(renderFps);
      audioContext = new AudioContextConstructor();
      await audioContext.resume();

      const exportAudioBuffer =
        audioBuffer ??
        audioContext.createBuffer(1, audioSamples!.length, audioSampleRate);
      if (!audioBuffer) exportAudioBuffer.getChannelData(0).set(audioSamples!);

      const audioDestination = audioContext.createMediaStreamDestination();
      source = audioContext.createBufferSource();
      source.buffer = exportAudioBuffer;
      source.loop = exportAudioBuffer.duration - clampedStartTime < durationSec;
      source.connect(audioDestination);

      recordingStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioDestination.stream.getAudioTracks(),
      ]);

      const recorder = new MediaRecorder(recordingStream, {
        mimeType: supportedFallbackFormat.mimeType,
        videoBitsPerSecond: resolutionScale === '1080p' ? 8_000_000 : 5_000_000,
        audioBitsPerSecond: 256_000,
      });

      const chunks: Blob[] = [];
      let recorderError: Error | null = null;
      const frameIntervalMs = Math.max(15, Math.round(1000 / renderFps));

      const stopAll = () => {
        if (frameTimerId !== null) {
          clearInterval(frameTimerId);
          frameTimerId = null;
        }
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      const onAbort = () => {
        recorderError = new Error('RENDER_ABORTED');
        stopAll();
      };
      signal.addEventListener('abort', onAbort);

      try {
        const recordedBlob = await new Promise<Blob>((resolve, reject) => {
          recorder.ondataavailable = (event: BlobEvent) => {
            if (event.data.size > 0) chunks.push(event.data);
          };
          recorder.onerror = () => {
            recorderError = new Error('MediaRecorder เกิดข้อผิดพลาดระหว่างบันทึกวิดีโอ');
            stopAll();
          };
          recorder.onstop = () => {
            if (frameTimerId !== null) {
              clearInterval(frameTimerId);
              frameTimerId = null;
            }
            if (recorderError) {
              reject(recorderError);
              return;
            }
            const actualFormat = resolveRecordingFormat(
              recorder.mimeType,
              supportedFallbackFormat
            );
            if (!actualFormat) {
              reject(new Error('เบราว์เซอร์รายงานชนิดไฟล์วิดีโอที่ไม่รู้จัก'));
              return;
            }
            const blob = new Blob(chunks, {
              type: actualFormat.mimeType || supportedFallbackFormat.mimeType,
            });
            if (blob.size === 0) {
              reject(new Error('เบราว์เซอร์ไม่ได้สร้างข้อมูลวิดีโอ'));
              return;
            }
            resolve(blob);
          };

          recorder.onstart = () => {
            const startedAtPerf = performance.now();
            const startedAtCtx = audioContext!.currentTime;
            source!.start(startedAtCtx, clampedStartTime, durationSec);
            setStatusText(
              `กำลังบันทึก Real-Time Fallback ${outW}×${outH} px (${formatTime(durationSec)})...`
            );

            frameTimerId = window.setInterval(() => {
              if (recorder.state === 'inactive') return;
              const wallElapsed = (performance.now() - startedAtPerf) / 1000;
              const audioElapsed = audioContext!.currentTime - startedAtCtx;
              const elapsed =
                audioContext!.state === 'running' && Math.abs(audioElapsed - wallElapsed) < 0.8
                  ? Math.max(0, audioElapsed)
                  : wallElapsed;

              drawFrameAt(Math.min(elapsed, durationSec));
              setProgressPct(Math.min(99, Math.floor((elapsed / durationSec) * 100)));

              if (elapsed >= durationSec) {
                drawFrameAt(durationSec);
                stopAll();
              }
            }, frameIntervalMs);
          };

          recorder.start(1000);
        });

        const actualFormat =
          resolveRecordingFormat(recorder.mimeType, supportedFallbackFormat) ??
          supportedFallbackFormat;
        return { blob: recordedBlob, format: actualFormat };
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    } finally {
      if (frameTimerId !== null) clearInterval(frameTimerId);
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // ignore
        }
      }
      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close().catch(() => {});
      }
      if (recordingStream) {
        recordingStream.getTracks().forEach((track) => track.stop());
      }
      domMount.remove();
    }
  };

  const handleStartRender = async () => {
    const hasVisualMedia = mediaType === 'video' ? Boolean(videoSrc) : Boolean(imageEl);
    if (!hasVisualMedia || !audioSamples) {
      setErrorMsg('กรุณาเลือกรูปภาพหรือวิดีโอ และไฟล์เสียงก่อนเริ่มเรนเดอร์');
      setStatus('error');
      return;
    }

    const durationSec = selectedDuration > 0 ? selectedDuration : actualSongSec;
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      setErrorMsg('ไฟล์เสียงไม่มีความยาวที่ใช้เรนเดอร์ได้');
      setStatus('error');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let loopSampler: LoopBlobFrameSampler | null = null;
    let exportVideoEl: HTMLVideoElement | null = null;
    let extractedBlobs: Blob[] | null = null;
    let overlaySampler: LoopBlobFrameSampler | null = null;
    let exportOverlayEl: HTMLVideoElement | null = null;
    let extractedOverlayBlobs: Blob[] | null = null;

    try {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
        setVideoUrl(null);
      }
      renderedBlobRef.current = null;
      setDriveSavedName(null);
      setDriveSaveError(null);
      setOverwriteCandidate(null);
      setVideoFormat(null);
      setErrorMsg(null);
      setFallbackNotice(null);
      setColabDirectUrl(null);
      setColabSavedDrivePath(null);
      setStatus('rendering');
      setProgressPct(0);
      setStatusText('กำลังเตรียมข้อมูลคลื่นความถี่เบสและตัวเข้ารหัส MP4...');

      const isOverlayActive = Boolean(
        overlayConfig?.enabled && overlayVideoSrc && overlayConfig.opacity > 0.005
      );
      const isAlphaOverlay = Boolean(isOverlayActive && overlayConfig?.blendMode === 'normal');
      const normalizedColab = saveColabUrl(colabUrl);
      const shouldTryColab =
        !isAlphaOverlay &&
        (engineMode === 'colab' || (engineMode === 'auto' && Boolean(normalizedColab)));

      if (isAlphaOverlay && engineMode !== 'local') {
        setFallbackNotice(
          'เปิดใช้ 3D Overlay พื้นใส (WebM Alpha) อยู่ — ระบบใช้ WebCodecs บนเครื่องเพื่อรักษาความโปร่งใสให้ตรงพรีวิว 100%'
        );
      }

      if (shouldTryColab) {
        if (!normalizedColab) {
          throw new Error(
            'กรุณาวางลิงก์ Colab GPU (https://xxxx.trycloudflare.com) หรือสลับเป็นโหมด "อัตโนมัติ / บนเครื่อง"'
          );
        }

        try {
          setStatusText('กำลังเชื่อมต่อ Google Colab GPU...');
          const canBlendOvOnColab =
            isOverlayActive &&
            overlayConfig &&
            (overlayConfig.blendMode === 'screen' || overlayConfig.blendMode === 'lighter');
          const outFileName = getOutputFileName('mp4');
          const colabRes = await renderVideoOnColab({
            colabUrl: normalizedColab,
            payload: {
              width: outW,
              height: outH,
              fps: renderFps,
              ratio,
              fitMode,
              mediaType,
              videoLoopMode,
              videoSpeed,
              style,
              theme,
              colorMix,
              bassIntensity,
              showWaveform,
              waveformLayout,
              durationSec,
              saveToDrive: Boolean(saveToColabDrive && colabHealth?.driveMounted),
              outputFileName: outFileName,
              ...(canBlendOvOnColab && overlayConfig
                ? {
                    overlayBlendMode: overlayConfig.blendMode as 'screen' | 'lighter',
                    overlayOpacity: overlayConfig.opacity,
                    overlayScale: overlayConfig.scale,
                    overlaySpeed: overlayConfig.speed,
                    overlayLoopMode: overlayConfig.loopMode,
                    overlayFitMode: overlayConfig.fitMode,
                  }
                : {}),
            },
            imageEl,
            videoSrc,
            overlayVideoSrc: canBlendOvOnColab ? overlayVideoSrc : null,
            audioSamples,
            audioBuffer,
            audioSampleRate,
            startTimeSec: clampedStartTime,
            signal: controller.signal,
            onProgress: (info) => {
              setProgressPct(info.pct);
              if (info.directDownloadUrl) {
                setColabDirectUrl(info.directDownloadUrl);
              }
              if (info.pct >= 90) {
                setStatusText(`☁️ ${info.message}`);
                return;
              }
              const speedPart =
                info.renderFps > 0
                  ? ` · ${info.renderFps.toFixed(0)} fps${
                      info.etaSec > 0 ? ` · เหลือ ~${Math.ceil(info.etaSec)} วิ` : ''
                    }`
                  : '';
              setStatusText(
                info.frame > 0
                  ? `☁️ Colab ${info.gpu} (${info.encoder}${speedPart}) เฟรม ${info.frame.toLocaleString()} / ${info.totalFrames.toLocaleString()}`
                  : `☁️ ${info.message}`
              );
            },
          });

          const mp4Format: RecordingFormat = {
            mimeType: 'video/mp4',
            extension: 'mp4',
            label: 'MP4',
          };
          if (colabRes.directDownloadUrl) {
            setColabDirectUrl(colabRes.directDownloadUrl);
          }
          if (colabRes.driveSaved && colabRes.drivePath) {
            setColabSavedDrivePath(colabRes.drivePath);
          }
          if (colabRes.blob) {
            const url = URL.createObjectURL(colabRes.blob);
            renderedBlobRef.current = colabRes.blob;
            setVideoUrl(url);
          } else {
            renderedBlobRef.current = null;
            setVideoUrl(null);
          }
          setVideoFormat(mp4Format);
          setProgressPct(100);
          setStatus('done');
          setStatusText(
            colabRes.driveSaved
              ? `💾 เรนเดอร์ด้วย Colab ${colabRes.gpu} (${colabRes.encoder}) และเซฟตรงลง Google Drive สำเร็จ!`
              : `☁️ เรนเดอร์ด้วย Colab ${colabRes.gpu} (${colabRes.encoder}) ความยาว ${formatTime(durationSec)} เสร็จสมบูรณ์!`
          );
          return;
        } catch (colabErr) {
          if (colabErr instanceof Error && colabErr.message === 'RENDER_ABORTED') {
            throw colabErr;
          }
          if (engineMode === 'auto' && colabErr instanceof ColabUnavailableError) {
            setColabHealth({
              ok: false,
              gpu: '',
              encoder: '',
              cuda: false,
              error: colabErr.message,
            });
            setFallbackNotice(
              `Colab GPU ไม่พร้อมใช้งาน/โควตาหมด (${colabErr.message}) — สลับมาเรนเดอร์บนเครื่องอัตโนมัติแล้ว`
            );
            setProgressPct(0);
            setStatusText('สลับมาเรนเดอร์บนเครื่องด้วย WebCodecs อัตโนมัติ...');
          } else {
            throw colabErr;
          }
        }
      }

      // Reuse cached DSP directly (sampleDspAtTime performs smooth Hermite interpolation across any FPS)
      const dsp: DspAnalysisResult =
        cachedDsp && cachedDsp.totalFrames > 0
          ? cachedDsp
          : analyzeAudioSamples(audioSamples, audioSampleRate, renderFps, 64);

      if (dsp.totalFrames <= 0) {
        throw new Error('ไฟล์เสียงไม่มีความยาวที่ใช้เรนเดอร์ได้');
      }

      let surface;
      let activeVideoDur = Math.max(0.1, videoDuration);

      if (mediaType === 'video' && videoSrc) {
        const blank = document.createElement('canvas');
        blank.width = outW;
        blank.height = outH;
        surface = createRenderSurface(blank, outW, outH, fitMode);

        if (activeVideoDur <= 30) {
          setStatusText('กำลังเตรียมเฟรมวิดีโอลูปบนเครื่อง (0%)...');
          const cache = await extractVideoLoopFrames({
            videoUrl: videoSrc,
            fps: renderFps,
            maxDim: Math.max(outW, outH),
            quality: 0.92,
            signal: controller.signal,
            onProgress: (pct) => {
              setProgressPct(Math.round(pct * 0.15));
              setStatusText(`กำลังเตรียมเฟรมวิดีโอลูปบนเครื่อง (${pct}%)...`);
            },
          });
          activeVideoDur = cache.duration;
          extractedBlobs = cache.blobs;
          loopSampler = createLoopBlobFrameSampler(cache);
        } else {
          setStatusText('กำลังโหลดวิดีโอต้นฉบับสำหรับเรนเดอร์ทีละเฟรม...');
          const loaded = await loadVideoElementFromUrl(videoSrc);
          exportVideoEl = loaded.video;
          activeVideoDur = loaded.duration;
        }
      } else {
        surface = createRenderSurface(imageEl!, outW, outH, fitMode);
      }

      // Prepare optional 3D Overlay loop frames (keep raw video element for WebM Alpha!)
      let activeOverlayDur = Math.max(0.1, overlayVideoDuration);
      if (isOverlayActive && overlayVideoSrc && overlayConfig) {
        const needsAlphaChannel = overlayConfig.blendMode === 'normal';
        if (!needsAlphaChannel && activeOverlayDur <= 20) {
          setStatusText('กำลังเตรียมเฟรม 3D Overlay Loop (0%)...');
          const ovCache = await extractVideoLoopFrames({
            videoUrl: overlayVideoSrc,
            fps: renderFps,
            maxDim: Math.max(outW, outH),
            quality: 0.9,
            signal: controller.signal,
            onProgress: (pct) => {
              setStatusText(`กำลังเตรียมเฟรม 3D Overlay Loop (${pct}%)...`);
            },
          });
          activeOverlayDur = ovCache.duration;
          extractedOverlayBlobs = ovCache.blobs;
          overlaySampler = createLoopBlobFrameSampler(ovCache);
        } else {
          setStatusText('กำลังโหลดคลิป 3D Overlay (รองรับพื้นใส Alpha)...');
          const loadedOv = await loadVideoElementFromUrl(overlayVideoSrc);
          exportOverlayEl = loadedOv.video;
          activeOverlayDur = loadedOv.duration;
        }
      }

      const renderCanvas = document.createElement('canvas');
      renderCanvas.width = outW;
      renderCanvas.height = outH;
      const renderCtx = renderCanvas.getContext('2d', { alpha: false });
      if (!renderCtx) throw new Error('สร้าง Canvas สำหรับเรนเดอร์ไม่สำเร็จ');

      const specCol = new Float32Array(64);
      const specTrailFar = new Float32Array(64);
      const specTrailNear = new Float32Array(64);
      const animMode = waveformLayout.animationMode ?? 'spectrum';
      const trailAmt = waveformLayout.trailAmount ?? 0.4;
      const renderFrameAt = (
        sec: number,
        ovInput?: { source: CanvasImageSource; srcW: number; srcH: number }
      ) => {
        const songPos = clampedStartTime + sec;
        const audioSec =
          songPos <= dsp.durationSec ? songPos : songPos % (dsp.durationSec || 16);
        const { bassVal, onsetFlux, exactFrame, progress } = sampleDspAtTime(
          dsp,
          audioSec,
          specCol,
          animMode,
          clampedStartTime,
          durationSec
        );

        let trailSpecs;
        if (showWaveform && trailAmt > 0.02) {
          const tFar = Math.max(0, audioSec - 0.066);
          const tNear = Math.max(0, audioSec - 0.033);
          sampleDspAtTime(dsp, tFar, specTrailFar, animMode, clampedStartTime, durationSec);
          sampleDspAtTime(dsp, tNear, specTrailNear, animMode, clampedStartTime, durationSec);
          trailSpecs = [
            { spec: specTrailFar, timeSec: tFar, alpha: 0.16 },
            { spec: specTrailNear, timeSec: tNear, alpha: 0.30 },
          ];
        }

        renderStudioFrame(
          renderCtx,
          surface,
          specCol,
          bassVal,
          style,
          theme,
          bassIntensity,
          exactFrame,
          waveformLayout,
          onsetFlux,
          colorMix,
          showWaveform,
          progress,
          audioSec,
          trailSpecs,
          ovInput && overlayConfig
            ? {
                source: ovInput.source,
                srcW: ovInput.srcW,
                srcH: ovInput.srcH,
                config: overlayConfig,
              }
            : undefined
        );
      };
      const drawFrameAt = (sec: number): void | Promise<void> => {
        if (mediaType !== 'video' && !isOverlayActive) {
          renderFrameAt(sec);
          return;
        }

        return (async () => {
          if (mediaType === 'video') {
            const { videoTime } = mapTimelineToVideoTime(
              sec,
              activeVideoDur,
              videoLoopMode,
              videoSpeed
            );
            if (loopSampler) {
              const bitmap = await loopSampler.getBitmapAtVideoTime(videoTime);
              updateRenderSurfaceBase(surface, bitmap, bitmap.width, bitmap.height, fitMode);
            } else if (exportVideoEl) {
              await seekVideoToTime(exportVideoEl, videoTime);
              updateRenderSurfaceBase(
                surface,
                exportVideoEl,
                exportVideoEl.videoWidth || outW,
                exportVideoEl.videoHeight || outH,
                fitMode
              );
            }
          }

          let ovInput: { source: CanvasImageSource; srcW: number; srcH: number } | undefined;
          if (isOverlayActive && overlayConfig) {
            const { videoTime: ovTime } = mapTimelineToVideoTime(
              sec,
              activeOverlayDur,
              overlayConfig.loopMode,
              overlayConfig.speed
            );
            if (overlaySampler) {
              const ovBmp = await overlaySampler.getBitmapAtVideoTime(ovTime);
              ovInput = { source: ovBmp, srcW: ovBmp.width, srcH: ovBmp.height };
            } else if (exportOverlayEl) {
              await seekVideoToTime(exportOverlayEl, ovTime);
              ovInput = {
                source: exportOverlayEl,
                srcW: exportOverlayEl.videoWidth || outW,
                srcH: exportOverlayEl.videoHeight || outH,
              };
            }
          }

          renderFrameAt(sec, ovInput);
        })();
      };

      const videoBitrate = resolutionScale === '1080p' ? 8_000_000 : 5_000_000;
      let outputBlob: Blob;
      let outputFormat: RecordingFormat;

      const progressOffset = loopSampler ? 15 : 0;
      const progressScale = (100 - progressOffset) / 100;

      try {
        outputBlob = await exportVideoWithWebCodecs({
          width: outW,
          height: outH,
          fps: renderFps,
          videoBitrate,
          startTimeSec: clampedStartTime,
          durationSec,
          audioSamples,
          audioBuffer,
          audioSampleRate,
          renderCanvas,
          drawFrameAt,
          signal: controller.signal,
          onProgress: (pct, curFrame, totFrames, info) => {
            setProgressPct(Math.min(100, Math.round(progressOffset + pct * progressScale)));
            if (curFrame >= totFrames && pct === 98) {
              setStatusText('ประมวลผลครบทุกเฟรมแล้ว กำลังปิดไฟล์ MP4...');
            } else if (curFrame >= totFrames && pct === 99) {
              setStatusText('กำลังเตรียมไฟล์ MP4 สำหรับดาวน์โหลด...');
            } else {
              const accelLabel =
                info?.hardwareAcceleration === 'prefer-hardware' ? 'GPU' : 'CPU';
              const speedPart =
                info && info.renderFps > 0
                  ? ` (${accelLabel} · ${info.renderFps.toFixed(0)} fps${
                      info.etaSec > 0 ? ` · เหลือ ~${Math.ceil(info.etaSec)} วิ` : ''
                    })`
                  : ` (${accelLabel})`;
              setStatusText(
                `⚡ เรนเดอร์บนเครื่อง${speedPart} เฟรม ${curFrame.toLocaleString()} / ${totFrames.toLocaleString()}`
              );
            }
          },
        });
        outputFormat = {
          mimeType: 'video/mp4',
          extension: 'mp4',
          label: 'MP4',
        };
      } catch (err) {
        if (err instanceof Error && err.message === 'RENDER_ABORTED') {
          throw err;
        }
        // Only fallback to MediaRecorder if WebCodecs is unsupported
        if (err instanceof Error && err.message === 'WEBCODECS_UNSUPPORTED') {
          const fallbackRes = await renderWithMediaRecorderFallback(
            renderCanvas,
            drawFrameAt,
            durationSec,
            controller.signal
          );
          outputBlob = fallbackRes.blob;
          outputFormat = fallbackRes.format;
        } else {
          throw err;
        }
      }

      const url = URL.createObjectURL(outputBlob);
      renderedBlobRef.current = outputBlob;
      setVideoUrl(url);
      setVideoFormat(outputFormat);
      setProgressPct(100);
      setStatus('done');
      setStatusText(
        `เรนเดอร์วิดีโอ .${outputFormat.extension.toUpperCase()} ความยาว ${formatTime(durationSec)} เสร็จสมบูรณ์!`
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'RENDER_ABORTED') {
        setStatus('idle');
        setProgressPct(0);
        setStatusText('');
        setErrorMsg(null);
      } else {
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างเรนเดอร์');
      }
    } finally {
      loopSampler?.dispose();
      overlaySampler?.dispose();
      if (extractedBlobs) {
        extractedBlobs.length = 0;
      }
      if (extractedOverlayBlobs) {
        extractedOverlayBlobs.length = 0;
      }
      if (exportVideoEl) {
        exportVideoEl.pause();
        exportVideoEl.removeAttribute('src');
        exportVideoEl.load();
      }
      if (exportOverlayEl) {
        exportOverlayEl.pause();
        exportOverlayEl.removeAttribute('src');
        exportOverlayEl.load();
      }
      abortControllerRef.current = null;
    }
  };

  const isBusy = status === 'rendering';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="metal-panel-3d rounded-[28px] max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-500/35">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl metal-well-3d flex items-center justify-center text-engraved">
              <Film className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="export-modal-title" className="text-sm font-bold text-engraved">
                ส่งออกวิดีโอ {webCodecsAvailable ? '.MP4 (Offline Fast Render)' : supportedFallbackFormat ? `.${supportedFallbackFormat.extension.toUpperCase()}` : ''}
              </h2>
              <p className="text-[11px] text-engraved-sub font-medium">
                เรนเดอร์คลื่นเสียงเพลง ({formatTime(selectedDuration)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isBusy}
            aria-label="ปิดหน้าต่างส่งออกวิดีโอ"
            className="p-2 rounded-xl metal-btn-3d disabled:opacity-40 transition-all"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          <div
            className={`p-3 rounded-xl text-xs leading-relaxed font-medium ${
              !canExport
                ? 'bg-amber-200/75 border border-amber-700/45 text-amber-950'
                : 'metal-well-3d text-engraved'
            }`}
          >
            {!canExport
              ? 'เบราว์เซอร์นี้ไม่รองรับการสร้างไฟล์วิดีโอในหน้าเว็บ'
              : engineMode === 'auto'
                ? '⚡ โหมด Hybrid อัตโนมัติ: ใช้ Google Colab GPU (L4/T4/A100) เมื่อเชื่อมต่อไว้ และสลับมาเรนเดอร์บนเครื่องด้วย WebCodecs ทันทีเมื่อโควตาหมด'
                : engineMode === 'colab'
                  ? '☁️ โหมด Colab GPU: ส่งงานไปเรนเดอร์บน Google Colab GPU โดยตรง (แนะนำ L4 เพื่อใช้ NVENC เร็วสุดและประหยัดโควตา)'
                  : webCodecsAvailable
                    ? '⚡ โหมดบนเครื่อง: ประมวลผล 100% ด้วย WebCodecs H.264/MP4 (GPU Hardware Accel) เรนเดอร์ตรงทุกเฟรม'
                    : 'เบราว์เซอร์นี้ใช้โหมดสร้างวิดีโอในเครื่องโดยตรง (แนะนำ Chrome/Edge สำหรับ WebCodecs)'}
          </div>

          {(status === 'idle' || status === 'error') && (
            <div className="metal-well-3d rounded-2xl p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-engraved flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>โหมดตัวเร่งเรนเดอร์ (Colab GPU ↔ บนเครื่อง)</span>
                </span>
                {engineMode !== 'local' && colabHealth && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      colabHealth.ok
                        ? 'bg-emerald-200/80 text-emerald-950 border border-emerald-600/40'
                        : 'bg-amber-200/80 text-amber-950 border border-amber-600/40'
                    }`}
                  >
                    {colabHealth.ok
                      ? `🟢 ${colabHealth.gpu} (${colabHealth.encoder})${colabHealth.driveMounted ? ' · 💾 Drive' : ''}`
                      : '⚪ Colab ออฟไลน์'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleChangeEngineMode('auto')}
                  aria-pressed={engineMode === 'auto'}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
                    engineMode === 'auto' ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <Zap className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>อัตโนมัติ</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeEngineMode('colab')}
                  aria-pressed={engineMode === 'colab'}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
                    engineMode === 'colab' ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <Cloud className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Colab GPU</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeEngineMode('local')}
                  aria-pressed={engineMode === 'local'}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
                    engineMode === 'local' ? 'metal-btn-active' : 'metal-btn-3d'
                  }`}
                >
                  <Cpu className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>บนเครื่อง</span>
                </button>
              </div>

              {engineMode !== 'local' && (
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      aria-label="ลิงก์ Colab GPU Server"
                      placeholder="วางลิงก์ https://xxxx.trycloudflare.com จาก Colab"
                      value={colabUrl}
                      onChange={(e) => {
                        setColabUrl(e.target.value);
                        setColabHealth(null);
                      }}
                      onBlur={() => {
                        const saved = saveColabUrl(colabUrl);
                        setColabUrl(saved);
                      }}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white/65 border border-slate-500/40 text-xs font-mono text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleCheckColab()}
                      disabled={isCheckingColab || !colabUrl.trim()}
                      className="px-2.5 py-1.5 rounded-xl metal-btn-3d text-[11px] font-bold shrink-0 inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isCheckingColab ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>ทดสอบ</span>
                    </button>
                  </div>

                  {colabHealth && !colabHealth.ok && (
                    <p className="text-[11px] text-amber-950 font-medium">
                      ⚠️ {colabHealth.error}
                      {engineMode === 'auto'
                        ? ' — หากกดเรนเดอร์ตอนนี้ ระบบจะสลับมาใช้บนเครื่องให้อัตโนมัติ'
                        : ''}
                    </p>
                  )}

                  {colabHealth?.ok && colabHealth.driveMounted && (
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-engraved cursor-pointer select-none px-1">
                      <input
                        type="checkbox"
                        checked={saveToColabDrive}
                        onChange={(e) => setSaveToColabDrive(e.target.checked)}
                        className="accent-slate-900 rounded"
                      />
                      <span>
                        💾 เซฟไฟล์ .MP4 ตรงลง Google Drive (
                        <span className="font-mono text-[10.5px]">MyDrive/MixImage_3D_Renders</span>
                        ) — ไม่ต้องโหลดผ่าน Tunnel
                      </span>
                    </label>
                  )}

                  {!colabUrl.trim() && engineMode === 'auto' && (
                    <p className="text-[11px] text-engraved-sub">
                      ยังไม่เชื่อม Colab → กดเรนเดอร์ได้ทันทีบนเครื่อง หรือกดปุ่มด้านล่างเพื่อเปิด Colab GPU
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={COLAB_GITHUB_NOTEBOOK_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl metal-btn-active text-[11px] font-bold transition-all"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      <span>เปิด Google Colab GPU (1 คลิก)</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleDownloadColabNotebook}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl metal-btn-3d text-[11px] font-semibold transition-all"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      <span>ดาวน์โหลด .ipynb</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-engraved-sub leading-relaxed">
                    💡 แนะนำเลือก Runtime: <strong>L4 GPU</strong> (มี NVENC เร็วสุด + ประหยัดโควตากว่า A100 ~5 เท่า) หรือใช้ T4 / A100 ได้อัตโนมัติ — รันเซลล์เดียวแล้วนำลิงก์มาวาง
                  </p>
                </div>
              )}
            </div>
          )}

          {fallbackNotice && (
            <div
              role="status"
              className="text-xs font-semibold text-amber-950 bg-amber-200/80 border border-amber-600/50 rounded-xl px-3 py-2"
            >
              🔄 {fallbackNotice}
            </div>
          )}

          {status === 'idle' && (
            <div className="flex flex-col gap-3">
              {/* Duration selection section */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-engraved">
                    ความยาววิดีโอที่จะเรนเดอร์:
                  </span>
                  <span className="font-mono text-engraved font-bold text-xs tabular-nums">
                    {formatTime(selectedDuration)} ({selectedDuration.toFixed(1)} วินาที)
                  </span>
                </div>

                {/* Preset Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDuration(actualSongSec)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                      Math.abs(selectedDuration - actualSongSec) < 0.2
                        ? 'metal-btn-active'
                        : 'metal-btn-3d'
                    }`}
                  >
                    🎵 เต็มเพลง ({formatTime(actualSongSec)})
                  </button>

                  {actualSongSec >= 15 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDuration(15)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                        Math.abs(selectedDuration - 15) < 0.2
                          ? 'metal-btn-active'
                          : 'metal-btn-3d'
                      }`}
                    >
                      15 วิ
                    </button>
                  )}

                  {actualSongSec >= 30 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDuration(30)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                        Math.abs(selectedDuration - 30) < 0.2
                          ? 'metal-btn-active'
                          : 'metal-btn-3d'
                      }`}
                    >
                      30 วิ
                    </button>
                  )}

                  {actualSongSec >= 60 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDuration(60)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                        Math.abs(selectedDuration - 60) < 0.2
                          ? 'metal-btn-active'
                          : 'metal-btn-3d'
                      }`}
                    >
                      60 วิ (1 นาที)
                    </button>
                  )}
                </div>

                {/* Duration Slider & Number */}
                <div className="flex items-center gap-2.5">
                  <input
                    type="range"
                    aria-label="ปรับความยาวคลิปที่จะส่งออก"
                    min={1}
                    max={Math.max(1, actualSongSec)}
                    step={0.5}
                    value={selectedDuration}
                    onChange={(e) => setSelectedDuration(parseFloat(e.target.value))}
                    className="flex-1 h-1.5 bg-slate-500/45 rounded-lg appearance-none cursor-pointer accent-slate-900"
                  />
                  <input
                    type="number"
                    aria-label="ความยาวเป็นวินาที"
                    min={1}
                    max={Math.max(1, Number(actualSongSec.toFixed(1)))}
                    step={0.5}
                    value={Number(selectedDuration.toFixed(1))}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) {
                        setSelectedDuration(Math.max(1, Math.min(v, actualSongSec)));
                      }
                    }}
                    className="w-16 px-1.5 py-0.5 rounded-lg metal-well-3d text-right font-mono font-bold text-engraved text-xs focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Resolution selection */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-500/35">
                <span className="text-xs font-bold text-engraved">
                  เลือกความละเอียดในการส่งออก
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setResolutionScale('1080p')}
                    aria-pressed={resolutionScale === '1080p'}
                    className={`px-3 py-2.5 rounded-2xl text-left transition-all ${
                      resolutionScale === '1080p' ? 'metal-btn-active' : 'metal-btn-3d'
                    }`}
                  >
                    <div className="text-xs font-bold">1080p Full HD (ต้นฉบับ)</div>
                    <div
                      className={`text-[11px] font-mono mt-0.5 ${
                        resolutionScale === '1080p' ? 'text-slate-300' : 'text-engraved-sub'
                      }`}
                    >
                      {baseSpec.width} × {baseSpec.height} px
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResolutionScale('720p')}
                    aria-pressed={resolutionScale === '720p'}
                    className={`px-3 py-2.5 rounded-2xl text-left transition-all ${
                      resolutionScale === '720p' ? 'metal-btn-active' : 'metal-btn-3d'
                    }`}
                  >
                    <div className="text-xs font-bold">720p Fast Render</div>
                    <div
                      className={`text-[11px] font-mono mt-0.5 ${
                        resolutionScale === '720p' ? 'text-slate-300' : 'text-engraved-sub'
                      }`}
                    >
                      เรนเดอร์เร็วขึ้น เหมาะกับคลิปยาว
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-slate-500/35">
                <span className="text-xs font-bold text-engraved">FPS สำหรับไฟล์ที่ส่งออก</span>
                <div className="grid grid-cols-2 gap-2.5">
                  {([30, 60] as FpsOption[]).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setRenderFps(option)}
                      aria-pressed={renderFps === option}
                      className={`px-3 py-2 rounded-2xl text-left transition-all ${
                        renderFps === option ? 'metal-btn-active' : 'metal-btn-3d'
                      }`}
                    >
                      <div className="text-xs font-bold">
                        {option} FPS {option === 30 ? '(ส่งออกเร็ว)' : '(ลื่นพิเศษ)'}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-engraved-sub">
                  คลิปนี้จะสร้างประมาณ {Math.max(1, Math.round(selectedDuration * renderFps)).toLocaleString()} เฟรม
                </p>
              </div>
            </div>
          )}

          <div className="metal-well-3d rounded-2xl p-3.5 text-xs text-engraved font-medium flex flex-wrap gap-x-4 gap-y-1.5 font-mono tabular-nums">
            <span>
              สื่อ:{' '}
              {mediaType === 'video'
                ? `วิดีโอลูป (${videoLoopMode === 'pingpong' ? 'ไป-กลับ' : 'วนซ้ำ'} ${videoSpeed.toFixed(2).replace(/\.00$/, '')}x)`
                : 'ภาพนิ่ง'}
            </span>
            <span>อัตราส่วน: {ratio}</span>
            <span>จัดวาง: {fitMode}</span>
            <span>ขนาด: {outW}×{outH} px</span>
            <span>FPS: {renderFps}</span>
            <span>คลื่น: {showWaveform ? style : 'ไม่ใส่ (ปิด)'}</span>
            {showWaveform && (
              <span>
                เคลื่อนไหว:{' '}
                {(waveformLayout.animationMode ?? 'spectrum') === 'recorder'
                  ? 'Recorder-style'
                  : (waveformLayout.animationMode ?? 'spectrum') === 'timeline'
                    ? 'Timeline'
                    : 'Spectrum'}
              </span>
            )}
            {showWaveform && (
              <span>
                กว้าง×สูง: {Math.round((waveformLayout.scaleX ?? waveformLayout.scale) * 100)}%×
                {Math.round((waveformLayout.scaleY ?? waveformLayout.scale) * 100)}%
              </span>
            )}
            <span>เริ่ม: {formatTime(clampedStartTime)}</span>
            <span>ความยาว: {formatTime(selectedDuration)}</span>
            <span>เบส: {bassIntensity > 0 ? `${bassIntensity.toFixed(1)}x` : 'ไม่ใส่ (ปิดสั่น)'}</span>
          </div>

          {(isBusy || status === 'done') && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="text-engraved font-semibold truncate">{statusText}</span>
                <span className="font-mono tabular-nums font-bold text-engraved shrink-0">
                  {progressPct}%
                </span>
              </div>
              <div className="w-full h-2.5 metal-well-3d rounded-full overflow-hidden p-[1px]">
                <div
                  className="h-full bg-slate-900 rounded-full transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {isBusy && colabDirectUrl && (
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-engraved-sub">
                  <span>เรนเดอร์เสร็จบน Colab แล้ว — หากรับไฟล์ช้าสามารถกดโหลดตรงได้เลย:</span>
                  <a
                    href={colabDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={getOutputFileName('mp4')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg metal-btn-3d text-engraved font-bold shrink-0"
                  >
                    <Download className="w-3 h-3" aria-hidden="true" />
                    <span>โหลดตรง .MP4</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {status === 'done' && !videoUrl && colabSavedDrivePath && (
            <div className="flex flex-col gap-3">
              <div className="metal-well-3d rounded-2xl p-4 flex flex-col gap-2 text-xs text-engraved">
                <div className="font-bold flex items-center gap-1.5 text-emerald-950">
                  <Check className="w-4 h-4 text-emerald-800 shrink-0" aria-hidden="true" />
                  <span>บันทึกวิดีโอตรงลง Google Drive เรียบร้อยแล้ว!</span>
                </div>
                <p className="font-mono text-[11px] break-all text-engraved-sub">
                  {colabSavedDrivePath}
                </p>
                <p className="text-[11px] text-engraved-sub">
                  เปิดดูไฟล์ความคมชัดเต็มได้ทันทีจากแท็บ <strong>Google Drive</strong> ในแอป หรือกดดาวน์โหลดสำรองเข้าเครื่องด้านล่าง
                </p>
              </div>
              {colabDirectUrl && (
                <a
                  href={colabDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={getOutputFileName('mp4')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl metal-btn-active text-sm font-semibold transition-all"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>ดาวน์โหลดสำรอง .MP4 เข้าเครื่อง</span>
                </a>
              )}
            </div>
          )}

          {status === 'done' && videoUrl && videoFormat && (
            <div className="flex flex-col gap-3">
              <video
                src={videoUrl}
                controls
                className="w-full max-h-[260px] rounded-2xl border-2 border-[#232934] bg-black shadow-lg"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={videoUrl}
                  download={getOutputFileName(videoFormat.extension)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl metal-btn-active text-sm font-semibold transition-all"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>ดาวน์โหลดไฟล์ .{videoFormat.extension.toUpperCase()}</span>
                </a>

                {driveNeedsAuth ? (
                  <div className="flex items-center justify-center">
                    <GoogleSignInButton
                      onClick={() => onDriveSignIn?.()}
                      disabled={driveIsSigningIn}
                      label={driveIsSigningIn ? 'กำลังเชื่อมต่อ...' : 'Sign in with Google'}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isSavingToDrive}
                    onClick={() => handleSaveToDrive('check')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl metal-btn-3d text-sm font-semibold transition-all disabled:opacity-50"
                  >
                    {driveSavedName ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-800" aria-hidden="true" />
                        <span>บันทึกซ้ำลง Drive</span>
                      </>
                    ) : (
                      <>
                        <HardDrive className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {isSavingToDrive ? 'กำลังอัปโหลด...' : 'บันทึกลง Google Drive'}
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {driveSavedName && (
                <p className="text-xs font-semibold text-engraved metal-well-3d rounded-xl px-3 py-2 text-center">
                  ✓ บันทึกไฟล์ "{driveSavedName}" ลงใน Google Drive เรียบร้อยแล้ว
                </p>
              )}

              {driveSaveError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-rose-900 bg-rose-200/70 border border-rose-500/60 rounded-xl p-2.5"
                >
                  {driveSaveError}
                </p>
              )}

              {overwriteCandidate && (
                <div className="metal-well-3d rounded-2xl p-3.5 flex flex-col gap-2.5">
                  <p className="text-xs font-semibold text-engraved leading-relaxed">
                    พบไฟล์ชื่อ{' '}
                    <span className="font-mono font-bold">"{overwriteCandidate.fileName}"</span>{' '}
                    อยู่ใน Google Drive แล้ว คุณต้องการเขียนทับไฟล์เดิมหรือบันทึกเป็นไฟล์ใหม่?
                  </p>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isSavingToDrive}
                      onClick={() => setOverwriteCandidate(null)}
                      className="px-3 py-1.5 rounded-lg metal-btn-3d text-xs font-semibold"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={isSavingToDrive}
                      onClick={() => handleSaveToDrive('new')}
                      className="px-3 py-1.5 rounded-lg metal-btn-3d text-xs font-semibold"
                    >
                      บันทึกเป็นไฟล์ใหม่
                    </button>
                    <button
                      type="button"
                      disabled={isSavingToDrive}
                      onClick={() => handleSaveToDrive('overwrite')}
                      className="px-3 py-1.5 rounded-lg metal-btn-active text-xs font-semibold"
                    >
                      ยืนยันเขียนทับไฟล์เดิม
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {status === 'error' && errorMsg && (
            <p
              role="alert"
              className="text-xs font-medium text-rose-900 bg-rose-200/70 border border-rose-500/60 rounded-xl p-3"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-500/35">
            <span className="text-[11px] text-engraved-sub font-medium">
              {engineMode === 'auto' && colabUrl.trim()
                ? '☁️ Colab GPU → ⚡ บนเครื่องอัตโนมัติเมื่อหมดโควตา'
                : engineMode === 'colab'
                  ? '☁️ เรนเดอร์ด้วย Google Colab GPU'
                  : webCodecsAvailable
                    ? '⚡ เรนเดอร์บนเครื่อง H.264 + AAC (GPU Accel)'
                    : '💡 แนะนำเปิดหน้านี้ทิ้งไว้ขณะเรนเดอร์'}
            </span>
            <div className="flex items-center gap-2">
              {isBusy ? (
                <button
                  type="button"
                  onClick={handleCancelRender}
                  className="px-4 py-2 rounded-xl border border-rose-700/60 bg-rose-200/80 hover:bg-rose-300/80 text-xs font-bold text-rose-950 transition-colors"
                >
                  ยกเลิก
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-xl metal-btn-3d text-xs font-semibold transition-all"
                >
                  ปิด
                </button>
              )}
              {(status === 'idle' || status === 'error') && (
                <button
                  type="button"
                  onClick={handleStartRender}
                  disabled={!canExport}
                  className="px-4 py-2 rounded-xl metal-btn-active text-xs font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  เริ่มเรนเดอร์วิดีโอ ({formatTime(selectedDuration)})
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
