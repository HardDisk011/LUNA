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
- **Mobile app (Android)** — Capacitor-based Android app with a mobile-first UI, bottom navigation, native back-button handling, document/OCR attachments, and BYOK.
- **Self-hosted edition (Android + Linux server)** — dedicated `LUNA Selfhosted` app that connects over LAN/VPN to your own Ollama server through a lightweight OpenAI-compatible gateway, without API keys.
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
- `android.yml` — BYOK APK/AAB and `luna-selfhosted-<version>-*.apk`, plus the self-hosted server installer and gateway

Release assets are attached to the corresponding GitHub Release.

## Mobile (Android)

The Android app uses Capacitor with the existing React frontend. It runs in **BYOK** mode (OpenAI-compatible API), so it does not depend on the local Python/Ollama backend. Chats, notes, flashcards, and settings are stored on the device; exports use the Android share sheet.

```bash
npm install
npm run mobile:android       # build web + create/sync + configure Android project
npm run mobile:android:apk   # same, then build a debug APK with Gradle
npm run mobile:android:open  # open Android Studio
```

The generated APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. CI builds the APK on every push/PR to `main` and attaches it to GitHub Releases on version tags.

Notes:
- Requires Android Studio / Android SDK (platform 35, build-tools 35.0.0) to build locally.
- In **Settings → Provider AI**, enter Base URL, API key, and model (e.g. `https://api.openai.com/v1`, `gpt-4o-mini`). Plain `http://` endpoints on a local network are also supported for self-hosted runtimes such as Ollama or llama.cpp.
- The Android grid/menu button in the top bar opens the command palette (search, compare, inspector, study tools, memory, etc.); the system Back button closes overlays before exiting.
- The native Android project is generated under `android/` (gitignored). `scripts/configure-android.mjs` applies the LUNA launcher icon/splash, dark system bars, SDK versions, version code/name, cleartext BYOK network config, and signing config after every sync.
- For signed Play Store releases, configure the repository secrets `LUNA_ANDROID_KEYSTORE_BASE64`, `LUNA_ANDROID_STORE_PASSWORD`, `LUNA_ANDROID_KEY_ALIAS`, and `LUNA_ANDROID_KEY_PASSWORD`; the Android workflow will then build a signed APK and AAB on tags. Without these secrets, tags publish an APK signed with the stable debug keystore in `android-keystore/`.

## Self-hosted edition (Android + Linux server)

The `LUNA Selfhosted` Android app connects to an AI server you host on your own Linux machine. It uses a stdlib-only Python gateway that exposes your local Ollama instance over the LAN as an OpenAI-compatible API — no cloud account and no API key are needed. Chats, notes, and flashcards stay on the device; documents and inference stay on your server.

### Server installation (Linux, systemd + Ollama)

```bash
curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-selfhosted-server.sh | sudo bash
```

The installer installs Ollama (bound to `127.0.0.1`), downloads the LUNA gateway into `/opt/luna-selfhosted/`, creates the `luna-selfhosted` systemd service, opens the firewall port, and optionally pulls a model (`qwen2.5:3b` by default).

Useful options:

```bash
sudo bash scripts/install-selfhosted-server.sh --port 3210 --model qwen2.5:3b
sudo bash scripts/install-selfhosted-server.sh --token MySecretToken
sudo bash scripts/install-selfhosted-server.sh --ollama-host http://192.168.1.5:11434
sudo bash scripts/install-selfhosted-server.sh --no-pull
sudo bash scripts/install-selfhosted-server.sh --uninstall          # add --purge-ollama to remove Ollama too
```

| Variable / option | Default | Description |
|---|---|---|
| `--port` / `LUNA_SELFHOSTED_PORT` | `3210` | LAN port of the gateway |
| `--token` / `LUNA_SELFHOSTED_TOKEN` | empty | Optional Bearer token; set the same value in the app |
| `--ollama-host` / `LUNA_SELFHOSTED_OLLAMA` | `http://127.0.0.1:11434` | Upstream Ollama URL (a non-local URL skips local Ollama setup) |
| `--model` | `qwen2.5:3b` | Model pulled during local installation |
| `--gateway-url` / `LUNA_SELFHOSTED_GATEWAY_URL` | raw `main` | Override the gateway download URL |
| `LUNA_SELFHOSTED_HOST` | `0.0.0.0` | Gateway bind address |

Gateway endpoints: `GET /health`, `GET /v1/models`, `POST /v1/chat/completions` (SSE + JSON), `GET /api/tags`, `POST /api/chat`. You can also point the app directly at a plain Ollama or any OpenAI-compatible server.

### Android app

Download `luna-selfhosted-<version>-release.apk` from the GitHub Release (or build locally with `npm run mobile:selfhosted:apk`; output is copied to `release/`). On first launch, open **Settings → Provider AI** and enter the server address, e.g. `192.168.1.10:3210` (default port `3210`, plain HTTP on LAN, HTTPS supported). If `--token` was configured on the server, enter the same token in **Token di accesso**. Use **Verifica connessione** to test the link and discover available models.

> **Security:** by default the gateway has no authentication and binds `0.0.0.0`. Expose port `3210/tcp` only on a trusted LAN or through a VPN such as Tailscale, or configure `--token` before exposing it.

## Project structure

```text
backend/    FastAPI API, Ollama/llama.cpp integration, local serving
electron/   Electron main/preload and Python sidecar launcher
src/        React app (chat, RAG, study/quiz/review, notes, settings)
public/     PWA manifest, service worker, icons
scripts/    Sidecar/build scripts, OS installers and self-hosted gateway/installer
assets/     App/installer icons and DMG background
assets-selfhosted/  Icons and splash for the self-hosted Android edition
capacitor.selfhosted.config.json  Capacitor config for the self-hosted app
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
