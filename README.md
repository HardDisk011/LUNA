# L.U.N.A.

**L.U.N.A.** (Learning Unified Neural Assistant) is a local-first study assistant built around a React/Vite frontend, a Python FastAPI backend, and a set of platform-specific wrappers. It helps you read and annotate documents, chat with AI models, generate quizzes and flashcards, review with spaced repetition, and keep notes — without depending on a hosted L.U.N.A. service.

Current version: **2.4.0** · [GitHub Releases](https://github.com/HardDisk011/LUNA/releases) · Repository: `HardDisk011/LUNA`

> There is no L.U.N.A. cloud account. Where your data and your model inference live depends on the edition you choose (see the edition matrix below).

## Editions at a glance

| Edition | Platform | AI provider(s) | Where inference runs | How to get it | Package / app ID |
|---|---|---|---|---|---|
| **Self-hosted Web** | Any modern browser | `selfhosted` (auto-configured by the server), `byok` | Your Linux server (Ollama via the LUNA gateway), or an external API | Bundled by the self-hosted installer (`/`) | Served by `luna-selfhosted-server.py` on port `3210` (PWA); `luna-selfhosted-web.tar.gz` |
| **macOS desktop** | macOS (Apple Silicon, arm64) | `local` (bundled llama.cpp engine / Ollama), `byok`, `selfhosted` | Your Mac, an external API, or your self-hosted server | Build locally | `LUNA-<version>-arm64.dmg` · `it.luna.desktop` |
| **Windows desktop** | Windows x64 | `local` (llama.cpp engine / Ollama), `byok`, `selfhosted` | Your PC, an external API, or your self-hosted server | PowerShell installer or GitHub Release | `LUNA-<version>-x64.exe` (NSIS) · `it.luna.desktop` |
| **Linux desktop** | Linux x64 / arm64 | `local` (llama.cpp engine / Ollama), `byok`, `selfhosted` | Your machine, an external API, or your self-hosted server | `install-linux.sh` or GitHub Release | `LUNA-<version>-linux-<arch>.AppImage` / `.deb` · `it.luna.desktop` |
| **Android BYOK** | Android 7.0+ (API 24) | `byok` only | An OpenAI-compatible API you configure | GitHub Release or local Gradle build | `app-debug.apk` (signed release APK/AAB with signing secrets) · `it.luna.mobile` |
| **Android Selfhosted** | Android 7.0+ (API 24) | `selfhosted` | A Linux server you host (Ollama via the LUNA gateway), or any OpenAI-compatible server | GitHub Release or local Gradle build | `luna-selfhosted-<version>-{debug,release}.apk` · `it.luna.selfhosted` |

There is no separately distributed standalone Web edition: the browser app is bundled with the self-hosted server and shares SQLite state sync across all connected devices.

**Which edition should I use?**

- Want everything on your own computer with a full desktop UI and built-in model engine? → **macOS**, **Windows**, or **Linux**.
- Want one server that keeps chats, notes, and flashcards identical across browser, desktop, and Android? → **Self-hosted** (installer + bundled Web app, Android Selfhosted APK, or desktop pointed at the same server).
- Want LUNA in your pocket and already pay for an API (OpenAI, OpenRouter, Groq, LM Studio, etc.)? → **Android BYOK**.
- Desktop and bundled Web editions also let you switch to BYOK in **Settings → Provider AI** if you prefer an external model.

## Shared features

All editions ship the same React frontend and share these capabilities (some depend on the active provider):

- **Streaming chat** with persona presets, prompt presets, slash commands, temperature/context tuning, deep reasoning, and stop/regenerate/edit.
- **Document context (RAG)** — attach PDFs, text files, and images; L.U.N.A. builds a local context index, retrieves relevant chunks, and cites sources (e.g. `[pag. N]`). PDF rendering includes annotations (highlights/notes); OCR for images is optional.
- **Study tools** — study mode, generated quizzes, open questions with answer evaluation, flashcards, and SM-2 spaced-repetition review.
- **Notes, summaries, and global search** across messages, notes, files, and summaries.
- **Model workflows** (local/desktop) — hardware detection, model recommendations, side-by-side comparison, benchmarks, and model download/removal.
- **Tools and verification** — optional calculator/plot/fetch/web-search tools and answer verification (network access only when enabled).
- **Multimodal input** — image attachments where the selected model supports vision; dictation and text-to-speech where the platform provides them.
- **Artifacts and exports** — markdown/artifact parsing, session export, and native share sheet on Android.
- **Accessibility & theming** — four accent themes, UI scaling, high-contrast mode, reduced motion, dark UI.
- **Six UI languages** — Italian, English, Spanish, French, German, Portuguese.
- **Local backup/restore** — export/import a JSON backup of chats, notes, flashcards, settings, and annotations from Settings.

## Architecture

```text
                        ┌─────────────────────────────────────────────┐
                        │          React / Vite frontend (src/)       │
                        │   chat · RAG · study/quiz/SRS · notes       │
                        └───────────────┬─────────────────────────────┘
                                        │
        ┌───────────────────────────────┼────────────────────────────────┐
        │                               │                                │
   provider = local              provider = byok                provider = selfhosted
        │                               │                                │
┌───────▼─────────┐         ┌────────────▼───────────┐       ┌───────────▼──────────┐
│ FastAPI backend │         │ OpenAI-compatible API  │       │ LUNA gateway (Python │
│ backend/main.py │         │ (BYOK base URL + key)  │       │ stdlib, on Linux)    │
│  ├─ Ollama      │         │ e.g. OpenAI, OpenRouter│       │  └─ Ollama (LAN/host)│
│  └─ llama.cpp   │         │ Groq, LM Studio, ...   │       │                      │
└─────────────────┘         └────────────────────────┘       └──────────────────────┘
```

- **Web / desktop** talk to the FastAPI backend on the same machine (or directly to a BYOK API). Desktop Electron spawns a bundled Python sidecar on a random loopback port protected by a per-launch random Bearer token.
- **Self-hosted clients** (bundled Web app, desktop, Android Selfhosted) talk to the LUNA gateway over LAN/VPN, optionally with a Bearer token, and sync `sessions`, `notes`, and `cards` via `/api/state` (LWW merge with tombstones). Settings and access tokens stay on each device.
- **Android BYOK** talks directly to the configured OpenAI-compatible endpoint; there is no local Python backend on the device.

---

## 1. Local development (browser + local Python backend)

Runs the FastAPI backend on `127.0.0.1` and serves the built React app from the same origin. Used for development and for testing a local Ollama instance or the bundled llama.cpp engine from a browser; the distributed browser app is bundled with the self-hosted server (see section 6).

### Requirements

- Python 3.9+
- Node.js 20+
- [Ollama](https://ollama.com) installed and in `PATH` (for the default Ollama mode)
- `curl` (used by `run.sh` for health checks)

### Quick start

```bash
./run.sh
```

`run.sh` performs the full bootstrap:

1. Starts `ollama serve` if `/api/tags` does not respond;
2. Pulls the default model (`qwen3.5:9b`) if it is not installed;
3. Creates `.venv` and installs `backend/requirements.txt`;
4. Installs frontend dependencies if `node_modules` is missing;
5. Builds the frontend with `npm run build`;
6. Starts Uvicorn on `http://localhost:8000` (and attempts to open the browser on macOS).

Environment variables:

| Variable | Default | Description |
|---|---|---|
| `LUNA_MODEL` | `qwen3.5:9b` | Model pulled by `run.sh` on first launch |
| `LUNA_PORT` | `8000` | Backend/web port |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Upstream Ollama base URL |
| `LUNA_PROVIDER` | `ollama` | Backend provider (`ollama`, `llamacpp`/`engine`/`local`, or `auto`) |
| `LUNA_TOKEN` | empty | Optional Bearer token required on `/api/*` |
| `LUNA_CORS` | `*` | Comma-separated allowed CORS origins |
| `LUNA_DATA_DIR` | `$XDG_DATA_HOME/luna` or `~/.local/share/luna` | Runtime/model/log data directory |
| `LUNA_MODELS_DIR`, `LUNA_RUNTIME_DIR`, `LUNA_LOGS_DIR` | `<data_dir>/{models,runtime,logs}` | Overrides for individual subdirectories |

### Manual development

Backend (FastAPI proxy + static SPA serving):

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
npm run backend          # uvicorn --reload on 127.0.0.1:8000
```

Frontend (Vite dev server on `:5173`, proxies `/api` to `:8000`):

```bash
npm install
npm run dev
```

Production frontend build: `npm run build` (`tsc --noEmit && vite build`). Preview: `npm run preview`.

Backend API endpoints: `/api/health`, `/api/tags`, `/api/ps`, `/api/chat`, `/api/embed`, `/api/pull`, `/api/delete`, `/api/engine/*` (llama.cpp runtime/model lifecycle), `/api/tools/fetch`, `/api/tools/search`, and SPA catch-all.

**Storage:** browser `localStorage` holds sessions, notes, flashcards, and settings; the backend's data directory holds the optional llama.cpp runtime and downloaded models.

---

## 2. macOS desktop edition

Electron app for **Apple Silicon (arm64)** with a bundled Python sidecar. It uses a strict `app://` custom protocol with CSP and a sandboxed renderer, and can manage a local llama.cpp runtime (`llama-server`) and models from **Engine settings** without requiring Ollama.

### Build locally

Requirements: macOS (Apple Silicon), Node.js 20+, Python 3.9+, Xcode Command Line Tools.

```bash
npm install
npm run desktop:dev        # Vite dev server + Electron window
npm run desktop:dev:dist   # build dist/ and load it in Electron
npm run desktop:app        # unsigned .app directory (electron-builder --mac --arm64 --dir)
npm run desktop:dmg        # DMG with bundled Python sidecar
```

`npm run desktop:dmg` runs `npm run sidecar:build` (`scripts/build-sidecar.sh`) to freeze the Python backend before packaging.

**Artifact:** `release/LUNA-<version>-arm64.dmg` (for 2.4.0: `LUNA-2.4.0-arm64.dmg`). The bundle is unsigned/`identity: null`; on first launch macOS may require **System Settings → Privacy & Security → Open Anyway**.

> **CI note:** there is currently no macOS runner in the release workflows, so macOS artifacts are produced from a local build rather than attached automatically to GitHub Releases.

**Storage:** Electron's `userData` directory (`~/Library/Application Support/LUNA`), overridable with `LUNA_DATA_DIR`; the sidecar token is generated randomly on each launch and never reused.

---

## 3. Windows desktop edition

Electron app for **Windows x64**, distributed as an NSIS installer with a bundled Windows Python runtime and Python backend (`dist/backend-win`). Supports the built-in llama.cpp engine (downloaded on first local-engine start) and Ollama, plus BYOK.

### Install from a GitHub Release

PowerShell one-liner (downloads and runs the latest installer):

```powershell
irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex
```

Options:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Version 2.4.0
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Silent
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Uninstall
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Help
```

Environment variables for `irm|iex`: `$env:LUNA_VERSION="2.4.0"`, `$env:LUNA_SILENT="1"`. A `.cmd` wrapper is also provided at `scripts/install-windows.cmd`. The installer detects the existing installation via the Windows registry and can uninstall it cleanly; user data is preserved on uninstall (`deleteAppDataOnUninstall: false`).

**Artifact:** `release/LUNA-<version>-x64.exe` (plus `.blockmap` for delta updates).

### Build locally

```bash
npm run desktop:win
```

This builds the frontend, runs `npm run sidecar:build:win` (`scripts/build-win-backend.py`, which downloads a Windows x64 Python runtime and installs backend dependencies into `dist/backend-win`), and packages the NSIS installer. NSIS allows choosing the install directory, and creates desktop and Start Menu shortcuts.

**Local engine tuning:** the llama.cpp runtime (`llama-server.exe`) is downloaded by the app on first local-engine start. Use `LUNA_LLAMA_SERVER` to point to a custom `llama-server` executable, or `LUNA_GPU_LAYERS` to control GPU offload (defaults to `0` on Windows, `999` elsewhere). If Windows SmartScreen warns about an unsigned installer, verify the file was downloaded from the official GitHub Releases page before proceeding.

**Storage:** Electron's `userData` (`%APPDATA%\LUNA`), overridable with `LUNA_DATA_DIR`.

---

## 4. Linux desktop edition (Electron)

Electron app for **x64 and arm64**, packaged as AppImage and `.deb`, with a bundled Python sidecar and optional llama.cpp engine.

### Install from a GitHub Release

Distro-agnostic installer (recommended, x64/arm64):

```bash
curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-linux.sh | bash
```

Options:

```bash
bash scripts/install-linux.sh --version 2.4.0   # specific version (default: latest)
bash scripts/install-linux.sh --system           # system-wide under /opt/luna (requires sudo)
bash scripts/install-linux.sh --user             # current user under ~/.local/opt/luna (default)
bash scripts/install-linux.sh --deb              # prefer .deb on apt-based systems
bash scripts/install-linux.sh --dir PATH         # custom install directory
bash scripts/install-linux.sh --uninstall        # remove LUNA installed by this script
```

By default the installer downloads the AppImage, installs a `luna` launcher in `~/.local/bin` (or `/usr/local/bin` with `--system`), and creates a desktop entry with the LUNA icon. On systems without FUSE, install `fuse`/`fuse3` or use `--deb` / `--system --deb`.

### Build locally

Requirements: Node.js 20+, Python 3.9+, `libfuse2` (for AppImage).

```bash
npm run desktop:linux        # x64  → AppImage + deb
npm run desktop:linux:arm64  # arm64 → AppImage + deb
```

Each runs `npm run sidecar:build:linux` (`scripts/build-sidecar.sh`) and `electron-builder`.

**Artifacts:** `release/LUNA-<version>-linux-<arch>.AppImage`, `release/LUNA-<version>-linux-<arch>.deb`, and `latest-linux*.yml` update metadata.

**Storage:** Electron's `userData` (`~/.config/LUNA` or `$XDG_CONFIG_HOME/LUNA`), overridable with `LUNA_DATA_DIR`.

---

## 5. Android — BYOK edition

A Capacitor Android app (`it.luna.mobile`, app name **LUNA**) built from the same React frontend. It is designed for **BYOK (Bring Your Own Key)**: no local Python backend or Ollama runs on the phone. Sessions, notes, flashcards, annotations, and settings are stored on the device; exports use the Android share sheet.

### Setup

1. Install `app-debug.apk` from the GitHub Release (or build it yourself below).
2. Open **Settings → Provider AI** and configure:
   - **Base URL** — e.g. `https://api.openai.com/v1`, `https://openrouter.ai/api/v1`, or `http://192.168.1.20:11434/v1` for a LAN model server;
   - **API key** — your provider key;
   - **Model** — e.g. `gpt-4o-mini`.
3. Plain `http://` endpoints on a local network are allowed (`allowMixedContent`), so BYOK also works with a local Ollama or llama.cpp server if you supply a compatible base URL and a placeholder key.

### Native behavior

- The provider is locked to `byok` on native Android builds even if settings are migrated from web/desktop.
- Grid/menu button in the top bar opens the command palette (search, compare, inspector, study tools, memory, etc.).
- System Back closes overlays before exiting; Status Bar uses dark system bars with a dark background.
- Android SDK target is 35, compile 35, minimum 24 (Android 7.0); `numCtx` defaults to 4096 on native mobile.

### Build locally

Requirements: Node.js 20+, Java 17, Android Studio / Android SDK (`platform-tools`, `platforms;android-35`, `build-tools;35.0.0`), `ANDROID_HOME` set.

```bash
npm install
npm run mobile:android          # build web + cap add/sync + configure Android project
npm run mobile:android:apk      # same, then Gradle assembleDebug
npm run mobile:android:open     # open in Android Studio
```

`scripts/configure-android.mjs` is idempotent: it applies the LUNA launcher icon/splash, dark system bars, SDK versions, `versionCode`/`versionName`, cleartext network config, and signing configuration after each sync.

**Artifact:** `android/app/build/outputs/apk/debug/app-debug.apk`. The `android/` project is generated and gitignored; the stable debug keystore lives in `android-keystore/debug.keystore`.

**Release signing (CI):** configure the repository secrets `LUNA_ANDROID_KEYSTORE_BASE64`, `LUNA_ANDROID_STORE_PASSWORD`, `LUNA_ANDROID_KEY_ALIAS`, and `LUNA_ANDROID_KEY_PASSWORD`. On `v*` tags, the Android workflow then also builds a signed APK and AAB (`assembleRelease bundleRelease`) and attaches them to the release. Without these secrets, tags publish a release APK signed with the stable debug keystore from `android-keystore/`.

---

## 6. Android — Selfhosted edition

A **separate Android app** (`it.luna.selfhosted`, app name **LUNA Selfhosted**) with its own icons, splash screen, and build pipeline. It connects over LAN or VPN to an AI server you host yourself — no cloud account and no API key required (unless you enable an optional token).

```text
Android "LUNA Selfhosted"  ──HTTP(S) / LAN or VPN──►  Linux gateway :3210  ──127.0.0.1:11434──►  Ollama (your GPU/CPU)
        (chat, RAG,                                  (stdlib Python,        (models & inference
         notes, SRS)                                  systemd service)       stay on your server)
```

Chats, notes, flashcards, and settings stay on the phone; documents and inference stay on your server. The app can also connect directly to a plain Ollama instance or any OpenAI-compatible server.

### Server installation (Linux, systemd + Ollama)

Requires a Linux host with `systemd` and root privileges (`sudo`). The gateway itself needs only Python 3 standard library; Ollama provides the models.

```bash
curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-selfhosted-server.sh | sudo bash
```

The installer:

1. Installs `curl`/`python3` if needed, then installs Ollama if not present;
2. Binds Ollama to `127.0.0.1:11434` via a systemd drop-in (`/etc/systemd/system/ollama.service.d/luna-selfhosted.conf`) so Ollama is **never exposed on the LAN**;
3. Downloads the LUNA gateway to `/opt/luna-selfhosted/server.py` (or uses the local copy when run from a checkout);
4. Writes `/opt/luna-selfhosted/luna.env` with mode `600` and creates/enables `luna-selfhosted.service`;
5. Opens the gateway port in `ufw` or `firewalld` if active;
6. Pulls the default model (`qwen2.5:3b`) unless `--no-pull` is given;
7. Verifies `GET /health` and prints the host's LAN IP addresses.

Installer options:

```bash
sudo bash scripts/install-selfhosted-server.sh --port 3210 --model qwen2.5:3b
sudo bash scripts/install-selfhosted-server.sh --token MySecretToken
sudo bash scripts/install-selfhosted-server.sh --no-token             # disable auth (LAN/VPN only, not recommended)
sudo bash scripts/install-selfhosted-server.sh --ollama-host http://192.168.1.5:11434
sudo bash scripts/install-selfhosted-server.sh --gateway-url https://example.com/luna-selfhosted-server.py
sudo bash scripts/install-selfhosted-server.sh --no-pull
sudo bash scripts/install-selfhosted-server.sh --dir /srv/luna-selfhosted
sudo bash scripts/install-selfhosted-server.sh --uninstall            # add --purge-ollama to remove Ollama too
```

The installer is idempotent: re-running it updates the gateway while preserving the existing port/token/Ollama URL (unless you pass explicit options). On a fresh install it generates a random access token and prints a pairing QR/link for the Android app, plus the URLs for the bundled Web app (`/`) and the admin dashboard (`/admin`).

| Installer option / env var | Default | Description |
|---|---|---|
| `--port` / `LUNA_SELFHOSTED_PORT` | `3210` | LAN port of the gateway |
| `--token` / `LUNA_SELFHOSTED_TOKEN` | generated on fresh install | Bearer token; set the same value in the app. Use `--no-token` to disable auth |
| `--ollama-host` / `LUNA_SELFHOSTED_OLLAMA` | `http://127.0.0.1:11434` | Upstream Ollama URL (a non-local URL skips local Ollama setup) |
| `--model` | `qwen2.5:3b` | Ollama model pulled during local installation |
| `--dir` | `/opt/luna-selfhosted` | Install directory (used for both install and `--uninstall`) |
| `--gateway-url` / `LUNA_SELFHOSTED_GATEWAY_URL` | raw `main` | Override the gateway download URL (`LUNA_REF` selects the ref) |
| `LUNA_SELFHOSTED_HOST` | `0.0.0.0` | Gateway bind address |

Gateway endpoints (`scripts/luna-selfhosted-server.py`, runnable standalone with `python3 scripts/luna-selfhosted-server.py`):

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Status, Ollama reachability, model count (`200` ok / `503` degraded). Unauthenticated for monitoring. |
| `GET` | `/v1/models` (or `/models`) | OpenAI-compatible model list |
| `POST` | `/v1/chat/completions` (or `/chat/completions`) | OpenAI-compatible chat, streaming SSE (`stream: true`) and JSON; supports vision images, `response_format: {type: "json_object"}`, `temperature`, `max_tokens`, `stop`, and `reasoning_content` |
| `GET` | `/api/state` | Pull the SQLite state snapshot (`rev`, `sessions`, `notes`, `cards`, `tombstones`) |
| `POST` | `/api/state` | Push local changes, LWW merge by `updatedAt`, returns the converged snapshot |
| `DELETE` | `/api/state/item` | Tombstone a single item (`collection`, `id`) |
| `GET` | `/api/info` | Service status, stats, and whether the bundled Web app is present |
| `GET` | `/pair` | Pairing page that saves `#token=...` in the browser |
| `GET` | `/admin` | Web admin dashboard (stats, models, chats, pairing) |
| `GET` | `/` , `/app/*` | Bundled LUNA Web app (injected with `window.__LUNA_SELFHOSTED__`) |
| `GET` | `/api/tags` | Ollama-compatible model list |
| `POST` | `/api/chat` | Ollama-compatible NDJSON chat passthrough |

All model/chat endpoints require `Authorization: Bearer <token>` (constant-time comparison) when `LUNA_SELFHOSTED_TOKEN` is set. The gateway sends CORS headers, caps request bodies at 32 MB, always terminates SSE streams with `data: [DONE]`, and reports upstream errors as structured JSON.

Useful server commands:

```bash
systemctl status luna-selfhosted
journalctl -u luna-selfhosted -f
curl http://127.0.0.1:3210/health
ollama list
```

### Web app and admin dashboard

The installer downloads `luna-selfhosted-web.tar.gz` from the GitHub Release into `/opt/luna-selfhosted/web` (override with `--web-url` / `LUNA_SELFHOSTED_WEB_URL`; when installing from a local checkout with `dist/` present, the installer copies it directly). Opening `http://<server>:3210/` loads the browser app already paired with the server via `window.__LUNA_SELFHOSTED__` and `localStorage['luna-selfhosted-token']`; `/pair#token=...` saves the token on that browser. `/admin` provides the web admin dashboard (stats, models, chats, pairing link/QR) and reuses the saved token.

Any client connected with the same server + token (browser, desktop, Android Selfhosted) exchanges state snapshots at `/api/state`, so chats, notes, and flashcards stay identical on every device. Settings and API keys are never synced.

### Android app setup

Download `luna-selfhosted-<version>-release.apk` from the GitHub Release (or build locally — see below) and install it on the phone. On first launch, open **Settings → Provider AI**:

1. **Server address (IP or host)** — e.g. `192.168.1.10:3210`, `192.168.1.10`, `http://192.168.1.10:3210/v1`, `https://luna.example.com/ai/v1`, or an IPv6 literal. Bare hostnames get `http://` and default port `3210`; `/v1` and trailing slashes are stripped; reverse-proxy subpaths are preserved.
2. **Model** — select a model discovered from the server (or leave blank to use the first available one).
3. **Access token (optional)** — enter the exact value of `--token` / `LUNA_SELFHOSTED_TOKEN` if authentication is enabled on the gateway.
4. Press **Test connection** to verify the link and populate the model list.

Connect the phone and the server to the same LAN, or reach the server over a VPN such as Tailscale.

### Build the self-hosted APK locally

```bash
npm run mobile:selfhosted:apk
```

Requires Node.js 20+, Java 17, Android SDK (`platforms;android-35`, `build-tools;35.0.0`), and `ANDROID_HOME`. The script builds the web bundle with `VITE_LUNA_EDITION=selfhosted`, stages an isolated Capacitor project in `build-selfhosted/` (gitignored) with `capacitor.selfhosted.config.json` and `assets-selfhosted/` icons, configures it with `scripts/configure-android.mjs`, builds `assembleDebug` and `assembleRelease`, and copies the APKs to `release/`:

- `release/luna-selfhosted-<version>-debug.apk`
- `release/luna-selfhosted-<version>-release.apk`

The BYOK `android/` project is never modified. Release signing uses the same `LUNA_ANDROID_KEYSTORE*` environment variables/secrets as the BYOK build, falling back to the stable debug keystore if they are absent.

> **Security:** by default the gateway binds `0.0.0.0` with **no authentication**. Only expose port `3210/tcp` on a trusted LAN or through a VPN (e.g. Tailscale), or install with `--token` before exposing it. Never forward this port to the public internet without authentication and TLS. `/health` is intentionally unauthenticated for monitoring and exposes only service status, Ollama reachability, and model count.

---

## Data, privacy, and authentication

| Edition | Inference | Documents / RAG | Sessions, notes, flashcards | Authentication |
|---|---|---|---|---|
| Self-hosted Web | Your Linux server (gateway → Ollama), or chosen BYOK API | Browser + your server (sent for inference) | Synced to server SQLite via `/api/state` | Optional shared `LUNA_SELFHOSTED_TOKEN` Bearer token |
| macOS / Windows / Linux desktop | Bundled llama.cpp engine, local Ollama, BYOK API, or your self-hosted server | Renderer + local sidecar, or your server | Renderer profile `localStorage`; synced to server SQLite when `selfhosted` is active | Random per-launch Bearer token between Electron and its sidecar; optional shared `LUNA_SELFHOSTED_TOKEN` |
| Android BYOK | Configured external OpenAI-compatible API | On-device + provider API (sent for inference) | On-device `localStorage` | Provider API key |
| Android Selfhosted | Your Linux server (gateway → Ollama), or configured endpoint | On-device + your server (sent for inference) | Synced to server SQLite via `/api/state` | Optional shared `LUNA_SELFHOSTED_TOKEN` Bearer token |

Network access beyond the configured provider occurs only for explicit actions (model/runtime downloads, optional web/fetch tools, OCR language data). See the **Settings** panel to change the UI language (Italian, English, Spanish, French, German, Portuguese), provider, persona, accessibility options, and tools.

## Development

```bash
npm install
npm run dev                 # Vite dev server (proxies /api to :8000)
npm run backend             # Uvicorn with --reload on :8000
npm run desktop:dev         # Vite + Electron
npm run build               # tsc --noEmit && vite build
```

Frontend/backend checks:

```bash
npm run lint          # TypeScript typecheck (tsc --noEmit)
npm run test          # frontend unit tests (Vitest)
npm run test:backend  # backend + self-hosted gateway/installer tests (pytest)
```

`vitest.config.ts` runs `src/**/*.test.ts`; `pytest.ini` uses `testpaths = tests/backend`. The self-hosted test suite includes a fake Ollama server to exercise `/v1/chat/completions` (JSON and SSE), `/api/chat` NDJSON streaming, auth, error handling, and installer smoke checks.

### CI and release pipeline

| Workflow | Trigger | What it does |
|---|---|---|
| `.github/workflows/ci.yml` | push/PR to `main` | `npm run lint`, `npm run test`, `npm run build`, `pytest` |
| `.github/workflows/android.yml` | push/PR to `main`, `v*` tags, manual | Builds BYOK debug APK (+ signed APK/AAB on tagged builds with signing secrets), self-hosted debug/release APKs and `luna-selfhosted-web.tar.gz`, and attaches them plus the server installer/gateway to GitHub Releases |
| `.github/workflows/release-linux.yml` | `v*` tags, published release, manual | Linux AppImage + deb (x64 and arm64) + update metadata |
| `.github/workflows/release-windows.yml` | `v*` tags, published release, manual | Windows NSIS x64 installer + `.blockmap` + `latest.yml` |

Pushing a `v*` tag (e.g. `v2.4.0`) triggers the release workflows, which create/populate the GitHub Release using `GITHUB_TOKEN`.

## Troubleshooting

- **"Ollama not reachable" (web/desktop):** run `ollama serve`, or start everything with `./run.sh`.
- **Model missing:** `ollama pull qwen3.5:9b`, or pull/select a model in the UI (self-hosted server: `ollama pull qwen2.5:3b` on the server).
- **Frontend not built:** run `npm run build` (or use `./run.sh`).
- **Port already in use (web):** `LUNA_PORT=8001 ./run.sh`.
- **Linux AppImage won't start:** install `fuse`/`fuse3`, or use the `.deb` package (`bash scripts/install-linux.sh --deb`).
- **Windows SmartScreen warning:** the installer is unsigned; verify it came from the official GitHub Releases page before proceeding.
- **BYOK app shows "Configure BYOK provider":** fill in Base URL, API key, and model under **Settings → Provider AI**.
- **Self-hosted app shows "AI server unreachable":** check the server address/port, run `curl <server>:3210/health` on the server, verify the firewall (`ufw`/`firewalld`) and that both devices share a LAN or VPN. If `--token` is set, verify the token matches.
- **Self-hosted gateway returns 401:** the app's **Access token** does not match `LUNA_SELFHOSTED_TOKEN` on the server.
- **Self-hosted gateway returns 503 on `/health`:** Ollama is not running or not reachable at `LUNA_SELFHOSTED_OLLAMA`; check `journalctl -u luna-selfhosted -f` and `systemctl status ollama`.
- **Android build fails locally:** ensure `ANDROID_HOME` points to an SDK with `platforms;android-35` and `build-tools;35.0.0`, and Java 17 is available.

## Project structure

```text
src/                        React frontend (chat, RAG, study/quiz/SRS, notes, settings, i18n)
  lib/selfhosted.ts         Self-hosted host normalization, auth headers, health/model discovery
  lib/byok.ts               OpenAI-compatible streaming/completion client
  lib/i18n.tsx              UI translations (it, en, es, fr, de, pt)
backend/                    FastAPI proxy, Ollama/llama.cpp integration, static SPA serving
  runtime/                  Bundled llama.cpp runtime and model catalog
electron/                   Electron main/preload and Python sidecar launcher
public/                     PWA manifest, service worker, icons
scripts/                    Build scripts, OS installers, Android config, self-hosted gateway/installer
  luna-selfhosted-server.py     Stdlib-only OpenAI/Ollama gateway for LAN hosting
  install-selfhosted-server.sh  Linux systemd + Ollama + gateway installer
  build-selfhosted-android.mjs  Isolated self-hosted APK build
  configure-android.mjs         Idempotent Capacitor Android configuration
assets/                     Desktop icons, DMG background, splash
assets-selfhosted/          Icons and splash for LUNA Selfhosted
capacitor.config.json             Capacitor config for BYOK Android (it.luna.mobile)
capacitor.selfhosted.config.json  Capacitor config for Selfhosted Android (it.luna.selfhosted)
android-keystore/           Stable debug keystore used for local/CI APKs
android/                    Generated BYOK Capacitor Android project (gitignored)
build-selfhosted/           Staging directory for the self-hosted APK build (gitignored)
release/                    Build output (APKs, DMG, AppImage, deb, exe)
tests/backend/              Pytest suite (backend, self-hosted gateway and installer)
.github/workflows/          CI and release workflows
```

## License

MIT. See [LICENSE](LICENSE).
