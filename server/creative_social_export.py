"""Create deterministic social image derivatives inside a confined creative job."""
import json
import os
import sys

sys.path.insert(0, os.getcwd())

from job_assets import confined, job_path, sha256
from PIL import Image, ImageFilter, ImageOps


def output_path(scope, value):
    if not isinstance(value, str) or "\\" in value or ":" in value or value.startswith("/"):
        raise ValueError("Use an output path inside the active job")
    parent_text, _, leaf = value.rpartition("/")
    if leaf in {"", ".", ".."}:
        raise ValueError("Use an output filename inside the active job")
    parent = confined(scope, parent_text, directory=True) if parent_text else scope
    path = parent / leaf
    if path.is_symlink():
        raise ValueError("Symbolic links are forbidden inside the asset workspace")
    return path


def main():
    if len(sys.argv) != 9:
        raise SystemExit("usage: creative_social_export.py WORKSPACES CLIENT JOB SOURCE OUTPUT WIDTH HEIGHT MODE")
    scope = job_path(sys.argv[1], sys.argv[2], sys.argv[3])
    source_path = confined(scope, sys.argv[4])
    target = output_path(scope, sys.argv[5])
    width = int(sys.argv[6])
    height = int(sys.argv[7])
    mode = sys.argv[8]
    if not (64 <= width <= 4096 and 64 <= height <= 4096 and width * height <= 16 * 1024 * 1024):
        raise ValueError("Social export dimensions must be 64-4096px and at most 16 megapixels")
    with Image.open(source_path) as opened:
        source = ImageOps.exif_transpose(opened).convert("RGB")
    size = (width, height)
    if mode == "pad":
        background = ImageOps.fit(source, size, Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(28))
        foreground = ImageOps.contain(source, size, Image.Resampling.LANCZOS)
        left = (width - foreground.width) // 2
        top = (height - foreground.height) // 2
        background.paste(foreground, (left, top))
        image = background
    elif mode == "crop":
        image = ImageOps.fit(source, size, Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    else:
        raise ValueError("Mode must be crop or pad")
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target, "PNG", optimize=True)
    print(json.dumps({"output": str(target), "width": image.width, "height": image.height, "sha256": sha256(target), "mode": mode}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"NOT VERIFIED: {error}", file=sys.stderr)
        raise SystemExit(2)
