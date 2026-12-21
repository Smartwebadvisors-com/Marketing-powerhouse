"""Place exact copy and approved raster logos on a fixed canvas."""
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw, ImageFont

from job_assets import confined, sha256


def layer_box(value, size):
    if len(value) != 4 or any(type(n) is not int for n in value):
        raise ValueError("Layer box must be four integer pixel coordinates")
    left, top, right, bottom = value
    if not (0 <= left < right <= size[0] and 0 <= top < bottom <= size[1]):
        raise ValueError("Layer box must be inside the canvas")
    return left, top, right, bottom


def text_layer(layer, font_path, size):
    copy = layer["text"]
    font_size = layer["size_px"]
    if not isinstance(copy, str) or not copy.strip() or any(c in copy for c in "\r\t\x00"):
        raise ValueError("Provide visible exact text with explicit LF line breaks")
    if type(font_size) is not int or not 1 <= font_size <= max(size):
        raise ValueError("Font size must be a positive pixel size within the canvas scale")
    if font_path.suffix.lower() not in {".ttf", ".otf"}:
        raise ValueError("Provide the approved TTF or OTF font file")
    font = ImageFont.truetype(str(font_path), font_size)
    fill = ImageColor.getrgb(layer["fill"])
    if len(fill) != 3:
        raise ValueError("Provide an opaque RGB text color")
    spacing = layer.get("line_spacing_px", 4)
    if type(spacing) is not int or spacing < 0:
        raise ValueError("Line spacing must be a nonnegative pixel count")
    draw = ImageDraw.Draw(Image.new("L", (1, 1)))
    left, top, right, bottom = draw.multiline_textbbox((0, 0), copy, font=font, spacing=spacing)
    width, height = right - left, bottom - top
    if not (0 < width <= size[0] and 0 < height <= size[1]):
        raise ValueError("Exact text overflows its box at the approved font size")
    mask = Image.new("L", (width, height))
    ImageDraw.Draw(mask).multiline_text((-left, -top), copy, font=font, fill=255, spacing=spacing)
    ink = mask.getbbox()
    if not ink:
        raise ValueError("Exact text rendered no visible pixels")
    mask = mask.crop(ink)
    image = Image.new("RGBA", mask.size, (*fill, 255))
    image.putalpha(mask)
    return image


def logo_layer(path, size, canvas_profile):
    with Image.open(path) as source:
        if source.format != "PNG" or getattr(source, "n_frames", 1) != 1:
            raise ValueError("Provide an approved single-frame PNG logo")
        if source.info.get("icc_profile") and source.info["icc_profile"] != canvas_profile:
            raise ValueError("Prepare an approved logo copy in the canvas color space")
        if source.getexif().get(274, 1) != 1:
            raise ValueError("Normalize logo orientation before approving the PNG")
        logo = source.convert("RGBA")
    if size[0] * logo.height >= size[1] * logo.width:
        fitted = (max(1, round(logo.width * size[1] / logo.height)), size[1])
    else:
        fitted = (size[0], max(1, round(logo.height * size[0] / logo.width)))
    if logo.size != fitted:
        logo = logo.resize(fitted, Image.Resampling.LANCZOS)
    if not logo.getbbox():
        raise ValueError("The fitted logo has no visible pixels")
    return logo


def compose(source, spec, root: Path):
    if source.mode not in {"RGB", "RGBA"}:
        raise ValueError("Provide an RGB or RGBA canvas")
    if spec["canvas_size"] != list(source.size):
        raise ValueError("The canvas size differs from the approved layout")
    layers = spec["layers"]
    if not isinstance(layers, list) or not layers:
        raise ValueError("Provide an ordered list of layout layers")
    canvas = source.convert("RGBA")
    report = []
    for layer in layers:
        left, top, right, bottom = layer_box(layer["box"], canvas.size)
        size = right - left, bottom - top
        kind = layer["kind"]
        if kind == "text":
            asset = confined(root, layer["font"])
            image = text_layer(layer, asset, size)
        elif kind == "logo":
            asset = confined(root, layer["asset"])
            image = logo_layer(asset, size, source.info.get("icc_profile", b""))
        else:
            raise ValueError(f"Unknown layer kind: {kind}")
        canvas.alpha_composite(image, (left, top))
        x0, y0, x1, y1 = image.getbbox()
        record = {"kind": kind, "asset_sha256": sha256(asset),
                  "bounds": [left, top, left + image.width, top + image.height],
                  "visible_bounds": [left + x0, top + y0, left + x1, top + y1]}
        if kind == "text":
            record["text"] = layer["text"]
        report.append(record)
    return canvas, report
