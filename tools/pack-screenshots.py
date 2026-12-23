#!/usr/bin/env python3
"""Pack the four screenshots well under the 262144-byte cap.

The flat-shaded scenes quantize to a 256-colour palette with no visible
loss (sky is already posterised in the shader), which takes the cover
from ~256 KB to ~77 KB. Run after tools/shot-check.mjs captures fresh
shots:  python3 tools/pack-screenshots.py
Requires Pillow; without it the shots are left untouched and the size
cap is still enforced by shot-check.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SHOTS = os.path.join(ROOT, "screenshots")
CAP = 262144


def main():
    try:
        from PIL import Image
    except ImportError:
        print("pack-screenshots: Pillow not available, shots left as-is")
        return 0
    for name in sorted(os.listdir(SHOTS)):
        path = os.path.join(SHOTS, name)
        before = os.path.getsize(path)
        if name.endswith(".png"):
            img = Image.open(path).convert("RGB")
            img.quantize(colors=256, method=Image.MEDIANCUT,
                         dither=Image.FLOYDSTEINBERG).save(path, optimize=True)
        elif name.endswith((".jpg", ".jpeg")) and before > 200000:
            img = Image.open(path).convert("RGB")
            img.save(path, quality=86, optimize=True)
        after = os.path.getsize(path)
        flag = "OK " if after <= CAP else "OVER"
        print(f"{flag} {name}: {before} -> {after} bytes (cap {CAP})")
        if after > CAP:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
