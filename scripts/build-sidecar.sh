#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 non trovato" >&2
  exit 1
fi

VENV="$ROOT/.venv-sidecar"
PY="$VENV/bin/python"

if [ ! -x "$PY" ]; then
  python3 -m venv "$VENV"
fi

"$PY" -m pip install --upgrade pip >/dev/null
"$PY" -m pip install -r backend/requirements.txt pyinstaller >/dev/null

rm -rf "$ROOT/build/sidecar" "$ROOT/dist/backend"
mkdir -p "$ROOT/build/sidecar" "$ROOT/dist/backend"

"$PY" -m PyInstaller \
  --noconfirm \
  --clean \
  --name luna-backend \
  --onedir \
  --distpath "$ROOT/dist/backend" \
  --workpath "$ROOT/build/sidecar" \
  --specpath "$ROOT/build/sidecar" \
  --paths "$ROOT" \
  --collect-submodules backend \
  backend/sidecar.py

echo "Sidecar pronto in dist/backend/luna-backend"
