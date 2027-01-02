#!/usr/bin/env bash
set -euo pipefail

# LUNA Self-Hosted server installer (Linux only, systemd + Ollama + AI gateway + web app + admin dashboard)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-selfhosted-server.sh | sudo bash
#   sudo bash scripts/install-selfhosted-server.sh [--port 3210] [--model qwen2.5:3b] [--token SECRET] [--no-token] [--no-pull] [--uninstall]

PORT="3210"
PORT_SET=0
MODEL="qwen2.5:3b"
INSTALL_DIR="/opt/luna-selfhosted"
OLLAMA_HOST="http://127.0.0.1:11434"
OLLAMA_HOST_SET=0
TOKEN=""
TOKEN_SET=0
NO_TOKEN=0
GATEWAY_URL="${LUNA_SELFHOSTED_GATEWAY_URL:-}"
WEB_URL="${LUNA_SELFHOSTED_WEB_URL:-}"
VERSION="${LUNA_SELFHOSTED_VERSION:-2.4.0}"
PULL=1
UNINSTALL=0
PURGE_OLLAMA=0
KEEP_DATA=0

DEFAULT_GATEWAY_URL="https://raw.githubusercontent.com/HardDisk011/LUNA/${LUNA_REF:-main}/scripts/luna-selfhosted-server.py"
DEFAULT_QR_URL="https://raw.githubusercontent.com/HardDisk011/LUNA/${LUNA_REF:-main}/scripts/luna_qr.py"

log() { printf '[luna-selfhosted] %s\n' "$*"; }
err() { printf '[luna-selfhosted] ERROR: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

usage() {
  cat <<'EOF'
LUNA Self-Hosted server installer (Linux)

Options:
  --port PORT          Gateway port on the LAN (default: 3210; on update keeps existing port)
  --model MODEL        Ollama model to pull when using local Ollama (default: qwen2.5:3b)
  --no-pull            Do not download a model now
  --dir PATH           Install directory (default: /opt/luna-selfhosted)
  --token TOKEN        Bearer token required by the gateway; stored in luna.env
  --no-token           Explicitly disable authentication (LAN/VPN only, not recommended)
  --ollama-host URL    Upstream Ollama URL (default: http://127.0.0.1:11434; skips local Ollama setup)
  --gateway-url URL    Override the gateway download URL (or set LUNA_SELFHOSTED_GATEWAY_URL)
  --web-url URL        Override the bundled web app tarball URL (or set LUNA_SELFHOSTED_WEB_URL)
  --uninstall          Remove the LUNA server service and files (including synced chats)
  --keep-data          With --uninstall, preserve /opt/luna-selfhosted/data
  --purge-ollama       With --uninstall, also remove Ollama
  -h, --help           Show this help

On a fresh install a random token is generated automatically and printed once.
Re-running the installer updates gateway and web app while preserving port, token,
Ollama URL and synced data (stored in /opt/luna-selfhosted/data).
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="${2:-}"; PORT_SET=1; shift 2 ;;
    --model) MODEL="${2:-}"; shift 2 ;;
    --no-pull) PULL=0; shift ;;
    --dir) INSTALL_DIR="${2:-}"; shift 2 ;;
    --token) TOKEN="${2:-}"; TOKEN_SET=1; shift 2 ;;
    --no-token) NO_TOKEN=1; shift ;;
    --ollama-host) OLLAMA_HOST="${2:-}"; OLLAMA_HOST_SET=1; shift 2 ;;
    --gateway-url) GATEWAY_URL="${2:-}"; shift 2 ;;
    --web-url) WEB_URL="${2:-}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    --keep-data) KEEP_DATA=1; shift ;;
    --purge-ollama) PURGE_OLLAMA=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) err "Opzione sconosciuta: $1 (usa --help)" ;;
  esac
done

[ "$(uname -s)" = "Linux" ] || err "Questo script supporta solo Linux."
[ "$(id -u)" -eq 0 ] || err "Esegui lo script come root (sudo bash scripts/install-selfhosted-server.sh)."
case "$PORT" in
  ''|*[!0-9]*) err "Porta non valida: $PORT" ;;
esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || err "Porta fuori intervallo: $PORT"
case "$TOKEN" in
  '' ) ;;
  *[!A-Za-z0-9._~+/=-]*) err "Il token può contenere solo caratteri alfanumerici e . _ ~ + / - =" ;;
esac
[ "$TOKEN_SET" -eq 0 ] || [ "$NO_TOKEN" -eq 0 ] || err "Usa --token oppure --no-token, non entrambi."
[ -z "$GATEWAY_URL" ] || case "$GATEWAY_URL" in
  http://*|https://*) ;;
  *) err "URL del gateway non valido: $GATEWAY_URL" ;;
esac
command -v systemctl >/dev/null 2>&1 || err "Systemd è richiesto (systemctl non trovato)."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_GATEWAY=""
LOCAL_QR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  LOCAL_GATEWAY="$SCRIPT_DIR/luna-selfhosted-server.py"
  LOCAL_QR="$SCRIPT_DIR/luna_qr.py"
fi
UNIT="/etc/systemd/system/luna-selfhosted.service"
OLLAMA_DROPIN_DIR="/etc/systemd/system/ollama.service.d"
OLLAMA_DROPIN="$OLLAMA_DROPIN_DIR/luna-selfhosted.conf"
ENV_FILE="$INSTALL_DIR/luna.env"
QR_FILE="$INSTALL_DIR/luna_qr.py"
OLLAMA_HOST="${OLLAMA_HOST%/}"

# Preserve existing settings on re-runs (idempotent updates).
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090,SC1091
  set -a; source "$ENV_FILE"; set +a
  if [ "$PORT_SET" -eq 0 ] && [ -n "${LUNA_SELFHOSTED_PORT:-}" ]; then
    PORT="$LUNA_SELFHOSTED_PORT"
  fi
  if [ "$OLLAMA_HOST_SET" -eq 0 ] && [ -n "${LUNA_SELFHOSTED_OLLAMA:-}" ]; then
    OLLAMA_HOST="${LUNA_SELFHOSTED_OLLAMA%/}"
  fi
  if [ "$TOKEN_SET" -eq 0 ] && [ "$NO_TOKEN" -eq 0 ]; then
    TOKEN="${LUNA_SELFHOSTED_TOKEN:-}"
  fi
  log "Configurazione esistente trovata in $ENV_FILE (porta ${PORT})."
fi

case "$OLLAMA_HOST" in
  http://127.0.0.1:11434|http://localhost:11434) LOCAL_OLLAMA=1 ;;
  *) LOCAL_OLLAMA=0 ;;
esac

case "$PORT" in
  ''|*[!0-9]*) err "Porta non valida: $PORT" ;;
esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || err "Porta fuori intervallo: $PORT"

install_deps() {
  local pkgs=()
  have curl || pkgs+=(curl)
  have python3 || pkgs+=(python3)
  [ ${#pkgs[@]} -eq 0 ] && return 0
  log "Installazione dipendenze: ${pkgs[*]}"
  if have apt-get; then
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${pkgs[@]}"
  elif have dnf; then
    dnf install -y "${pkgs[@]}"
  elif have yum; then
    yum install -y "${pkgs[@]}"
  elif have pacman; then
    pacman -Sy --noconfirm "${pkgs[@]}"
  elif have zypper; then
    zypper --non-interactive install "${pkgs[@]}"
  else
    err "Gestore pacchetti non riconosciuto: installa manualmente ${pkgs[*]}."
  fi
}

configure_firewall() {
  local action="$1"
  local ufw_status=""
  if have ufw; then ufw_status="$(ufw status 2>/dev/null || true)"; fi
  if [ -n "$ufw_status" ] && grep -qi '^Status: active' <<< "$ufw_status"; then
    log "Porta $PORT/tcp con ufw ($action)..."
    if [ "$action" = "allow" ]; then
      ufw allow "${PORT}/tcp" >/dev/null || log "NOTA: apri manualmente la porta $PORT/tcp con ufw."
    else
      ufw delete allow "${PORT}/tcp" >/dev/null 2>&1 || true
    fi
  elif have firewall-cmd && firewall-cmd --state >/dev/null 2>&1; then
    log "Porta $PORT/tcp con firewalld ($action)..."
    if [ "$action" = "allow" ]; then
      firewall-cmd --permanent --add-port="${PORT}/tcp" >/dev/null || true
    else
      firewall-cmd --permanent --remove-port="${PORT}/tcp" >/dev/null 2>&1 || true
    fi
    firewall-cmd --reload >/dev/null || true
  fi
}

lan_addresses() {
  if have hostname; then
    hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.' || true
  fi
  if have ip; then
    ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1 || true
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  log "Rimozione servizio LUNA Self-Hosted..."
  systemctl stop luna-selfhosted.service 2>/dev/null || true
  systemctl disable luna-selfhosted.service 2>/dev/null || true
  rm -f "$UNIT"
  if [ "$KEEP_DATA" -eq 1 ] && [ -d "$INSTALL_DIR/data" ]; then
    DATA_BACKUP="$(mktemp -d)"
    cp -a "$INSTALL_DIR/data" "$DATA_BACKUP/" || err "Impossibile preservare i dati in $INSTALL_DIR/data."
    rm -rf "$INSTALL_DIR"
    mkdir -p "$INSTALL_DIR"
    cp -a "$DATA_BACKUP/data" "$INSTALL_DIR/" || err "Impossibile ripristinare i dati."
    rm -rf "$DATA_BACKUP"
    log "Dati sincronizzati preservati in $INSTALL_DIR/data."
  else
    log "ATTENZIONE: rimozione anche delle chat e dei dati sincronizzati in $INSTALL_DIR/data (usa --keep-data per conservarli)."
    rm -rf "$INSTALL_DIR"
  fi
  configure_firewall remove
  systemctl daemon-reload
  if [ "$PURGE_OLLAMA" -eq 1 ]; then
    log "Rimozione di Ollama..."
    systemctl stop ollama.service 2>/dev/null || true
    systemctl disable ollama.service 2>/dev/null || true
    if have ollama; then ollama uninstall 2>/dev/null || true; fi
    rm -rf /usr/share/ollama "$OLLAMA_DROPIN"
  fi
  log "LUNA Self-Hosted rimosso."
  exit 0
fi

install_deps

mkdir -p "$INSTALL_DIR"
if [ -n "$GATEWAY_URL" ]; then
  log "Download gateway da $GATEWAY_URL..."
  curl -fsSL "$GATEWAY_URL" -o "$INSTALL_DIR/server.py" || err "Impossibile scaricare il gateway da $GATEWAY_URL."
elif [ -f "$LOCAL_GATEWAY" ]; then
  log "Copia gateway locale..."
  install -m 755 "$LOCAL_GATEWAY" "$INSTALL_DIR/server.py"
else
  log "Download gateway da $DEFAULT_GATEWAY_URL..."
  curl -fsSL "$DEFAULT_GATEWAY_URL" -o "$INSTALL_DIR/server.py" \
    || err "Impossibile scaricare il gateway. Verifica la connessione o usa --gateway-url <URL>."
fi
chmod 755 "$INSTALL_DIR/server.py"
grep -q 'LUNA Self-Hosted' "$INSTALL_DIR/server.py" || err "File gateway non valido."

# Bundle the LUNA web app so the server itself hosts the browser edition.
WEB_DIR="$INSTALL_DIR/web"
DATA_DIR="$INSTALL_DIR/data"
mkdir -p "$DATA_DIR"
if [ -f "$SCRIPT_DIR/dist/index.html" ]; then
  log "Copia bundle web locale..."
  rm -rf "$WEB_DIR"
  mkdir -p "$WEB_DIR"
  cp -a "$SCRIPT_DIR/dist/." "$WEB_DIR/"
elif [ -n "$WEB_URL" ] || [ -n "${LUNA_SELFHOSTED_WEB_URL:-}" ]; then
  BUNDLE_URL="${WEB_URL:-$LUNA_SELFHOSTED_WEB_URL}"
  log "Download bundle web da $BUNDLE_URL..."
  BUNDLE_TMP="$(mktemp)"
  curl -fsSL "$BUNDLE_URL" -o "$BUNDLE_TMP" || err "Impossibile scaricare il bundle web da $BUNDLE_URL."
  rm -rf "$WEB_DIR"
  mkdir -p "$WEB_DIR"
  tar -xzf "$BUNDLE_TMP" -C "$WEB_DIR" 2>/dev/null || unzip -q "$BUNDLE_TMP" -d "$WEB_DIR" 2>/dev/null \
    || err "Formato bundle web non riconosciuto (atteso .tar.gz o .zip)."
  rm -f "$BUNDLE_TMP"
else
  DEFAULT_WEB_URL="https://github.com/HardDisk011/LUNA/releases/latest/download/luna-selfhosted-web.tar.gz"
  log "Download bundle web da $DEFAULT_WEB_URL..."
  BUNDLE_TMP="$(mktemp)"
  if curl -fsSL "$DEFAULT_WEB_URL" -o "$BUNDLE_TMP"; then
    rm -rf "$WEB_DIR"
    mkdir -p "$WEB_DIR"
    tar -xzf "$BUNDLE_TMP" -C "$WEB_DIR" 2>/dev/null || err "Formato bundle web non valido."
    log "Bundle web installato in $WEB_DIR."
  else
    log "AVVISO: bundle web non disponibile; la dashboard admin resta accessibile su /admin."
  fi
  rm -f "$BUNDLE_TMP"
fi

# QR helper is optional: only needed to display the pairing QR in the terminal.
if [ -f "$LOCAL_QR" ]; then
  install -m 755 "$LOCAL_QR" "$QR_FILE"
elif have curl; then
  curl -fsSL "$DEFAULT_QR_URL" -o "$QR_FILE" 2>/dev/null || rm -f "$QR_FILE"
fi
[ ! -f "$QR_FILE" ] || chmod 755 "$QR_FILE"

if [ "$LOCAL_OLLAMA" -eq 1 ]; then
  if ! have ollama; then
    log "Installazione Ollama..."
    curl -fsSL https://ollama.com/install.sh | sh
  else
    log "Ollama già installato."
  fi

  # Bind Ollama to loopback only: only the LUNA gateway is exposed on the LAN.
  mkdir -p "$OLLAMA_DROPIN_DIR"
  cat > "$OLLAMA_DROPIN" <<'CONF'
[Service]
Environment="OLLAMA_HOST=127.0.0.1:11434"
Environment="OLLAMA_ORIGINS=*"
CONF
  systemctl daemon-reload
  systemctl enable --now ollama.service
  log "Attesa disponibilità di Ollama..."
  for _ in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then break; fi
    sleep 1
  done
  curl -fsS http://127.0.0.1:11434/api/tags >/dev/null 2>&1 || err "Ollama non risponde su 127.0.0.1:11434."
else
  log "Uso Ollama remoto: $OLLAMA_HOST (installazione locale di Ollama saltata)."
fi

if [ "$NO_TOKEN" -eq 1 ]; then
  TOKEN=""
  GENERATED_TOKEN=0
elif [ "$TOKEN_SET" -eq 0 ]; then
  # Preserve existing token (including empty) on updates; generate only on fresh install.
  if [ -z "$TOKEN" ] && [ ! -f "$ENV_FILE" ]; then
    TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
    log "Token di accesso generato automaticamente (verrà mostrato una sola volta)."
    GENERATED_TOKEN=1
  else
    GENERATED_TOKEN=0
  fi
else
  GENERATED_TOKEN=0
fi

PYTHON_BIN="$(command -v python3)"
umask 077
cat > "$ENV_FILE" <<EOF
LUNA_SELFHOSTED_HOST=0.0.0.0
LUNA_SELFHOSTED_PORT=${PORT}
LUNA_SELFHOSTED_OLLAMA=${OLLAMA_HOST}
LUNA_SELFHOSTED_TOKEN=${TOKEN}
LUNA_SELFHOSTED_DATA_DIR=${DATA_DIR}
LUNA_SELFHOSTED_WEB_DIR=${WEB_DIR}
LUNA_SELFHOSTED_VERSION=${VERSION}
EOF
chmod 600 "$ENV_FILE"
umask 022

if [ "$LOCAL_OLLAMA" -eq 1 ]; then
  UNIT_AFTER="After=network-online.target ollama.service"
  UNIT_REQUIRES="Requires=ollama.service"
else
  UNIT_AFTER="After=network-online.target"
  UNIT_REQUIRES=""
fi
cat > "$UNIT" <<EOF
[Unit]
Description=LUNA Self-Hosted AI Gateway
${UNIT_AFTER}
Wants=network-online.target
${UNIT_REQUIRES}

[Service]
Type=simple
EnvironmentFile=${ENV_FILE}
ExecStart=${PYTHON_BIN} ${INSTALL_DIR}/server.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now luna-selfhosted.service

if [ "$LOCAL_OLLAMA" -eq 1 ] && [ "$PULL" -eq 1 ]; then
  log "Download modello ${MODEL} (può richiedere qualche minuto)..."
  OLLAMA_HOST=http://127.0.0.1:11434 ollama pull "$MODEL"
fi

configure_firewall allow

sleep 1
curl -fsS "http://127.0.0.1:${PORT}/health" || err "Il gateway non risponde sulla porta ${PORT}: controlla 'journalctl -u luna-selfhosted -n 50'."

IP_ADDR="$(lan_addresses | sort -u | head -n 1 || true)"
PAIR_URL="http://${IP_ADDR:-<IP-del-server>}:${PORT}/pair"
if [ -n "$TOKEN" ]; then
  PAIR_URL="${PAIR_URL}#token=${TOKEN}"
fi

echo
log "Installazione completata."
log "App web LUNA: http://<IP-del-server>:${PORT}/  ·  Dashboard admin: http://<IP-del-server>:${PORT}/admin"
log "Gateway: http://<IP-del-server>:${PORT}/v1  (health: /health)"
if [ -n "$TOKEN" ]; then
  if [ "${GENERATED_TOKEN:-0}" -eq 1 ]; then
    log "TOKEN GENERATO (salvalo ora, non viene mostrato di nuovo): ${TOKEN}"
  else
    log "Autenticazione attiva: inserisci lo stesso token nell'app LUNA Selfhosted (Impostazioni -> Token di accesso)."
  fi
else
  log "Nessun token configurato: esponi la porta ${PORT}/tcp solo su LAN/VPN attendibile (es. Tailscale)."
fi
printf '[luna-selfhosted] Indirizzi IP locali:\n'
lan_addresses | sort -u | sed 's/^/  /'
echo
if [ -n "$TOKEN" ] && [ -f "$QR_FILE" ]; then
  log "Abbinamento rapido: inquadra questo QR con l'app LUNA Selfhosted (Impostazioni -> Abbinamento rapido):"
  python3 "$QR_FILE" "$PAIR_URL" || true
  echo
fi
log "Link di abbinamento (oppure incollalo nell'app): ${PAIR_URL}"
log "Comandi utili: systemctl status luna-selfhosted | journalctl -u luna-selfhosted -f | ollama list"
