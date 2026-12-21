# SWA Creative Studio → Marketing Powerhouse
## Devin source handoff | 2026-12-21

This is the complete, extracted source of the selected, private SWA Creative Studio plugin, version **1.0.0-rc.4**, plus a separate implementation brief for integrating it as a first-party module of **Marketing Powerhouse**. The original installed release has not been modified.

### Start here
1. Unzip this bundle into a private working directory accessible to Devin.
2. Give Devin access to the existing Marketing Powerhouse application repository (use its actual repo and target branch; these have not been inspected in this handoff).
3. Paste the contents of `DEVIN_IMPORT_PROMPT.md` into the Devin session, and provide this entire folder.
4. Have Devin read `MARKETING_POWERHOUSE_INTEGRATION.md` and the complete `plugin-source/` tree before making changes.
5. Run the baseline tests below; use an isolated feature branch, review the plan, then implement and test the module.

### Contents
- `plugin-source/`: all 31 files from the installed release, preserving original relative paths and exact bytes. This includes both manifests (including the hidden compatibility manifest), the creative-director skill, references, agent descriptor, four production scripts, evaluation code and tests.
- `source-metadata.json`: release metadata, source archive SHA-256, and a per-file inventory of sizes and SHA-256 hashes. Keep this private.
- `MARKETING_POWERHOUSE_INTEGRATION.md`: proposed module architecture, workflow contracts, development phases, security and acceptance gates.
- `DEVIN_IMPORT_PROMPT.md`: ready-to-paste task.
- `test-plan.json`: generated plan of 45 benchmark runs, **not run**. Not evidence of host acceptance.
- `VALIDATION.md`: actual local validation performed for this handoff.

### Run the existing Python validation
From the extracted handoff directory:

```sh
cd plugin-source
python -m venv .venv
# POSIX shells:
. .venv/bin/activate
# Windows PowerShell alternative: .venv\Scripts\Activate.ps1
python -m pip install -r evaluation/requirements.txt
python -m unittest discover -s evaluation -p 'test_*.py'
python evaluation/runner.py --output ../studio-planned.json
python evaluation/package_candidate.py ../studio-validated.zip
```

Python 3.11+ is specified by the source. Keep secrets, client assets, benchmarks and generated production artifacts outside Git. Do not run paid API requests or enable publishing without authorization.

### Important boundary
This is a **skills and Python production utilities package**, not an existing standalone web application or a fully wired generator backend. ChatGPT-native image generation and editing are host capabilities; a Marketing Powerhouse web deployment needs provider integration and its own authentication, authorization, storage, jobs, interface, monitoring and credentials. The handoff is intended for implementation, not a claim that those integrations already exist.
