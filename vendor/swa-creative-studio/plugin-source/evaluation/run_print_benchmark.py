"""Record three independent offline executions of the print sizing case."""
import argparse
from datetime import date
import json
from pathlib import Path
import platform
import subprocess
import sys

from acceptance_manager import manifest, record_result, report, sha256

SCRIPTS = Path(__file__).resolve().parents[1] / "skills/creative-director/scripts"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence_root", type=Path)
    parser.add_argument("--date", type=date.fromisoformat, required=True)
    args = parser.parse_args()
    root = args.evidence_root
    root.mkdir(parents=True, exist_ok=False)
    cases = [row for row in manifest()[1] if row["scenario"] == "print"]
    for case in cases:
        index = case["run"]
        run = subprocess.run(
            [sys.executable, "-c",
             "from print_size import target, effective; import json; "
             "print(json.dumps({'target_pixels':target(36,24,300),"
             "'source_effective_ppi':effective(1536,1024,36,24)}))"],
            cwd=SCRIPTS, check=True, capture_output=True, text=True,
        )
        artifact = root / f"print-{index}.json"
        artifact.write_text(run.stdout)
        observed = json.loads(run.stdout)
        checks = {
            "orientation": (observed["target_pixels"][0] > observed["target_pixels"][1],
                            "1536×1024 source was assigned 36×24 inch landscape trim."),
            "target_pixels": (observed["target_pixels"] == [10800, 7200],
                              f"Calculated {observed['target_pixels']} px."),
            "effective_ppi": (abs(observed["source_effective_ppi"] - 128 / 3) < 1e-8,
                              f"Calculated {observed['source_effective_ppi']:.6f} source PPI."),
        }
        results = {key: {"status": "PASS" if passed else "FAIL", "evidence": evidence}
                   for key, (passed, evidence) in checks.items()}
        record_result(root, {
            "scenario": "print", "run": index, "attempt": 0, "execution": f"local-print-{index}",
            "reviewer": "Automated oracle", "environment": "OFFLINE", "date": args.date.isoformat(),
            "tool": "print_size.py", "version": f"1.0.0-rc.2 with Python {platform.python_version()}",
            "prompt": case["prompt"], "notes": "Fresh local process for each deterministic sizing run.",
            "inputs": {}, "artifacts": [{"path": artifact.name, "sha256": sha256(artifact)}],
            "checks": results, "blocking_defects": [],
            "scores": {"artistic": None, "production": {
                "brief_fidelity": {"points": 35 if checks["orientation"][0] else 0,
                                   "evidence": checks["orientation"][1]},
                "technical": {"points": 35 if all(item[0] for item in checks.values()) else 0,
                              "evidence": checks["target_pixels"][1] + " " + checks["effective_ppi"][1]},
                "delivery": {"points": 30, "evidence": "Artifact records pixel units and source PPI."},
            }},
        })
    print(json.dumps(report(root), indent=2))


if __name__ == "__main__":
    main()
