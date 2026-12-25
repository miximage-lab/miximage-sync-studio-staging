export const COLAB_3D_OVERLAY_NOTEBOOK_URL =
  'https://colab.research.google.com/github/miximage-lab/miximage-sync-studio-staging/blob/main/colab/MixImage_3D_Overlay_Generator.ipynb';

export interface Overlay3dStyleSpec {
  key: string;
  label: string;
  description: string;
}

export const OVERLAY_3D_STYLES: Overlay3dStyleSpec[] = [
  {
    key: 'aurora_ribbon_3d',
    label: 'Aurora Ribbon 3D',
    description: 'ริบบิ้นแสงเหนือ 3 มิติซ้อนชั้นไหลพริ้วไร้รอยต่อ',
  },
  {
    key: 'liquid_chrome_torus',
    label: 'Liquid Chrome Torus',
    description: 'วงแหวนเกลียว 3 มิติเรืองแสงหมุนนุ่มนวลมีมิติความลึก',
  },
  {
    key: 'neon_horizon_mesh',
    label: 'Neon Horizon Mesh',
    description: 'ตารางคลื่น 3 มิติสไตล์ซินธ์เวฟพุ่งไปข้างหน้าไร้รอยต่อ',
  },
  {
    key: 'orbital_particle_galaxy',
    label: 'Orbital Particle Galaxy',
    description: 'ละอองดาวกาแล็กซี 3 มิติหมุนวนพร้อมโบเก้ฟุ้ง',
  },
  {
    key: 'prism_glass_rings',
    label: 'Prism Glass Rings',
    description: 'วงแหวนปริซึม 3 มิติซ้อนกัน 4 แกนแยกเฉดแสงนุ่ม',
  },
  {
    key: 'velvet_bokeh_storm',
    label: 'Velvet Bokeh Storm',
    description: 'โบเก้แสงกำมะหยี่ลอย 3 ชั้นพารัลแลกซ์เหมาะกับ MV สายละมุน',
  },
];

export const OVERLAY_3D_PALETTES = [
  'aurora_cyan',
  'sunset_gold',
  'midnight_violet',
  'cyber_magenta',
  'emerald_ice',
] as const;

export function generate3dOverlayPython(): string {
  return String.raw`# ==============================================================================
# MixImage Studio — 3D Seamless Overlay Loop Generator (Colab L4 / T4 / A100)
# สร้างคลิปคลื่นเสียง/แสง 3D วนลูปไร้รอยต่อ 60fps เก็บตรงลง Google Drive
# ==============================================================================
import math
import os
import subprocess
import time
import numpy as np
import cv2

try:
    import torch
    import torch.nn.functional as F
    HAS_CUDA = torch.cuda.is_available()
    DEVICE = torch.device("cuda" if HAS_CUDA else "cpu")
    GPU_NAME = torch.cuda.get_device_name(0) if HAS_CUDA else "CPU"
except Exception:
    torch = None
    F = None
    HAS_CUDA = False
    DEVICE = None
    GPU_NAME = "CPU"

PALETTES = {
    "aurora_cyan":     ((0, 245, 255),  (80, 140, 255), (168, 85, 247)),
    "sunset_gold":     ((255, 215, 70), (255, 110, 40), (255, 45, 140)),
    "midnight_violet": ((140, 110, 255),(210, 80, 255), (60, 210, 255)),
    "cyber_magenta":   ((255, 0, 170),  (138, 43, 226), (0, 235, 255)),
    "emerald_ice":     ((0, 255, 170),  (20, 195, 215), (140, 245, 255)),
}

STYLE_KEYS = [
    "aurora_ribbon_3d",
    "liquid_chrome_torus",
    "neon_horizon_mesh",
    "orbital_particle_galaxy",
    "prism_glass_rings",
    "velvet_bokeh_storm",
]

RESOLUTION_MAP = {
    "1080x1080 (1:1)":  (1080, 1080),
    "1920x1080 (16:9)": (1920, 1080),
    "1080x1920 (9:16)": (1080, 1920),
}


def detect_mp4_encoder():
    try:
        out = subprocess.check_output(
            ["ffmpeg", "-hide_banner", "-encoders"],
            stderr=subprocess.STDOUT,
            text=True,
        )
        if HAS_CUDA and "h264_nvenc" in out:
            test = subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1:r=30",
                    "-c:v", "h264_nvenc", "-preset", "p1", "-f", "null", "-",
                ],
                capture_output=True,
            )
            if test.returncode == 0:
                return "h264_nvenc"
    except Exception:
        pass
    return "libx264"


def lerp_rgb(c1, c2, t):
    t = max(0.0, min(1.0, float(t)))
    return (
        c1[0] * (1.0 - t) + c2[0] * t,
        c1[1] * (1.0 - t) + c2[1] * t,
        c1[2] * (1.0 - t) + c2[2] * t,
    )


def sample_pal(pal, u):
    u = max(0.0, min(1.0, float(u)))
    if u < 0.5:
        return lerp_rgb(pal[0], pal[1], u * 2.0)
    return lerp_rgb(pal[1], pal[2], (u - 0.5) * 2.0)


def apply_bloom_rgb(rgb_f32, glow_strength=1.0):
    """Fast multi-scale pyramid bloom in float32 RGB [0, 1]. Uses CUDA when available."""
    h, w, _ = rgb_f32.shape
    g = float(max(0.2, min(2.0, glow_strength)))

    if torch is not None and HAS_CUDA:
        with torch.inference_mode():
            t = torch.from_numpy(rgb_f32).to(DEVICE, dtype=torch.float16).permute(2, 0, 1).unsqueeze(0)
            q_h, q_w = max(48, h // 4), max(48, w // 4)
            s_h, s_w = max(24, h // 10), max(24, w // 10)
            mid = F.interpolate(t, size=(q_h, q_w), mode="bilinear", align_corners=False)
            wide = F.interpolate(mid, size=(s_h, s_w), mode="bilinear", align_corners=False)
            mid_up = F.interpolate(mid, size=(h, w), mode="bilinear", align_corners=False)
            wide_up = F.interpolate(wide, size=(h, w), mode="bilinear", align_corners=False)
            out = t + mid_up * (0.68 * g) + wide_up * (0.85 * g)
            out = torch.clamp(out, 0.0, 1.0)
            return out.squeeze(0).permute(1, 2, 0).to(torch.float32).cpu().numpy()

    mid = cv2.resize(rgb_f32, (max(48, w // 4), max(48, h // 4)), interpolation=cv2.INTER_LINEAR)
    wide = cv2.resize(mid, (max(24, w // 10), max(24, h // 10)), interpolation=cv2.INTER_LINEAR)
    mid_up = cv2.resize(mid, (w, h), interpolation=cv2.INTER_LINEAR)
    wide_up = cv2.resize(wide, (w, h), interpolation=cv2.INTER_LINEAR)
    return np.clip(rgb_f32 + mid_up * (0.68 * g) + wide_up * (0.85 * g), 0.0, 1.0)


def _proj(x, y, z, w, h, fov=1.18):
    zc = np.maximum(0.45, z)
    scale = (min(w, h) * 0.5) * fov / zc
    return w * 0.5 + x * scale, h * 0.5 - y * scale, scale


def render_frame_rgb(style, frame_idx, total_frames, w, h, pal, glow, galaxy_pts, bokeh_pts):
    """Renders one seamless periodic 3D frame (float32 RGB [0, 1])."""
    phase = 2.0 * math.pi * (frame_idx / total_frames)
    canvas = np.zeros((h, w, 3), dtype=np.float32)

    if style == "aurora_ribbon_3d":
        n_ribbons = 5
        segs = 180
        u = np.linspace(-1.0, 1.0, segs, dtype=np.float32)
        ribbon_layer = np.zeros((h, w, 3), dtype=np.float32)
        for r in range(n_ribbons):
            rf = r / max(1, n_ribbons - 1)
            base_z = 1.9 + rf * 1.15
            x = u * (1.85 + 0.25 * math.sin(phase + r * 0.8))
            y = (
                0.28 * np.sin(u * 2.6 + phase + r * 0.9)
                + 0.14 * np.cos(u * 4.1 - phase * 2.0 + r * 1.4)
                + (rf - 0.5) * 0.34
            )
            z = base_z + 0.42 * np.cos(u * 2.1 + phase + r * 0.7)
            px, py, sc = _proj(x, y, z, w, h, fov=1.22)
            col = sample_pal(pal, rf)
            # Soft wide ribbon body + crisp bright silk core
            pts = np.stack([px, py], axis=1).astype(np.int32)
            ribbon_layer.fill(0.0)
            c_norm = (col[0] / 255.0, col[1] / 255.0, col[2] / 255.0)
            thick_outer = max(4, int((min(w, h) * 0.016) * (0.65 + 0.45 * (1.0 - rf))))
            cv2.polylines(ribbon_layer, [pts], False, tuple(c * 0.48 for c in c_norm), thick_outer, cv2.LINE_AA)
            cv2.polylines(ribbon_layer, [pts], False, c_norm, max(2, thick_outer // 3), cv2.LINE_AA)
            cv2.polylines(ribbon_layer, [pts], False, (0.95, 0.98, 1.0), max(1, thick_outer // 7), cv2.LINE_AA)
            canvas += ribbon_layer

    elif style == "liquid_chrome_torus":
        n_pts = 420
        t = np.linspace(0.0, 2.0 * math.pi, n_pts, endpoint=False, dtype=np.float32)
        p_k, q_k = 3.0, 2.0
        r_tube = 0.62 + 0.22 * np.cos(q_k * t + phase)
        x = r_tube * np.cos(p_k * t + phase)
        y = r_tube * np.sin(p_k * t + phase)
        z = 0.34 * np.sin(q_k * t - phase)
        # Gentle periodic 3D tumble
        ay = phase
        ax = 0.45 * math.sin(phase)
        cy, sy = math.cos(ay), math.sin(ay)
        cx, sx = math.cos(ax), math.sin(ax)
        xr = x * cy + z * sy
        zr = -x * sy + z * cy
        yr = y * cx - zr * sx
        zr2 = y * sx + zr * cx + 2.45
        px, py, sc = _proj(xr, yr, zr2, w, h, fov=1.35)
        order = np.argsort(-zr2)
        for i in order:
            nxt = (i + 1) % n_pts
            depth_t = max(0.0, min(1.0, (3.4 - float(zr2[i])) / 1.9))
            col = sample_pal(pal, (i / n_pts + frame_idx / total_frames) % 1.0)
            c_norm = (col[0] / 255.0, col[1] / 255.0, col[2] / 255.0)
            rad = max(2, int((0.024 * min(w, h)) * (0.45 + 0.85 * depth_t)))
            lum = 0.32 + 0.72 * depth_t
            cv2.line(
                canvas,
                (int(px[i]), int(py[i])),
                (int(px[nxt]), int(py[nxt])),
                tuple(c * lum for c in c_norm),
                rad * 2,
                cv2.LINE_AA,
            )
            cv2.circle(
                canvas,
                (int(px[i]), int(py[i])),
                max(1, rad // 2),
                (min(1.0, 0.35 + c_norm[0] * 0.75 * lum), min(1.0, 0.35 + c_norm[1] * 0.75 * lum), min(1.0, 0.35 + c_norm[2] * 0.75 * lum)),
                -1,
                cv2.LINE_AA,
            )

    elif style == "neon_horizon_mesh":
        n_x = 34
        n_z = 26
        scroll = (frame_idx / total_frames) * 2.0  # exactly 2 grid rows per seamless loop
        xs = np.linspace(-2.6, 2.6, n_x, dtype=np.float32)
        c_near = tuple(v / 255.0 for v in pal[0])
        c_far = tuple(v / 255.0 for v in pal[2])
        grid_px = np.zeros((n_z, n_x), dtype=np.float32)
        grid_py = np.zeros((n_z, n_x), dtype=np.float32)
        grid_fade = np.zeros((n_z,), dtype=np.float32)
        for zi in range(n_z):
            z_raw = 0.9 + (zi + (1.0 - (scroll % 1.0))) * 0.24
            fade = max(0.0, min(1.0, 1.0 - (z_raw - 0.9) / 6.2))
            grid_fade[zi] = fade * fade
            wave = (
                0.22 * np.sin(xs * 2.1 + phase)
                + 0.14 * np.cos(xs * 3.4 - z_raw * 1.4 + phase)
                + 0.08 * np.sin(z_raw * 2.2 - phase * 2.0)
            )
            px, py, _ = _proj(xs, wave - 0.62, np.full_like(xs, z_raw), w, h, fov=1.22)
            grid_px[zi] = px
            grid_py[zi] = py
        for zi in range(n_z - 1):
            fade = float(grid_fade[zi])
            if fade <= 0.02:
                continue
            col = (
                c_far[0] * (1.0 - fade) + c_near[0] * fade,
                c_far[1] * (1.0 - fade) + c_near[1] * fade,
                c_far[2] * (1.0 - fade) + c_near[2] * fade,
            )
            col_f = tuple(c * (0.2 + 0.95 * fade) for c in col)
            pts = np.stack([grid_px[zi], grid_py[zi]], axis=1).astype(np.int32)
            cv2.polylines(canvas, [pts], False, col_f, max(1, int(1.5 + fade * 2.2)), cv2.LINE_AA)
            if zi < n_z - 1:
                for xi in range(0, n_x, 2):
                    cv2.line(
                        canvas,
                        (int(grid_px[zi, xi]), int(grid_py[zi, xi])),
                        (int(grid_px[zi + 1, xi]), int(grid_py[zi + 1, xi])),
                        col_f,
                        max(1, int(1.0 + fade * 1.5)),
                        cv2.LINE_AA,
                    )
        # Soft luminous horizon bar (normalized [0, 1])
        hy = int(h * 0.50)
        cv2.line(canvas, (0, hy), (w, hy), tuple((c / 255.0) * 0.55 for c in sample_pal(pal, 0.5)), 2, cv2.LINE_AA)

    elif style == "orbital_particle_galaxy":
        r_g, theta0, y0, col_u, sz = galaxy_pts
        theta = theta0 + phase
        x = r_g * np.cos(theta)
        z = r_g * np.sin(theta) + 2.65
        y = y0 + 0.14 * np.sin(theta * 2.0 - phase)
        # Subtle periodic camera tilt
        tilt = 0.28 + 0.12 * math.sin(phase)
        ct, st = math.cos(tilt), math.sin(tilt)
        yr = y * ct - (z - 2.65) * st
        zr = y * st + (z - 2.65) * ct + 2.65
        px, py, sc = _proj(x, yr, zr, w, h, fov=1.28)
        order = np.argsort(-zr)
        for i in order:
            if not (0 <= px[i] < w and 0 <= py[i] < h):
                continue
            depth_t = max(0.05, min(1.0, (4.0 - float(zr[i])) / 2.6))
            col = sample_pal(pal, float(col_u[i]))
            c_norm = tuple((v / 255.0) * (0.28 + 0.82 * depth_t) for v in col)
            rad = max(1, int(sz[i] * (min(w, h) / 1080.0) * (0.55 + 1.15 * depth_t)))
            cv2.circle(canvas, (int(px[i]), int(py[i])), rad, c_norm, -1, cv2.LINE_AA)

    elif style == "prism_glass_rings":
        n_rings = 4
        segs = 160
        t = np.linspace(0.0, 2.0 * math.pi, segs, endpoint=False, dtype=np.float32)
        for ri in range(n_rings):
            rf = ri / max(1, n_rings - 1)
            radius = 0.50 + ri * 0.17
            x0 = radius * np.cos(t)
            y0 = radius * np.sin(t)
            z0 = np.zeros_like(t)
            speed_x = (ri + 1) * (1 if ri % 2 == 0 else -1)
            speed_y = 1 if ri < 2 else -2
            ax = phase * speed_x + ri * 0.7
            ay = phase * speed_y + ri * 1.1
            cx, sx = math.cos(ax), math.sin(ax)
            cy, sy = math.cos(ay), math.sin(ay)
            y1 = y0 * cx - z0 * sx
            z1 = y0 * sx + z0 * cx
            x2 = x0 * cy + z1 * sy
            z2 = -x0 * sy + z1 * cy + 2.35
            px, py, _ = _proj(x2, y1, z2, w, h, fov=1.22)
            col = sample_pal(pal, rf)
            c_norm = tuple(v / 255.0 for v in col)
            pts = np.stack([px, py], axis=1).astype(np.int32)
            thick = max(2, int((min(w, h) / 1080.0) * (4.8 - ri * 0.55)))
            # Subtle chromatic RGB dispersion offset
            cv2.polylines(canvas, [pts + np.array([2, 0], dtype=np.int32)], True, (c_norm[0] * 0.45, 0.0, 0.0), thick, cv2.LINE_AA)
            cv2.polylines(canvas, [pts + np.array([-2, 0], dtype=np.int32)], True, (0.0, 0.0, c_norm[2] * 0.45), thick, cv2.LINE_AA)
            cv2.polylines(canvas, [pts], True, c_norm, thick, cv2.LINE_AA)
            cv2.polylines(canvas, [pts], True, (0.94, 0.97, 1.0), max(1, thick // 3), cv2.LINE_AA)

    else:  # velvet_bokeh_storm (fast ROI soft radial bokeh orbs)
        bx, by, bz, br, bspd, boff, bcol = bokeh_pts
        n_b = len(bx)
        for i in range(n_b):
            cx_f = (bx[i] + 0.14 * math.sin(phase * bspd[i] + boff[i])) * w
            cy_f = (by[i] + 0.12 * math.cos(phase * bspd[i] + boff[i] * 1.3)) * h
            pulse = 0.72 + 0.28 * math.sin(phase * 2.0 + boff[i])
            rad = max(6, int(br[i] * (min(w, h) / 1080.0) * pulse))
            x0 = max(0, int(cx_f) - rad)
            y0 = max(0, int(cy_f) - rad)
            x1 = min(w, int(cx_f) + rad + 1)
            y1 = min(h, int(cy_f) + rad + 1)
            if x1 <= x0 or y1 <= y0:
                continue
            yy, xx = np.ogrid[y0:y1, x0:x1]
            dist2 = ((xx - cx_f) ** 2 + (yy - cy_f) ** 2) / float(max(1, rad * rad))
            mask = np.clip(1.0 - dist2, 0.0, 1.0)
            falloff = (mask * mask * (0.42 + 0.58 * (1.0 - np.abs(dist2 - 0.72) * 0.65))).astype(np.float32)
            col = sample_pal(pal, float(bcol[i]))
            intensity = (0.28 + 0.42 * float(bz[i])) * pulse
            canvas[y0:y1, x0:x1, 0] += falloff * (col[0] / 255.0) * intensity
            canvas[y0:y1, x0:x1, 1] += falloff * (col[1] / 255.0) * intensity
            canvas[y0:y1, x0:x1, 2] += falloff * (col[2] / 255.0) * intensity

    canvas = np.clip(canvas, 0.0, 1.0)
    return apply_bloom_rgb(canvas, glow_strength=glow)


def render_overlay_clip(
    style,
    palette_name,
    out_path,
    width=1080,
    height=1080,
    fps=60,
    loop_sec=10,
    glow=1.0,
    output_format="mp4_screen",
):
    pal = PALETTES.get(palette_name, PALETTES["aurora_cyan"])
    total_frames = max(30, int(round(fps * loop_sec)))

    rng = np.random.default_rng(42)
    # Deterministic galaxy particles
    n_g = 900
    g_arm = rng.integers(0, 3, size=n_g)
    g_r = 0.18 + (rng.random(n_g) ** 0.78) * 1.48
    g_theta = g_arm * (2.0 * math.pi / 3.0) + g_r * 2.35 + rng.normal(0.0, 0.24, size=n_g)
    g_y = rng.normal(0.0, 0.12, size=n_g) * (1.1 - g_r * 0.35)
    g_col = np.clip(g_r / 1.65, 0.0, 1.0)
    g_sz = 1.6 + rng.random(n_g) * 5.2
    galaxy_pts = (g_r.astype(np.float32), g_theta.astype(np.float32), g_y.astype(np.float32), g_col.astype(np.float32), g_sz.astype(np.float32))

    # Deterministic bokeh orbs
    n_b = 75
    b_x = rng.uniform(0.02, 0.98, size=n_b).astype(np.float32)
    b_y = rng.uniform(0.04, 0.96, size=n_b).astype(np.float32)
    b_z = rng.uniform(0.25, 1.0, size=n_b).astype(np.float32)
    b_r = (14.0 + b_z * 54.0).astype(np.float32)
    b_spd = rng.integers(1, 3, size=n_b).astype(np.float32)
    b_off = rng.uniform(0.0, 2.0 * math.pi, size=n_b).astype(np.float32)
    b_col = rng.uniform(0.0, 1.0, size=n_b).astype(np.float32)
    bokeh_pts = (b_x, b_y, b_z, b_r, b_spd, b_off, b_col)

    is_alpha = output_format == "webm_alpha"
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)

    if is_alpha:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgba",
            "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
            "-auto-alt-ref", "0", "-crf", "24", "-b:v", "0",
            "-row-mt", "1", "-deadline", "good", "-cpu-used", "3",
            out_path,
        ]
        encoder_label = "libvpx-vp9 (alpha)"
    else:
        enc = detect_mp4_encoder()
        if enc == "h264_nvenc":
            vargs = ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19", "-pix_fmt", "yuv420p"]
        else:
            vargs = ["-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p"]
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
            *vargs, "-movflags", "+faststart",
            out_path,
        ]
        encoder_label = enc

    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.time()
    print(f"🎬 Rendering {style} | {palette_name} | {width}x{height} @ {fps}fps ({total_frames} frames) | {encoder_label} ...")

    try:
        for f_idx in range(total_frames):
            rgb_f = render_frame_rgb(
                style, f_idx, total_frames, width, height, pal, glow, galaxy_pts, bokeh_pts
            )
            if is_alpha:
                max_c = np.max(rgb_f, axis=2)
                alpha_f = np.clip(max_c * 1.38, 0.0, 1.0)
                safe_a = np.maximum(alpha_f[..., None], 0.06)
                straight_rgb = np.clip(rgb_f / safe_a, 0.0, 1.0)
                rgba_u8 = np.empty((height, width, 4), dtype=np.uint8)
                rgba_u8[..., :3] = (straight_rgb * 255.0).astype(np.uint8)
                rgba_u8[..., 3] = (alpha_f * 255.0).astype(np.uint8)
                proc.stdin.write(rgba_u8.tobytes())
            else:
                rgb_u8 = (np.clip(rgb_f, 0.0, 1.0) * 255.0).astype(np.uint8)
                proc.stdin.write(rgb_u8.tobytes())

            if (f_idx + 1) % max(30, total_frames // 5) == 0 or f_idx == total_frames - 1:
                elapsed = max(0.01, time.time() - t0)
                pct = int((f_idx + 1) / total_frames * 100)
                print(f"   {pct}% ({f_idx + 1}/{total_frames}) · {(f_idx + 1) / elapsed:.1f} fps")
        proc.stdin.close()
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"FFmpeg error code={rc}")
    except Exception:
        if proc.poll() is None:
            proc.kill()
        raise

    mb = os.path.getsize(out_path) / (1024 * 1024)
    print(f"✅ บันทึกเสร็จ: {out_path} ({mb:.1f} MB) ใน {time.time() - t0:.1f} วิ")
`;
}

export function generate3dOverlayNotebookJson(): string {
  const engineCode = generate3dOverlayPython();
  const cellSetup = [
    '# 1) เชื่อม Google Drive เพื่อเก็บคลังคลิป 3D Overlay และติดตั้งไลบรารี\n',
    'import os\n',
    'try:\n',
    '    from google.colab import drive\n',
    '    drive.mount("/content/drive")\n',
    '    OUTPUT_DIR = "/content/drive/MyDrive/MixImage_3D_Overlays"\n',
    'except Exception as e:\n',
    '    print("⚠️ ไม่ได้เชื่อมต่อ Google Drive (จะบันทึกไว้ที่ /content/MixImage_3D_Overlays แทน):", e)\n',
    '    OUTPUT_DIR = "/content/MixImage_3D_Overlays"\n',
    'os.makedirs(OUTPUT_DIR, exist_ok=True)\n',
    '!pip -q install opencv-python-headless numpy\n',
    '\n',
    `engine_code = ${JSON.stringify(engineCode)}\n`,
    'with open("overlay_3d_engine.py", "w", encoding="utf-8") as f:\n',
    '    f.write(engine_code)\n',
    '\n',
    'import overlay_3d_engine as ov3d\n',
    'print(f"✅ พร้อมใช้งาน! GPU: {ov3d.GPU_NAME} | โฟลเดอร์ปลายทาง: {OUTPUT_DIR}")\n',
  ];

  const cellRender = [
    '#@title 2) เลือกสไตล์ 3D แล้วกด ▶ Run เพื่อเจนคลังลูปไร้รอยต่อเก็บลง Google Drive\n',
    'STYLE = "aurora_ribbon_3d" #@param ["aurora_ribbon_3d", "liquid_chrome_torus", "neon_horizon_mesh", "orbital_particle_galaxy", "prism_glass_rings", "velvet_bokeh_storm"]\n',
    'PALETTE = "aurora_cyan" #@param ["aurora_cyan", "sunset_gold", "midnight_violet", "cyber_magenta", "emerald_ice"]\n',
    'RESOLUTION = "1080x1080 (1:1)" #@param ["1080x1080 (1:1)", "1920x1080 (16:9)", "1080x1920 (9:16)"]\n',
    'FPS = 60 #@param [30, 60] {type:"raw"}\n',
    'LOOP_SEC = 10 #@param {type:"slider", min:6, max:20, step:2}\n',
    'GLOW = 1.0 #@param {type:"slider", min:0.4, max:1.8, step:0.1}\n',
    'FORMAT = "mp4_screen" #@param ["mp4_screen", "webm_alpha"]\n',
    'BATCH_ALL_6_STYLES = False #@param {type:"boolean"}\n',
    '\n',
    'import os\n',
    'import overlay_3d_engine as ov3d\n',
    '\n',
    'w, h = ov3d.RESOLUTION_MAP[RESOLUTION]\n',
    'ext = "webm" if FORMAT == "webm_alpha" else "mp4"\n',
    'targets = ov3d.STYLE_KEYS if BATCH_ALL_6_STYLES else [STYLE]\n',
    '\n',
    'for st in targets:\n',
    '    fname = f"overlay3d_{st}_{PALETTE}_{w}x{h}_{FPS}fps_{LOOP_SEC}s.{ext}"\n',
    '    out_path = os.path.join(OUTPUT_DIR, fname)\n',
    '    ov3d.render_overlay_clip(\n',
    '        style=st,\n',
    '        palette_name=PALETTE,\n',
    '        out_path=out_path,\n',
    '        width=w,\n',
    '        height=h,\n',
    '        fps=int(FPS),\n',
    '        loop_sec=int(LOOP_SEC),\n',
    '        glow=float(GLOW),\n',
    '        output_format=FORMAT,\n',
    '    )\n',
    '\n',
    'print("\\n🎉 เสร็จเรียบร้อย! เปิดแท็บ Google Drive ใน MixImage Studio แล้วกดปุ่ม \\"ใช้เป็น 3D Overlay\\" ได้เลยครับ!")\n',
  ];

  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: {
        name: 'MixImage_3D_Overlay_Generator.ipynb',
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
          '# MixImage Studio — คลังสร้างคลิป 3D Overlay Loop ไร้รอยต่อ (Colab GPU → Google Drive)\n',
          '\n',
          '1. ไปที่เมนู **Runtime → Change runtime type → L4 GPU** *(แนะนำสุด: แปลง `h264_nvenc` ไวมากและประหยัดโควตา CU)* หรือเลือก **T4 GPU**\n',
          '2. กด **▶ Run** เซลล์ที่ 1 เพื่อเชื่อมต่อ Google Drive (ไฟล์จะเก็บที่ `MyDrive/MixImage_3D_Overlays/`)\n',
          '3. เลือกสไตล์ 3D / โทนสี / รูปแบบไฟล์ (`mp4_screen` เร็วสุดใช้โหมด **Screen**, หรือ `webm_alpha` พื้นใสใช้โหมด **Alpha**) แล้วกด **▶ Run** เซลล์ที่ 2\n',
          '4. กลับไปที่ [MixImage Studio (Staging)](https://dev.miximage.shop/) → เปิดแท็บ **Google Drive** → กดปุ่ม **ใช้เป็น 3D Overlay** เพื่อนำมาซ้อนทับเพลงไหนก็ได้ทันที!\n',
        ],
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: cellSetup,
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: cellRender,
      },
    ],
  };

  return JSON.stringify(notebook, null, 2);
}
