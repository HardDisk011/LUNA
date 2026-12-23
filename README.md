# L.U.N.A.

L.U.N.A. (**Local Unified Neural Assistant**) is a local-first study assistant. It pairs a React/Vite frontend with a Python FastAPI backend that proxies and orchestrates local LLM runtimes (Ollama or a bundled llama.cpp engine) for chat, document-grounded study, quizzes, and review.

> Your documents and chats stay on your machine. No cloud backend is required.

## Features

- **Chat with local models** — stream responses from Ollama or the built-in llama.cpp desktop engine.
- **BYOK mode** — use your own OpenAI-compatible API key (mobile/default-friendly, no local backend required).
- **Document context (RAG)** — attach documents and images; L.U.N.A. builds a local context index and cites retrieved sources (`[pag. N]`).
- **Study tools** — study mode, quiz generation, flashcards, and SM-2 spaced-repetition review.
- **Notes & global search** — save notes and search across messages, summaries, notes, and documents.
- **Model workflows** — compare models, run benchmarks, and manage/pull models.
- **Tools** — optional calculator/plot/web tools and answer verification.
- **Desktop app** — Electron packaging for macOS, Windows, and Linux with a bundled Python sidecar.
- **Mobile app (Android, WIP)** — Capacitor-based Android project with a mobile-first vertical UI and BYOK.
- **Multilingual UI** — Italian, English, Spanish, French, German, Portuguese.

## Requirements

### Web / local development
- Python 3.9+
- Node.js 20+
- [Ollama](https://ollama.com) installed and available in `PATH` (for the default Ollama mode)

### Desktop builds
- Node.js 20+
- Python 3.9+ (build-time; the sidecar is bundled)
- Platform-specific toolchain for Electron Builder (macOS for DMG, Windows for NSIS, Linux for AppImage/deb)

## Quick start (web + Ollama)

```bash
./run.sh
```

`run.sh` will:
- start Ollama if it is not already running;
- pull the default model (`qwen3.5:9b`) if missing;
- create `.venv` and install backend dependencies;
- install frontend dependencies if needed;
- build the frontend and start the server at `http://localhost:8000`.

Useful environment variables:

| Variable | Default | Description |
|---|---|---|
| `LUNA_MODEL` | `qwen3.5:9b` | Default model |
| `LUNA_PORT` | `8000` | Backend/web port |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama base URL |

## Desktop app

The desktop app runs the Python backend as a local sidecar. In desktop mode it can download/manage a llama.cpp runtime and models from **Engine settings**.

### macOS (Electron + local engine)

```bash
npm install
npm run desktop:dev
```

Build a local unsigned app bundle:

```bash
npm run desktop:app
```

Build a DMG with the bundled Python sidecar:

```bash
npm run desktop:dmg
```

Artifact: `release/LUNA-<version>-arm64.dmg`.

### Windows (Electron + local engine)

PowerShell installer (downloads the latest release):

```powershell
irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex
```

Installer options:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Version 2.0.3
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Silent
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Uninstall
```

The installer downloads `LUNA-<version>-x64.exe` from GitHub Releases and runs the NSIS installer. Environment-variable overrides for `irm|iex`: `$env:LUNA_VERSION`, `$env:LUNA_SILENT="1"`.

Local build:

```bash
npm run desktop:win
```

The build script downloads a Windows x64 Python runtime, installs backend dependencies for Windows, builds the frontend, and produces an NSIS installer at `release/LUNA-<version>-x64.exe`.

The llama.cpp runtime for Windows is downloaded by the app on first local-engine start. For a non-default GPU build, set `LUNA_LLAMA_SERVER` or `LUNA_GPU_LAYERS`.

### Linux (Electron + local engine)

Installer (recommended, distro-agnostic, x64/arm64):

```bash
curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-linux.sh | bash
```

Options:

```bash
bash scripts/install-linux.sh --version 2.0.3   # specific version
bash scripts/install-linux.sh --system           # install under /opt/luna (sudo)
bash scripts/install-linux.sh --deb              # prefer .deb on apt systems (x64)
bash scripts/install-linux.sh --uninstall        # remove LUNA
```

The installer downloads the AppImage from GitHub Releases and creates the `luna` command plus a desktop entry. On systems without FUSE, install `fuse`/`fuse3` or use `--deb`.

Local build:

```bash
npm run desktop:linux        # x64 (AppImage + deb)
npm run desktop:linux:arm64  # arm64 (AppImage + deb)
```

Artifacts: `release/LUNA-<version>-linux-<arch>.AppImage` and `.deb`.

## Development

Backend (FastAPI proxy + static serving):

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
npm run backend
```

Frontend (Vite dev server, proxies `/api` to `:8000`):

```bash
npm install
npm run dev
```

Desktop dev (Vite + Electron):

```bash
npm run desktop:dev
```

Production frontend build:

```bash
npm run build
```

## Tests & quality checks

```bash
npm run lint          # TypeScript typecheck
npm run test          # frontend tests (Vitest)
npm run test:backend  # backend tests (pytest)
```

CI runs frontend lint/test/build and backend pytest on pushes/PRs to `main` (`.github/workflows/ci.yml`).

## Releases

Tag pushes (`v*`) trigger GitHub Actions workflows that build and publish release assets:

- `release-linux.yml` — Linux AppImage + deb (x64, arm64)
- `release-windows.yml` — Windows NSIS installer (x64)

Release assets are attached to the corresponding GitHub Release.

## Mobile (Android, WIP)

The mobile app uses Capacitor with the existing React frontend. Mobile mode is designed for **BYOK** (OpenAI-compatible API), so it does not depend on the local Python/Ollama backend.

```bash
npm install
npm run mobile:android      # build web + sync Android project
npm run mobile:android:open # open Android Studio
```

Notes:
- Requires Android Studio / Android SDK to build the APK/AAB.
- Set provider to **BYOK** in Settings and enter Base URL + API key + model.
- Native Android project is generated under `android/` (ignored by git except config).

## Project structure

```text
backend/    FastAPI API, Ollama/llama.cpp integration, local serving
electron/   Electron main/preload and Python sidecar launcher
src/        React app (chat, RAG, study/quiz/review, notes, settings)
public/     PWA manifest, service worker, icons
scripts/    Sidecar/build scripts and OS installers
assets/     App/installer icons and DMG background
android/    Capacitor Android project (generated)
tests/      Backend tests (pytest)
.github/    CI and release workflows
```

## Configuration notes

- The UI language can be changed in **Settings** (Italian, English, Spanish, French, German, Portuguese).
- Desktop runtime/model data is stored in the app data directory (shown from the desktop app).
- For packaged desktop builds, the backend is started as a bundled sidecar; the frontend communicates with the local backend only.

## Troubleshooting

- **"Ollama non raggiungibile" / Ollama not reachable**: start `ollama serve` or run `./run.sh`.
- **Model missing**: `ollama pull qwen3.5:9b` (or select/pull a model in the UI).
- **Frontend not built**: run `npm run build` (or use `./run.sh`).
- **Port already in use**: run `LUNA_PORT=8001 ./run.sh`.
- **Linux AppImage won't start**: install `fuse`/`fuse3`, or install via the `.deb` package / `--deb`.
- **Windows SmartScreen warning**: the installer may be unsigned; verify it came from the official GitHub Releases page before proceeding.

## Security & privacy

L.U.N.A. is designed to run locally. Documents, notes, and chat history are stored locally (browser storage / local app data depending on mode). Network access depends on the features you enable (e.g., model pulls, optional web tool).

## License

MIT. See [LICENSE](LICENSE).
