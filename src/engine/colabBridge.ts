import type {
  AspectRatioKey,
  ColorThemeKey,
  FitMode,
  FpsOption,
  MediaInputType,
  VideoLoopMode,
  WaveformColorMix,
  WaveformLayoutConfig,
  WaveformStyle,
} from './presets';
import { encodeWav } from './dsp';

export type RenderEngineMode = 'auto' | 'colab' | 'local';

export const COLAB_GITHUB_NOTEBOOK_URL =
  'https://colab.research.google.com/github/miximage-lab/miximage-sync-studio-staging/blob/main/colab/MixImage_Studio_Colab_GPU.ipynb';

const STORAGE_KEY_COLAB_URL = 'miximage_colab_gpu_url_v1';
const STORAGE_KEY_ENGINE_MODE = 'miximage_render_engine_mode_v1';

export interface ColabHealthStatus {
  ok: boolean;
  gpu: string;
  encoder: string;
  cuda: boolean;
  error?: string;
}

export interface ColabRenderProgress {
  pct: number;
  frame: number;
  totalFrames: number;
  renderFps: number;
  etaSec: number;
  message: string;
  gpu: string;
  encoder: string;
  directDownloadUrl?: string;
}

export interface ColabRenderJobPayload {
  width: number;
  height: number;
  fps: FpsOption;
  ratio: AspectRatioKey;
  fitMode: FitMode;
  mediaType: MediaInputType;
  videoLoopMode: VideoLoopMode;
  videoSpeed: number;
  style: WaveformStyle;
  theme: ColorThemeKey;
  colorMix: WaveformColorMix;
  bassIntensity: number;
  showWaveform: boolean;
  waveformLayout: WaveformLayoutConfig;
  durationSec: number;
}

export class ColabUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ColabUnavailableError';
  }
}

export function normalizeColabUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProto.replace(/\/+$/, '');
}

export function getSavedColabUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return normalizeColabUrl(localStorage.getItem(STORAGE_KEY_COLAB_URL) || '');
  } catch {
    return '';
  }
}

export function saveColabUrl(url: string): string {
  const normalized = normalizeColabUrl(url);
  try {
    if (typeof localStorage !== 'undefined') {
      if (normalized) {
        localStorage.setItem(STORAGE_KEY_COLAB_URL, normalized);
      } else {
        localStorage.removeItem(STORAGE_KEY_COLAB_URL);
      }
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function getSavedRenderEngineMode(): RenderEngineMode {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    const raw = localStorage.getItem(STORAGE_KEY_ENGINE_MODE);
    if (raw === 'colab' || raw === 'local' || raw === 'auto') return raw;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveRenderEngineMode(mode: RenderEngineMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_ENGINE_MODE, mode);
    }
  } catch {
    // ignore storage errors
  }
}

export async function checkColabHealth(
  rawUrl: string,
  timeoutMs = 5000
): Promise<ColabHealthStatus> {
  const baseUrl = normalizeColabUrl(rawUrl);
  if (!baseUrl) {
    return { ok: false, gpu: '', encoder: '', cuda: false, error: 'ยังไม่ได้ระบุลิงก์ Colab GPU' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        gpu: '',
        encoder: '',
        cuda: false,
        error: `Colab ตอบกลับ HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      gpu?: string;
      encoder?: string;
      cuda?: boolean;
    };
    if (!data?.ok) {
      return {
        ok: false,
        gpu: '',
        encoder: '',
        cuda: false,
        error: 'Colab Server ยังไม่พร้อมรับงาน',
      };
    }
    return {
      ok: true,
      gpu: data.gpu || 'Google Colab GPU',
      encoder: data.encoder || 'h264',
      cuda: Boolean(data.cuda),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'เชื่อมต่อ Colab เกินเวลา (หมดโควตาหรือปิด Session แล้ว)'
        : 'ไม่สามารถเชื่อมต่อ Colab Server ได้';
    return { ok: false, gpu: '', encoder: '', cuda: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

function sliceAudioToMonoWavBlob(
  audioSamples: Float32Array,
  audioBuffer: AudioBuffer | null,
  audioSampleRate: number,
  startTimeSec: number,
  durationSec: number
): Blob {
  const sr = audioBuffer ? audioBuffer.sampleRate : audioSampleRate;
  const srcLen = audioBuffer ? audioBuffer.length : audioSamples.length;
  const startIdx = Math.max(0, Math.round(startTimeSec * sr));
  const totalSamples = Math.max(1, Math.round(durationSec * sr));
  const slice = new Float32Array(totalSamples);

  if (audioBuffer) {
    const channels = audioBuffer.numberOfChannels;
    const chArrays = Array.from({ length: channels }, (_, c) => audioBuffer.getChannelData(c));
    for (let i = 0; i < totalSamples; i++) {
      const idx = (startIdx + i) % srcLen;
      let sum = 0;
      for (let c = 0; c < channels; c++) sum += chArrays[c][idx];
      slice[i] = sum / channels;
    }
  } else {
    for (let i = 0; i < totalSamples; i++) {
      slice[i] = audioSamples[(startIdx + i) % srcLen];
    }
  }

  const wavBytes = encodeWav(slice, sr);
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

async function imageElementToBlob(img: HTMLImageElement): Promise<Blob> {
  const w = img.naturalWidth || img.width || 1080;
  const h = img.naturalHeight || img.height || 1080;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถเตรียมไฟล์ภาพสำหรับส่งไป Colab ได้');
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('แปลงไฟล์ภาพไม่สำเร็จ'))),
      'image/png'
    );
  });
}

const waitMs = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('RENDER_ABORTED'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('RENDER_ABORTED'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export async function renderVideoOnColab(options: {
  colabUrl: string;
  payload: ColabRenderJobPayload;
  imageEl: HTMLImageElement | null;
  videoSrc: string | null;
  audioSamples: Float32Array;
  audioBuffer: AudioBuffer | null;
  audioSampleRate: number;
  startTimeSec: number;
  onProgress: (info: ColabRenderProgress) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; gpu: string; encoder: string }> {
  const {
    colabUrl,
    payload,
    imageEl,
    videoSrc,
    audioSamples,
    audioBuffer,
    audioSampleRate,
    startTimeSec,
    onProgress,
    signal,
  } = options;

  const baseUrl = normalizeColabUrl(colabUrl);
  if (!baseUrl) {
    throw new ColabUnavailableError('ยังไม่ได้ตั้งค่าลิงก์ Colab GPU Server');
  }

  const health = await checkColabHealth(baseUrl, 5000);
  if (!health.ok) {
    throw new ColabUnavailableError(health.error || 'Colab GPU ไม่พร้อมใช้งาน');
  }

  if (signal?.aborted) throw new Error('RENDER_ABORTED');

  onProgress({
    pct: 3,
    frame: 0,
    totalFrames: Math.max(1, Math.round(payload.durationSec * payload.fps)),
    renderFps: 0,
    etaSec: 0,
    message: `เชื่อมต่อ ${health.gpu} (${health.encoder}) สำเร็จ — กำลังส่งไฟล์สื่อ...`,
    gpu: health.gpu,
    encoder: health.encoder,
  });

  // 1. Prepare media & trimmed WAV blobs
  let mediaBlob: Blob;
  let mediaFilename: string;
  if (payload.mediaType === 'video' && videoSrc) {
    const mediaRes = await fetch(videoSrc, { signal });
    if (!mediaRes.ok) throw new Error('ไม่สามารถอ่านไฟล์วิดีโอต้นฉบับได้');
    mediaBlob = await mediaRes.blob();
    mediaFilename = mediaBlob.type.includes('webm') ? 'media.webm' : 'media.mp4';
  } else if (imageEl) {
    mediaBlob = await imageElementToBlob(imageEl);
    mediaFilename = 'artwork.png';
  } else {
    throw new Error('ไม่พบไฟล์ภาพหรือวิดีโอสำหรับส่งไป Colab');
  }

  const audioBlob = sliceAudioToMonoWavBlob(
    audioSamples,
    audioBuffer,
    audioSampleRate,
    startTimeSec,
    payload.durationSec
  );

  const form = new FormData();
  form.append('media', mediaBlob, mediaFilename);
  form.append('audio', audioBlob, 'audio.wav');
  form.append('config', JSON.stringify(payload));

  // 2. Start async render job on Colab
  let startRes: Response;
  try {
    startRes = await fetch(`${baseUrl}/render/start`, {
      method: 'POST',
      mode: 'cors',
      body: form,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw new Error('RENDER_ABORTED');
    throw new ColabUnavailableError(
      err instanceof Error ? `ส่งงานไป Colab ไม่สำเร็จ: ${err.message}` : 'ส่งงานไป Colab ไม่สำเร็จ'
    );
  }

  if (!startRes.ok) {
    const errText = await startRes.text().catch(() => '');
    throw new ColabUnavailableError(
      `Colab ปฏิเสธงาน (HTTP ${startRes.status})${errText ? `: ${errText.slice(0, 120)}` : ''}`
    );
  }

  const startData = (await startRes.json()) as { jobId?: string };
  const jobId = startData?.jobId;
  if (!jobId) {
    throw new ColabUnavailableError('Colab ไม่ได้ส่งรหัส Job ID กลับมา');
  }

  const onAbort = () => {
    fetch(`${baseUrl}/render/cancel/${encodeURIComponent(jobId)}`, {
      method: 'POST',
      mode: 'cors',
    }).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  // 3. Poll status until done (resilient to transient tunnel blips; falls back on Colab disconnect)
  let consecutiveNetworkFailures = 0;
  let finishedFileSize = 0;
  try {
    while (true) {
      if (signal?.aborted) throw new Error('RENDER_ABORTED');

      let stRes: Response;
      try {
        stRes = await fetch(`${baseUrl}/render/status/${encodeURIComponent(jobId)}`, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-store',
          signal,
        });
        consecutiveNetworkFailures = 0;
      } catch (err) {
        if (signal?.aborted) throw new Error('RENDER_ABORTED');
        consecutiveNetworkFailures++;
        if (consecutiveNetworkFailures >= 4) {
          throw new ColabUnavailableError(
            'ขาดการเชื่อมต่อกับ Google Colab ระหว่างเรนเดอร์ (Session ถูกตัดหรือโควตาหมด)'
          );
        }
        await waitMs(1200, signal);
        continue;
      }

      if (stRes.status === 502 || stRes.status === 503 || stRes.status === 524 || stRes.status === 404) {
        consecutiveNetworkFailures++;
        if (consecutiveNetworkFailures >= 3) {
          throw new ColabUnavailableError(
            `Google Colab หยุดทำงานกลางคัน (HTTP ${stRes.status}) — อาจหมดโควตา GPU`
          );
        }
        await waitMs(1200, signal);
        continue;
      }

      if (!stRes.ok) {
        throw new ColabUnavailableError(`Colab status error HTTP ${stRes.status}`);
      }

      const st = (await stRes.json()) as {
        status?: string;
        progress?: number;
        frame?: number;
        totalFrames?: number;
        renderFps?: number;
        etaSec?: number;
        fileSize?: number;
        message?: string;
        error?: string;
        gpu?: string;
        encoder?: string;
      };

      const gpuLabel = st.gpu || health.gpu;
      const encLabel = st.encoder || health.encoder;

      if (st.status === 'error') {
        throw new ColabUnavailableError(st.error || 'Colab เกิดข้อผิดพลาดระหว่างเรนเดอร์');
      }
      if (st.status === 'cancelled') {
        throw new Error('RENDER_ABORTED');
      }

      const renderPct = Math.min(89, Math.max(5, Math.round((st.progress ?? 5) * 0.9)));
      onProgress({
        pct: renderPct,
        frame: st.frame ?? 0,
        totalFrames: st.totalFrames ?? Math.max(1, Math.round(payload.durationSec * payload.fps)),
        renderFps: st.renderFps ?? 0,
        etaSec: st.etaSec ?? 0,
        message: st.message || `Colab GPU (${gpuLabel}) กำลังเรนเดอร์...`,
        gpu: gpuLabel,
        encoder: encLabel,
      });

      if (st.status === 'done') {
        finishedFileSize = Number(st.fileSize || 0);
        break;
      }

      await waitMs(750, signal);
    }

    // 4. Download rendered MP4 via 2MB streaming chunks with auto-retry + direct-link escape hatch
    const totalFramesEst = Math.max(1, Math.round(payload.durationSec * payload.fps));
    const directDownloadUrl = `${baseUrl}/render/result/${encodeURIComponent(jobId)}`;
    const CHUNK_SIZE = 2 * 1024 * 1024;
    let blob: Blob;

    if (finishedFileSize > 0) {
      const totalMb = (finishedFileSize / (1024 * 1024)).toFixed(1);
      onProgress({
        pct: 90,
        frame: totalFramesEst,
        totalFrames: totalFramesEst,
        renderFps: 0,
        etaSec: 0,
        message: `เรนเดอร์เสร็จแล้ว! กำลังรับไฟล์ .MP4 (0.0 / ${totalMb} MB)...`,
        gpu: health.gpu,
        encoder: health.encoder,
        directDownloadUrl,
      });

      const numChunks = Math.ceil(finishedFileSize / CHUNK_SIZE);
      const parts: Uint8Array[] = new Array(numChunks);
      const chunkProgress = new Float64Array(numChunks);
      let nextIdx = 0;
      let lastReportAt = 0;

      const emitDlProgress = (force = false) => {
        const now = performance.now();
        if (!force && now - lastReportAt < 250) return;
        lastReportAt = now;
        let sum = 0;
        for (let i = 0; i < numChunks; i++) sum += chunkProgress[i];
        const dlRatio = Math.min(1, sum / finishedFileSize);
        const dlPct = Math.min(99, 90 + Math.floor(dlRatio * 9));
        const recMb = (sum / (1024 * 1024)).toFixed(1);
        onProgress({
          pct: dlPct,
          frame: totalFramesEst,
          totalFrames: totalFramesEst,
          renderFps: 0,
          etaSec: 0,
          message: `เรนเดอร์เสร็จแล้ว — กำลังรับไฟล์ .MP4 (${recMb} / ${totalMb} MB)...`,
          gpu: health.gpu,
          encoder: health.encoder,
          directDownloadUrl,
        });
      };

      const downloadOneChunk = async (idx: number): Promise<void> => {
        const offset = idx * CHUNK_SIZE;
        const length = Math.min(CHUNK_SIZE, finishedFileSize - offset);
        const url = `${baseUrl}/render/chunk/${encodeURIComponent(jobId)}?offset=${offset}&length=${length}`;

        let lastErr: unknown = null;
        for (let attempt = 1; attempt <= 4; attempt++) {
          if (signal?.aborted) throw new Error('RENDER_ABORTED');
          chunkProgress[idx] = 0;
          const chunkCtrl = new AbortController();
          const onParentAbort = () => chunkCtrl.abort();
          signal?.addEventListener('abort', onParentAbort, { once: true });
          const timer = setTimeout(() => chunkCtrl.abort(), 60_000);
          try {
            const res = await fetch(url, {
              method: 'GET',
              mode: 'cors',
              cache: 'no-store',
              signal: chunkCtrl.signal,
            });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }

            let merged: Uint8Array;
            if (res.body && typeof res.body.getReader === 'function') {
              const reader = res.body.getReader();
              merged = new Uint8Array(length);
              let pos = 0;
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) {
                  if (pos + value.byteLength > length) {
                    throw new Error('ขนาดข้อมูลเกินกว่าที่ร้องขอ');
                  }
                  merged.set(value, pos);
                  pos += value.byteLength;
                  chunkProgress[idx] = pos;
                  emitDlProgress(false);
                }
              }
              if (pos !== length) {
                throw new Error(`รับข้อมูลไม่ครบ (${pos}/${length})`);
              }
            } else {
              const buf = new Uint8Array(await res.arrayBuffer());
              if (buf.byteLength !== length) {
                throw new Error(`รับข้อมูลไม่ครบ (${buf.byteLength}/${length})`);
              }
              merged = buf;
              chunkProgress[idx] = length;
            }

            parts[idx] = merged;
            emitDlProgress(true);
            return;
          } catch (err) {
            if (signal?.aborted) throw new Error('RENDER_ABORTED');
            chunkProgress[idx] = 0;
            lastErr = err;
            if (attempt < 4) {
              await waitMs(800 * attempt, signal);
            }
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onParentAbort);
          }
        }
        throw new ColabUnavailableError(
          `รับไฟล์ MP4 จาก Colab ไม่สำเร็จ (${lastErr instanceof Error ? lastErr.message : 'network error'})`
        );
      };

      const concurrency = Math.min(2, numChunks);
      const workers = Array.from({ length: concurrency }, async () => {
        while (true) {
          const idx = nextIdx++;
          if (idx >= numChunks) return;
          await downloadOneChunk(idx);
        }
      });
      await Promise.all(workers);
      blob = new Blob(parts as BlobPart[], { type: 'video/mp4' });

      fetch(`${baseUrl}/render/ack/${encodeURIComponent(jobId)}`, {
        method: 'POST',
        mode: 'cors',
      }).catch(() => {});
    } else {
      onProgress({
        pct: 92,
        frame: totalFramesEst,
        totalFrames: totalFramesEst,
        renderFps: 0,
        etaSec: 0,
        message: `เรนเดอร์บน ${health.gpu} เสร็จแล้ว — กำลังรับไฟล์ .MP4 กลับเข้าเครื่อง...`,
        gpu: health.gpu,
        encoder: health.encoder,
        directDownloadUrl,
      });

      const dlRes = await fetch(directDownloadUrl, {
        method: 'GET',
        mode: 'cors',
        signal,
      });
      if (!dlRes.ok) {
        throw new ColabUnavailableError(`ดึงไฟล์ MP4 จาก Colab ไม่สำเร็จ (HTTP ${dlRes.status})`);
      }
      blob = await dlRes.blob();
    }

    if (blob.size < 1024) {
      throw new ColabUnavailableError('ไฟล์ MP4 จาก Colab ไม่สมบูรณ์');
    }

    onProgress({
      pct: 100,
      frame: Math.max(1, Math.round(payload.durationSec * payload.fps)),
      totalFrames: Math.max(1, Math.round(payload.durationSec * payload.fps)),
      renderFps: 0,
      etaSec: 0,
      message: `เรนเดอร์ผ่าน Colab GPU (${health.gpu} · ${health.encoder}) เสร็จสมบูรณ์!`,
      gpu: health.gpu,
      encoder: health.encoder,
    });

    return {
      blob: new Blob([blob], { type: 'video/mp4' }),
      gpu: health.gpu,
      encoder: health.encoder,
    };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

export function generateColabServerPython(): string {
  return `import json
import math
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import librosa
import numpy as np
from scipy.ndimage import gaussian_filter1d
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response

try:
    import torch
    import torch.nn.functional as F
    HAS_CUDA = bool(torch.cuda.is_available())
    if HAS_CUDA:
        torch.backends.cudnn.benchmark = True
except Exception:
    torch = None
    F = None
    HAS_CUDA = False


def detect_gpu_and_encoder():
    gpu_name = "Colab CPU"
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=5,
        ).decode("utf-8", errors="ignore").strip()
        if out:
            gpu_name = out.splitlines()[0].strip()
    except Exception:
        pass

    # Probe hardware NVENC (works on L4 / T4 / G4; A100 has no NVENC silicon so it falls back to fast multi-core libx264)
    encoder = "libx264"
    try:
        probe = subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1",
                "-c:v", "h264_nvenc", "-f", "null", "-"
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=10,
        )
        if probe.returncode == 0:
            encoder = "h264_nvenc"
    except Exception:
        pass

    return gpu_name, encoder


GPU_NAME, VIDEO_ENCODER = detect_gpu_and_encoder()
print(f"[MixImage Colab GPU Turbo] GPU: {GPU_NAME} | Encoder: {VIDEO_ENCODER} | CUDA Batch: {HAS_CUDA}")

app = FastAPI(title="MixImage Studio Colab GPU Turbo Renderer")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS = {}
JOBS_LOCK = threading.Lock()


def hex_to_bgr(hex_str, fallback=(255, 240, 0)):
    if not isinstance(hex_str, str):
        return fallback
    clean = hex_str.strip().lstrip("#")
    if len(clean) == 3:
        clean = "".join(ch * 2 for ch in clean)
    if len(clean) == 6:
        try:
            r = int(clean[0:2], 16)
            g = int(clean[2:4], 16)
            b = int(clean[4:6], 16)
            return (b, g, r)
        except Exception:
            return fallback
    return fallback


def lerp_bgr(c1, c2, t):
    t = max(0.0, min(1.0, float(t)))
    return (
        int(round(c1[0] * (1.0 - t) + c2[0] * t)),
        int(round(c1[1] * (1.0 - t) + c2[1] * t)),
        int(round(c1[2] * (1.0 - t) + c2[2] * t)),
    )


def sample_color3_bgr(c1, c_mid, c2, u):
    u = max(0.0, min(1.0, float(u)))
    if u <= 0.5:
        return lerp_bgr(c1, c_mid, u * 2.0)
    return lerp_bgr(c_mid, c2, (u - 0.5) * 2.0)


def fit_frame_to_canvas(img, target_w, target_h, fit_mode):
    ih, iw = img.shape[:2]
    if iw <= 0 or ih <= 0:
        return np.zeros((target_h, target_w, 3), dtype=np.uint8)

    canvas = np.full((target_h, target_w, 3), (18, 12, 8), dtype=np.uint8)

    if fit_mode == "cover":
        scale = max(target_w / iw, target_h / ih)
        nw, nh = max(2, int(round(iw * scale))), max(2, int(round(ih * scale)))
        resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        x0 = (nw - target_w) // 2
        y0 = (nh - target_h) // 2
        return resized[y0:y0 + target_h, x0:x0 + target_w].copy()

    if fit_mode == "blur_pad":
        bg_small = cv2.resize(img, (max(48, target_w // 12), max(48, target_h // 12)), interpolation=cv2.INTER_AREA)
        bg_blur = cv2.resize(bg_small, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
        canvas = (bg_blur.astype(np.float32) * 0.45).astype(np.uint8)
        scale_f = min(target_w / iw, target_h / ih)
    else:
        scale_f = min(target_w / iw, target_h / ih) * 0.88

    nw, nh = max(2, int(round(iw * scale_f))), max(2, int(round(ih * scale_f)))
    resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if scale_f < 1 else cv2.INTER_LINEAR)
    x0 = (target_w - nw) // 2
    y0 = (target_h - nh) // 2
    canvas[y0:y0 + nh, x0:x0 + nw] = resized
    return canvas


def _apply_ar_envelope(arr, attack, release):
    out = np.empty_like(arr, dtype=np.float32)
    if len(arr) == 0:
        return out
    prev = float(arr[0])
    out[0] = prev
    for i in range(1, len(arr)):
        v = float(arr[i])
        if v > prev:
            prev = attack * v + (1.0 - attack) * prev
        else:
            prev = release * v + (1.0 - release) * prev
        out[i] = prev
    return out


def analyze_audio(audio_path, fps, duration_sec, n_bars=64):
    y, sr = librosa.load(audio_path, sr=22050, mono=True)
    if len(y) == 0:
        y = np.zeros(int(sr * max(1.0, duration_sec)), dtype=np.float32)
    total_frames = max(1, int(round(duration_sec * fps)))
    hop = max(64, int(round(sr / float(fps))))
    fps_scale = 30.0 / max(15.0, float(fps))

    # 1. Centered STFT (2048) & tighter Hann-weighted centered RMS (1024) for 0ms transient accuracy
    n_fft = 2048
    stft_mag = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop, center=True))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)
    bass_mask = (freqs >= 20) & (freqs <= 150)
    bass_raw = stft_mag[bass_mask].mean(axis=0) if np.any(bass_mask) else np.zeros(stft_mag.shape[1], dtype=np.float32)

    rms_raw = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop, center=True)[0]

    mel = librosa.feature.melspectrogram(
        S=stft_mag ** 2,
        sr=sr,
        n_mels=n_bars,
        fmin=30,
        fmax=min(12000, sr // 2),
    )

    # Exact sample-accurate timestamps (frame k sits at k * hop / sr — ZERO linspace drift on long songs!)
    dst_sec = np.arange(total_frames, dtype=np.float64) / float(fps)
    bass_t = np.arange(len(bass_raw), dtype=np.float64) * (float(hop) / float(sr))
    rms_t = np.arange(len(rms_raw), dtype=np.float64) * (float(hop) / float(sr))
    mel_t = np.arange(mel.shape[1], dtype=np.float64) * (float(hop) / float(sr))

    # 2. Dedicated Bass-Sync Envelope (20-150Hz) + Onset Flux (Background Image Punch ONLY)
    bass_norm = np.interp(dst_sec, bass_t, bass_raw / (float(bass_raw.max()) + 1e-8))
    bass_attack = 1.0 - ((1.0 - 0.82) ** fps_scale)
    bass_release = 1.0 - ((1.0 - 0.28) ** fps_scale)
    bass_env = _apply_ar_envelope(np.clip(bass_norm, 0.0, 1.0).astype(np.float32), bass_attack, bass_release)
    bass_env = gaussian_filter1d(np.clip(bass_env, 0.0, 1.0) ** 1.35, sigma=max(0.55, 0.7 / fps_scale))

    onset_win = max(4, int(round(8.0 / fps_scale)))
    onset_raw = np.zeros(total_frames, dtype=np.float32)
    for f_i in range(total_frames):
        s0 = max(0, f_i - onset_win)
        if f_i > s0:
            onset_raw[f_i] = min(1.0, max(0.0, float(bass_env[f_i] - bass_env[s0:f_i].mean())))
    bass_onset_flux = gaussian_filter1d(onset_raw, sigma=max(0.45, 0.55 / fps_scale))

    # 3. Tight RMS loudness envelope with adaptive dynamic contrast (Recorder-style & Timeline)
    rms_aligned = np.interp(dst_sec, rms_t, rms_raw)
    p10 = float(np.percentile(rms_aligned, 10)) if len(rms_aligned) > 0 else 0.0
    p98 = float(np.percentile(rms_aligned, 98)) if len(rms_aligned) > 0 else float(rms_aligned.max() + 1e-8)
    dyn_floor = p10 * 0.65
    dyn_span = max(float(rms_aligned.max()) * 0.15, p98 - dyn_floor, 1e-8)
    amp_lin = np.clip((rms_aligned - dyn_floor) / dyn_span, 0.0, 1.0) ** 1.28
    amp_attack = 1.0 - ((1.0 - 0.96) ** fps_scale)
    amp_release = 1.0 - ((1.0 - 0.36) ** fps_scale)
    amp_env = _apply_ar_envelope(amp_lin.astype(np.float32), amp_attack, amp_release)
    amp_env = gaussian_filter1d(np.clip(amp_env, 0.0, 1.0), sigma=max(0.28, 0.32 / fps_scale))

    # 4. 64-band Mel spectrogram with perceptual frequency tilt + adaptive ref + AR envelope (matching dsp.ts)
    tilt = (1.0 + (np.arange(n_bars, dtype=np.float32) / max(1, n_bars - 1)) ** 1.15 * 8.5)[:, None]
    mel_w = mel * tilt
    global_max = float(mel_w.max()) + 1e-10
    mel_attack = 1.0 - ((1.0 - 0.97) ** fps_scale)
    mel_release = 1.0 - ((1.0 - 0.28) ** fps_scale)
    mel_frames = np.zeros((n_bars, total_frames), dtype=np.float32)
    for b in range(n_bars):
        local_max = float(mel_w[b].max())
        ref_max = max(global_max * 0.06, local_max * 0.68 + global_max * 0.32, 1e-10)
        ratio = np.maximum(1e-10, mel_w[b] / ref_max)
        db = 10.0 * np.log10(ratio)
        raw_norm = np.clip((db + 42.0) / 42.0, 0.0, 1.0)
        smooth_norm = raw_norm * raw_norm * (3.0 - 2.0 * raw_norm)
        shaped = (smooth_norm ** 1.18).astype(np.float32)
        aligned = np.interp(dst_sec, mel_t, shaped).astype(np.float32)
        env_row = _apply_ar_envelope(aligned, mel_attack, mel_release)
        mel_frames[b] = gaussian_filter1d(np.clip(env_row, 0.0, 1.0), sigma=max(0.32, 0.38 / fps_scale))

    # 5-tap spatial smoothing across adjacent Mel bands
    if n_bars >= 3:
        mel_pad = np.pad(mel_frames, ((2, 2), (0, 0)), mode="edge")
        mel_frames = np.clip(
            mel_pad[:-4] * 0.09
            + mel_pad[1:-3] * 0.23
            + mel_pad[2:-2] * 0.36
            + mel_pad[3:-1] * 0.23
            + mel_pad[4:] * 0.09,
            0.0,
            1.0,
        ).astype(np.float32)

    return (
        bass_env.astype(np.float32),
        bass_onset_flux.astype(np.float32),
        amp_env.astype(np.float32),
        mel_frames,
    )


def build_profile_fast(spec_col, count, is_time_mode, smooth_passes=2):
    n_spec = len(spec_col)
    if is_time_mode:
        u = np.linspace(0.0, n_spec - 1, count)
        vals = np.interp(u, np.arange(n_spec), spec_col)
        edge = np.minimum(np.linspace(0.0, 1.0, count), np.linspace(1.0, 0.0, count))
        fade = np.where(edge < 0.06, edge / 0.06, 1.0)
        vals = vals * fade
    else:
        half = (count + 1) // 2
        d = np.linspace(0.0, 1.0, half)
        band_pos = np.clip((d ** 0.9) * 0.86, 0.0, 0.95) * (n_spec - 1)
        half_vals = np.interp(band_pos, np.arange(n_spec), spec_col)
        half_vals *= np.cos(d * math.pi * 0.5) ** 0.72
        vals = np.empty(count, dtype=np.float32)
        rev = half_vals[::-1]
        vals[:half] = rev
        vals[count - half:] = half_vals

    # Ultra-fast 3-tap box smooth (5x faster than scipy gaussian_filter1d in tight loops)
    for _ in range(smooth_passes):
        padded = np.pad(vals, 1, mode="edge")
        vals = 0.25 * padded[:-2] + 0.5 * padded[1:-1] + 0.25 * padded[2:]
    return np.clip(vals, 0.0, 1.0)


def prepare_waveform_plan(w, h, cfg):
    layout = cfg.get("waveformLayout") or {}
    opacity = float(layout.get("opacity", 1.0))
    show = bool(cfg.get("showWaveform", True)) and opacity > 0.005
    pos_x = float(layout.get("posX", 0.5))
    pos_y = float(layout.get("posY", 0.82))
    scale = float(layout.get("scale", 1.0))
    scale_x = float(layout.get("scaleX", scale))
    scale_y = float(layout.get("scaleY", scale))
    anim_mode = str(layout.get("animationMode", "spectrum"))
    is_time_mode = anim_mode in ("recorder", "timeline")
    style = str(cfg.get("style", "bars_3d"))

    cmix = cfg.get("colorMix") or {}
    c1 = hex_to_bgr(cmix.get("c1", "#00F0FF"), (255, 240, 0))
    c_mid = hex_to_bgr(cmix.get("c2", "#8A2BE2"), (226, 43, 138))
    c2 = hex_to_bgr(cmix.get("c3", "#FF00A0"), (160, 0, 255))

    ax = int(round(w * pos_x))
    ay = int(round(h * pos_y))
    span_w = w * 0.84 * scale_x
    wf_h = h * scale_y
    x_start = ax - span_w * 0.5
    x_end = ax + span_w * 0.5
    sf = min(w, h) / 1080.0
    max_hh = wf_h * 0.175
    smoothness = min(1.0, max(0.0, float(layout.get("smoothness", 0.55))))
    trail_amount = min(1.0, max(0.0, float(layout.get("trailAmount", 0.4))))
    glow_intensity = min(1.8, max(0.2, float(layout.get("glowIntensity", 1.0))))
    smooth_bonus = int(round((smoothness - 0.35) * 6))

    # Compute tight vertical ROI band with generous bloom margin (expanded for orbital_silk_ring!)
    if style == "orbital_silk_ring":
        base_ry = min(w, h) * 0.24 * scale_y
        max_disp = min(w, h) * 0.085 * ((scale_x + scale_y) * 0.5)
        pad_y = int(math.ceil(base_ry + max_disp + 64 * sf))
    else:
        pad_y = int(math.ceil(max_hh * 1.65 + 64 * sf))
    roi_y0 = max(0, ((ay - pad_y) // 2) * 2)
    roi_y1 = min(h, ((ay + pad_y + 1) // 2) * 2)
    if roi_y1 - roi_y0 < 16:
        roi_y0, roi_y1 = 0, h
    local_ay = ay - roi_y0

    bar_styles = (
        "bars_3d", "layered_fluid", "prism_peaks", "mirror_needles", "silk_aura",
        "dj_club_eq", "seismic_line", "pixel_grid", "double_flame", "dot_halftone",
    )
    count_map = {
        "bars_3d": 36, "layered_fluid": 31, "prism_peaks": 35, "mirror_needles": 76,
        "silk_aura": 97, "dj_club_eq": 31, "seismic_line": 18, "pixel_grid": 44,
        "double_flame": 48, "dot_halftone": 48,
    }

    is_bar = style in bar_styles
    is_osc_time = (style == "smooth_osc" and is_time_mode)
    pts = count_map.get(style, 36) if is_bar else (220 if is_osc_time else 96)
    step = span_w / max(1, pts)
    bar_w = max(2, int(round(step * (0.62 if style in ("bars_3d", "prism_peaks", "dj_club_eq", "seismic_line") else 0.48))))

    colors = []
    xs = []
    is_linear_color = is_time_mode or style in ("bars_3d", "double_flame", "mesh_ribbon")
    for i in range(pts):
        u = i / max(1, pts - 1)
        col = sample_color3_bgr(c1, c_mid, c2, u) if is_linear_color else sample_color3_bgr(c2, c_mid, c1, 1.0 - abs(u - 0.5) * 2.0)
        colors.append(col)
        xs.append(int(round(x_start + (i + 0.5) * step)) if is_bar else int(round(x_start + u * span_w)))

    return {
        "show": show,
        "opacity": opacity,
        "smoothness": smoothness,
        "smooth_bonus": smooth_bonus,
        "trail_amount": trail_amount,
        "glow_intensity": glow_intensity,
        "scale_x": scale_x,
        "scale_y": scale_y,
        "ax": ax,
        "c1": c1,
        "c_mid": c_mid,
        "c2": c2,
        "w": w,
        "h": h,
        "roi_y0": roi_y0,
        "roi_y1": roi_y1,
        "roi_h": roi_y1 - roi_y0,
        "local_ay": local_ay,
        "x_start": x_start,
        "x_end": x_end,
        "span_w": span_w,
        "wf_h": wf_h,
        "sf": sf,
        "max_hh": max_hh,
        "anim_mode": anim_mode,
        "is_time_mode": is_time_mode,
        "style": style,
        "is_bar": is_bar,
        "is_osc_time": is_osc_time,
        "pts": pts,
        "bar_w": bar_w,
        "colors": colors,
        "dark_colors": [lerp_bgr(c, (0, 0, 0), 0.62) for c in colors],
        "hi_colors": [lerp_bgr(c, (255, 255, 255), 0.55) for c in colors],
        "xs": xs,
        "fill_col": lerp_bgr(c1, c_mid, 0.5),
        "axis_col": lerp_bgr(c_mid, (0, 0, 0), 0.65),
    }


def _draw_waveform_pass(roi, spec_col, plan, time_sec):
    ay = plan["local_ay"]
    sf = plan["sf"]
    max_hh = plan["max_hh"]
    style = plan["style"]
    pts = plan["pts"]
    xs = plan["xs"]
    colors = plan["colors"]
    sb = plan.get("smooth_bonus", 0)
    c1, c_mid, c2 = plan["c1"], plan["c_mid"], plan["c2"]

    if plan["is_bar"]:
        sp = max(0, min(10, (3 if style == "silk_aura" else 2) + sb))
        prof = build_profile_fast(spec_col, pts, plan["is_time_mode"], smooth_passes=sp)
        bar_w = plan["bar_w"]
        min_hh = int(round(3 * sf))
        if style in ("bars_3d", "dj_club_eq", "seismic_line"):
            dcols = plan["dark_colors"]
            off4 = int(4 * sf)
            cap_off = int(9 * sf)
            cap_r = max(2, bar_w // 3)
            has_cap = style in ("dj_club_eq", "seismic_line")
            for i in range(pts):
                cx = xs[i]
                hh = max(min_hh, int(round(prof[i] * max_hh)))
                cv2.line(roi, (cx, ay), (cx, ay - hh), colors[i], bar_w, cv2.LINE_AA)
                cv2.line(roi, (cx, ay + off4), (cx, ay + off4 + int(hh * 0.45)), dcols[i], bar_w, cv2.LINE_AA)
                if has_cap:
                    cv2.circle(roi, (cx, ay - hh - cap_off), cap_r, (255, 255, 255), -1, cv2.LINE_AA)
        elif style == "prism_peaks":
            gap = max(3, int(round(4 * sf)))
            cap_off = int(6 * sf)
            cap_r = max(2, bar_w // 4)
            for i in range(pts):
                cx = xs[i]
                hh = max(min_hh, int(round(prof[i] * max_hh)))
                cv2.line(roi, (cx, ay - gap), (cx, ay - gap - hh), colors[i], bar_w, cv2.LINE_AA)
                cv2.line(roi, (cx, ay + gap), (cx, ay + gap + hh), colors[i], bar_w, cv2.LINE_AA)
                cv2.circle(roi, (cx, ay - gap - hh - cap_off), cap_r, (255, 255, 255), -1, cv2.LINE_AA)
                cv2.circle(roi, (cx, ay + gap + hh + cap_off), cap_r, (255, 255, 255), -1, cv2.LINE_AA)
        else:
            hcols = plan["hi_colors"]
            hi_w = max(1, bar_w // 2)
            for i in range(pts):
                cx = xs[i]
                hh = max(min_hh, int(round(prof[i] * max_hh)))
                cv2.line(roi, (cx, ay - hh), (cx, ay + hh), colors[i], bar_w, cv2.LINE_AA)
                if hh > 8:
                    hh3 = int(hh * 0.3)
                    cv2.line(roi, (cx, ay - hh3), (cx, ay + hh3), hcols[i], hi_w, cv2.LINE_AA)
    elif style == "orbital_silk_ring":
        n_ring = 96
        sp = max(1, min(10, 6 + sb))
        prof = build_profile_fast(spec_col, n_ring, plan["is_time_mode"], smooth_passes=sp)
        base_rx = min(plan["w"], plan["h"]) * 0.24 * plan["scale_x"]
        base_ry = min(plan["w"], plan["h"]) * 0.24 * plan["scale_y"]
        max_disp = min(plan["w"], plan["h"]) * 0.085 * ((plan["scale_x"] + plan["scale_y"]) * 0.5)
        ax = plan["ax"]
        outer_p, mid_p, inner_p = [], [], []
        for i in range(n_ring):
            frac = i / float(n_ring)
            ang = frac * math.pi * 2.0 - math.pi * 0.5
            ca, sa = math.cos(ang), math.sin(ang)
            mod = (0.85 + 0.15 * math.sin(frac * math.pi * 6.0 + time_sec * 4.5)) if plan["anim_mode"] == "recorder" else 1.0
            d = float(prof[i]) * max_disp * mod
            outer_p.append([int(round(ax + ca * (base_rx + d))), int(round(ay + sa * (base_ry + d)))])
            mid_p.append([int(round(ax + ca * (base_rx + d * 0.35))), int(round(ay + sa * (base_ry + d * 0.35)))])
            inner_p.append([int(round(ax + ca * max(8.0, base_rx - d * 0.55))), int(round(ay + sa * max(8.0, base_ry - d * 0.55)))])
        cv2.polylines(roi, [np.array(inner_p, dtype=np.int32)], True, c2, max(1, int(round(2.4 * sf))), cv2.LINE_AA)
        cv2.polylines(roi, [np.array(mid_p, dtype=np.int32)], True, lerp_bgr(c_mid, (255, 255, 255), 0.55), max(1, int(round(1.9 * sf))), cv2.LINE_AA)
        for i in range(n_ring):
            u = i / float(n_ring)
            col = sample_color3_bgr(c1, c_mid, c2, u)
            cv2.line(roi, tuple(outer_p[i]), tuple(outer_p[(i + 1) % n_ring]), col, max(2, int(round(4.0 * sf))), cv2.LINE_AA)
    elif style == "silk_ribbon_flow":
        sp_base = max(1, min(10, 5 + sb))
        layer_defs = [
            (1.0, 1.5, c1, 0.24, 2.8),
            (0.82, 2.0, c_mid, 0.26, 2.3),
            (0.62, 2.5, c2, 0.30, 1.9),
            (0.42, 3.0, lerp_bgr(c1, (255, 255, 255), 0.55), 0.28, 1.5),
        ]
        u_vec = np.linspace(0.0, 1.0, pts, dtype=np.float32)
        for l_idx, (l_scale, cycles, col, fill_a, lw) in enumerate(layer_defs):
            prof = build_profile_fast(spec_col, pts, plan["is_time_mode"], smooth_passes=max(1, sp_base - (l_idx // 2)))
            if plan["anim_mode"] == "recorder":
                br = 0.78 + 0.22 * np.sin(((time_sec + u_vec * 2.6) / 2.6) * math.pi * 2.0 * cycles + l_idx * 0.9)
            else:
                br = 0.80 + 0.20 * np.cos(np.abs(u_vec - 0.5) * math.pi * 2.0 * cycles * 0.5 + l_idx * 0.6)
            amps = np.maximum(int(round(2 * sf)), np.round(prof * max_hh * 1.1 * l_scale * br).astype(np.int32))
            top_pts = [[xs[i], int(ay - amps[i])] for i in range(pts)]
            bot_pts = [[xs[i], int(ay + amps[i])] for i in range(pts)]
            poly = np.array(top_pts + bot_pts[::-1], dtype=np.int32)
            fl = np.zeros_like(roi)
            cv2.fillPoly(fl, [poly], col)
            roi[:] = cv2.addWeighted(roi, 1.0, fl, fill_a, 0)
            st_col = lerp_bgr(col, (255, 255, 255), 0.28)
            th = max(1, int(round(lw * sf)))
            cv2.polylines(roi, [np.array(top_pts, dtype=np.int32)], False, st_col, th, cv2.LINE_AA)
            cv2.polylines(roi, [np.array(bot_pts, dtype=np.int32)], False, st_col, th, cv2.LINE_AA)
        cv2.line(roi, (int(plan["x_start"]), ay), (int(plan["x_end"]), ay), (245, 250, 255), max(1, int(round(2.0 * sf))), cv2.LINE_AA)
    elif style == "velvet_nebula":
        lobes = 29
        sp = max(2, min(10, 6 + sb))
        prof = build_profile_fast(spec_col, lobes, plan["is_time_mode"], smooth_passes=sp)
        layer = np.zeros_like(roi)
        for i in range(lobes):
            u = i / float(max(1, lobes - 1))
            val = float(prof[i])
            cx = int(round(plan["x_start"] + u * plan["span_w"]))
            col = sample_color3_bgr(c1, c_mid, c2, u) if plan["is_time_mode"] else sample_color3_bgr(c2, c_mid, c1, 1.0 - abs(u - 0.5) * 2.0)
            rad = max(8, int(round((plan["span_w"] / lobes) * (0.95 + val * 1.15))))
            y_off = int(round(val * max_hh * 0.45))
            c_soft = tuple(int(ch * (0.28 + val * 0.35)) for ch in col)
            cv2.circle(layer, (cx, ay - y_off), rad, c_soft, -1, cv2.LINE_AA)
            cv2.circle(layer, (cx, ay + int(y_off * 0.7)), max(6, int(rad * 0.8)), c_soft, -1, cv2.LINE_AA)
        blurred = cv2.GaussianBlur(layer, (0, 0), max(3.0, 14.0 * sf))
        roi[:] = cv2.add(roi, blurred)
        cv2.line(roi, (int(plan["x_start"]), ay), (int(plan["x_end"]), ay), (245, 250, 255), max(1, int(round(2.2 * sf))), cv2.LINE_AA)
    elif style == "liquid_pearls":
        beads = 43
        sp = max(1, min(10, 5 + sb))
        prof = build_profile_fast(spec_col, beads, plan["is_time_mode"], smooth_passes=sp)
        up_pts, dn_pts = [], []
        for i in range(beads):
            u = i / float(max(1, beads - 1))
            cx = int(round(plan["x_start"] + u * plan["span_w"]))
            carrier = (0.55 + 0.45 * math.sin(((time_sec + u * 2.6) / 2.6) * math.pi * 10.0)) if plan["anim_mode"] == "recorder" else (0.72 + 0.28 * math.cos(abs(u - 0.5) * math.pi * 5.0))
            amp = max(int(round(2.5 * sf)), int(round(float(prof[i]) * max_hh * carrier)))
            up_pts.append([cx, ay - amp])
            dn_pts.append([cx, ay + amp])
        cv2.polylines(roi, [np.array(up_pts, dtype=np.int32)], False, lerp_bgr(c_mid, (0, 0, 0), 0.45), max(1, int(round(1.8 * sf))), cv2.LINE_AA)
        cv2.polylines(roi, [np.array(dn_pts, dtype=np.int32)], False, lerp_bgr(c_mid, (0, 0, 0), 0.45), max(1, int(round(1.8 * sf))), cv2.LINE_AA)
        for i in range(beads):
            u = i / float(max(1, beads - 1))
            val = float(prof[i])
            col = sample_color3_bgr(c1, c_mid, c2, u) if plan["is_time_mode"] else sample_color3_bgr(c2, c_mid, c1, 1.0 - abs(u - 0.5) * 2.0)
            r = max(2, int(round((2.2 + val * 5.2) * sf)))
            for pt in (up_pts[i], dn_pts[i]):
                cv2.circle(roi, (pt[0], pt[1]), r, lerp_bgr(col, (255, 255, 255), 0.35), -1, cv2.LINE_AA)
                cv2.circle(roi, (pt[0], pt[1]), max(1, int(r * 0.38)), (255, 255, 255), -1, cv2.LINE_AA)
    elif style in ("liquid_glass_wave", "cinematic_horizon"):
        sp = max(2, min(10, 7 + sb))
        prof = build_profile_fast(spec_col, pts, plan["is_time_mode"], smooth_passes=sp)
        u_vec = np.linspace(0.0, 1.0, pts, dtype=np.float32)
        if style == "liquid_glass_wave" and plan["anim_mode"] == "recorder":
            prof = prof * (0.84 + 0.16 * np.sin(((time_sec + u_vec * 2.6) / 2.6) * math.pi * 6.0))
        bot_ratio = 0.50 if style == "liquid_glass_wave" else 0.62
        amps = np.maximum(int(round(2 * sf)), np.round(prof * max_hh * 1.12).astype(np.int32))
        top_pts = [[xs[i], int(ay - amps[i])] for i in range(pts)]
        bot_pts = [[xs[i], int(ay + int(round(amps[i] * bot_ratio)))] for i in range(pts)]
        poly = np.array(top_pts + bot_pts[::-1], dtype=np.int32)
        fl = np.zeros_like(roi)
        cv2.fillPoly(fl, [poly], lerp_bgr(c1, c_mid, 0.45))
        roi[:] = cv2.addWeighted(roi, 1.0, fl, 0.40 if style == "liquid_glass_wave" else 0.32, 0)
        if style == "cinematic_horizon":
            for i in range(2, pts - 2, 4):
                if prof[i] < 0.25:
                    continue
                fh = int(round(float(prof[i]) * max_hh * 1.18))
                cv2.line(roi, (xs[i], ay - fh), (xs[i], ay + int(fh * 0.72)), lerp_bgr(colors[i], (255, 255, 255), 0.35), max(1, int(round(1.8 * sf))), cv2.LINE_AA)
        for i in range(pts - 1):
            cv2.line(roi, tuple(top_pts[i]), tuple(top_pts[i + 1]), colors[i], max(2, int(round((4.0 if style == "liquid_glass_wave" else 2.5) * sf))), cv2.LINE_AA)
        if style == "liquid_glass_wave":
            cv2.polylines(roi, [np.array(top_pts, dtype=np.int32)], False, (255, 255, 255), max(1, int(round(1.7 * sf))), cv2.LINE_AA)
        cv2.line(roi, (int(plan["x_start"]), ay), (int(plan["x_end"]), ay), (255, 255, 255), max(1, int(round((1.5 if style == "liquid_glass_wave" else 3.4) * sf))), cv2.LINE_AA)
    elif plan["is_osc_time"]:
        sp = max(0, min(10, 2 + sb))
        prof = build_profile_fast(spec_col, pts, True, smooth_passes=sp)
        cv2.line(roi, (int(plan["x_start"]), ay), (int(plan["x_end"]), ay), plan["axis_col"], max(1, int(round(1.5 * sf))), cv2.LINE_AA)
        u_vec = np.linspace(0.0, 1.0, pts, dtype=np.float32)
        if plan["anim_mode"] == "recorder":
            phase = (time_sec + u_vec * 2.6) * (math.pi * 2.0 * 8.2)
        else:
            phase = u_vec * (math.pi * 2.0 * (2.6 * 8.2))
        ys = np.round(ay + np.sin(phase) * np.maximum(0.03, prof) * max_hh).astype(np.int32)
        thick = max(2, int(round(3.4 * sf)))
        for i in range(pts - 1):
            cv2.line(roi, (xs[i], int(ys[i])), (xs[i + 1], int(ys[i + 1])), colors[i], thick, cv2.LINE_AA)
    else:
        sp = max(1, min(10, 4 + sb))
        prof = build_profile_fast(spec_col, pts, plan["is_time_mode"], smooth_passes=sp)
        bot_ratio = 0.55 if style == "dj_pulse_horizon" else 1.0
        min_amp = max(2, int(round(2 * sf)))
        amps = np.maximum(min_amp, np.round(prof * max_hh).astype(np.int32))
        top_ys = ay - amps
        bot_ys = ay + np.round(amps * bot_ratio).astype(np.int32)
        top_pts = [[xs[i], int(top_ys[i])] for i in range(pts)]
        bot_pts = [[xs[i], int(bot_ys[i])] for i in range(pts)]
        poly = np.array(top_pts + bot_pts[::-1], dtype=np.int32)
        fill_col = tuple(int(c * 0.38) for c in plan["fill_col"])
        cv2.fillPoly(roi, [poly], fill_col)
        t_top = max(2, int(round(3.4 * sf)))
        t_bot = max(2, int(round(2.8 * sf)))
        for i in range(pts - 1):
            cv2.line(roi, (xs[i], int(top_ys[i])), (xs[i + 1], int(top_ys[i + 1])), colors[i], t_top, cv2.LINE_AA)
            cv2.line(roi, (xs[i], int(bot_ys[i])), (xs[i + 1], int(bot_ys[i + 1])), colors[i], t_bot, cv2.LINE_AA)
        cv2.line(roi, (int(plan["x_start"]), ay), (int(plan["x_end"]), ay), (245, 250, 255), max(1, int(round(2.0 * sf))), cv2.LINE_AA)


def draw_waveform_roi(spec_col, plan, time_sec, trail_specs=None):
    roi = np.zeros((plan["roi_h"], plan["w"], 3), dtype=np.uint8)
    if not plan["show"]:
        return roi

    trail_amt = plan.get("trail_amount", 0.4)
    if trail_amt > 0.02 and trail_specs:
        for t_spec, t_sec, base_a in trail_specs:
            a = min(0.45, max(0.0, float(base_a) * float(trail_amt)))
            if a <= 0.015:
                continue
            tr_buf = np.zeros_like(roi)
            _draw_waveform_pass(tr_buf, t_spec, plan, t_sec)
            roi = cv2.addWeighted(roi, 1.0, tr_buf, a, 0)

    _draw_waveform_pass(roi, spec_col, plan, time_sec)
    return roi


def composite_frame_cpu(src_frame, roi, bass_val, onset_flux, bass_intensity, plan, progress):
    h, w = src_frame.shape[:2]
    raw_punch = min(1.0, max(0.0, float(bass_val) * 0.58 + float(onset_flux) * 0.42))
    smooth_p = raw_punch * raw_punch * (3.0 - 2.0 * raw_punch)
    zoom = 1.0 + (smooth_p ** 1.4) * 0.048 * float(bass_intensity) if bass_intensity > 0.001 and raw_punch > 0.02 else 1.0
    if zoom > 1.0005:
        crop_w = max(2, int(round(w / zoom)))
        crop_h = max(2, int(round(h / zoom)))
        x0 = (w - crop_w) // 2
        y0 = (h - crop_h) // 2
        frame = cv2.resize(src_frame[y0:y0 + crop_h, x0:x0 + crop_w], (w, h), interpolation=cv2.INTER_LINEAR)
        if smooth_p > 0.10:
            bloom_a = min(0.22, (smooth_p ** 2.2) * 0.28 * float(bass_intensity))
            if bloom_a > 0.005:
                frame = cv2.addWeighted(frame, 1.0 + bloom_a, frame, 0.0, 0)
    else:
        frame = src_frame.copy()

    if not plan["show"] or roi is None:
        return frame

    opacity = plan["opacity"]
    ry0, ry1, rh = plan["roi_y0"], plan["roi_y1"], plan["roi_h"]
    if plan["anim_mode"] == "timeline":
        ph_x = max(0, min(w, int(round(plan["x_start"] + min(1.0, max(0.0, progress)) * plan["span_w"]))))
        played_roi = roi.copy()
        if ph_x < w:
            played_roi[:, ph_x:] = 0
        edge_w = max(8, int(round(plan["span_w"] * 0.025)))
        x0_e = max(0, ph_x - edge_w)
        if ph_x > x0_e:
            sl = played_roi[:, x0_e:ph_x]
            mask = (sl.max(axis=2, keepdims=True) > 12)
            ramp = np.linspace(0.0, 0.85, ph_x - x0_e, dtype=np.float32)[None, :, None]
            bright = np.clip(sl.astype(np.float32) + (255.0 - sl.astype(np.float32)) * ramp, 0, 255).astype(np.uint8)
            played_roi[:, x0_e:ph_x] = np.where(mask, bright, sl)
        # Apply 2-stage neon bloom strictly to played left side; keep unplayed right side as crisp 24% silhouette
        sw, sh = max(32, w // 4), max(16, rh // 4)
        tw, th = max(16, w // 10), max(8, rh // 10)
        med = cv2.resize(cv2.resize(played_roi, (sw, sh), interpolation=cv2.INTER_LINEAR), (w, rh), interpolation=cv2.INTER_LINEAR)
        wide = cv2.resize(cv2.resize(med, (tw, th), interpolation=cv2.INTER_LINEAR), (w, rh), interpolation=cv2.INTER_LINEAR)
        glow_mult = plan.get("glow_intensity", 1.0)
        glow = cv2.addWeighted(played_roi, min(1.0, 0.92 * opacity), med, min(1.0, 0.62 * opacity * glow_mult), 0)
        glow = cv2.addWeighted(glow, 1.0, wide, min(1.0, 0.88 * opacity * glow_mult), 0)
        if ph_x < w:
            glow[:, ph_x:] = np.clip(glow[:, ph_x:].astype(np.uint16) + (roi[:, ph_x:].astype(np.uint16) * int(round(62 * opacity)) >> 8), 0, 255).astype(np.uint8)
        frame[ry0:ry1] = cv2.add(frame[ry0:ry1], glow)
        return frame

    glow_mult = plan.get("glow_intensity", 1.0)
    sw, sh = max(32, w // 4), max(16, rh // 4)
    tw, th = max(16, w // 10), max(8, rh // 10)
    med = cv2.resize(cv2.resize(roi, (sw, sh), interpolation=cv2.INTER_LINEAR), (w, rh), interpolation=cv2.INTER_LINEAR)
    wide = cv2.resize(cv2.resize(med, (tw, th), interpolation=cv2.INTER_LINEAR), (w, rh), interpolation=cv2.INTER_LINEAR)
    glow = cv2.addWeighted(roi, min(1.0, 0.92 * opacity), med, min(1.0, 0.62 * opacity * glow_mult), 0)
    glow = cv2.addWeighted(glow, 1.0, wide, min(1.0, 0.88 * opacity * glow_mult), 0)
    frame[ry0:ry1] = cv2.add(frame[ry0:ry1], glow)
    return frame


def run_render_job(job_id, work_dir, media_path, audio_path, cfg):
    out_mp4 = os.path.join(work_dir, "output.mp4")
    proc = None
    cap = None
    writer_q = None
    writer_err = [None]
    try:
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "analyzing"
            JOBS[job_id]["message"] = f"กำลังวิเคราะห์เสียงบน {GPU_NAME}..."
            JOBS[job_id]["progress"] = 6

        w = max(2, (int(cfg.get("width", 1920)) // 2) * 2)
        h = max(2, (int(cfg.get("height", 1080)) // 2) * 2)
        fps = int(cfg.get("fps", 60))
        duration_sec = float(cfg.get("durationSec", 16.0))
        fit_mode = str(cfg.get("fitMode", "cover"))
        bass_intensity = float(cfg.get("bassIntensity", 1.0))
        media_type = str(cfg.get("mediaType", "image"))
        loop_mode = str(cfg.get("videoLoopMode", "repeat"))
        video_speed = float(cfg.get("videoSpeed", 1.0))
        plan = prepare_waveform_plan(w, h, cfg)
        anim_mode = plan["anim_mode"]

        bass_env, bass_onset_flux, amp_env, mel_frames = analyze_audio(audio_path, fps, duration_sec, n_bars=64)
        total_frames = len(bass_env)

        base_img = None
        loop_frames = []
        if media_type == "video":
            cap = cv2.VideoCapture(media_path)
            while True:
                ok, frm = cap.read()
                if not ok:
                    break
                loop_frames.append(fit_frame_to_canvas(frm, w, h, fit_mode))
                if len(loop_frames) >= 1800:
                    break
            cap.release()
            cap = None
            if not loop_frames:
                base_img = np.zeros((h, w, 3), dtype=np.uint8)
        else:
            raw_img = cv2.imread(media_path, cv2.IMREAD_COLOR)
            if raw_img is None:
                raise RuntimeError("อ่านไฟล์รูปภาพบน Colab ไม่สำเร็จ")
            base_img = fit_frame_to_canvas(raw_img, w, h, fit_mode)

        with JOBS_LOCK:
            if JOBS[job_id]["cancel_event"].is_set():
                JOBS[job_id]["status"] = "cancelled"
                return
            JOBS[job_id]["status"] = "rendering"
            JOBS[job_id]["totalFrames"] = total_frames
            mode_tag = "CUDA+NVENC" if (HAS_CUDA and VIDEO_ENCODER == "h264_nvenc") else ("CUDA+x264" if HAS_CUDA else VIDEO_ENCODER)
            JOBS[job_id]["message"] = f"กำลังเรนเดอร์ Turbo ({mode_tag}) บน {GPU_NAME}..."

        use_cuda_batch = HAS_CUDA and torch is not None
        input_pix_fmt = "nv12" if use_cuda_batch else "bgr24"

        ffmpeg_cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-vcodec", "rawvideo",
            "-s", f"{w}x{h}", "-pix_fmt", input_pix_fmt, "-r", str(fps),
            "-i", "-",
            "-i", audio_path,
            "-map", "0:v:0", "-map", "1:a:0",
        ]
        if VIDEO_ENCODER == "h264_nvenc":
            is_hi_px = (w * h) > 1_300_000
            target_br = "5M" if is_hi_px else "3.5M"
            max_br = "8M" if is_hi_px else "5.5M"
            ffmpeg_cmd += [
                "-c:v", "h264_nvenc", "-preset", "p1",
                "-rc", "vbr", "-cq", "23", "-b:v", target_br, "-maxrate", max_br, "-bufsize", "10M",
                "-pix_fmt", "yuv420p",
            ]
        else:
            ffmpeg_cmd += [
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
                "-threads", "0", "-pix_fmt", "yuv420p",
            ]
        ffmpeg_cmd += ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", out_mp4]

        proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, bufsize=64 * 1024 * 1024)

        # Async background writer so GPU rendering overlaps 100% with FFmpeg NVENC pipe I/O
        writer_q = queue.Queue(maxsize=3)

        def pipe_writer():
            try:
                while True:
                    chunk = writer_q.get()
                    if chunk is None:
                        break
                    proc.stdin.write(memoryview(chunk).cast("B"))
            except Exception as exc:
                writer_err[0] = exc

        wt = threading.Thread(target=pipe_writer, daemon=True)
        wt.start()

        t_start = time.time()
        window_frames = max(12.0, fps * 2.6)
        timeline_col = None
        if anim_mode == "timeline":
            n_amp = max(1, len(amp_env))
            b_sz = max(1.0, n_amp / 64.0)
            tl_vals = np.zeros(64, dtype=np.float32)
            for bi in range(64):
                s0 = int(bi * b_sz)
                s1 = min(n_amp, max(s0 + 1, int(math.ceil((bi + 1) * b_sz))))
                seg = amp_env[s0:s1]
                tl_vals[bi] = float(seg.mean() * 0.5 + seg.max() * 0.5) if len(seg) > 0 else 0.0
            tl_min, tl_max = float(tl_vals.min()), float(tl_vals.max())
            if (tl_max - tl_min) > 0.04:
                tl_vals = np.clip(0.14 + (((tl_vals - tl_min) / (tl_max - tl_min)) ** 1.15) * 0.80, 0.0, 1.0)
            timeline_col = tl_vals.astype(np.float32)

        n_loop = len(loop_frames)
        amp_indices = np.arange(len(amp_env))
        u_rec = np.linspace(0.0, 1.0, 64)
        max_amp_idx = max(0, len(amp_env) - 1)
        tl_sym_band_idx = np.clip(
            np.round(np.abs(u_rec - 0.5) * 2.0 * (mel_frames.shape[0] - 1) * 0.9).astype(np.int32),
            0,
            mel_frames.shape[0] - 1,
        )

        def get_spec_col(f_idx):
            if anim_mode == "recorder":
                sf_arr = f_idx + u_rec * window_frames
                base_vals = np.interp(np.clip(sf_arr, 0, max_amp_idx), amp_indices, amp_env)
                over = np.clip((sf_arr - max_amp_idx) / max(1.0, window_frames * 0.15), 0.0, 1.0)
                return np.where(sf_arr > max_amp_idx, base_vals * (1.0 - over), base_vals).astype(np.float32)
            if anim_mode == "timeline":
                # Modulate the ENTIRE Timeline waveform live with real full-band RMS + symmetric Mel energy
                # (Strictly NO bass_env injection — bass stays dedicated to background image punch!)
                live_amp = float(amp_env[min(max_amp_idx, f_idx)])
                live_band = mel_frames[tl_sym_band_idx, min(mel_frames.shape[1] - 1, f_idx)]
                rhythm_mod = 0.20 + 0.64 * live_amp + 0.34 * live_band
                return np.clip(timeline_col * rhythm_mod, 0.0, 1.0).astype(np.float32)
            return mel_frames[:, f_idx]

        def get_loop_idx(f_idx):
            scaled_idx = f_idx * max(0.25, min(4.0, video_speed))
            if loop_mode == "pingpong" and n_loop > 1:
                cycle = (n_loop - 1) * 2
                pos = scaled_idx % cycle
                return int(round(pos if pos <= (n_loop - 1) else cycle - pos))
            return int(scaled_idx) % n_loop

        # Choose batch size safely for VRAM (24 frames @ 1080p FP16 uses ~1.2 GB VRAM -> fits T4/L4/G4/A100)
        batch_size = 24 if (w * h <= 1920 * 1080) else 12
        max_workers = min(8, max(2, os.cpu_count() or 4))

        # Pre-upload static base image to GPU VRAM once
        base_gpu = None
        if use_cuda_batch:
            device = torch.device("cuda")
            if n_loop == 0:
                base_gpu = torch.from_numpy(base_img).to(device=device, dtype=torch.float16).permute(2, 0, 1).unsqueeze(0).contiguous()

        ry0, ry1, rh = plan["roi_y0"], plan["roi_y1"], plan["roi_h"]
        roi_sw, roi_sh = max(64, w // 4), max(16, rh // 4)
        roi_tw, roi_th = max(32, w // 10), max(8, rh // 10)
        opacity = plan["opacity"]
        glow_mult = plan.get("glow_intensity", 1.0)
        trail_amt = plan.get("trail_amount", 0.4)
        show_wf = plan["show"]
        lag_far_f = max(1, int(round(0.066 * fps)))
        lag_near_f = max(1, int(round(0.033 * fps)))

        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            for b_start in range(0, total_frames, batch_size):
                if writer_err[0] is not None:
                    raise writer_err[0]
                with JOBS_LOCK:
                    if JOBS[job_id]["cancel_event"].is_set():
                        JOBS[job_id]["status"] = "cancelled"
                        writer_q.put(None)
                        proc.kill()
                        return

                b_end = min(total_frames, b_start + batch_size)
                cur_b = b_end - b_start
                frame_ids = list(range(b_start, b_end))

                # Step 1: Multi-thread ROI waveform rendering with deterministic ghost trails
                if show_wf:
                    def _render_roi_one(fi):
                        ts = None
                        if trail_amt > 0.02:
                            fi_far = max(0, fi - lag_far_f)
                            fi_near = max(0, fi - lag_near_f)
                            ts = [
                                (get_spec_col(fi_far), fi_far / max(1, fps), 0.16),
                                (get_spec_col(fi_near), fi_near / max(1, fps), 0.30),
                            ]
                        return draw_waveform_roi(get_spec_col(fi), plan, fi / max(1, fps), trail_specs=ts)

                    rois = list(pool.map(_render_roi_one, frame_ids))
                    roi_stack = np.stack(rois, axis=0)
                else:
                    roi_stack = None

                # Step 2: CUDA GPU Batch Zoom + 2-Stage Glow + Composite (or multi-thread CPU fallback)
                if use_cuda_batch:
                    with torch.inference_mode():
                        if n_loop > 0:
                            src_np = np.stack([loop_frames[get_loop_idx(fi)] for fi in frame_ids], axis=0)
                            src_t = torch.from_numpy(src_np).to(device=device, dtype=torch.float16, non_blocking=True).permute(0, 3, 1, 2)
                        else:
                            src_t = base_gpu.expand(cur_b, -1, -1, -1)

                        raw_punch = np.clip(
                            bass_env[b_start:b_end] * 0.58 + bass_onset_flux[b_start:b_end] * 0.42,
                            0.0,
                            1.0,
                        )
                        smooth_p = raw_punch * raw_punch * (3.0 - 2.0 * raw_punch)
                        if bass_intensity > 0.001 and np.any(raw_punch > 0.02):
                            zooms = np.where(raw_punch > 0.02, 1.0 + (smooth_p ** 1.4) * 0.048 * bass_intensity, 1.0).astype(np.float32)
                            if np.any(zooms > 1.0005):
                                inv_z = 1.0 / zooms
                                theta = np.zeros((cur_b, 2, 3), dtype=np.float32)
                                theta[:, 0, 0] = inv_z
                                theta[:, 1, 1] = inv_z
                                theta_t = torch.from_numpy(theta).to(device=device, dtype=torch.float16)
                                grid = F.affine_grid(theta_t, (cur_b, 3, h, w), align_corners=False)
                                out_t = F.grid_sample(src_t, grid, mode="bilinear", padding_mode="border", align_corners=False)
                            else:
                                out_t = src_t.clone()
                            bloom_a = np.where(smooth_p > 0.10, np.minimum(0.22, (smooth_p ** 2.2) * 0.28 * bass_intensity), 0.0).astype(np.float32)
                            if np.any(bloom_a > 0.005):
                                gain_t = torch.from_numpy(1.0 + bloom_a).to(device=device, dtype=torch.float16).view(cur_b, 1, 1, 1)
                                out_t = out_t * gain_t
                        else:
                            out_t = src_t.clone()

                        if show_wf and roi_stack is not None:
                            roi_t = torch.from_numpy(roi_stack).to(device=device, dtype=torch.float16, non_blocking=True).permute(0, 3, 1, 2)
                            if anim_mode == "timeline":
                                # Two-pass Timeline bloom: crisp 24% frosted silhouette right of playhead,
                                # blazing 100% neon + 2-stage bloom + subtle leading edge left of playhead!
                                x_cols = torch.arange(w, device=device, dtype=torch.float32).view(1, 1, 1, w)
                                ph_xs = torch.tensor(
                                    [max(0.0, min(float(w), plan["x_start"] + (fi / max(1, total_frames - 1)) * plan["span_w"])) for fi in frame_ids],
                                    device=device, dtype=torch.float32
                                ).view(cur_b, 1, 1, 1)
                                played_mask = (x_cols < ph_xs).to(torch.float16)
                                unplayed_mask = 1.0 - played_mask

                                played_t = roi_t * played_mask
                                edge_w = max(8.0, float(plan["span_w"]) * 0.025)
                                edge_ramp = (torch.clamp((x_cols - (ph_xs - edge_w)) / edge_w, 0.0, 1.0) * 0.85).to(torch.float16) * played_mask
                                pix_on = (played_t.amax(dim=1, keepdim=True) > 12.0).to(torch.float16)
                                played_t = played_t + (255.0 - played_t) * edge_ramp * pix_on

                                med = F.interpolate(
                                    F.interpolate(played_t, size=(roi_sh, roi_sw), mode="bilinear", align_corners=False),
                                    size=(rh, w), mode="bilinear", align_corners=False,
                                )
                                wide = F.interpolate(
                                    F.interpolate(med, size=(roi_th, roi_tw), mode="bilinear", align_corners=False),
                                    size=(rh, w), mode="bilinear", align_corners=False,
                                )
                                out_t[:, :, ry0:ry1, :] = (
                                    out_t[:, :, ry0:ry1, :]
                                    + roi_t * unplayed_mask * (0.24 * opacity)
                                    + played_t * min(1.0, 0.92 * opacity)
                                    + med * min(1.0, 0.62 * opacity * glow_mult)
                                    + wide * min(1.0, 0.88 * opacity * glow_mult)
                                )
                            else:
                                med = F.interpolate(
                                    F.interpolate(roi_t, size=(roi_sh, roi_sw), mode="bilinear", align_corners=False),
                                    size=(rh, w), mode="bilinear", align_corners=False,
                                )
                                wide = F.interpolate(
                                    F.interpolate(med, size=(roi_th, roi_tw), mode="bilinear", align_corners=False),
                                    size=(rh, w), mode="bilinear", align_corners=False,
                                )
                                out_t[:, :, ry0:ry1, :] = (
                                    out_t[:, :, ry0:ry1, :]
                                    + roi_t * min(1.0, 0.92 * opacity)
                                    + med * min(1.0, 0.62 * opacity * glow_mult)
                                    + wide * min(1.0, 0.88 * opacity * glow_mult)
                                )

                        # Direct GPU BGR -> NV12 (BT.601 TV range): cuts GPU->CPU & pipe I/O by 50% and eliminates CPU swscale!
                        out_t = torch.clamp(out_t, 0.0, 255.0)
                        b_ch = out_t[:, 0, :, :]
                        g_ch = out_t[:, 1, :, :]
                        r_ch = out_t[:, 2, :, :]
                        y_pl = torch.clamp(0.256788 * r_ch + 0.504129 * g_ch + 0.097906 * b_ch + 16.0, 16.0, 235.0).to(torch.uint8)
                        half_t = F.avg_pool2d(out_t, 2, 2)
                        b2 = half_t[:, 0, :, :]
                        g2 = half_t[:, 1, :, :]
                        r2 = half_t[:, 2, :, :]
                        u_pl = torch.clamp(-0.148223 * r2 - 0.290993 * g2 + 0.439216 * b2 + 128.0, 16.0, 240.0).to(torch.uint8)
                        v_pl = torch.clamp(0.439216 * r2 - 0.367788 * g2 - 0.071427 * b2 + 128.0, 16.0, 240.0).to(torch.uint8)
                        uv_pl = torch.stack((u_pl, v_pl), dim=-1).reshape(cur_b, h // 2, w)
                        out_u8 = torch.cat((y_pl, uv_pl), dim=1).contiguous().cpu().numpy()
                else:
                    def _cpu_one(k):
                        fi = frame_ids[k]
                        src_f = loop_frames[get_loop_idx(fi)] if n_loop > 0 else base_img
                        return composite_frame_cpu(
                            src_f,
                            roi_stack[k] if roi_stack is not None else None,
                            bass_env[fi],
                            bass_onset_flux[fi],
                            bass_intensity,
                            plan,
                            fi / max(1, total_frames - 1),
                        )
                    out_u8 = np.stack(list(pool.map(_cpu_one, range(cur_b))), axis=0)

                writer_q.put(out_u8)

                elapsed = max(0.05, time.time() - t_start)
                rfps = b_end / elapsed
                eta = max(0.0, (total_frames - b_end) / max(1.0, rfps))
                pct = min(96, int(8 + (b_end / total_frames) * 88))
                with JOBS_LOCK:
                    JOBS[job_id].update({
                        "progress": pct,
                        "frame": b_end,
                        "renderFps": round(rfps, 1),
                        "etaSec": round(eta, 1),
                        "message": f"Colab {GPU_NAME} ({VIDEO_ENCODER}) · เฟรม {b_end:,}/{total_frames:,} · {rfps:.0f} fps · เหลือ ~{int(eta)} วิ",
                    })

        writer_q.put(None)
        wt.join()
        if writer_err[0] is not None:
            raise writer_err[0]

        with JOBS_LOCK:
            JOBS[job_id]["progress"] = 97
            JOBS[job_id]["message"] = f"กำลังปิดไฟล์ MP4 บน {GPU_NAME}..."

        proc.stdin.close()
        rc = proc.wait()
        if rc != 0 or not os.path.exists(out_mp4):
            raise RuntimeError(f"FFmpeg จบการทำงานผิดพลาด (code={rc})")

        file_size = os.path.getsize(out_mp4)
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "done"
            JOBS[job_id]["progress"] = 100
            JOBS[job_id]["output_path"] = out_mp4
            JOBS[job_id]["fileSize"] = file_size
            JOBS[job_id]["finishedAt"] = time.time()
            JOBS[job_id]["message"] = f"เรนเดอร์เสร็จแล้วบน {GPU_NAME}!"
    except Exception as exc:
        if writer_q is not None:
            try:
                writer_q.put_nowait(None)
            except Exception:
                pass
        if proc and proc.poll() is None:
            proc.kill()
        if cap:
            cap.release()
        with JOBS_LOCK:
            if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                JOBS[job_id]["status"] = "error"
                JOBS[job_id]["error"] = str(exc)
    finally:
        if HAS_CUDA and torch is not None:
            try:
                torch.cuda.empty_cache()
            except Exception:
                pass


@app.get("/health")
def health():
    with JOBS_LOCK:
        active = sum(1 for j in JOBS.values() if j["status"] in ("queued", "analyzing", "rendering"))
    return {"ok": True, "gpu": GPU_NAME, "encoder": VIDEO_ENCODER, "cuda": HAS_CUDA, "activeJobs": active}


@app.post("/render/start")
async def start_render(
    media: UploadFile = File(...),
    audio: UploadFile = File(...),
    config: str = Form(...),
):
    try:
        cfg = json.loads(config)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid config JSON: {exc}")

    job_id = uuid.uuid4().hex[:12]
    work_dir = tempfile.mkdtemp(prefix=f"miximage_{job_id}_")
    media_ext = Path(media.filename or "media.png").suffix or ".png"
    audio_ext = Path(audio.filename or "audio.wav").suffix or ".wav"
    media_path = os.path.join(work_dir, f"media{media_ext}")
    audio_path = os.path.join(work_dir, f"audio{audio_ext}")

    with open(media_path, "wb") as f:
        shutil.copyfileobj(media.file, f)
    with open(audio_path, "wb") as f:
        shutil.copyfileobj(audio.file, f)

    with JOBS_LOCK:
        JOBS[job_id] = {
            "jobId": job_id,
            "status": "queued",
            "progress": 5,
            "frame": 0,
            "totalFrames": 0,
            "renderFps": 0,
            "etaSec": 0,
            "fileSize": 0,
            "finishedAt": 0.0,
            "message": "รับไฟล์เข้าคิว Colab GPU แล้ว...",
            "error": None,
            "gpu": GPU_NAME,
            "encoder": VIDEO_ENCODER,
            "work_dir": work_dir,
            "output_path": None,
            "cancel_event": threading.Event(),
        }

    t = threading.Thread(
        target=run_render_job,
        args=(job_id, work_dir, media_path, audio_path, cfg),
        daemon=True,
    )
    t.start()
    return {"jobId": job_id, "gpu": GPU_NAME, "encoder": VIDEO_ENCODER}


@app.get("/render/status/{job_id}")
def get_status(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        return {
            "jobId": job["jobId"],
            "status": job["status"],
            "progress": job["progress"],
            "frame": job["frame"],
            "totalFrames": job["totalFrames"],
            "renderFps": job["renderFps"],
            "etaSec": job["etaSec"],
            "fileSize": job.get("fileSize", 0),
            "message": job["message"],
            "error": job["error"],
            "gpu": job["gpu"],
            "encoder": job["encoder"],
        }


@app.post("/render/cancel/{job_id}")
def cancel_job(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return {"ok": False}
        job["cancel_event"].set()
        return {"ok": True}


def _cleanup_job(job_id: str, work_dir: str):
    shutil.rmtree(work_dir, ignore_errors=True)
    with JOBS_LOCK:
        JOBS.pop(job_id, None)


def _cleanup_expired_jobs(ttl_sec=900.0):
    now = time.time()
    expired = []
    with JOBS_LOCK:
        for jid, j in list(JOBS.items()):
            fin = j.get("finishedAt", 0.0)
            if fin > 0 and (now - fin) > ttl_sec:
                expired.append((jid, j["work_dir"]))
                JOBS.pop(jid, None)
    for _, wd in expired:
        shutil.rmtree(wd, ignore_errors=True)


@app.get("/render/chunk/{job_id}")
def get_chunk(
    job_id: str,
    offset: int = Query(0, ge=0),
    length: int = Query(8 * 1024 * 1024, ge=1, le=16 * 1024 * 1024),
):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] != "done" or not job["output_path"]:
            raise HTTPException(status_code=404, detail="Rendered file not ready")
        out_mp4 = job["output_path"]
        job["finishedAt"] = time.time()
    if not os.path.exists(out_mp4):
        raise HTTPException(status_code=404, detail="Rendered file missing")
    with open(out_mp4, "rb") as f:
        f.seek(offset)
        data = f.read(length)
    return Response(content=data, media_type="application/octet-stream")


@app.post("/render/ack/{job_id}")
def ack_job(job_id: str, background_tasks: BackgroundTasks):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return {"ok": True}
        work_dir = job["work_dir"]
    background_tasks.add_task(_cleanup_job, job_id, work_dir)
    background_tasks.add_task(_cleanup_expired_jobs)
    return {"ok": True}


@app.get("/render/result/{job_id}")
def get_result(job_id: str, background_tasks: BackgroundTasks):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] != "done" or not job["output_path"]:
            raise HTTPException(status_code=404, detail="Rendered file not ready")
        out_mp4 = job["output_path"]
    background_tasks.add_task(_cleanup_expired_jobs)
    return FileResponse(out_mp4, media_type="video/mp4", filename="miximage_colab_render.mp4")
`;
}

export function generateColabNotebookJson(): string {
  const serverCode = generateColabServerPython();
  const cell1Lines = [
    '# 🚀 MixImage Studio — Google Colab GPU Render Server (L4 / T4 / A100 Auto-Detect)\n',
    '# 1) ไปที่เมนู Runtime -> Change runtime type -> เลือก L4 GPU (แนะนำสุด: มี NVENC แปลง MP4 ไวมาก + ประหยัดโควตากว่า A100)\n',
    '#    หรือเลือก T4 GPU / A100 GPU ก็ได้ ระบบจะตรวจจับตัวเข้ารหัสให้อัตโนมัติ\n',
    '# 2) กดปุ่ม Play ด้านซ้ายของเซลล์นี้ รอ ~25 วินาที แล้วก๊อปปี้ลิงก์ https://....trycloudflare.com ไปวางในหน้า Export ของ MixImage Studio\n',
    '\n',
    '!pip -q install fastapi uvicorn python-multipart opencv-python-headless librosa scipy soundfile\n',
    '!wget -q -O /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x /usr/local/bin/cloudflared\n',
    '\n',
    `server_code = ${JSON.stringify(serverCode)}\n`,
    'with open("colab_render_server.py", "w", encoding="utf-8") as f:\n',
    '    f.write(server_code)\n',
    '\n',
    'import re, subprocess, time, threading\n',
    'import uvicorn\n',
    'import colab_render_server as srv\n',
    '\n',
    '# Start FastAPI server on localhost:8787\n',
    'threading.Thread(\n',
    '    target=lambda: uvicorn.run(srv.app, host="127.0.0.1", port=8787, log_level="warning"),\n',
    '    daemon=True,\n',
    ').start()\n',
    'time.sleep(2)\n',
    '\n',
    '# Open public HTTPS Cloudflare Quick Tunnel over TCP HTTP/2 (avoids Colab UDP/QUIC stalls on large MP4 downloads)\n',
    'tunnel_proc = subprocess.Popen(\n',
    '    ["cloudflared", "tunnel", "--protocol", "http2", "--url", "http://127.0.0.1:8787", "--no-autoupdate"],\n',
    '    stdout=subprocess.PIPE,\n',
    '    stderr=subprocess.STDOUT,\n',
    '    text=True,\n',
    ')\n',
    'tunnel_url = None\n',
    'for line in tunnel_proc.stdout:\n',
    '    m = re.search(r"https://[a-zA-Z0-9-]+\\.trycloudflare\\.com", line)\n',
    '    if m and not tunnel_url:\n',
    '        tunnel_url = m.group(0)\n',
    '        print("\\n" + "=" * 68)\n',
    '        print("🚀 MIXIMAGE STUDIO — COLAB GPU SERVER พร้อมใช้งานแล้ว!")\n',
    '        print(f"   GPU: {srv.GPU_NAME}  |  Encoder: {srv.VIDEO_ENCODER}")\n',
    '        print("👉 ก๊อปปี้ลิงก์ด้านล่างนี้ไปวางในหน้า Export ของเว็บ MixImage Studio:")\n',
    '        print(f"   {tunnel_url}")\n',
    '        print("=" * 68 + "\\n")\n',
    '        print("(เปิดเซลล์นี้ค้างไว้ขณะเรนเดอร์ หากปิดหรือหมดโควตา เว็บจะสลับลงเครื่องให้อัตโนมัติ)")\n',
  ];

  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: {
        name: 'MixImage_Studio_Colab_GPU.ipynb',
        provenance: [],
        gpuType: 'L4',
      },
      kernelspec: {
        name: 'python3',
        display_name: 'Python 3',
      },
      accelerator: 'GPU',
    },
    cells: [
      {
        cell_type: 'markdown',
        metadata: {},
        source: [
          '# MixImage Studio — Colab GPU Render Server (L4 / T4 / A100)\n',
          '\n',
          '1. เลือกเมนู **Runtime → Change runtime type → L4 GPU** *(แนะนำสุด: มีชิป `h264_nvenc` แปลง MP4 เร็วมากและใช้โควตาน้อยกว่า A100 หลายเท่า)* หรือเลือก **T4 / A100** (รองรับอัตโนมัติทุกตัว)\n',
          '2. กดปุ่ม **▶ Run** เซลล์ด้านล่าง แล้วคัดลอกลิงก์ `https://....trycloudflare.com` ไปวางในหน้า **ส่งออกวิดีโอ .MP4** ของ [MixImage Studio (Staging)](https://dev.miximage.shop/)\n',
          '3. หากปิด Colab หรือโควตาหมด หน้าเว็บจะ **สลับมาเรนเดอร์บนเครื่องให้อัตโนมัติ**\n',
        ],
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: cell1Lines,
      },
    ],
  };

  return JSON.stringify(notebook, null, 2);
}
