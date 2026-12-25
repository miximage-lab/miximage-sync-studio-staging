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
    label: 'Volumetric Silk Aurora',
    description: 'ม่านแสงเหนือ 3 มิติ Shader แบบ Volumetric ไหลนุ่มไร้รอยหยักพร้อม ACES Filmic Glow',
  },
  {
    key: 'liquid_chrome_torus',
    label: 'Liquid Plasma Glass Orb',
    description: 'ลูกแก้วพลาสมา 3 มิติเรย์มาร์ชพร้อมแสงสะท้อน Fresnel และระลอกแสงไหลวน',
  },
  {
    key: 'neon_horizon_mesh',
    label: 'Cinematic Horizon Wavefield',
    description: 'ทะเลคลื่นแสง 3 มิติสมูทไร้รอยหยัก ส่องหมอกแสงที่เส้นขอบฟ้าแบบหนังโรง',
  },
  {
    key: 'orbital_particle_galaxy',
    label: 'Velvet Spiral Nebula',
    description: 'เนบิวลากาแล็กซี 3 มิติหมุนวนพร้อมละอองโบเก้นุ่มระดับซินีม่า',
  },
  {
    key: 'prism_glass_rings',
    label: 'Holographic Halo Rings',
    description: 'วงแหวนโฮโลแกรม SDF 3 มิติเรืองแสงฟุ้งนุ่ม แยกเฉดปริซึมไร้ขอบแข็ง',
  },
  {
    key: 'velvet_bokeh_storm',
    label: 'Cinema Optical Bokeh',
    description: 'โบเก้เลนส์ภาพยนตร์ฟุ้งนุ่มพร้อมแสง Light Leak พารัลแลกซ์ 3 ชั้น',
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
# MixImage Studio — Cinema-Grade PyTorch CUDA Volumetric 3D Shader Engine
# Per-pixel analytical GLSL-style shaders + 3-tap temporal motion blur +
# multi-scale pyramid bloom + ACES Filmic tone mapping + anti-banding dither!
# ==============================================================================
import math
import os
import subprocess
import time
import numpy as np

try:
    import torch
    import torch.nn.functional as F
    HAS_CUDA = torch.cuda.is_available()
    DEVICE = torch.device("cuda" if HAS_CUDA else "cpu")
    GPU_NAME = torch.cuda.get_device_name(0) if HAS_CUDA else "CPU"
except Exception as exc:
    raise RuntimeError(f"PyTorch is required for volumetric shaders: {exc}")

PALETTES = {
    "aurora_cyan":     ((0, 245, 255),  (75, 130, 255), (175, 85, 255)),
    "sunset_gold":     ((255, 215, 85), (255, 108, 42), (255, 42, 135)),
    "midnight_violet": ((120, 95, 255), (208, 76, 255), (56, 212, 255)),
    "cyber_magenta":   ((255, 18, 175), (138, 43, 226), (0, 238, 255)),
    "emerald_ice":     ((0, 255, 175),  (18, 196, 218), (155, 248, 255)),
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


def _mix3(c0, c1, c2, u):
    u = torch.clamp(u, 0.0, 1.0)
    t1 = torch.clamp(u * 2.0, 0.0, 1.0).unsqueeze(-1)
    t2 = torch.clamp((u - 0.5) * 2.0, 0.0, 1.0).unsqueeze(-1)
    m = c0 * (1.0 - t1) + c1 * t1
    return m * (1.0 - t2) + c2 * t2


def _aces_filmic(x):
    return torch.clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0)


def _apply_bloom_and_tonemap(img_hwc, glow_strength=1.0):
    g = float(max(0.25, min(2.0, glow_strength)))
    h, w, _ = img_hwc.shape
    t = img_hwc.permute(2, 0, 1).unsqueeze(0)
    q_h, q_w = max(48, h // 4), max(48, w // 4)
    s_h, s_w = max(24, h // 10), max(24, w // 10)
    mid = F.interpolate(t, size=(q_h, q_w), mode="bilinear", align_corners=False)
    wide = F.interpolate(mid, size=(s_h, s_w), mode="bilinear", align_corners=False)
    mid_up = F.interpolate(mid, size=(h, w), mode="bilinear", align_corners=False)
    wide_up = F.interpolate(wide, size=(h, w), mode="bilinear", align_corners=False)
    hdr = t + mid_up * (0.58 * g) + wide_up * (0.76 * g)
    return _aces_filmic(hdr.squeeze(0).permute(1, 2, 0))


def _render_shader_sample(style, xx, yy, phase, c0, c1, c2, bokeh_params):
    """Per-pixel analytical shader sample in linear HDR RGB [0, ~3.0] with ZERO hard edges."""
    sh, sw = xx.shape
    img = torch.zeros((sh, sw, 3), device=DEVICE, dtype=torch.float32)

    if style == "aurora_ribbon_3d":
        # 5 silky analytical volumetric aurora silk curtains with soft Gaussian sheets
        for i in range(5):
            fi = i / 4.0
            freq = 1.65 + i * 0.28
            spd = 1 if i % 2 == 0 else -1
            y_curve = (
                (0.30 - fi * 0.14) * torch.sin(xx * freq + phase * spd + i * 1.15)
                + 0.11 * torch.cos(xx * (freq * 1.7) - phase * 2.0 + i * 0.8)
                + (fi - 0.5) * 0.36
            )
            dist = yy - y_curve
            sigma = 0.042 + 0.022 * fi + 0.012 * torch.sin(xx * 2.3 + phase + i)
            sheet = torch.exp(-(dist * dist) / (2.0 * sigma * sigma))
            core = torch.exp(-(dist * dist) / (2.0 * (sigma * 0.22) ** 2))
            # Soft upward silk aurora drape shimmer
            shimmer = 0.65 + 0.35 * torch.sin(xx * 4.5 + phase * 2.0 + i * 1.7)
            col_u = torch.clamp(fi * 0.85 + 0.15 * torch.sin(xx * 1.1 + phase + i), 0.0, 1.0)
            col = _mix3(c0, c1, c2, col_u)
            edge_fade = torch.exp(-(xx * xx) * 0.22) * (0.45 + 0.55 * torch.cos(torch.clamp(yy * 1.05, -1.4, 1.4)))
            img += col * ((sheet * 0.42 * shimmer + core * 0.55) * edge_fade).unsqueeze(-1)
            img += core.unsqueeze(-1) * edge_fade.unsqueeze(-1) * 0.20

    elif style == "liquid_chrome_torus":
        # Smooth analytical 3D glowing plasma glass orb with Fresnel rim & internal caustics
        r2 = xx * xx + yy * yy
        r = torch.sqrt(r2 + 1e-6)
        ang = torch.atan2(yy, xx)
        rad = 0.58 + 0.03 * math.sin(phase)
        # Soft outer corona halo
        corona = torch.exp(-((r - rad) ** 2) / 0.016) * (0.55 + 0.45 * torch.sin(ang * 3.0 + phase))
        halo_wide = torch.exp(-((r - rad) ** 2) / 0.11)
        # Inside the sphere: smooth pseudo-normal lighting + swirling periodic plasma
        inside = torch.clamp(1.0 - r2 / (rad * rad), 0.0, 1.0)
        z_sph = torch.sqrt(inside)
        fresnel = torch.pow(1.0 - z_sph, 2.8) * (inside > 0.0).float()
        # Swirling periodic liquid waves on sphere surface
        u_s = xx / torch.clamp(z_sph + 0.55, min=0.35)
        v_s = yy / torch.clamp(z_sph + 0.55, min=0.35)
        w1 = torch.sin(u_s * 5.2 + phase + torch.cos(v_s * 4.1 - phase))
        w2 = torch.cos(v_s * 6.0 - phase * 2.0 + torch.sin(u_s * 4.4 + phase))
        caustic = torch.pow(torch.clamp(0.5 + 0.5 * (w1 * 0.55 + w2 * 0.45), 0.0, 1.0), 2.4)
        spec_lx, spec_ly = -0.32 + 0.16 * math.cos(phase), -0.34 + 0.10 * math.sin(phase)
        spec = torch.exp(-((xx - spec_lx) ** 2 + (yy - spec_ly) ** 2) / 0.035) * z_sph
        col = _mix3(c0, c1, c2, torch.clamp(0.5 + 0.4 * caustic - 0.25 * u_s, 0.0, 1.0))
        img += col * (halo_wide.unsqueeze(-1) * 0.26 + corona.unsqueeze(-1) * 0.65)
        img += col * (caustic * inside * 0.58 + fresnel * 1.15).unsqueeze(-1)
        img += (spec * 1.25 + fresnel * 0.35).unsqueeze(-1)

    elif style == "neon_horizon_mesh":
        # Ultra-smooth volumetric perspective neon light ocean + horizon glow sun
        hy = 0.02
        dy_below = torch.clamp(yy - hy, min=0.008)
        is_below = (yy > hy).float()
        z_p = 0.72 / dy_below
        x_p = xx * z_p * 0.85
        scroll = (phase / (2.0 * math.pi)) * 4.0
        # Smooth analytical wave elevation lines (zero jagged wireframe sticks!)
        z_line = torch.abs(torch.sin((z_p - scroll) * math.pi * 0.5))
        x_line = torch.abs(torch.sin(x_p * math.pi * 0.65 + 0.35 * torch.sin(z_p * 0.6 - phase)))
        grid_z = torch.exp(-((1.0 - z_line) ** 2) * (14.0 + z_p * 3.2))
        grid_x = torch.exp(-((1.0 - x_line) ** 2) * (18.0 + z_p * 3.5))
        grid = torch.clamp(grid_z + grid_x * 0.82, 0.0, 1.6)
        depth_fade = torch.exp(-z_p * 0.14) * is_below * torch.clamp(dy_below * 8.0, 0.0, 1.0)
        col_g = _mix3(c0, c1, c2, torch.clamp(z_p / 9.0, 0.0, 1.0))
        img += col_g * (grid * depth_fade * 0.95).unsqueeze(-1)
        # Soft glowing horizon nebula band + retro sunset orb reflection
        hz = torch.exp(-((yy - hy) ** 2) / 0.006)
        hz_wide = torch.exp(-((yy - hy) ** 2) / 0.095)
        sun_r = torch.sqrt(xx * xx + ((yy - (hy - 0.14)) * 1.05) ** 2 + 1e-6)
        sun = torch.clamp((0.34 - sun_r) * 18.0, 0.0, 1.0) * (yy <= hy).float()
        sun_stripes = 0.58 + 0.42 * torch.clamp(torch.sin((yy - hy) * 42.0 + phase), -0.2, 1.0)
        img += _mix3(c1, c0, c2, 0.5 + 0.5 * torch.clamp(xx * 0.5, -1.0, 1.0)) * (hz * 0.85 + hz_wide * 0.28).unsqueeze(-1)
        img += _mix3(c0, c1, c2, torch.clamp((hy - yy) * 2.2, 0.0, 1.0)) * (sun * sun_stripes * 0.72).unsqueeze(-1)

    elif style == "orbital_particle_galaxy":
        # Smooth volumetric logarithmic spiral galaxy + soft glowing bokeh dust clusters
        r = torch.sqrt(xx * xx + (yy * 1.55) ** 2 + 1e-6)
        ang = torch.atan2(yy * 1.55, xx)
        # 3-arm silky spiral nebula
        swirl = torch.cos(3.0 * (ang + phase) - r * 5.6)
        arm = torch.pow(torch.clamp(0.5 + 0.5 * swirl, 0.0, 1.0), 3.2)
        env = torch.exp(-r * 1.65) * (0.25 + 0.75 * torch.clamp(r * 3.0, 0.0, 1.0))
        core = torch.exp(-(r * r) / 0.045)
        # Secondary faint counter-harmonic dust veil
        veil = torch.pow(torch.clamp(0.5 + 0.5 * torch.sin(5.0 * ang - r * 4.2 - phase * 2.0), 0.0, 1.0), 4.0) * torch.exp(-r * 1.9)
        col = _mix3(c0, c1, c2, torch.clamp(r * 0.85, 0.0, 1.0))
        img += col * (arm * env * 1.15 + veil * 0.45).unsqueeze(-1)
        img += (c0 * 0.4 + 0.6) * (core * 0.95).unsqueeze(-1)
        # Soft orbiting glowing starlight bokeh motes (analytical Gaussians!)
        bx, by, bz, br, bspd, boff, bcol = bokeh_params
        for k in range(min(32, len(bx))):
            ka = boff[k] + phase * bspd[k]
            kr = 0.22 + bz[k] * 0.92
            px = math.cos(ka) * kr
            py = math.sin(ka) * kr * 0.56
            d2 = (xx - px) ** 2 + (yy - py) ** 2
            sig2 = (0.0005 + (br[k] * 0.0006))
            mote = torch.exp(-d2 / sig2)
            mc = _mix3(c0, c1, c2, torch.tensor(float(bcol[k]), device=DEVICE).expand_as(xx))
            img += mc * (mote * (0.55 + 0.45 * float(bz[k]))).unsqueeze(-1)

    elif style == "prism_glass_rings":
        # Silky analytical SDF holographic tilted halo rings with RGB chromatic prism split
        for ri in range(4):
            rf = ri / 3.0
            rx = 0.36 + ri * 0.14
            tilt = phase * (1 if ri % 2 == 0 else -1) + ri * 0.82
            ca, sa = math.cos(tilt), math.sin(tilt)
            xr = xx * ca - yy * sa
            yr = xx * sa + yy * ca
            squish = 0.42 + 0.46 * (0.5 + 0.5 * math.sin(phase * (1 if ri < 2 else -2) + ri * 1.25))
            d_ring = torch.abs(torch.sqrt(xr * xr + (yr / max(0.24, squish)) ** 2 + 1e-6) - rx)
            # Soft chromatic RGB SDF split
            disp = 0.011 + 0.006 * math.sin(phase + ri)
            g_r = torch.exp(-((d_ring - disp) ** 2) / 0.00048)
            g_g = torch.exp(-(d_ring ** 2) / 0.00042)
            g_b = torch.exp(-((d_ring + disp) ** 2) / 0.00048)
            wide = torch.exp(-(d_ring ** 2) / 0.0085)
            col = _mix3(c0, c1, c2, torch.clamp(torch.full_like(xx, rf), 0.0, 1.0))
            img[..., 0] += g_r * 0.52 + col[..., 0] * (g_g * 0.55 + wide * 0.28)
            img[..., 1] += g_g * 0.52 + col[..., 1] * (g_g * 0.55 + wide * 0.28)
            img[..., 2] += g_b * 0.52 + col[..., 2] * (g_g * 0.55 + wide * 0.28)

    else:  # velvet_bokeh_storm (Creamy Optical Cinema Bokeh + Light Leaks)
        # Soft sweeping atmospheric light-leak wash
        wash = torch.exp(-((yy + 0.35 * torch.sin(xx * 1.1 + phase)) ** 2) / 0.45) * 0.14
        img += _mix3(c0, c1, c2, torch.clamp(0.5 + 0.45 * torch.sin(xx * 0.7 - phase), 0.0, 1.0)) * wash.unsqueeze(-1)
        bx, by, bz, br, bspd, boff, bcol = bokeh_params
        for k in range(len(bx)):
            px = (float(bx[k]) * 2.0 - 1.0) * 1.35 + 0.24 * math.sin(phase * float(bspd[k]) + float(boff[k]))
            py = (float(by[k]) * 2.0 - 1.0) * 0.92 + 0.18 * math.cos(phase * float(bspd[k]) + float(boff[k]) * 1.3)
            pulse = 0.72 + 0.28 * math.sin(phase * 2.0 + float(boff[k]))
            rad = (0.045 + float(br[k]) * 0.16) * pulse
            d = torch.sqrt((xx - px) ** 2 + (yy - py) ** 2 + 1e-6) / max(0.01, rad)
            # Authentic optical bokeh shape: creamy interior + gentle bright ring rim + soft outer feather
            disc = torch.clamp(1.0 - d * d, 0.0, 1.0) ** 1.35
            rim = torch.exp(-((d - 0.86) ** 2) / 0.032) * 0.65
            orb = (disc * 0.62 + rim * 0.48) * (0.20 + 0.42 * float(bz[k])) * pulse
            mc = _mix3(c0, c1, c2, torch.full_like(xx, float(bcol[k])))
            img += mc * orb.unsqueeze(-1)

    return img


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
    c0 = torch.tensor(pal[0], device=DEVICE, dtype=torch.float32) / 255.0
    c1 = torch.tensor(pal[1], device=DEVICE, dtype=torch.float32) / 255.0
    c2 = torch.tensor(pal[2], device=DEVICE, dtype=torch.float32) / 255.0
    total_frames = max(30, int(round(fps * loop_sec)))

    # On CPU fallback, compute shaders at half res and smoothly bilinearly upsample
    render_scale = 1.0 if HAS_CUDA else 0.5
    sw = max(320, int(round(width * render_scale)))
    sh = max(320, int(round(height * render_scale)))
    aspect = float(width) / float(max(1, height))

    y_lin = torch.linspace(-1.0, 1.0, sh, device=DEVICE, dtype=torch.float32)
    x_lin = torch.linspace(-aspect, aspect, sw, device=DEVICE, dtype=torch.float32)
    yy, xx = torch.meshgrid(y_lin, x_lin, indexing="ij")

    rng = np.random.default_rng(7)
    n_b = 46
    b_x = rng.uniform(0.0, 1.0, size=n_b).astype(np.float32)
    b_y = rng.uniform(0.0, 1.0, size=n_b).astype(np.float32)
    b_z = rng.uniform(0.2, 1.0, size=n_b).astype(np.float32)
    b_r = rng.uniform(0.2, 1.0, size=n_b).astype(np.float32)
    b_spd = rng.integers(1, 3, size=n_b).astype(np.float32)
    b_off = rng.uniform(0.0, 2.0 * math.pi, size=n_b).astype(np.float32)
    b_col = rng.uniform(0.0, 1.0, size=n_b).astype(np.float32)
    bokeh_params = (b_x, b_y, b_z, b_r, b_spd, b_off, b_col)

    is_alpha = output_format == "webm_alpha"
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)

    if is_alpha:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgba",
            "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
            "-auto-alt-ref", "0", "-crf", "22", "-b:v", "0",
            "-row-mt", "1", "-deadline", "good", "-cpu-used", "3",
            out_path,
        ]
        encoder_label = "libvpx-vp9 (alpha)"
    else:
        enc = detect_mp4_encoder()
        if enc == "h264_nvenc":
            vargs = ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "18", "-pix_fmt", "yuv420p"]
        else:
            vargs = ["-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p"]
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
    print(f"🎬 [CUDA Shader] {style} | {palette_name} | {width}x{height} @ {fps}fps ({total_frames} frames) | {GPU_NAME} | {encoder_label}")

    dither_amp = 0.35 / 255.0
    sub_step = (2.0 * math.pi / total_frames) * 0.35

    try:
        with torch.inference_mode():
            for f_idx in range(total_frames):
                base_phase = 2.0 * math.pi * (f_idx / total_frames)
                # 3-tap temporal motion blur for cinema-smooth silk flow at 60fps
                s_prev = _render_shader_sample(style, xx, yy, base_phase - sub_step, c0, c1, c2, bokeh_params)
                s_curr = _render_shader_sample(style, xx, yy, base_phase, c0, c1, c2, bokeh_params)
                s_next = _render_shader_sample(style, xx, yy, base_phase + sub_step, c0, c1, c2, bokeh_params)
                hdr = s_prev * 0.24 + s_curr * 0.52 + s_next * 0.24
                rgb_t = _apply_bloom_and_tonemap(hdr, glow_strength=glow)

                if sw != width or sh != height:
                    rgb_t = F.interpolate(
                        rgb_t.permute(2, 0, 1).unsqueeze(0),
                        size=(height, width),
                        mode="bilinear",
                        align_corners=False,
                    ).squeeze(0).permute(1, 2, 0)

                # Anti-banding micro dither on dark velvet gradients
                dither = (torch.rand((height, width, 1), device=DEVICE, dtype=torch.float32) - 0.5) * dither_amp
                rgb_t = torch.clamp(rgb_t + dither, 0.0, 1.0)

                if is_alpha:
                    max_c = rgb_t.amax(dim=2)
                    alpha_t = torch.clamp(max_c * 1.45, 0.0, 1.0)
                    safe_a = torch.clamp(alpha_t.unsqueeze(-1), min=0.06)
                    straight = torch.clamp(rgb_t / safe_a, 0.0, 1.0)
                    rgba_t = torch.cat((straight, alpha_t.unsqueeze(-1)), dim=2)
                    out_bytes = (rgba_t * 255.0).to(torch.uint8).cpu().numpy().tobytes()
                else:
                    out_bytes = (rgb_t * 255.0).to(torch.uint8).cpu().numpy().tobytes()

                proc.stdin.write(out_bytes)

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
    '# 1) เชื่อม Google Drive เพื่อเก็บคลังคลิป 3D Shader Overlay ระดับซินีม่า (60fps)\n',
    'import os\n',
    'try:\n',
    '    from google.colab import drive\n',
    '    drive.mount("/content/drive")\n',
    '    OUTPUT_DIR = "/content/drive/MyDrive/MixImage_3D_Overlays"\n',
    'except Exception as e:\n',
    '    print("⚠️ ไม่ได้เชื่อมต่อ Google Drive (จะบันทึกไว้ที่ /content/MixImage_3D_Overlays แทน):", e)\n',
    '    OUTPUT_DIR = "/content/MixImage_3D_Overlays"\n',
    'os.makedirs(OUTPUT_DIR, exist_ok=True)\n',
    '\n',
    `engine_code = ${JSON.stringify(engineCode)}\n`,
    'with open("overlay_3d_engine.py", "w", encoding="utf-8") as f:\n',
    '    f.write(engine_code)\n',
    '\n',
    'import overlay_3d_engine as ov3d\n',
    'print(f"✅ พร้อมใช้งาน! CUDA Shader Engine on {ov3d.GPU_NAME} | โฟลเดอร์ปลายทาง: {OUTPUT_DIR}")\n',
  ];

  const cellRender = [
    '#@title 2) เลือกสไตล์ 3D Volumetric Shader แล้วกด ▶ Run เพื่อเจนเก็บลง Google Drive\n',
    'STYLE = "aurora_ribbon_3d" #@param ["aurora_ribbon_3d", "liquid_chrome_torus", "neon_horizon_mesh", "orbital_particle_galaxy", "prism_glass_rings", "velvet_bokeh_storm"]\n',
    'PALETTE = "aurora_cyan" #@param ["aurora_cyan", "sunset_gold", "midnight_violet", "cyber_magenta", "emerald_ice"]\n',
    'RESOLUTION = "1920x1080 (16:9)" #@param ["1920x1080 (16:9)", "1080x1080 (1:1)", "1080x1920 (9:16)"]\n',
    'FPS = 60 #@param [30, 60] {type:"raw"}\n',
    'LOOP_SEC = 10 #@param {type:"slider", min:6, max:20, step:2}\n',
    'GLOW = 1.0 #@param {type:"slider", min:0.4, max:1.8, step:0.1}\n',
    'FORMAT = "mp4_screen" #@param ["mp4_screen", "webm_alpha"]\n',
    'BATCH_ALL_6_STYLES = True #@param {type:"boolean"}\n',
    '\n',
    'import os\n',
    'import overlay_3d_engine as ov3d\n',
    '\n',
    'w, h = ov3d.RESOLUTION_MAP[RESOLUTION]\n',
    'ext = "webm" if FORMAT == "webm_alpha" else "mp4"\n',
    'targets = ov3d.STYLE_KEYS if BATCH_ALL_6_STYLES else [STYLE]\n',
    '\n',
    'for st in targets:\n',
    '    fname = f"shader3d_{st}_{PALETTE}_{w}x{h}_{FPS}fps_{LOOP_SEC}s.{ext}"\n',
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
    'print("\\n🎉 เสร็จเรียบร้อย! เปิดแท็บ Google Drive ใน MixImage Studio แล้วกดปุ่ม \\"✦ ใช้เป็น 3D Overlay\\" ได้เลยครับ!")\n',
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
          '# MixImage Studio — Cinema-Grade PyTorch CUDA 3D Shader Library (L4 GPU → Google Drive)\n',
          '\n',
          'อัปเกรดเป็น **Per-pixel Volumetric Shader แท้บน GPU** (ไม่มีเส้นหยัก/เหลี่ยมแข็ง) พร้อม **3-tap Motion Blur + ACES Filmic Tone Mapping + Anti-banding Dither** 60fps วนลูปไร้รอยต่อ!\n',
          '\n',
          '1. ไปที่ **Runtime → Change runtime type → L4 GPU**\n',
          '2. กด **▶ Run** เซลล์ที่ 1 เพื่อเชื่อม Google Drive (`MyDrive/MixImage_3D_Overlays/`)\n',
          '3. กด **▶ Run** เซลล์ที่ 2 (เปิด `BATCH_ALL_6_STYLES` ไว้ให้แล้ว — เจนรวดเดียวครบ 6 แบบสุดเนียน!)\n',
          '4. กลับไปที่ [MixImage Studio (Staging)](https://dev.miximage.shop/) → แท็บ **Google Drive** → กด **✦ ใช้เป็น 3D Overlay** *(ปิดคลื่นเสียงในเว็บได้ถ้าอยากเน้นแสง 3D ล้วนๆ!)*\n',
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
