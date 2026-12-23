# L.U.N.A.

Assistente di studio locale con frontend React/Vite e backend Python (FastAPI) che fa da proxy verso [Ollama](https://ollama.com).

## Requisiti

- Python 3.9+
- Node.js 20+
- Ollama installato e disponibile nel `PATH`

## Avvio rapido (web/Ollama)

```bash
./run.sh
```

## App macOS (Electron + motore locale)

```bash
npm install
npm run desktop:dev
```

Build app locale (senza firma):

```bash
npm run desktop:app
```

Build DMG con sidecar Python impacchettato:

```bash
npm run desktop:dmg
```

Il DMG generato è `release/LUNA-<version>-arm64.dmg`; l'icona dell'app e lo sfondo del DMG sono in `assets/`.

L'app desktop usa il backend locale come sidecar e può scaricare runtime/modelli llama.cpp da Impostazioni motore.

## App Windows (Electron + motore locale)

Installer (PowerShell):

```powershell
irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex
```

Opzioni utili (script locale):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Version 2.0.2
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Silent
powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -Uninstall
```

L'installer scarica `LUNA-<version>-x64.exe` dalla release GitHub e avvia l'installer NSIS.

Build locale:

```bash
npm run desktop:win
```

Lo script scarica un runtime Python Windows x64, installa le dipendenze backend per Windows, compila il frontend e genera l'installer NSIS. L'installer è in `release/LUNA-<version>-x64.exe`; l'icona Windows è `assets/icon.ico`.

Il runtime llama.cpp per Windows viene scaricato dall'app al primo avvio del motore locale. Se serve una GPU diversa dal build CPU predefinito, imposta `LUNA_LLAMA_SERVER` o `LUNA_GPU_LAYERS`.

## App Linux (Electron + motore locale)

Installer (consigliato, funziona su ogni distro x64/arm64):

```bash
curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-linux.sh | bash
```

Opzioni utili:

- `--version X.Y.Z` installa una versione specifica
- `--system` installazione globale in `/opt/luna` (richiede sudo)
- `--deb` usa il pacchetto `.deb` su sistemi apt (x64)
- `--uninstall` rimuove LUNA

L'installer scarica l'AppImage dalla release GitHub e crea il comando `luna` + voce desktop. Su sistemi senza FUSE, installa `fuse`/`fuse3` oppure usa `--deb`.

Build locale:

```bash
npm run desktop:linux        # x64 (AppImage + deb)
npm run desktop:linux:arm64  # arm64 (AppImage + deb)
```

Artefatti: `release/LUNA-<version>-linux-<arch>.AppImage` e `.deb`.

`run.sh`:
- avvia Ollama se non è già attivo;
- scarica il modello predefinito (`qwen3.5:9b`) se manca;
- crea `.venv` e installa le dipendenze backend;
- installa le dipendenze frontend se serve;
- compila il frontend e avvia il server su `http://localhost:8000`.

Variabili utili:

- `LUNA_MODEL` (default `qwen3.5:9b`)
- `LUNA_PORT` (default `8000`)
- `OLLAMA_HOST` (default `http://127.0.0.1:11434`)

## Sviluppo

Backend (proxy + static serving):

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
npm run backend
```

Frontend (Vite dev server, proxy `/api` verso `:8000`):

```bash
npm install
npm run dev
```

Build frontend:

```bash
npm run build
```

## Test e quality check

```bash
npm run lint        # typecheck
npm run test        # test frontend (vitest)
npm run test:backend
```

## Struttura

- `backend/` — API FastAPI che inoltra le richieste a Ollama e serve `dist/`.
- `electron/` — shell desktop Electron e avvio del backend come sidecar.
- `assets/` — icone `.icns`/`.ico`, PNG e sfondo del DMG.
- `scripts/` — build del sidecar Python con PyInstaller e del runtime Windows.
- `src/` — app React (chat, RAG locale, studio/quiz, benchmark).
- `public/` — manifest PWA, service worker e icone.
- `run.sh` — avvio locale end-to-end.

## Troubleshooting

- **"Ollama non raggiungibile"**: avvia `ollama serve` oppure esegui `./run.sh`.
- **Modello mancante**: `ollama pull qwen3.5:9b` (o il modello scelto in UI).
- **Frontend non compilato**: esegui `npm run build` (o usa `./run.sh`).
- **Porta occupata**: avvia con `LUNA_PORT=8001 ./run.sh`.

## Licenza

MIT. Vedi [LICENSE](LICENSE).
