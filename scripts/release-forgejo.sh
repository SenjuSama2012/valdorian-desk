#!/usr/bin/env bash
set -euo pipefail

# Build a signed Valdorian Desk AppImage + Linux tarball and publish a versioned
# Release (v<version>) with downloadable assets + latest.json to Forgejo.
# Usage: scripts/release-forgejo.sh ["Optional release notes"]

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -z "${FORGEJO_BASE:-}" ]]; then
  echo "FORGEJO_BASE is required (e.g. FORGEJO_BASE=https://forgejo.example.com scripts/release-forgejo.sh)." >&2
  exit 1
fi
FORGEJO_BASE="${FORGEJO_BASE%/}"
if [[ -z "${FORGEJO_OWNER:-}" ]]; then
  echo "FORGEJO_OWNER is required (e.g. FORGEJO_OWNER=<owner> FORGEJO_REPO=<repo> scripts/release-forgejo.sh)." >&2
  exit 1
fi
if [[ -z "${FORGEJO_REPO:-}" ]]; then
  echo "FORGEJO_REPO is required (e.g. FORGEJO_OWNER=<owner> FORGEJO_REPO=<repo> scripts/release-forgejo.sh)." >&2
  exit 1
fi
FORGEJO_REPO_PATH="${FORGEJO_OWNER}/${FORGEJO_REPO}"
TOKEN_FILE="${FORGEJO_TOKEN_FILE:-$HOME/.config/forgejo/token}"
KEY_FILE="${TAURI_SIGNING_KEY_FILE:-$HOME/.tauri/valdorian-desk.key}"
NOTES="${1:-Valdorian Desk release}"

if [[ ! -f "$TOKEN_FILE" ]]; then
  echo "Missing Forgejo token at $TOKEN_FILE" >&2
  exit 1
fi
TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
CURL_CFG="$(mktemp)"
chmod 600 "$CURL_CFG"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR" "$CURL_CFG"' EXIT
printf 'header = "Authorization: token %s"\n' "$TOKEN" > "$CURL_CFG"

if [[ ! -f "$KEY_FILE" ]]; then
  echo "Missing Tauri signing private key at $KEY_FILE." >&2
  echo "Generate one with: bunx tauri signer generate -w $KEY_FILE" >&2
  echo "Then copy the .pub contents into src-tauri/tauri.conf.json plugins.updater.pubkey." >&2
  exit 1
fi

VERSION="$(python3 -c "import json; print(json.load(open('$REPO_ROOT/src-tauri/tauri.conf.json'))['version'])")"
TAG="v${VERSION}"
if [[ -z "${1:-}" && -f "$REPO_ROOT/scripts/release-notes.mjs" ]]; then
  NOTES="$(node "$REPO_ROOT/scripts/release-notes.mjs" "$TAG")"
fi
echo "Building signed Valdorian Desk ${TAG}..."

export NO_STRIP="true"
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$KEY_FILE")"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

cd "$REPO_ROOT"
bun run tauri build --bundles appimage

BUNDLE_DIR="$REPO_ROOT/src-tauri/target/release/bundle/appimage"
APPIMAGE="$(ls -t "$BUNDLE_DIR"/*.AppImage 2>/dev/null | head -n 1 || true)"
SIG_FILE="${APPIMAGE}.sig"

if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" || ! -f "$SIG_FILE" ]]; then
  echo "Expected signed AppImage and .sig in $BUNDLE_DIR" >&2
  exit 1
fi

ASSET_NAME="Valdorian-Desk_${VERSION}_amd64.AppImage"
TARBALL_NAME="Valdorian-Desk_${VERSION}_linux-x86_64.tar.gz"
TARBALL_PATH="$BUNDLE_DIR/$TARBALL_NAME"
BINARY_PATH="$REPO_ROOT/src-tauri/target/release/valdorian-desk"

# Build a clean standalone tarball containing the binary, icon, and Omarchy installer
PKG_DIR="$STAGE_DIR/valdorian-desk-${VERSION}"
mkdir -p "$PKG_DIR"
if [[ -f "$BINARY_PATH" ]]; then
  cp "$BINARY_PATH" "$PKG_DIR/valdorian-desk"
  chmod +x "$PKG_DIR/valdorian-desk"
fi
cp "$APPIMAGE" "$PKG_DIR/$ASSET_NAME"
chmod +x "$PKG_DIR/$ASSET_NAME"
cp "$REPO_ROOT/scripts/install-omarchy.sh" "$PKG_DIR/install-omarchy.sh"
chmod +x "$PKG_DIR/install-omarchy.sh"
if [[ -f "$REPO_ROOT/src-tauri/icons/512x512.png" ]]; then
  cp "$REPO_ROOT/src-tauri/icons/512x512.png" "$PKG_DIR/valdorian-desk.png"
fi
tar -czf "$TARBALL_PATH" -C "$STAGE_DIR" "valdorian-desk-${VERSION}"

SIG_TEXT="$(tr -d '\r\n' < "$SIG_FILE")"
PUB_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
MANIFEST="$BUNDLE_DIR/latest.json"
DOWNLOAD_URL="$FORGEJO_BASE/$FORGEJO_REPO_PATH/releases/download/$TAG/$ASSET_NAME"

python3 - "$MANIFEST" "$VERSION" "$NOTES" "$PUB_DATE" "$SIG_TEXT" "$DOWNLOAD_URL" <<'PY'
import json, sys
out_path, version, notes, pub_date, sig, url = sys.argv[1:7]
manifest = {
    "version": version,
    "notes": notes,
    "pub_date": pub_date,
    "platforms": {
        "linux-x86_64": {
            "signature": sig,
            "url": url,
        }
    },
}
with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(manifest, fh, indent=2)
PY

SHA_FILE="$BUNDLE_DIR/SHA256SUMS.txt"
(
  cd "$BUNDLE_DIR"
  cp -f "$APPIMAGE" "$STAGE_DIR/$ASSET_NAME"
  cp -f "$SIG_FILE" "$STAGE_DIR/${ASSET_NAME}.sig"
  cp -f "$TARBALL_PATH" "$STAGE_DIR/$TARBALL_NAME"
  cp -f "$MANIFEST" "$STAGE_DIR/latest.json"
  (cd "$STAGE_DIR" && sha256sum "$ASSET_NAME" "${ASSET_NAME}.sig" "$TARBALL_NAME" "latest.json" > "$SHA_FILE")
)

echo "Publishing Forgejo release ${TAG}..."
RELEASE_ID="$(curl -sS -K "$CURL_CFG" "$FORGEJO_BASE/api/v1/repos/$FORGEJO_REPO_PATH/releases/tags/$TAG" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('id',''))" || true)"

if [[ -n "$RELEASE_ID" ]]; then
  echo "Replacing existing release ${TAG} (id ${RELEASE_ID})..."
  curl -sS -K "$CURL_CFG" -X DELETE "$FORGEJO_BASE/api/v1/repos/$FORGEJO_REPO_PATH/releases/$RELEASE_ID" >/dev/null
fi

PAYLOAD="$(python3 -c "import json,sys; print(json.dumps({'tag_name':sys.argv[1],'target_commitish':'main','name':'Valdorian Desk '+sys.argv[1],'body':sys.argv[2],'draft':False,'prerelease':False}))" "$TAG" "$NOTES")"
NEW_ID="$(curl -sS -K "$CURL_CFG" -X POST -H "Content-Type: application/json" -d "$PAYLOAD" "$FORGEJO_BASE/api/v1/repos/$FORGEJO_REPO_PATH/releases" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")"

for pair in \
  "$APPIMAGE:$ASSET_NAME" \
  "$SIG_FILE:${ASSET_NAME}.sig" \
  "$TARBALL_PATH:$TARBALL_NAME" \
  "$MANIFEST:latest.json" \
  "$SHA_FILE:SHA256SUMS.txt"; do
  FILE_PATH="${pair%%:*}"
  UPLOAD_NAME="${pair##*:}"
  echo "Uploading $UPLOAD_NAME..."
  curl -sS -K "$CURL_CFG" -X POST \
    -F "attachment=@$FILE_PATH" \
    "$FORGEJO_BASE/api/v1/repos/$FORGEJO_REPO_PATH/releases/$NEW_ID/assets?name=$UPLOAD_NAME" >/dev/null
done

echo "Published Valdorian Desk ${TAG} to $FORGEJO_BASE/$FORGEJO_REPO_PATH/releases/tag/$TAG"
