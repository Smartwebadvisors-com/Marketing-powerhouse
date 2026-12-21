"""Validate and report the independent 45-run Creative Studio benchmark."""
import argparse
from datetime import date
import json
from pathlib import Path
import sys

from runner import ROOT, plan
from contextlib import closing
import sqlite3

sys.path.insert(0, str(ROOT.parent / "skills/creative-director/scripts"))
from job_assets import confined, sha256

AXES = {
    "artistic": {"composition": 35, "medium_and_style": 25, "visual_coherence": 25, "intent": 15},
    "production": {"brief_fidelity": 35, "technical": 35, "delivery": 30},
}
THRESHOLD = 90
FINAL = {"PASS", "FAIL", "REVIEW"}


def manifest():
    path = ROOT / "fixtures.json"
    return sha256(path), plan(json.loads(path.read_text()))


def db_at(root):
    db = sqlite3.connect(root / "acceptance.sqlite3", isolation_level="IMMEDIATE")
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT);
            CREATE TABLE IF NOT EXISTS results (
                scenario TEXT, run INTEGER, attempt INTEGER, execution TEXT UNIQUE,
                record TEXT, PRIMARY KEY (scenario, run, attempt)
            );
        """)
        digest, _ = manifest()
        db.execute("INSERT OR IGNORE INTO config VALUES (1, ?)", (digest,))
        if db.execute("SELECT digest FROM config").fetchone()[0] != digest:
            raise ValueError("Fixture manifest changed. Start a fresh benchmark.")
        db.commit()
        return db
    except Exception:
        db.close()
        raise


def nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def axis_score(axis, scores, applicable):
    if not applicable:
        if scores is not None:
            raise ValueError(f"{axis} is inapplicable in this scenario")
        return None
    if scores is None:
        return None
    if set(scores) != set(AXES[axis]):
        raise ValueError(f"Supply every {axis} criterion, or null if unverified")
    for criterion, weight in AXES[axis].items():
        entry = scores[criterion]
        points = entry["points"]
        if type(points) is not int or not 0 <= points <= weight or not nonblank(entry["evidence"]):
            raise ValueError(f"Invalid points or missing evidence for {criterion}")
    return sum(entry["points"] for entry in scores.values())


def assess(root, spec, record):
    for field in ("execution", "reviewer", "tool", "version", "prompt", "notes"):
        if not nonblank(record[field]):
            raise ValueError(f"Record {field}")
    date.fromisoformat(record["date"])
    if record["environment"] not in {"HOST", "OFFLINE"}:
        raise ValueError("Use HOST or OFFLINE environment")
    if record["environment"] == "OFFLINE" and spec["scenario"] != "print":
        raise ValueError("Only the print calculation can use offline acceptance evidence")
    artifacts, inputs = record["artifacts"], record["inputs"]
    if not artifacts or (spec["scenario"] == "collection" and len(artifacts) != 3):
        raise ValueError("Record output evidence, including all three collection images")
    paths = set()
    for label, evidence in [*inputs.items(), *[(str(i), item) for i, item in enumerate(artifacts)]]:
        path = evidence["path"]
        if path in paths or sha256(confined(root, path)) != evidence["sha256"]:
            raise ValueError(f"Duplicate or changed evidence file for {label}")
        paths.add(path)
    if set(spec.get("inputs", [])) != set(inputs):
        raise ValueError("Required fixture inputs and masks are missing or unexpected")
    for label, expected_hash in spec.get("input_sha256", {}).items():
        if inputs[label]["sha256"] != expected_hash:
            raise ValueError(f"Input bytes differ from the frozen {label} fixture")
    checks = record["checks"]
    required = spec["checks"]
    if set(checks) != set(required):
        raise ValueError("Record every scenario check")
    for check in checks.values():
        if check["status"] not in FINAL | {"NOT VERIFIED"} or not nonblank(check["evidence"]):
            raise ValueError("Each check needs a valid status and observable evidence")
    blockers = record["blocking_defects"]
    if not isinstance(blockers, list) or any(not nonblank(item) for item in blockers):
        raise ValueError("Blocking defects must be an array of defect descriptions")
    scores = {axis: axis_score(axis, record["scores"][axis], axis == "production" or spec["artistic"])
              for axis in AXES}
    verified_scores = [score for score in scores.values() if score is not None]
    check_states = {check["status"] for check in checks.values()}
    if blockers or "FAIL" in check_states or any(score < THRESHOLD for score in verified_scores):
        status = "FAIL"
    elif check_states != {"PASS"} or len(verified_scores) != (2 if spec["artistic"] else 1):
        status = "REVIEW"
    else:
        status = "PASS"
    return {**record, "status": status, "totals": scores}


def record_result(root, incoming):
    scenario, run, attempt = (incoming[key] for key in ("scenario", "run", "attempt"))
    _, specs = manifest()
    if type(run) is not int or type(attempt) is not int or not 0 <= attempt <= 2:
        raise ValueError("Use runs 1–3 and attempts 0–2")
    spec = next((row for row in specs if (row["scenario"], row["run"]) == (scenario, run)), None)
    if spec is None:
        raise ValueError("Unknown benchmark slot")
    result = assess(root, spec, incoming)
    with closing(db_at(root)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        prior = db.execute("SELECT run, attempt, record FROM results WHERE scenario=?",
                           (scenario,)).fetchall()
        for _, _, raw in prior:
            earlier = json.loads(raw)
            if earlier["inputs"] != result["inputs"]:
                raise ValueError("Keep scenario fixture paths and hashes fixed across executions")
            earlier_paths = {item["path"] for item in earlier["artifacts"]}
            if earlier_paths.intersection(item["path"] for item in result["artifacts"]):
                raise ValueError("Each execution requires its own archived output")
        previous = [json.loads(raw) for old_run, step, raw in prior
                    if old_run == run and step == attempt - 1]
        if attempt and (not previous or previous[0]["status"] == "PASS"):
            raise ValueError("A correction needs the preceding failed or reviewable attempt")
        if attempt and not nonblank(incoming.get("correction")):
            raise ValueError("Describe what changed in the correction")
        db.execute("INSERT INTO results VALUES (?, ?, ?, ?, ?)",
                   (scenario, run, attempt, result["execution"], json.dumps(result)))
    return result


def report(root):
    digest, specs = manifest()
    with closing(db_at(root)) as db:
        records = db.execute("SELECT scenario, run, record FROM results ORDER BY attempt").fetchall()
    by_slot = {}
    for scenario, run, payload in records:
        by_slot.setdefault((scenario, run), []).append(json.loads(payload))
    rows = []
    for spec in specs:
        attempts = by_slot.get((spec["scenario"], spec["run"]), [])
        validated = []
        for attempt in attempts:
            try:
                validated.append(assess(root, spec, attempt))
            except (ValueError, OSError, KeyError, TypeError) as error:
                validated.append({**attempt, "status": "REVIEW", "evidence_error": str(error)})
        rows.append({**spec, "status": validated[-1]["status"] if validated else "NOT RUN",
                     "attempts": validated})
    def tally(first):
        states = [row["attempts"][0]["status"] if first and row["attempts"] else row["status"]
                  for row in rows]
        return {state: states.count(state) for state in ("PASS", "FAIL", "REVIEW", "NOT RUN")}

    initial, final = tally(True), tally(False)
    host_pass = sum(row["status"] == "PASS" and row["attempts"][-1]["environment"] == "HOST"
                    for row in rows)
    return {"fixture_sha256": digest, "first": initial, "final": final, "host_pass": host_pass,
            "benchmark_pass": final["PASS"] == len(specs), "runs": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence_root", type=Path, help="Existing private benchmark directory")
    parser.add_argument("command", choices=["record", "report"])
    parser.add_argument("submission", nargs="?", help="Record JSON relative to evidence root")
    args = parser.parse_args()
    try:
        root = args.evidence_root.resolve(strict=True)
        if not root.is_dir():
            raise ValueError("Use a private benchmark directory")
        if args.command == "record" and args.submission:
            result = record_result(root, json.loads(confined(root, args.submission).read_text()))
        elif args.command == "report" and args.submission is None:
            result = report(root)
        else:
            raise ValueError("Provide a submission path only for record")
        print(json.dumps(result, indent=2))
    except (ValueError, sqlite3.Error, OSError, KeyError, TypeError) as error:
        parser.exit(2, f"NOT VERIFIED: {error}\n")


if __name__ == "__main__":
    main()
