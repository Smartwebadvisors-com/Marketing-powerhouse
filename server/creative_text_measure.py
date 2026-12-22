"""Measure exact creative text layers inside a confined job workspace."""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.getcwd())

from job_assets import confined, job_path
from PIL import Image, ImageDraw, ImageFont


def main():
    if len(sys.argv) != 5:
        raise SystemExit("usage: creative_text_measure.py WORKSPACES CLIENT JOB SPEC")
    scope = job_path(sys.argv[1], sys.argv[2], sys.argv[3])
    spec_path = confined(scope, sys.argv[4])
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    draw = ImageDraw.Draw(Image.new("L", (1, 1)))
    measurements = []
    for layer in spec.get("layers", []):
        if layer.get("kind") != "text":
            measurements.append(None)
            continue
        font_path = confined(scope, layer["font"])
        if font_path.suffix.lower() not in {".ttf", ".otf"}:
            raise ValueError("Provide the approved TTF or OTF font file")
        font_size = layer["size_px"]
        spacing = layer.get("line_spacing_px", 4)
        font = ImageFont.truetype(str(font_path), font_size)
        copy = layer["text"]
        if len(copy) > 2000:
            raise ValueError("Exact layout text must be 2000 characters or fewer")
        left, top, right, bottom = draw.multiline_textbbox((0, 0), copy, font=font, spacing=spacing)
        width, height = right - left, bottom - top
        canvas_width, canvas_height = spec.get("canvas_size", [0, 0])
        if width > canvas_width or height > canvas_height:
            raise ValueError("Exact text overflows the canvas at the approved font size")
        mask = Image.new("L", (width, height))
        ImageDraw.Draw(mask).multiline_text((-left, -top), copy, font=font, fill=255, spacing=spacing)
        ink = mask.getbbox()
        if not ink:
            raise ValueError("Exact text rendered no visible pixels")
        measurements.append({
            "width": width,
            "height": height,
            "inkWidth": ink[2] - ink[0],
            "inkHeight": ink[3] - ink[1],
        })
    print(json.dumps({"measurements": measurements}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as error:
        print(f"NOT VERIFIED: {error}", file=sys.stderr)
        raise SystemExit(2)
