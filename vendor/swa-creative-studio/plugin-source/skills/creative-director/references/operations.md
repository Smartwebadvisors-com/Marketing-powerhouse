# Internal operating guide

## Fine art

Write down the medium, focal hierarchy, composition, palette, atmosphere, scale and intended output before generating. For landscapes anchor the horizon and major foreground, middle and distant forms. Inspect value separation at thumbnail size and edges, repeated textures, anatomy and reflections at full size. For enhancement preserve the approved master. Ask the native editor for one bounded improvement such as shadow separation or cleaner focal edges, then compare that region against the master. Inspect the same crops at the same scale for unwanted drift, halos, banding and invented details. Use a mask and the selective-edit workflow when a region must stay exact. For an authorized shadow-only adjustment within a defined region, use lift-shadows on the master. It feathers inward from the binary mask, keeps midtones and highlights fixed, and preserves alpha. Inspect the result at 100% and run verify-outside. Use the print workflow for resizing a proof.

## Precision edits and restoration

Keep the original and all accepted versions. Align candidate and source to the same canvas after applying EXIF orientation. Use a grayscale binary mask: 255 permits change for editing, while 255 means protected for verification. Preserve masks and evidence of coverage. For only-this-area requests, use verify-outside to compare the entire complement of the allowed mask. Check edges and seams visually even after the pixel comparison passes. A color, alpha, size or geometry change requires its own explicitly scoped edit.

Native editing can supply a candidate; the local edit command composites only the allowed pixels. Its verification compares decoded RGBA channel values, including alpha, for equal-size canvases with matching ICC bytes. Compare working copies and retain the original file separately.

For old photos assess glare, folds, dust, fading and missing detail before editing. The local restore command uses a 3×3 median filter only in the supplied dust mask and preserves alpha. For broad tears, reconstructive edits or colorization, stage a new candidate with the native editor only when authorized, record reconstructed areas and verify protected pixels. For historical originals preserve unresolved features and label interpretive reconstructions. Inspect at 100% and against the original.

## Print and enlargement

Get the vendor's trim dimensions, bleed and safe insets per edge, required PPI, format, alpha and ICC target. Specify crop in oriented source pixels. Set each side in left, top, right, bottom order:

```json
{"trim_inches":[12,8],"bleed_inches":[0.125,0.125,0.125,0.125],"safe_inches":[0.25,0.25,0.25,0.25],"crop":[0,0,1225,825],"ppi":300,"format":"TIFF","alpha":"forbidden","icc_sha256":null}
```

A null ICC target records an unspecified profile. The tool compares embedded profile bytes and retains them. Perform any required color conversion separately using the approved profile, then verify the converted result. Compare the source effective PPI after crop with the vendor minimum. Export a Lanczos-resampled proof, inspect 100% crops for artifacts and assess legibility at physical size. The export is a proof pending visual safe-area review and vendor sign-off. Record source PPI, output pixels and the actual vendor approval. Additional pixels from resampling do not establish recovered detail. Maintain separate masters, proofs and production exports.

## Local commands and client boundaries

Use a trusted private root outside Git with one directory per client and job. Scope every production command to that directory. Keep uploads, outputs, source evidence and rights records inside it, restrict access using the host's permissions and use a different conversation and job directory per client. The commands enforce job path boundaries and reject linked inputs. Host/account access control and a trusted filesystem are required. Do not treat directory checks as a multi-user security boundary.

From this plugin's directory, using Python 3.11+ and Pillow. For exact text or flat logo placement, follow references/layout.md.

```sh
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 edit source.png candidate.png allowed.png edited.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 verify-outside source.png edited.png allowed.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 lift-shadows source.png allowed.png lifted.png --lift 12 --feather 8
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 restore original.png dust-mask.png restored.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 preflight edited.png vendor.json
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 proof edited.png vendor.json proof.tiff
python skills/creative-director/scripts/job_assets.py /private/studio client-a job-1 print
```

The rights audit expects an `assets.json` file scoped to client and job. Each item has `id`, `path`, `sha256`, `source`, `tool` (include version if known), `human_contributions`, `rights` (approved, pending, restricted or denied), `approved_uses`, and optional `expires`, `evidence` and `evidence_sha256`. Use ISO dates. Keep licenses and permissions inside the job directory, verify their terms with the responsible reviewer, and attach the final asset to its source provenance. DOCUMENTED means the file and evidence records satisfy the supplied use and expiry checks. The commercial release decision remains with the responsible reviewer.

Handoff with source IDs, versioned deliverable names, dimensions, profile, QA, rights and unresolved items. A supplied Marketing Powerhouse brief can be used as input. Keep transfers and access explicit.
