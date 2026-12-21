# Exact typography and approved logos

Use the user's approved copy, font file, logo file, colors, and placements. Agree on any material changes to the copy or brand assets. Set the output size and safe areas, then prepare an RGB or RGBA canvas at that exact size. Leave room for the overlay when generating the artwork. Preserve the source.

Prepare an approved TTF or OTF font and an approved single-frame PNG logo. Use the logo's approved color space and preserve its transparency and internal margins. For vector source artwork, use an approved PNG export at sufficient resolution. Prepare tagged assets in the same color space as the canvas. With untagged assets, confirm the intended color space before color-critical use. Curved surfaces, perspective mockups, and editable typography require an appropriate layout tool and review of the actual result.

Save the layout specification as UTF-8 JSON in the private job. Boxes use left, top, right, bottom pixel coordinates. Layers composite in the listed order. Set positions for each required output size.

```json
{
  "canvas_size": [1200, 628],
  "layers": [
    {
      "kind": "text",
      "text": "FIND YOUR NEXT CUSTOMER",
      "font": "brand/approved.ttf",
      "size_px": 52,
      "fill": "#FFFFFF",
      "box": [60, 64, 1100, 190]
    },
    {
      "kind": "logo",
      "asset": "brand/approved-logo.png",
      "box": [60, 478, 280, 566]
    }
  ]
}
```

Run with Python and Pillow from the plugin directory.

```sh
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 layout background.png layout.json branded.png
```

Text starts at the top-left of its box. Copy is passed verbatim to the font renderer. Insert explicit line breaks where needed and set optional `line_spacing_px`. Overflow stops the command and leaves the source untouched. Logos fit proportionally within their boxes, anchored at the top-left. The command preserves the canvas profile and writes a new lossless PNG. Its report gives output dimensions, layer bounds, exact input text, file hashes, and renderer versions. Keep the specification, approved assets, and report to reproduce the layout with the same renderer.

Review the output against the approved copy and original logo. Check every character, glyph rendering, logo shape and color, overlap, contrast, and legibility at the intended size. Use a layout tool with the required script shaping for complex typography and verify the resulting glyphs. If a suitable renderer or an approved asset is unavailable, report any unmet fidelity requirement.
