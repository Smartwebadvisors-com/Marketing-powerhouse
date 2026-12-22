"""Prepare a bounded JPEG preview for fleet vision review."""
import json
import os
import sys

sys.path.insert(0, os.getcwd())

from job_assets import confined, job_path, sha256
from PIL import Image, ImageOps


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
    if len(sys.argv) != 6:
        raise SystemExit("usage: creative_prepare_vision.py WORKSPACES CLIENT JOB SOURCE OUTPUT")
    scope = job_path(sys.argv[1], sys.argv[2], sys.argv[3])
    source_path = confined(scope, sys.argv[4])
    target = output_path(scope, sys.argv[5])
    with Image.open(source_path) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target, "JPEG", quality=86, optimize=True)
    print(json.dumps({"output": str(target), "width": image.width, "height": image.height, "sha256": sha256(target), "bytes": target.stat().st_size}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"NOT VERIFIED: {error}", file=sys.stderr)
        raise SystemExit(2)
