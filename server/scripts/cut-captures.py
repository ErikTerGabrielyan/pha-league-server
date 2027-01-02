#!/usr/bin/env python3
"""Turn Studio captures of players in uniform into see-through pictures for the graphics.

Each picture is captured twice with nothing moved in between, once on pure black and once on pure white:
  <TEAM>-<Roblox user id>-<home|away>-<black|white>.png
Add -reveal after home or away for the picture an owner reveal uses. What differs between the two is the background. Writes media/assets/uniforms/<TEAM>/<Roblox user id>-<home|away>.webp.

Usage: python3 scripts/cut-captures.py <folder of captures> [output folder]      (needs: pip install pillow numpy)
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

NAME = re.compile(r"^([A-Z0-9]{2,5})-(\d+)-(home|away(?:-reveal)?|home-reveal)-black\.png$")


def cut(black, white, height=960):
    b, w = (np.asarray(Image.open(p).convert("RGB")).astype(float) for p in (black, white))
    if b.shape != w.shape:
        raise ValueError(f"the two captures differ in size: {b.shape[:2]} and {w.shape[:2]}")
    alpha = np.clip(1 - (w - b).mean(2) / 255, 0, 1)
    alpha[alpha < 0.03] = 0
    alpha[alpha > 0.97] = 1
    if alpha.min() > 0 or not (alpha == 1).any():
        raise ValueError("no clean background: capture on pure black and pure white")
    # A pixel that is see-through on a solid body means the player moved between the two captures.
    partly = ((alpha > 0.1) & (alpha < 0.9)).sum() / (alpha >= 0.9).sum()
    if partly > 0.06:
        raise ValueError(f"the two captures don't line up ({partly:.0%} of the player is see-through)")
    rgb = np.clip(b / np.maximum(alpha, 0.03)[..., None], 0, 255)
    im = Image.fromarray(np.dstack([rgb, alpha * 255]).round().astype("uint8"), "RGBA")
    im = im.crop(im.getchannel("A").getbbox())
    if im.height > height:
        im = im.resize((round(im.width * height / im.height), height), Image.LANCZOS)
    return im


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "media/assets/uniforms"
    done = bad = 0
    for black in sorted(src.glob("*-black.png")):
        m = NAME.match(black.name)
        try:
            if not m:
                raise ValueError("the name should be TEAM-robloxid-home-black.png")
            im = cut(black, black.with_name(black.name.replace("-black.png", "-white.png")))
        except (ValueError, OSError) as e:
            bad += 1
            print(f"skipped {black.name}: {e}")
            continue
        team, player, kit = m.groups()
        (out / team).mkdir(parents=True, exist_ok=True)
        im.save(out / team / f"{player}-{kit}.webp", quality=88, method=6)
        done += 1
        print(f"{team}/{player}-{kit}.webp {im.width}x{im.height}")
    print(f"{done} made, {bad} skipped")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
