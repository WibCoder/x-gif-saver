#!/usr/bin/env python3
"""Independent GIF verification with Pillow.

Usage:
    python scripts/verify-gif.py <file.gif> [--width N] [--height N] [--min-frames N]

Opens the GIF with Pillow, walks every frame, counts real visual changes between
consecutive frames (via ImageChops), checks the infinite-loop flag and reports JSON.
Exits non-zero if the file cannot be opened or fails the requested assertions.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from PIL import Image, ImageChops


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("path")
    parser.add_argument("--width", type=int, default=None)
    parser.add_argument("--height", type=int, default=None)
    parser.add_argument("--min-frames", type=int, default=2)
    parser.add_argument("--expect-loop", type=int, default=0)
    args = parser.parse_args()

    im = Image.open(args.path)
    assert im.format == "GIF", f"format is {im.format}, expected GIF"
    n_frames = int(getattr(im, "n_frames", 1))
    is_animated = bool(getattr(im, "is_animated", False))
    loop = im.info.get("loop")

    durations_ms = []
    distinct = 0
    previous = None
    for index in range(n_frames):
        im.seek(index)
        durations_ms.append(int(im.info.get("duration", 0)))
        current = im.convert("RGB")
        if previous is None or ImageChops.difference(previous, current).getbbox() is not None:
            distinct += 1
        previous = current

    report = {
        "file": os.path.basename(args.path),
        "format": im.format,
        "width": im.width,
        "height": im.height,
        "n_frames": n_frames,
        "is_animated": is_animated,
        "loop": loop,
        "distinct_frames": distinct,
        "total_duration_ms": sum(durations_ms),
        "first_frame_duration_ms": durations_ms[0] if durations_ms else None,
        "frame_durations_ms_unique": sorted(set(durations_ms)),
    }

    errors = []
    if args.width is not None and im.width != args.width:
        errors.append(f"width {im.width} != {args.width}")
    if args.height is not None and im.height != args.height:
        errors.append(f"height {im.height} != {args.height}")
    if n_frames < args.min_frames:
        errors.append(f"n_frames {n_frames} < {args.min_frames}")
    if not is_animated:
        errors.append("is_animated is false")
    if distinct < 2:
        errors.append(f"distinct_frames {distinct} < 2 (not a real animation)")
    if args.expect_loop is not None and loop != args.expect_loop:
        errors.append(f"loop {loop!r} != {args.expect_loop}")
    if any(d <= 0 for d in durations_ms):
        errors.append("some frame durations are zero")

    report["ok"] = not errors
    report["errors"] = errors
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
