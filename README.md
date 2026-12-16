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

Il DMG generato è `release/LUNA-2.0.0-arm64.dmg`; l'icona dell'app e lo sfondo del DMG sono in `assets/`.

L'app desktop usa il backend locale come sidecar e può scaricare runtime/modelli llama.cpp da Impostazioni motore.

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
- `assets/` — icona `.icns`, PNG e sfondo del DMG.
- `scripts/` — build del sidecar Python con PyInstaller.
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
