#!/usr/bin/env python3
"""Generate the Phosphor CRT backdrop.

Output: mods/phosphor/bg.png (1600x1000, stretched with "cover").
The art is deliberately quiet: a near-black tube, a warm glow from the
top-left, horizontal scanlines and a vignette. Chrome colors in the layout
are slightly translucent so this texture reads through the bars.
"""

from PIL import Image, ImageDraw, ImageFilter
import random

random.seed(1986)

W, H = 1600, 1000
SW, SH = 400, 250  # work small, then upscale

BASE = (9, 7, 3)
GLOW = (74, 46, 10)
CX, CY = SW * 0.20, SH * 0.10
MAXD = (SW * SW + SH * SH) ** 0.5

small = Image.new("RGB", (SW, SH))
px = small.load()
for y in range(SH):
    for x in range(SW):
        dx, dy = x - CX, y - CY
        d = (dx * dx + dy * dy) ** 0.5 / MAXD
        glow = max(0.0, 1.0 - d * 1.7) ** 2.4
        # Corner vignette.
        nx = abs(x / (SW - 1) - 0.5) * 2
        ny = abs(y / (SH - 1) - 0.5) * 2
        vig = 1.0 - 0.55 * max(nx, ny) ** 2.2
        n = random.uniform(-2.2, 2.2)
        r = (BASE[0] + GLOW[0] * glow) * vig + n
        g = (BASE[1] + GLOW[1] * glow) * vig + n
        b = (BASE[2] + GLOW[2] * glow) * vig + n
        px[x, y] = (max(0, min(255, int(r))), max(0, min(255, int(g))), max(0, min(255, int(b))))

img = small.resize((W, H), Image.LANCZOS)

# Slow horizontal banding: every 3rd row is darker, like a CRT raster.
band = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(band)
for y in range(0, H, 3):
    d.line([(0, y), (W, y)], fill=(0, 0, 0, 46))
img = Image.alpha_composite(img.convert("RGBA"), band)

# A faint warm bloom, low in the tube.
bloom = Image.new("RGBA", (W, H), (0, 0, 0, 0))
bd = ImageDraw.Draw(bloom)
bd.ellipse(
    [-W * 0.15, H * 0.35, W * 0.55, H * 1.15],
    fill=(255, 176, 0, 14),
)
bloom = bloom.filter(ImageFilter.GaussianBlur(160))
img = Image.alpha_composite(img, bloom)

img.convert("RGB").save("mods/phosphor/bg.png", optimize=True)
print("wrote mods/phosphor/bg.png", img.size)
