#!/usr/bin/env python3
"""Generate platform-default LINE Rich Menu PNG (2500×1686).

Layout matches buildFixedRichMenuBody(): top 3 cells, bottom 2 cells.
Requires Pillow. Prefers macOS Sarabun; falls back to Thonburi / Arial Unicode.
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 2500, 1686
BG = (30, 64, 175)  # #1e40af — keep brand blue used by prior placeholder
FG = (255, 255, 255)
MUTED = (191, 219, 254)  # light blue for icon strokes
DIVIDER = (255, 255, 255)
DIVIDER_ALPHA_WIDTH = 6

CELLS = [
    {"text": "ยอด", "icon": "balance"},
    {"text": "งวดถัดไป", "icon": "calendar"},
    {"text": "ประวัติ", "icon": "history"},
    {"text": "จ่าย", "icon": "pay"},
    {"text": "ช่วยเหลือ", "icon": "help"},
]


def cell_bounds() -> list[tuple[int, int, int, int]]:
    half_h = H // 2
    top_h, bottom_h = half_h, H - half_h
    top_w = W // 3
    top_last = W - top_w * 2
    bottom_w = W // 2
    bottom_last = W - bottom_w
    return [
        (0, 0, top_w, top_h),
        (top_w, 0, top_w, top_h),
        (top_w * 2, 0, top_last, top_h),
        (0, top_h, bottom_w, bottom_h),
        (bottom_w, top_h, bottom_last, bottom_h),
    ]


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates: list[tuple[str, int]] = [
        (
            "/System/Library/AssetsV2/com_apple_MobileAsset_Font8/"
            "cf0dc8d3b09f9ba379660e591e82566e2b557949.asset/AssetData/Sarabun.ttc",
            6,  # Bold
        ),
        ("/System/Library/Fonts/Supplemental/Thonburi.ttc", 1),
        ("/System/Library/Fonts/Thonburi.ttc", 1),
        ("/Library/Fonts/Arial Unicode.ttf", 0),
        ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", 0),
    ]
    for path, index in candidates:
        if not Path(path).exists():
            continue
        try:
            return ImageFont.truetype(path, size=size, index=index)
        except OSError:
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    font: ImageFont.ImageFont,
    fill: tuple[int, int, int] = FG,
) -> None:
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text((cx - tw / 2 - bbox[0], cy - th / 2 - bbox[1]), text, font=font, fill=fill)


def draw_icon(draw: ImageDraw.ImageDraw, kind: str, cx: int, cy: int, size: int) -> None:
    s = size
    stroke = max(8, s // 12)
    if kind == "balance":
        r = s // 2
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=FG, width=stroke)
        draw.ellipse(
            [cx - r + stroke * 2, cy - r + stroke * 2, cx + r - stroke * 2, cy + r - stroke * 2],
            outline=MUTED,
            width=max(4, stroke // 2),
        )
        font = load_font(max(48, s // 2))
        draw_centered_text(draw, cx, cy, "฿", font, FG)
    elif kind == "calendar":
        x0, y0, x1, y1 = cx - s // 2, cy - s // 2, cx + s // 2, cy + s // 2
        draw.rounded_rectangle([x0, y0 + 8, x1, y1], radius=18, outline=FG, width=stroke)
        draw.line([x0, y0 + s // 3, x1, y0 + s // 3], fill=FG, width=stroke)
        for dx in (-s // 4, s // 4):
            draw.line([cx + dx, y0, cx + dx, y0 + 20], fill=FG, width=stroke)
        # three day dots
        r = max(6, s // 16)
        for i, j in ((-1, 0), (0, 0), (1, 0), (-1, 1), (0, 1)):
            px = cx + i * (s // 5)
            py = cy + 12 + j * (s // 5)
            draw.ellipse([px - r, py - r, px + r, py + r], fill=MUTED)
    elif kind == "history":
        r = s // 2
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=FG, width=stroke)
        draw.line([cx, cy - r + stroke * 2, cx, cy], fill=FG, width=stroke)
        draw.line([cx, cy, cx + r // 2, cy + r // 3], fill=FG, width=stroke)
    elif kind == "pay":
        # stylized QR / grid
        x0, y0 = cx - s // 2, cy - s // 2
        draw.rounded_rectangle([x0, y0, x0 + s, y0 + s], radius=16, outline=FG, width=stroke)
        cell = s // 5
        for i in range(3):
            for j in range(3):
                if (i + j) % 2 == 0:
                    px = x0 + cell + i * cell
                    py = y0 + cell + j * cell
                    draw.rectangle([px, py, px + cell - 8, py + cell - 8], fill=MUTED)
    elif kind == "help":
        r = s // 2
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=FG, width=stroke)
        font = load_font(max(72, int(s * 0.7)))
        draw_centered_text(draw, cx, cy - 6, "?", font, FG)
    else:
        draw.ellipse([cx - s // 2, cy - s // 2, cx + s // 2, cy + s // 2], outline=FG, width=stroke)


def draw_dividers(draw: ImageDraw.ImageDraw) -> None:
    half_h = H // 2
    top_w = W // 3
    bottom_w = W // 2
    # horizontal
    draw.line([0, half_h, W, half_h], fill=DIVIDER, width=DIVIDER_ALPHA_WIDTH)
    # vertical top
    draw.line([top_w, 0, top_w, half_h], fill=DIVIDER, width=DIVIDER_ALPHA_WIDTH)
    draw.line([top_w * 2, 0, top_w * 2, half_h], fill=DIVIDER, width=DIVIDER_ALPHA_WIDTH)
    # vertical bottom
    draw.line([bottom_w, half_h, bottom_w, H], fill=DIVIDER, width=DIVIDER_ALPHA_WIDTH)


def generate(out: Path) -> None:
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)
    label_font = load_font(96)
    bounds = cell_bounds()

    for cell, (x, y, w, h) in zip(CELLS, bounds):
        cx = x + w // 2
        icon_cy = y + int(h * 0.38)
        label_cy = y + int(h * 0.72)
        icon_size = min(220, int(min(w, h) * 0.28))
        draw_icon(draw, cell["icon"], cx, icon_cy, icon_size)
        draw_centered_text(draw, cx, label_cy, cell["text"], label_font, FG)

    draw_dividers(draw)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, format="PNG", optimize=True)
    print(f"wrote {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    generate(root / "assets" / "line" / "rich-menu-default.png")
