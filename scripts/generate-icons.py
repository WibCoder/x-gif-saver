#!/usr/bin/env python3
"""Generate the local PNG icons (16/32/48/128) for X 动图保存器 using Pillow.

Design: rounded coral gradient tile, bold white "GIF" lettering, white download arrow
into a tray. Rendered at 1024px and downsampled with Lanczos for crisp small sizes.
No network access, no external assets.
"""
from __future__ import annotations

import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "src", "assets", "icons")
SIZES = [16, 32, 48, 128]
BASE = 1024
WHITE = (255, 255, 255, 255)


def find_font(size: int) -> ImageFont.FreeTypeFont:
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\seguisb.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_tile() -> Image.Image:
    # Diagonal warm-coral to rose gradient, computed small and upscaled smoothly.
    start = (255, 122, 74)
    end = (205, 26, 76)
    small = Image.new("RGB", (128, 128))
    px = small.load()
    for y in range(128):
        for x in range(128):
            t = (x + y) / 254.0
            px[x, y] = lerp(start, end, t)
    grad = small.resize((BASE, BASE), Image.Resampling.LANCZOS).convert("RGBA")

    # Soft top-left sheen.
    sheen = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.ellipse((-260, -360, 760, 420), fill=(255, 255, 255, 46))
    sheen = sheen.filter(ImageFilter.GaussianBlur(70))
    grad = Image.alpha_composite(grad, sheen)

    # Rounded-square mask.
    mask = Image.new("L", (BASE, BASE), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, BASE - 1, BASE - 1), radius=232, fill=255)
    grad.putalpha(mask)

    # Subtle inner highlight border.
    border = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    bd = ImageDraw.Draw(border)
    bd.rounded_rectangle((14, 14, BASE - 15, BASE - 15), radius=220, outline=(255, 255, 255, 54), width=14)
    grad = Image.alpha_composite(grad, border)
    return grad


def glyph_layer() -> Image.Image:
    layer = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    # "GIF" lettering, upper-middle.
    font = find_font(390)
    text = "GIF"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (BASE - tw) // 2 - bbox[0]
    ty = 172 - bbox[1]
    draw.text((tx, ty), text, font=font, fill=WHITE)
    text_bottom = 172 + th

    # Download arrow (shaft + head), centered under the text.
    center_x = BASE // 2
    arrow_top = text_bottom + 58
    head_top = arrow_top + 82
    tip_y = head_top + 160
    shaft_half = 44
    draw.rounded_rectangle(
        (center_x - shaft_half, arrow_top, center_x + shaft_half, head_top + 22),
        radius=shaft_half,
        fill=WHITE,
    )
    head_half = 124
    draw.polygon(
        [
            (center_x - head_half, head_top),
            (center_x + head_half, head_top),
            (center_x, tip_y),
        ],
        fill=WHITE,
    )
    # Small rounded cap on the tip for a friendlier silhouette.
    draw.ellipse((center_x - 13, tip_y - 23, center_x + 13, tip_y + 3), fill=WHITE)

    # Tray: U-shaped white bracket with an open top, drawn by punching an inner hole.
    tray_top = tip_y - 64
    tray_bottom = 900
    tray_half = 212
    draw.rounded_rectangle(
        (center_x - tray_half, tray_top, center_x + tray_half, tray_bottom),
        radius=54,
        fill=WHITE,
    )
    # Punch inner cutout; it opens the top and leaves side walls + bottom bar.
    inner_half = tray_half - 46
    draw.rounded_rectangle(
        (center_x - inner_half, tray_top - 60, center_x + inner_half, tray_bottom - 50),
        radius=26,
        fill=(0, 0, 0, 0),
    )
    # Re-punch the gap around the arrowhead so the tray stays visually behind it only at the tip.
    return layer


def build_master() -> Image.Image:
    tile = gradient_tile()
    glyph = glyph_layer()

    # Soft dark drop shadow for depth.
    shadow = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    shadow.paste((64, 8, 24, 130), (0, 0), glyph.getchannel("A"))
    shadow = shadow.filter(ImageFilter.GaussianBlur(16))
    shadow = shadow.transform(shadow.size, Image.Transform.AFFINE, (1, 0, 0, 0, 1, -14))

    icon = Image.alpha_composite(tile, shadow)
    icon = Image.alpha_composite(icon, glyph)
    return icon


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    master = build_master()
    outputs = []
    for size in SIZES:
        resized = master.resize((size, size), Image.Resampling.LANCZOS)
        out_path = os.path.join(OUT_DIR, f"icon{size}.png")
        resized.save(out_path, format="PNG", optimize=True)
        outputs.append((out_path, size, os.path.getsize(out_path)))
    for out_path, size, nbytes in outputs:
        print(f"icon {size}x{size}: {out_path} ({nbytes} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
