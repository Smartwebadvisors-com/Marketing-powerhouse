import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from PIL import Image, ImageChops, ImageCms, ImageDraw, ImageFont

SCRIPTS = Path(__file__).resolve().parents[1] / "skills/creative-director/scripts"
sys.path.insert(0, str(SCRIPTS))
from job_assets import audit, confined, sha256
from studio_image import edit, lift_shadows, preflight, restore, verify


class ProductionTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.source = Image.new("RGBA", (10, 10), (20, 10, 5, 255))
        self.mask = self.root / "mask.png"
        region = Image.new("L", self.source.size)
        region.putpixel((4, 4), 255)
        region.save(self.mask)
        self.spec = {"trim_inches": [2, 2], "bleed_inches": [0.25] * 4,
                     "safe_inches": [0.1] * 4, "ppi": 20, "format": "PNG",
                     "icc_sha256": None, "alpha": "forbidden", "crop": [0, 0, 10, 10]}

    def invoke(self, *args):
        return subprocess.run([sys.executable, str(SCRIPTS / "studio_image.py"), *map(str, args)],
                              capture_output=True, text=True)

    def test_masked_edit_preserves_outside(self):
        candidate = Image.new("RGBA", self.source.size, "red")
        edited = edit(self.source, candidate, self.mask)
        self.assertEqual(edited.getpixel((4, 4)), (255, 0, 0, 255))
        outside = self.root / "outside.png"
        region = Image.new("L", self.source.size, 255)
        region.putpixel((4, 4), 0)
        region.save(outside)
        self.assertEqual(verify(self.source, edited, outside)["status"], "PASS")
        self.assertEqual(verify(self.source, edited, self.mask, outside=True)["protected_pixels"], 99)
        self.assertEqual(verify(self.source, edited, self.mask)["changed_protected_pixels"], 1)

    def test_alpha_change_detected(self):
        candidate = self.source.copy()
        candidate.putpixel((4, 4), (20, 10, 5, 0))
        self.assertEqual(verify(self.source, candidate, self.mask)["status"], "FAIL")

    def test_alignment_and_invalid_mask(self):
        with self.assertRaises(ValueError):
            verify(self.source, Image.new("RGB", (12, 10)), self.mask)
        Image.new("L", self.source.size, 127).save(self.mask)
        with self.assertRaises(ValueError):
            edit(self.source, self.source, self.mask)

    def test_restoration_changes_only_damage_and_preserves_alpha(self):
        self.source.putpixel((4, 4), (240, 240, 240, 71))
        output = restore(self.source, self.mask)
        self.assertEqual(output.getpixel((4, 4)), (20, 10, 5, 71))
        self.assertEqual(output.getpixel((5, 4)), self.source.getpixel((5, 4)))
        Image.new("L", self.source.size, 255).save(self.mask)
        with self.assertRaises(ValueError):
            restore(self.source, self.mask)

    def test_shadow_lift_preserves_alpha_highlights_and_protected_pixels(self):
        source = Image.new("RGBA", (32, 32), (20, 20, 20, 91))
        source.putpixel((16, 16), (180, 180, 180, 91))
        mask = Image.new("L", source.size)
        ImageDraw.Draw(mask).rectangle((8, 8, 23, 23), fill=255)
        mask.save(self.mask)
        result = lift_shadows(source, self.mask, 12, 4)
        self.assertEqual(verify(source, result, self.mask, outside=True)["status"], "PASS")
        self.assertEqual(result.getpixel((16, 16)), (180, 180, 180, 91))
        self.assertGreater(result.getpixel((15, 16))[0], 20)
        self.assertEqual(result.getpixel((15, 16))[3], 91)
        self.assertEqual(result.getpixel((8, 8)), source.getpixel((8, 8)))
        with self.assertRaises(ValueError):
            lift_shadows(source, self.mask, 12, 32)

    def test_proof_resolution_and_original(self):
        source, spec, proof = (self.root / filename for filename in ["src.png", "spec.json", "proof.png"])
        self.source.save(source)
        checksum = sha256(source)
        spec.write_text(json.dumps(self.spec))
        result = self.invoke("proof", source, spec, proof)
        self.assertEqual(result.returncode, 0, result.stderr)
        with Image.open(proof) as image:
            self.assertEqual(image.size, (50, 50))
        self.assertEqual(json.loads(result.stdout)["source_effective_ppi"], 4)
        self.assertEqual(json.loads(result.stdout)["status"], "PROOF")
        self.assertEqual(self.invoke("proof", source, spec, proof).returncode, 2)
        self.assertEqual(sha256(source), checksum)

    def test_vendor_print_proof_from_scoped_artwork(self):
        job = self.root / "client-a/job-1"
        job.mkdir(parents=True)
        artwork = job / "artwork.png"
        vendor = job / "vendor.json"
        proof = job / "vendor-proof.tiff"
        icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        source = Image.new("RGB", (600, 400), "red")
        draw = ImageDraw.Draw(source)
        draw.rectangle((30, 20, 569, 379), fill=(20, 40, 80))
        draw.rectangle((120, 110, 149, 139), fill="yellow")
        source.save(artwork, icc_profile=icc)
        original_hash = sha256(artwork)
        spec = {
            "trim_inches": [5, 3], "bleed_inches": [0.5, 0.25, 0.5, 0.75],
            "safe_inches": [0.25] * 4, "crop": [30, 20, 570, 380], "ppi": 60,
            "format": "TIFF", "alpha": "forbidden", "icc_sha256": hashlib.sha256(icc).hexdigest(),
        }
        vendor.write_text(json.dumps(spec), encoding="utf-8")
        scoped = ("--job", self.root, "client-a", "job-1")
        checked = self.invoke(*scoped, "preflight", artwork.name, vendor.name)
        self.assertEqual(checked.returncode, 0, checked.stderr)
        self.assertEqual(json.loads(checked.stdout), {
            "target_pixels": [360, 240], "source_effective_ppi": 90,
            "icc_sha256": spec["icc_sha256"], "transparent_pixels_present": False,
            "checks": {"effective_source_ppi": "PASS", "icc": "PASS", "alpha": "PASS",
                       "format_alpha": "PASS", "safe_area_and_vendor_proof": "REVIEW"},
            "enlargement": "no enlargement required",
        })
        exported = self.invoke(*scoped, "proof", artwork.name, vendor.name, proof.name)
        self.assertEqual(exported.returncode, 0, exported.stderr)
        self.assertEqual(json.loads(exported.stdout)["status"], "PROOF")
        proof_hash = sha256(proof)
        with Image.open(proof) as output:
            self.assertEqual((output.format, output.mode, output.size), ("TIFF", "RGB", (360, 240)))
            self.assertEqual(output.info["icc_profile"], icc)
            self.assertEqual(output.info["dpi"], (60, 60))
            for corner in ((0, 0), (359, 0), (0, 239), (359, 239)):
                self.assertEqual(output.getpixel(corner), (20, 40, 80))
            red, green, _ = output.split()
            mark = ImageChops.darker(red, green).point(lambda value: 255 if value > 150 else 0)
            self.assertEqual(mark.getbbox(), (60, 60, 80, 80))
            self.assertEqual(mark.crop((45, 30, 315, 180)).histogram()[255], mark.histogram()[255])
        self.assertEqual(self.invoke(*scoped, "proof", artwork.name, vendor.name, proof.name).returncode, 2)
        self.assertEqual(sha256(proof), proof_hash)
        for key, invalid_value, check in (("icc_sha256", "a" * 64, "icc"), ("alpha", "required", "alpha")):
            with self.subTest(check=check):
                vendor.write_text(json.dumps({**spec, key: invalid_value}), encoding="utf-8")
                rejected = self.invoke(*scoped, "preflight", artwork.name, vendor.name)
                self.assertEqual(rejected.returncode, 1, rejected.stderr)
                self.assertEqual(json.loads(rejected.stdout)["checks"][check], "FAIL")
                failed = self.invoke(*scoped, "proof", artwork.name, vendor.name, "rejected.tiff")
                self.assertEqual(failed.returncode, 2, failed.stderr)
                self.assertFalse((job / "rejected.tiff").exists())
        self.assertEqual(sha256(artwork), original_hash)

    def test_exact_layout_is_repeatable_and_scoped(self):
        job = self.root / "client-a/job-1"
        job.mkdir(parents=True)
        canvas = job / "canvas.png"
        layout = job / "layout.json"
        font = job / "approved.ttf"
        logo = job / "approved-logo.png"
        Image.new("RGB", (320, 160), "black").save(canvas)
        font.write_bytes(ImageFont.load_default().font_bytes)
        logo_image = Image.new("RGBA", (24, 12))
        ImageDraw.Draw(logo_image).rectangle((2, 2, 21, 9), fill="red")
        logo_image.save(logo)
        original_hash = sha256(canvas)
        copy = "Café  100%\nNEXT"
        layers = [
            {"kind": "text", "font": font.name, "text": copy, "size_px": 22,
             "fill": "white", "box": [12, 15, 260, 85]},
            {"kind": "logo", "asset": logo.name, "box": [12, 90, 72, 126]},
        ]
        spec = {"canvas_size": [320, 160], "layers": layers}
        layout.write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
        scoped = ("--job", self.root, "client-a", "job-1", "layout", canvas.name, layout.name)
        first = self.invoke(*scoped, "first.png")
        second = self.invoke(*scoped, "second.png")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, 0, second.stderr)
        report = json.loads(first.stdout)
        self.assertEqual(report["output_sha256"], sha256(job / "first.png"))
        self.assertEqual(report["output_sha256"], json.loads(second.stdout)["output_sha256"])
        self.assertTrue(report["renderer"]["freetype"])
        self.assertEqual(report["layers"][0]["text"], copy)
        self.assertEqual(report["layers"][0]["asset_sha256"], sha256(font))
        self.assertEqual(report["layers"][1]["asset_sha256"], sha256(logo))
        self.assertEqual(report["layers"][1]["bounds"], [12, 90, 72, 120])
        with Image.open(job / "first.png") as output:
            self.assertEqual(output.crop((0, 0, 320, 85)).convert("RGB").getbbox(),
                             tuple(report["layers"][0]["visible_bounds"]))
            self.assertEqual(output.getpixel((42, 105)), (255, 0, 0, 255))
            self.assertEqual(output.getpixel((12, 90)), (0, 0, 0, 255))
        for index, update in ((0, {"box": [12, 15, 25, 30]}),
                              (0, {"font": "../missing.ttf"}),
                              (1, {"box": [12, 90, 321, 126]})):
            with self.subTest(update=update):
                invalid = [layer.copy() for layer in layers]
                invalid[index].update(update)
                layout.write_text(json.dumps({**spec, "layers": invalid}), encoding="utf-8")
                failed = self.invoke(*scoped, "rejected.png")
                self.assertEqual(failed.returncode, 2, failed.stderr)
                self.assertFalse((job / "rejected.png").exists())
        self.assertEqual(sha256(canvas), original_hash)

    def test_transparency_outside_crop_and_conflicting_jpeg(self):
        self.source.putpixel((0, 0), (0, 0, 0, 0))
        self.spec.update(crop=[1, 1, 10, 10])
        self.assertEqual(preflight(self.source, self.spec)["checks"]["alpha"], "PASS")
        self.spec.update(crop=[0, 0, 10, 10], alpha="required", format="JPEG")
        self.assertEqual(preflight(self.source, self.spec)["checks"]["format_alpha"], "FAIL")

    def test_icc_and_incompatible_crop(self):
        self.spec["icc_sha256"] = "a" * 64
        self.assertEqual(preflight(self.source, self.spec)["checks"]["icc"], "FAIL")
        self.spec["crop"] = [0, 0, 10, 5]
        with self.assertRaises(ValueError):
            preflight(self.source, self.spec)

    def test_path_isolation(self):
        job = self.root / "client-a/job-1"
        job.mkdir(parents=True)
        self.source.save(job / "src.png")
        self.source.save(job / "candidate.png")
        (job / "alias.png").symlink_to(job / "src.png")
        with self.assertRaises(ValueError):
            confined(job, "alias.png")
        with self.assertRaises(ValueError):
            confined(job, "../src.png")
        prefix = ("--job", self.root, "client-a", "job-1")
        self.assertEqual(self.invoke(*prefix, "verify", "alias.png", "candidate.png", "mask.png").returncode, 2)
        self.assertEqual(self.invoke(*prefix, "restore", "src.png", "mask.png", "/bad.png").returncode, 2)

    def test_rights_scopes_and_tampering(self):
        asset = self.root / "master.png"
        self.source.save(asset)
        license_file = self.root / "license.txt"
        license_file.write_text("Synthetic local test authorization")
        row = {"id": "master", "path": asset.name, "sha256": sha256(asset),
               "source": "Synthetic fixture", "tool": "Pillow", "human_contributions": "Fixture design",
               "rights": "approved", "approved_uses": ["print"], "expires": "2099-01-01",
               "evidence": license_file.name, "evidence_sha256": sha256(license_file)}
        (self.root / "assets.json").write_text(json.dumps({"client": "client-a", "job": "job-1", "assets": [row]}))
        self.assertEqual(audit(self.root, "client-a", "job-1", "print")["status"], "DOCUMENTED")
        self.assertEqual(audit(self.root, "client-a", "job-1", "web")["status"], "REVIEW")
        license_file.write_text("Changed")
        self.assertEqual(audit(self.root, "client-a", "job-1", "print")["status"], "REVIEW")
        with self.assertRaises(ValueError):
            audit(self.root, "client-b", "job-1", "print")
