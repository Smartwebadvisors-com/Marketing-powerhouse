#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV="${1:-${CREATIVE_VENV:-$ROOT/.venv-creative-studio}}"
PYTHON_BIN="${PYTHON_BIN:-}"
if [ -z "$PYTHON_BIN" ]; then
  if command -v python3.12 >/dev/null 2>&1; then PYTHON_BIN=python3.12;
  elif command -v python3.11 >/dev/null 2>&1; then PYTHON_BIN=python3.11;
  elif ls "$HOME"/.pyenv/versions/3.12*/bin/python >/dev/null 2>&1; then PYTHON_BIN="$(ls -d "$HOME"/.pyenv/versions/3.12*/bin/python | sort | tail -1)";
  elif ls "$HOME"/.pyenv/versions/3.11*/bin/python >/dev/null 2>&1; then PYTHON_BIN="$(ls -d "$HOME"/.pyenv/versions/3.11*/bin/python | sort | tail -1)";
  else PYTHON_BIN=python3; fi
fi
"$PYTHON_BIN" - <<'PY'
import sys
if sys.version_info < (3, 11):
    raise SystemExit(f"Python 3.11+ required, found {sys.version.split()[0]}")
PY
"$PYTHON_BIN" -m venv "$VENV"
"$VENV/bin/pip" install --disable-pip-version-check -q -r "$ROOT/vendor/swa-creative-studio/plugin-source/evaluation/requirements.txt"
"$VENV/bin/python" - <<'PY'
import PIL, yaml, sys
if tuple(int(x) for x in PIL.__version__.split('.')[:2]) < (13, 0):
    raise SystemExit(f"Pillow 13+ required, found {PIL.__version__}")
print(f"Creative Studio Python ready: Python {sys.version.split()[0]}, Pillow {PIL.__version__}")
PY
