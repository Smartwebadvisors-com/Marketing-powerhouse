#!/usr/bin/env bash
# Creates the creative-tooling Python virtualenv at the path given as $1.
# The plugin campaign validator and other Python utilities run through this
# interpreter (CREATIVE_PYTHON). Idempotent: safe to re-run on every build.
set -euo pipefail

venv_path="${1:?usage: setup-creative-python.sh <venv-path>}"

if [ ! -x "$venv_path/bin/python" ]; then
  python3 -m venv "$venv_path"
fi

"$venv_path/bin/pip" install --quiet --upgrade pip

# Install the repo's creative requirements when present; the venv is still
# valid without them (bare interpreter) so builds never fail on absence.
if [ -f requirements-creative.txt ]; then
  "$venv_path/bin/pip" install --quiet -r requirements-creative.txt
fi

echo "creative python ready: $venv_path/bin/python"
