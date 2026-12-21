# Creative Studio Acceptance Test Manager

Run from the plugin directory with Python 3.11+.

```sh
python evaluation/runner.py --output /tmp/studio-planned.json
python -m unittest discover -s evaluation -p 'test_*.py'
python evaluation/acceptance_manager.py /private/studio-benchmark record run-01/submission.json
python evaluation/acceptance_manager.py /private/studio-benchmark report
```

Use a private benchmark directory outside the source tree. The manager creates its SQLite database there and binds it to the scenario manifest hash. It stores first attempts and corrections as separate records. Reuse that directory until the benchmark closes. Use the frozen synthetic fixtures published with this candidate. The scenario manifest binds required inputs to their SHA-256 hashes. If a fixture must change, revise and version the manifest and start a fresh benchmark. Run each scenario separately three times. Include exact executed prompt, tool and version, reviewer, evidence date and distinct execution IDs. If a tool version is unavailable, record that explicitly. Back up the evidence directory privately. Reports include detailed records and paths and should remain private.

Each submission contains `scenario`, integer `run` (1–3), integer `attempt` (0–2), `execution`, `reviewer`, `tool`, `version`, `environment` (HOST or OFFLINE), `date` (YYYY-MM-DD), `prompt`, and `notes`. Record `inputs` as an object keyed by fixture input name and `artifacts` as an array. Each artifact or input requires a relative `path` and `sha256`. Record every required check from the scenario's `checks` array as an object with `status` and `evidence`. Record `blocking_defects` as an array of descriptions. Add a `correction` description for attempts 1 and 2.

Provide `scores.artistic` and `scores.production` as objects keyed by criterion name (see `AXES` in the manager), each with integer `points` and textual `evidence`. Supply null for an unverified axis or when artistic quality is inapplicable to print sizing. The report derives first and final counts, per-axis totals, and the host pass count. A missing or changed evidence file forces review. A pass with local evidence applies only to the print calculation. Read report outcomes before any host release.

The unit suite exercises deterministic production operations and rejects invalid acceptance evidence. Local synthetic regressions do not count toward the 45 benchmark runs. No paid API adapter is enabled. The existing reservation and preflight helpers remain available for future live testing. Retain the cumulative $10 cap across attempts and keep any essential cost and credential evidence private.

The local production suite includes a scoped print proof regression that generates its own synthetic artwork and vendor specification. It runs preflight and proof export through the CLI and reopens the TIFF to verify crop, bleed-inclusive dimensions, ICC, opacity, resolution, and a known safe-area element. It also checks that failed ICC and alpha requirements block export and that the source stays intact. This regression runs independently of the frozen 45-run acceptance benchmark and vendor sign-off.
