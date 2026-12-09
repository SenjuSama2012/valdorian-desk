#!/usr/bin/env bash
set -euo pipefail

# Install the built Valdorian Desk AppImage into Omarchy's user launcher (~/.local/bin + ~/.local/share/applications).
# Automatically backs up any existing AppImage to valdorian-desk.AppImage.prev for one-click rollback.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_DIR="$REPO_ROOT/src-tauri/target/release/bundle/appimage"
APPIMAGE_SRC="${1:-}"

if [[ -z "$APPIMAGE_SRC" ]]; then
  APPIMAGE_SRC="$(ls -t "$BUNDLE_DIR"/*.AppImage 2>/dev/null | head -n 1 || true)"
fi

if [[ -z "$APPIMAGE_SRC" || ! -f "$APPIMAGE_SRC" ]]; then
  echo "No built AppImage found in $BUNDLE_DIR." >&2
  echo "Run 'bun run tauri build' (or scripts/release-forgejo.sh) first." >&2
  exit 1
fi

INSTALL_DIR="$HOME/.local/bin"
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
DESKTOP_DIR="$HOME/.local/share/applications"
TARGET="$INSTALL_DIR/valdorian-desk.AppImage"
PREV="$TARGET.prev"

mkdir -p "$INSTALL_DIR" "$ICON_DIR" "$DESKTOP_DIR"

if [[ -f "$TARGET" ]]; then
  echo "Backing up existing AppImage -> $PREV"
  cp -f "$TARGET" "$PREV"
  chmod +x "$PREV"
fi

echo "Installing $APPIMAGE_SRC -> $TARGET"
cp -f "$APPIMAGE_SRC" "$TARGET"
chmod +x "$TARGET"

ICON_SRC="$REPO_ROOT/src-tauri/icons/512x512.png"
if [[ -f "$ICON_SRC" ]]; then
  cp -f "$ICON_SRC" "$ICON_DIR/valdorian-desk.png"
fi

cat > "$DESKTOP_DIR/valdorian-desk.desktop" <<EOF
[Desktop Entry]
Name=Valdorian Desk
Comment=Local-first workspace with Boards, Calendar, Focus, Lyceum, Library, and Hermes Conclave
Exec=$TARGET %U
Icon=valdorian-desk
Terminal=false
Type=Application
Categories=Office;Utility;Development;
StartupWMClass=valdorian-desk
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi

echo "Installed Valdorian Desk to $TARGET and registered in Omarchy launcher."
