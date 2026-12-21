from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from acceptance_manager import AXES, manifest, record_result, report, sha256


class ManagerTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def submission(self, scenario="print", run=1, attempt=0, **changes):
        spec = next(row for row in manifest()[1] if row["scenario"] == scenario)
        execution = f"{scenario}-{run}-{attempt}"
        artifact = self.root / f"{execution}.txt"
        artifact.write_text("Synthetic manager regression")
        check = {"status": "PASS", "evidence": "Synthetic assertion"}
        scores = {axis: {key: {"points": weight, "evidence": "Synthetic assertion"}
                         for key, weight in axis_spec.items()} for axis, axis_spec in AXES.items()}
        if not spec["artistic"]:
            scores["artistic"] = None
        return {"scenario": scenario, "run": run, "attempt": attempt,
                "execution": execution, "reviewer": "unit test", "tool": "unittest",
                "version": "test", "environment": "OFFLINE" if scenario == "print" else "HOST",
                "date": "2026-11-25", "prompt": spec["prompt"], "notes": "Synthetic test only",
                "artifacts": [{"path": artifact.name, "sha256": sha256(artifact)}],
                "inputs": {}, "checks": {key: check.copy() for key in spec["checks"]},
                "blocking_defects": [], "scores": scores, **changes}

    def test_empty_plan(self):
        result = report(self.root)
        self.assertEqual(result["final"]["NOT RUN"], 45)
        self.assertFalse(result["benchmark_pass"])

    def test_correction_retains_initial_failure(self):
        original = self.submission(blocking_defects=["Synthetic defect"])
        self.assertEqual(record_result(self.root, original)["status"], "FAIL")
        revised = self.submission(attempt=1, correction="Synthetic correction")
        self.assertEqual(record_result(self.root, revised)["status"], "PASS")
        result = report(self.root)
        self.assertEqual(result["first"]["FAIL"], 1)
        self.assertEqual(result["final"]["PASS"], 1)
        self.assertEqual(result["host_pass"], 0)

    def test_evidence_tampering(self):
        original = self.submission()
        record_result(self.root, original)
        (self.root / original["artifacts"][0]["path"]).write_text("Changed")
        self.assertEqual(report(self.root)["final"]["REVIEW"], 1)

    def test_rejects_duplicate_execution_and_missing_first_attempt(self):
        record_result(self.root, self.submission())
        with self.assertRaises(sqlite3.IntegrityError):
            record_result(self.root, self.submission(run=2, execution="print-1-0"))
        with self.assertRaises(ValueError):
            record_result(self.root, self.submission(run=3, attempt=1, correction="oops"))

    def test_requires_fixtures_and_both_applicable_axes(self):
        with self.assertRaises(ValueError):
            record_result(self.root, self.submission(scenario="face"))
        data = self.submission(scenario="portrait")
        data["scores"]["artistic"] = None
        self.assertEqual(record_result(self.root, data)["status"], "REVIEW")

    def test_rejects_replacement_for_frozen_fixture(self):
        spec = next(row for row in manifest()[1] if row["scenario"] == "face")
        inputs = {}
        for label in spec["inputs"]:
            path = self.root / f"{label}.png"
            path.write_text("Replacement fixture")
            inputs[label] = {"path": path.name, "sha256": sha256(path)}
        with self.assertRaisesRegex(ValueError, "frozen"):
            record_result(self.root, self.submission(scenario="face", inputs=inputs))

    def test_failed_production_axis_overrides_artistic(self):
        data = self.submission(scenario="portrait")
        data["scores"]["production"]["technical"]["points"] = 0
        result = record_result(self.root, data)
        self.assertEqual(result["totals"]["artistic"], 100)
        self.assertEqual(result["status"], "FAIL")
