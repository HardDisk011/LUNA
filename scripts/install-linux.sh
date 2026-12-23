#!/usr/bin/env bash
set -euo pipefail

# LUNA Linux installer (distro-agnostic)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-linux.sh | bash
#   bash scripts/install-linux.sh [--version X.Y.Z] [--system] [--deb] [--dir PATH] [--uninstall]

REPO="HardDisk011/LUNA"
APP="LUNA"
BIN_NAME="luna"
VERSION=""
SYSTEM=0
PREFER_DEB=0
UNINSTALL=0
PREFIX=""

log() { printf '[luna-install] %s\n' "$*"; }
err() { printf '[luna-install] ERROR: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

usage() {
  cat <<'EOF'
LUNA Linux installer

Options:
  --version X.Y.Z   Install a specific version (default: latest)
  --system          Install system-wide under /opt/luna (requires sudo)
  --user            Install for current user under ~/.local/opt/luna (default)
  --deb             Prefer .deb package on apt-based systems
  --dir PATH        Custom install directory
  --uninstall       Remove LUNA installed by this script
  -h, --help        Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --system) SYSTEM=1; shift ;;
    --user) SYSTEM=0; shift ;;
    --deb) PREFER_DEB=1; shift ;;
    --dir) PREFIX="${2:-}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) err "Opzione sconosciuta: $1 (usa --help)" ;;
  esac
done

if [ "$(uname -s)" != "Linux" ]; then
  err "Questo installer supporta solo Linux."
fi

ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64|amd64) ARCH="x64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) err "Architettura non supportata: $ARCH_RAW (supportate: x86_64, arm64)" ;;
esac

if [ -n "$PREFIX" ]; then
  INSTALL_DIR="$PREFIX"
elif [ "$SYSTEM" -eq 1 ]; then
  INSTALL_DIR="/opt/luna"
else
  INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/luna"
fi

BIN_DIR_SYSTEM="/usr/local/bin"
BIN_DIR_USER="${XDG_BIN_HOME:-$HOME/.local/bin}"
if [ "$SYSTEM" -eq 1 ]; then
  BIN_DIR="$BIN_DIR_SYSTEM"
  DESKTOP_DIR="/usr/share/applications"
  ICON_DIR="/usr/share/icons/hicolor/512x512/apps"
else
  BIN_DIR="$BIN_DIR_USER"
  DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps"
fi

SUDO=""
if [ "$SYSTEM" -eq 1 ]; then
  if [ "$(id -u)" -eq 0 ]; then
    SUDO=""
  elif have sudo; then
    SUDO="sudo"
  else
    err "Serve root o sudo per --system."
  fi
fi

run_root() {
  if [ -n "$SUDO" ]; then "$SUDO" "$@"; else "$@"; fi
}

fetch() {
  local url="$1" out="$2" label="${3:-$1}"
  if have curl; then
    if ! curl -fL --retry 3 --connect-timeout 15 -o "$out" "$url"; then
      err "Download fallito: $label. La release v$VERSION potrebbe non includere questo asset. Controlla: https://github.com/${REPO}/releases/tag/v${VERSION}"
    fi
  elif have wget; then
    if ! wget -O "$out" "$url"; then
      err "Download fallito: $label. La release v$VERSION potrebbe non includere questo asset. Controlla: https://github.com/${REPO}/releases/tag/v${VERSION}"
    fi
  else
    err "Serve curl o wget per scaricare LUNA."
  fi
  [ -s "$out" ] || err "Download vuoto: $label"
  # Avoid installing GitHub HTML error pages.
  if head -c 64 "$out" | grep -qi '<!doctype\|<html'; then
    err "Asset non trovato: $label. La release v$VERSION potrebbe non includere ancora i build Linux. Controlla: https://github.com/${REPO}/releases/tag/v${VERSION}"
  fi
}

fetch_text() {
  local url="$1"
  if have curl; then
    curl -fsSL --retry 3 --connect-timeout 15 "$url"
  elif have wget; then
    wget -qO- "$url"
  else
    err "Serve curl o wget."
  fi
}

latest_version() {
  local api="https://api.github.com/repos/${REPO}/releases/latest"
  local json
  json="$(fetch_text "$api" || true)"
  # extract tag_name without jq dependency
  local tag
  tag="$(printf '%s' "$json" | grep -o '"tag_name"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"tag_name"[[:space:]]*:[[:space:]]*"//;s/"$//')"
  if [ -z "$tag" ]; then
    err "Impossibile determinare l'ultima release. Specifica --version X.Y.Z."
  fi
  printf '%s' "${tag#v}"
}

remove_existing() {
  log "Rimozione installazione esistente..."
  if [ -d "$INSTALL_DIR" ]; then run_root rm -rf "$INSTALL_DIR"; fi
  if [ -L "$BIN_DIR/$BIN_NAME" ] || [ -f "$BIN_DIR/$BIN_NAME" ]; then run_root rm -f "$BIN_DIR/$BIN_NAME"; fi
  if [ -f "$DESKTOP_DIR/luna.desktop" ]; then run_root rm -f "$DESKTOP_DIR/luna.desktop"; fi
  if [ -f "$ICON_DIR/luna.png" ]; then run_root rm -f "$ICON_DIR/luna.png"; fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  remove_existing
  log "LUNA disinstallata."
  exit 0
fi

if [ -z "$VERSION" ]; then
  log "Recupero ultima versione..."
  VERSION="$(latest_version)"
fi
VERSION="${VERSION#v}"
log "Versione: $VERSION  Arch: $ARCH"

ASSET_BASE="https://github.com/${REPO}/releases/download/v${VERSION}"
APPIMAGE="LUNA-${VERSION}-linux-${ARCH}.AppImage"
DEB="LUNA-${VERSION}-linux-${ARCH}.deb"

use_deb=0
if [ "$PREFER_DEB" -eq 1 ] && [ "$ARCH" = "x64" ] && have dpkg && have apt-get; then
  use_deb=1
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

if [ "$use_deb" -eq 1 ]; then
  log "Download $DEB ..."
  fetch "$ASSET_BASE/$DEB" "$TMP/$DEB" "$DEB"
  log "Installazione pacchetto .deb..."
  if [ -n "$SUDO" ]; then
    $SUDO dpkg -i "$TMP/$DEB" || $SUDO apt-get -f install -y
  else
    err "L'installazione .deb richiede sudo/root. Rilancia con --system oppure senza --deb per AppImage."
  fi
  log "LUNA installata via .deb."
  exit 0
fi

log "Download $APPIMAGE ..."
fetch "$ASSET_BASE/$APPIMAGE" "$TMP/$APPIMAGE" "$APPIMAGE"

remove_existing
run_root mkdir -p "$INSTALL_DIR" "$BIN_DIR" "$DESKTOP_DIR" "$ICON_DIR"

run_root cp "$TMP/$APPIMAGE" "$INSTALL_DIR/LUNA.AppImage"
run_root chmod 755 "$INSTALL_DIR/LUNA.AppImage"

# extract icon from appimage if possible
ICON_SRC=""
if [ -x "$INSTALL_DIR/LUNA.AppImage" ]; then
  (
    cd "$TMP"
    "$INSTALL_DIR/LUNA.AppImage" --appimage-extract usr/share/icons/hicolor/512x512/apps/luna.png >/dev/null 2>&1 || true
  ) || true
  if [ -f "$TMP/squashfs-root/usr/share/icons/hicolor/512x512/apps/luna.png" ]; then
    ICON_SRC="$TMP/squashfs-root/usr/share/icons/hicolor/512x512/apps/luna.png"
  fi
fi

# fallback: try to fetch icon from repo at this version (best-effort)
if [ -z "$ICON_SRC" ]; then
  if have curl; then
    curl -fL --retry 2 --connect-timeout 10 -o "$TMP/icon.png" "https://raw.githubusercontent.com/${REPO}/v${VERSION}/assets/icon.png" 2>/dev/null || true
  elif have wget; then
    wget -O "$TMP/icon.png" "https://raw.githubusercontent.com/${REPO}/v${VERSION}/assets/icon.png" 2>/dev/null || true
  fi
  if [ -f "$TMP/icon.png" ] && [ -s "$TMP/icon.png" ] && ! head -c 64 "$TMP/icon.png" | grep -qi '<!doctype\|<html'; then
    ICON_SRC="$TMP/icon.png"
  fi
fi
if [ -n "$ICON_SRC" ]; then
  run_root cp "$ICON_SRC" "$ICON_DIR/luna.png"
fi

# wrapper so `luna` works from terminal
WRAPPER="$TMP/$BIN_NAME"
cat > "$WRAPPER" <<WRAP
#!/usr/bin/env bash
exec "$INSTALL_DIR/LUNA.AppImage" "\$@"
WRAP
chmod 755 "$WRAPPER"
run_root cp "$WRAPPER" "$BIN_DIR/$BIN_NAME"

DESKTOP_FILE="$TMP/luna.desktop"
cat > "$DESKTOP_FILE" <<DESK
[Desktop Entry]
Name=LUNA
Comment=Assistente di studio locale
Exec=$INSTALL_DIR/LUNA.AppImage %U
Icon=luna
Terminal=false
Type=Application
Categories=Education;Utility;
StartupWMClass=LUNA
DESK
run_root cp "$DESKTOP_FILE" "$DESKTOP_DIR/luna.desktop"

if have update-desktop-database; then
  if [ "$SYSTEM" -eq 1 ]; then
    run_root update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
  else
    update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
  fi
fi

log "LUNA $VERSION installata in $INSTALL_DIR"
log "Avvio: $BIN_NAME (o dal menu applicazioni)"
if [ "$SYSTEM" -eq 0 ]; then
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) log "NOTA: aggiungi $BIN_DIR al PATH se il comando 'luna' non viene trovato." ;;
  esac
fi
if ! have fusermount3 && ! have fusermount && ! [ -e /dev/fuse ]; then
  log "NOTA: AppImage richiede FUSE. Se non parte, installa fuse/fuse3 oppure usa il pacchetto .deb su sistemi apt."
fi
