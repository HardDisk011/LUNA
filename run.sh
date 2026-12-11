#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 non trovato. Installa Python 3.9 o superiore." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js non trovato. Installa Node 20 o superiore (serve per compilare il frontend)." >&2
  exit 1
fi

if ! command -v ollama >/dev/null 2>&1; then
  echo "Ollama non trovato. Installalo da https://ollama.com" >&2
  exit 1
fi

OLLAMA_URL="${OLLAMA_HOST:-http://localhost:11434}"
MODEL="${LUNA_MODEL:-qwen3.5:9b}"
PORT="${LUNA_PORT:-8000}"

if ! curl -fsS "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
  echo "Avvio Ollama..."
  ollama serve > "${TMPDIR:-/tmp}/luna-ollama.log" 2>&1 &
  OLLAMA_PID=$!

  for _ in $(seq 1 30); do
    if curl -fsS "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done

  if ! curl -fsS "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
    echo "Ollama non risponde. Controlla ${TMPDIR:-/tmp}/luna-ollama.log" >&2
    kill "$OLLAMA_PID" 2>/dev/null || true
    exit 1
  fi

  export OLLAMA_HOST="$OLLAMA_URL"
fi

if ! ollama list | awk -v model="$MODEL" '$1 == model { found = 1 } END { exit !found }'; then
  echo "Modello $MODEL mancante, lo scarico..."
  ollama pull "$MODEL"
fi

if [ ! -d .venv ]; then
  echo "Creo l'ambiente Python..."
  python3 -m venv .venv
fi

VENV_PYTHON=".venv/bin/python"
if [ ! -x "$VENV_PYTHON" ]; then
  echo "Ambiente Python non valido, lo ricreo..."
  rm -rf .venv
  python3 -m venv .venv
fi

"$VENV_PYTHON" -m pip install --quiet --upgrade pip
"$VENV_PYTHON" -m pip install --quiet -r backend/requirements.txt

if [ ! -d node_modules ]; then
  echo "Installo le dipendenze frontend..."
  npm install
fi

echo "Compilo il frontend..."
npm run build

cleanup() {
  if [ -n "${OLLAMA_PID:-}" ]; then
    kill "$OLLAMA_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "L.U.N.A. disponibile su http://localhost:${PORT}"
if command -v open >/dev/null 2>&1; then
  (sleep 2 && open "http://localhost:${PORT}") >/dev/null 2>&1 &
fi

"$VENV_PYTHON" -m uvicorn backend.main:app --host 127.0.0.1 --port "$PORT"
