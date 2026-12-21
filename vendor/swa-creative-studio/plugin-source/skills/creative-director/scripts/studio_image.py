"""Local image production and verification. All outputs are new files."""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageCms, ImageFilter, ImageOps, __version__, features

from job_assets import confined, job_path, sha256
from print_size import effective, target
from studio_layout import compose


def load(path):
    with Image.open(path) as image:
        if getattr(image, "n_frames", 1) != 1:
            raise ValueError("Use a single-frame raster")
        return ImageOps.exif_transpose(image)


def mask_for(path, size):
    mask = load(path)
    if mask.mode not in {"1", "L"}:
        raise ValueError("Use a grayscale or 1-bit mask")
    mask = mask.convert("L")
    if mask.size != size or sum(mask.histogram()[1:255]) or not mask.histogram()[255]:
        raise ValueError("Use an aligned binary mask with at least one white pixel")
    return mask


def profile(image):
    return image.info.get("icc_profile", b"")


def verify(source, candidate, protected, outside=False):
    if source.size != candidate.size or profile(source) != profile(candidate):
        raise ValueError("Comparison requires identical oriented dimensions and ICC profiles")
    mask = mask_for(protected, source.size)
    if outside:
        mask = ImageOps.invert(mask)
        if not mask.histogram()[255]:
            raise ValueError("The allowed mask leaves no protected area to verify")
    a, b = source.convert("RGBA"), candidate.convert("RGBA")
    channels = ImageChops.difference(a, b).split()
    changed = channels[0]
    for channel in channels[1:]:
        changed = ImageChops.lighter(changed, channel)
    histogram = ImageChops.multiply(changed, mask).histogram()
    count = sum(histogram[1:])
    return {"status": "FAIL" if count else "PASS", "changed_protected_pixels": count,
            "protected_pixels": mask.histogram()[255], "size": source.size}


def edit(source, candidate, allowed):
    if source.size != candidate.size or profile(source) != profile(candidate):
        raise ValueError("Composite requires identical oriented dimensions and ICC profiles")
    return Image.composite(candidate.convert("RGBA"), source.convert("RGBA"),
                           mask_for(allowed, source.size))


def restore(source, damage):
    if source.mode not in {"RGB", "RGBA"}:
        raise ValueError("Use an RGB or RGBA working copy for dust repair")
    mask = mask_for(damage, source.size)
    if mask.histogram()[255] > source.width * source.height * 0.1:
        raise ValueError("Dust repair is limited to 10% of the image")
    rgb = source.convert("RGB")
    repaired = Image.composite(rgb.filter(ImageFilter.MedianFilter(3)), rgb, mask)
    if source.mode == "RGBA":
        repaired.putalpha(source.getchannel("A"))
    return repaired


def lift_shadows(source, allowed, lift, feather):
    """Apply a bounded warm-neutral shadow lift to an authorized region."""
    if source.mode not in {"RGB", "RGBA"}:
        raise ValueError("Use an RGB or RGBA working copy for tonal adjustments")
    if not 1 <= lift <= 32 or not 0 <= feather <= 32:
        raise ValueError("Use a lift between 1 and 32 and feather between 0 and 32 pixels")
    hard = mask_for(allowed, source.size)
    blend = hard
    if feather:
        interior = hard.filter(ImageFilter.MinFilter(2 * feather + 1))
        if not interior.getbbox():
            raise ValueError("Reduce feathering to fit the allowed region")
        blend = ImageChops.multiply(hard, interior.filter(ImageFilter.GaussianBlur(feather / 3)))
    rgb = source.convert("RGB")
    # Keep midtones and highlights fixed. Brighten the deepest shadow values
    # most strongly, applying the same increment to all three color channels.
    delta = rgb.convert("L").point(lambda value: round(lift * max(0, 1 - value / 128)))
    adjustment = ImageChops.multiply(delta, blend)
    result = Image.merge("RGB", tuple(ImageChops.add(channel, adjustment) for channel in rgb.split()))
    if source.mode == "RGBA":
        result.putalpha(source.getchannel("A"))
    return result


def print_spec(image, spec):
    width, height = spec["trim_inches"]
    left, top, right, bottom = spec["bleed_inches"]
    ppi = spec["ppi"]
    image_format = spec["format"]
    if image_format not in {"PNG", "TIFF", "JPEG"}:
        raise ValueError("Supported proof formats are PNG, TIFF and JPEG")
    if len(spec["crop"]) != 4 or any(type(n) is not int for n in spec["crop"]):
        raise ValueError("Crop must contain four integer pixel coordinates")
    x0, y0, x1, y1 = spec["crop"]
    if not (0 <= x0 < x1 <= image.width and 0 <= y0 < y1 <= image.height):
        raise ValueError("Crop must be inside the oriented image")
    numbers = (width, height, ppi, left, top, right, bottom)
    if any(type(n) not in (int, float) or not math.isfinite(n) for n in numbers):
        raise ValueError("Print dimensions and PPI must be finite numbers")
    if min(width, height, ppi) <= 0 or min(left, top, right, bottom) < 0:
        raise ValueError("Invalid trim, bleed or PPI")
    w, h = width + left + right, height + top + bottom
    pixels = target(w, h, ppi)
    if math.prod(pixels) > 85_000_000:
        raise ValueError("Proof exceeds the 85 megapixel local workflow limit")
    crop_width, crop_height = x1 - x0, y1 - y0
    # Allow only the unavoidable rounding at each source or output pixel grid.
    if abs(crop_width - crop_height * pixels[0] / pixels[1]) > max(1, pixels[0] / pixels[1]):
        raise ValueError("Crop aspect must match the bleed-inclusive output")
    if spec["alpha"] not in {"required", "forbidden", "allowed"}:
        raise ValueError("Specify the vendor alpha policy")
    digest = spec["icc_sha256"]
    if digest is not None and (len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest)):
        raise ValueError("Provide the vendor ICC SHA-256 or null for an unspecified profile")
    safe = spec["safe_inches"]
    if (len(safe) != 4 or any(type(n) not in (int, float) or not math.isfinite(n) or n < 0 for n in safe)
            or safe[0] + safe[2] >= width or safe[1] + safe[3] >= height):
        raise ValueError("Invalid safe insets")
    return pixels, effective(crop_width, crop_height, w, h)


def preflight(image, spec):
    pixels, ppi = print_spec(image, spec)
    icc = profile(image)
    digest = hashlib.sha256(icc).hexdigest() if icc else None
    transparent = image.crop(spec["crop"]).convert("RGBA").getchannel("A").getextrema()[0] < 255
    checks = {
        "effective_source_ppi": "PASS" if ppi >= spec["ppi"] else "REVIEW",
        "icc": ("NOT VERIFIED" if spec["icc_sha256"] is None else
                "PASS" if digest == spec["icc_sha256"] else "FAIL"),
        "alpha": "FAIL" if (spec["alpha"] == "required" and not transparent
                            or spec["alpha"] == "forbidden" and transparent) else "PASS",
        "format_alpha": "FAIL" if spec["format"] == "JPEG" and transparent else "PASS",
        "safe_area_and_vendor_proof": "REVIEW",
    }
    return {"target_pixels": pixels, "source_effective_ppi": ppi, "icc_sha256": digest,
            "transparent_pixels_present": transparent, "checks": checks,
            "enlargement": "resampling required" if ppi < spec["ppi"] else "no enlargement required"}


def save_new(image, path, icc, **options):
    if icc:
        options["icc_profile"] = icc
    with path.open("xb") as output:
        try:
            image.save(output, **options)
        except Exception:
            output.close()
            path.unlink()
            raise


def save_working(image, path, icc):
    if path.suffix.lower() != ".png":
        raise ValueError("Working derivatives must use lossless PNG")
    if icc:
        color_space = ImageCms.getOpenProfile(io.BytesIO(icc)).profile.xcolor_space.strip()
        if color_space != "RGB":
            raise ValueError("Prepare an RGB working copy with its corresponding RGB ICC profile")
    save_new(image, path, icc, format="PNG")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", nargs=3, metavar=("ROOT", "CLIENT", "JOB"),
                        help="Resolve all operands inside one trusted private job directory")
    commands = parser.add_subparsers(dest="command", required=True)
    for action, parameters in {
        "verify": ("source", "candidate", "mask"),
        "verify-outside": ("source", "candidate", "mask"),
        "edit": ("source", "candidate", "mask", "output"),
        "restore": ("source", "mask", "output"),
        "lift-shadows": ("source", "mask", "output"),
        "preflight": ("source", "spec"),
        "proof": ("source", "spec", "output"),
        "layout": ("source", "spec", "output"),
    }.items():
        command = commands.add_parser(action)
        for name in parameters:
            command.add_argument(name)
        if action == "lift-shadows":
            command.add_argument("--lift", type=int, default=12)
            command.add_argument("--feather", type=int, default=8)
    args = parser.parse_args()
    try:
        if args.command == "layout" and not args.job:
            raise ValueError("Use --job to scope approved layout assets")
        scope = job_path(*args.job) if args.job else None
        for operand in ("source", "candidate", "mask", "spec", "output"):
            value = getattr(args, operand, None)
            if value is None:
                continue
            path = Path(value)
            if scope is not None:
                if operand == "output":
                    raw_parent, _, leaf = value.rpartition("/")
                    if leaf in {"", ".", ".."} or "\\" in leaf or ":" in leaf:
                        raise ValueError("Use an output path inside the active job")
                    parent = confined(scope, raw_parent, directory=True) if raw_parent else scope
                    if value.startswith("/") or (parent / leaf).is_symlink():
                        raise ValueError("Use an output path inside the active job")
                    path = parent / leaf
                else:
                    path = confined(scope, value)
            setattr(args, operand, path)
        source = load(args.source)
        if args.command in {"verify", "verify-outside"}:
            report = verify(source, load(args.candidate), args.mask,
                            outside=args.command == "verify-outside")
        elif args.command in {"edit", "restore", "lift-shadows"}:
            if args.command == "edit":
                image = edit(source, load(args.candidate), args.mask)
            elif args.command == "restore":
                image = restore(source, args.mask)
            else:
                image = lift_shadows(source, args.mask, args.lift, args.feather)
            save_working(image, args.output, profile(source))
            report = {"output": str(args.output), "size": image.size, "mode": image.mode}
        elif args.command == "layout":
            spec = json.loads(args.spec.read_text(encoding="utf-8"))
            image, layers = compose(source, spec, scope)
            save_working(image, args.output, profile(source))
            report = {"output": str(args.output), "size": image.size, "layers": layers,
                      "canvas_sha256": sha256(args.source), "spec_sha256": sha256(args.spec),
                      "output_sha256": sha256(args.output),
                      "renderer": {"pillow": __version__, "freetype": features.version_module("freetype2"),
                                   "raqm": features.version_feature("raqm")}}
        else:
            spec = json.loads(args.spec.read_text())
            report = preflight(source, spec)
            if args.command == "proof":
                if "FAIL" in report["checks"].values():
                    raise ValueError("Resolve failed ICC or alpha checks before export")
                image = source.crop(spec["crop"])
                if image.mode in {"1", "P"}:
                    image = image.convert("RGBA" if report["transparent_pixels_present"] else "RGB")
                image = image.resize(report["target_pixels"], Image.Resampling.LANCZOS)
                if spec["format"] == "JPEG" and image.mode not in {"L", "RGB", "CMYK"}:
                    if image.mode in {"RGBA", "P", "LA"} and not report["transparent_pixels_present"]:
                        image = image.convert("L" if image.mode == "LA" else "RGB")
                    else:
                        raise ValueError("JPEG requires compatible opaque artwork")
                save_new(image, args.output, profile(source), format=spec["format"],
                         dpi=(spec["ppi"], spec["ppi"]))
                with Image.open(args.output) as exported:
                    report.update({"output": str(args.output), "output_pixels": exported.size,
                                   "output_format": exported.format, "status": "PROOF"})
        print(json.dumps(report))
        return 1 if report.get("status") == "FAIL" or "FAIL" in report.get("checks", {}).values() else 0
    except (OSError, ValueError, KeyError, TypeError, ImageCms.PyCMSError) as error:
        parser.exit(2, f"NOT VERIFIED: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
