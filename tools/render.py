#!/usr/bin/env python3
"""Rasterize the draw ops recorded by tools/harness.mjs into screenshots/*.png.
The ops come from the game's own drawing code; this only paints them (2x
supersampled) because this machine has no usable headless browser."""
import json, re, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SS = 2
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SCENES = {"aim": "01-aim.png", "sweep": "02-sweep.png",
          "takeout": "03-takeout.png", "house": "04-house-score.png"}

def color(style):
    if isinstance(style, dict):  # gradient -> middle stop
        stops = style.get("stops") or [[0, "#888"]]
        return color(stops[len(stops) // 2][1])
    s = style.strip()
    m = re.match(r"rgba?\(([^)]+)\)", s)
    if m:
        parts = [float(p) for p in m.group(1).split(",")]
        a = int(parts[3] * 255) if len(parts) > 3 else 255
        return (int(parts[0]), int(parts[1]), int(parts[2]), a)
    if s.startswith("#"):
        h = s[1:]
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)
    return (136, 136, 136, 255)

def render(scene, out):
    ops = json.loads(subprocess.check_output(
        ["node", str(ROOT / "tools/harness.mjs"), scene], text=True))
    img = Image.new("RGBA", (1280 * SS, 800 * SS), (11, 22, 34, 255))
    S = lambda pts: [(x * SS, y * SS) for x, y in pts]
    for o in ops:
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay, "RGBA")
        if o["op"] in ("fill", "stroke"):
            c = color(o["style"])
            for p in o["path"]:
                pts = S(p["pts"])
                if o["op"] == "fill":
                    if len(pts) >= 3:
                        d.polygon(pts, fill=c)
                else:
                    w = max(1, round(o.get("lw", 1) * SS))
                    closed = pts + [pts[0]] if p["t"] == "poly" else pts
                    if o.get("dash"):
                        for i in range(len(closed) - 1):
                            if i % 2 == 0:
                                d.line([closed[i], closed[i + 1]], fill=c, width=w)
                    elif len(closed) >= 2:
                        d.line(closed, fill=c, width=w, joint="curve")
        elif o["op"] == "text":
            size = float(re.search(r"([\d.]+)px", o["font"]).group(1)) * SS * o.get("scale", 1)
            bold = any(w in o["font"] for w in ("700", "800", "bold"))
            font = ImageFont.truetype(BOLD if bold else REG, int(size))
            text = o["text"].replace("🔨", "").replace("🏆", "").strip() or o["text"]
            x, y = o["x"] * SS, o["y"] * SS
            tw = d.textlength(text, font=font)
            if o["align"] == "center":
                x -= tw / 2
            elif o["align"] == "right":
                x -= tw
            d.text((x, y - size), text, font=font, fill=color(o["style"]))
        img.alpha_composite(overlay)
    img = img.resize((1280, 800), Image.LANCZOS).convert("RGB")
    img.save(out)
    print(out, img.size)

if __name__ == "__main__":
    (ROOT / "screenshots").mkdir(exist_ok=True)
    for scene, name in SCENES.items():
        render(scene, ROOT / "screenshots" / name)
