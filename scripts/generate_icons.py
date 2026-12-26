from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
RESOURCES = ROOT / "resources"
BUILD.mkdir(parents=True, exist_ok=True)
RESOURCES.mkdir(parents=True, exist_ok=True)

SIZE = 1024
SCALE = 4


def lerp(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def gradient(size: int, top_left: tuple[int, int, int], bottom_right: tuple[int, int, int]) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x / size * 0.55 + y / size * 0.45)
            px[x, y] = lerp(top_left, bottom_right, t)
    return img


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def make_master() -> Image.Image:
    s = SIZE * SCALE
    canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))

    # Soft drop shadow, kept transparent around the rounded tile.
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    margin = 64 * SCALE
    sd.rounded_rectangle(
        (margin, margin + 18 * SCALE, s - margin, s - margin + 18 * SCALE),
        radius=220 * SCALE,
        fill=(92, 49, 30, 95),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(34 * SCALE))
    canvas.alpha_composite(shadow)

    # Warm terracotta gradient tile.
    tile_size = s - margin * 2
    grad = gradient(tile_size, (244, 155, 108), (207, 88, 63)).convert("RGBA")
    tile = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    tile.paste(grad, (margin, margin), rounded_mask(tile_size, 220 * SCALE))
    canvas.alpha_composite(tile)

    # A soft highlight sweeping across the top-left.
    highlight = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    hd = ImageDraw.Draw(highlight)
    hd.ellipse((margin - 70 * SCALE, margin - 140 * SCALE, margin + 520 * SCALE, margin + 350 * SCALE), fill=(255, 224, 192, 50))
    highlight = highlight.filter(ImageFilter.GaussianBlur(55 * SCALE))
    highlight.putalpha(Image.composite(highlight.getchannel("A"), Image.new("L", (s, s), 0), tile.getchannel("A")))
    canvas.alpha_composite(highlight)

    draw = ImageDraw.Draw(canvas)
    cx, cy = s / 2, s / 2

    # Sticky note silhouette: warm paper with a folded lower-right corner.
    note_left = cx - 250 * SCALE
    note_top = cy - 270 * SCALE
    note_right = cx + 250 * SCALE
    note_bottom = cy + 270 * SCALE
    fold = 150 * SCALE
    paper = [
        (note_left + 48 * SCALE, note_top),
        (note_right - 48 * SCALE, note_top),
        (note_right, note_top + 48 * SCALE),
        (note_right, note_bottom - fold),
        (note_right - fold, note_bottom),
        (note_left + 48 * SCALE, note_bottom),
        (note_left, note_bottom - 48 * SCALE),
        (note_left, note_top + 48 * SCALE),
    ]
    paper_shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    psd = ImageDraw.Draw(paper_shadow)
    psd.polygon([(x, y + 20 * SCALE) for x, y in paper], fill=(94, 42, 25, 75))
    paper_shadow = paper_shadow.filter(ImageFilter.GaussianBlur(20 * SCALE))
    canvas.alpha_composite(paper_shadow)
    draw = ImageDraw.Draw(canvas)
    draw.polygon(paper, fill=(255, 248, 235, 255))

    # Folded corner.
    draw.polygon(
        [(note_right - fold, note_bottom), (note_right - fold, note_bottom - fold), (note_right, note_bottom - fold)],
        fill=(244, 211, 179, 255),
    )
    draw.line(
        [(note_right - fold, note_bottom), (note_right - fold, note_bottom - fold), (note_right, note_bottom - fold)],
        fill=(230, 184, 148, 255),
        width=12 * SCALE,
        joint="curve",
    )

    # Bold check mark with round caps/joins.
    points = [
        (cx - 140 * SCALE, cy + 18 * SCALE),
        (cx - 38 * SCALE, cy + 118 * SCALE),
        (cx + 152 * SCALE, cy - 108 * SCALE),
    ]
    width = 64 * SCALE
    draw.line(points, fill=(206, 87, 61, 255), width=width, joint="curve")
    for x, y in points:
        r = width / 2
        draw.ellipse((x - r, y - r, x + r, y + r), fill=(206, 87, 61, 255))

    # Three tiny warm dots as a subtle "note lines" accent.
    for i in range(3):
        x = cx - 112 * SCALE + i * 52 * SCALE
        y = cy - 188 * SCALE
        draw.ellipse((x - 13 * SCALE, y - 13 * SCALE, x + 13 * SCALE, y + 13 * SCALE), fill=(226, 161, 119, 255))

    return canvas.resize((SIZE, SIZE), Image.LANCZOS)


def main() -> None:
    master = make_master()
    master.save(RESOURCES / "icon.png")
    master.save(BUILD / "icon.png")

    ico_sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
    master.save(BUILD / "icon.ico", format="ICO", sizes=ico_sizes)
    master.save(RESOURCES / "icon.ico", format="ICO", sizes=ico_sizes)

    # Dedicated tray icon: slightly larger glyph on a transparent field reads better at 16 px.
    tray = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    tile_size = 840
    offset = (SIZE - tile_size) // 2
    grad = gradient(tile_size, (244, 155, 108), (207, 88, 63)).convert("RGBA")
    tray.paste(grad, (offset, offset), rounded_mask(tile_size, 230))
    td = ImageDraw.Draw(tray)
    cx = cy = SIZE / 2
    points = [(cx - 175, cy + 20), (cx - 45, cy + 145), (cx + 185, cy - 135)]
    width = 84
    td.line(points, fill=(255, 250, 240, 255), width=width, joint="curve")
    for x, y in points:
        r = width / 2
        td.ellipse((x - r, y - r, x + r, y + r), fill=(255, 250, 240, 255))
    tray.save(RESOURCES / "tray.ico", format="ICO", sizes=ico_sizes)
    tray.resize((32, 32), Image.LANCZOS).save(RESOURCES / "tray.png")
    tray.resize((16, 16), Image.LANCZOS).save(RESOURCES / "tray-16.png")

    print("icons written to", BUILD, "and", RESOURCES)


if __name__ == "__main__":
    main()
