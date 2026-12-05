#!/usr/bin/env bash
set -euo pipefail
REPO="hamodeyabosharifaladdin-boop/sonic3air"
BRANCH="tiktok-live-integration"
TAG="web-build-latest"
DIST_DIR="./dist"
mkdir -p "$DIST_DIR"
# Download everything to a staging folder first, so dist is never left half old and half new
STAGE_DIR="$(mktemp -d ./dist-stage.XXXXXX)"
trap 'rm -rf "$STAGE_DIR"' EXIT

for FILE in sonic3air_web.js sonic3air_web.wasm sonic3air.data loader.js; do
  URL="https://github.com/${REPO}/releases/download/${TAG}/${FILE}"
  curl -fL --retry 3 "$URL" -o "${STAGE_DIR}/${FILE}"
done

RAW_BASE="https://raw.githubusercontent.com/${REPO}/${BRANCH}/Oxygen/sonic3air/build/_emscripten/dist"
for FILE in sonic3air_web.html tiktok-bridge.js index.html manifest.json worker.js icon.png addToHome.png share.svg; do
  curl -fL --retry 3 -H "Cache-Control: no-cache" "${RAW_BASE}/${FILE}" -o "${STAGE_DIR}/${FILE}"
done

mv -f "$STAGE_DIR"/* "$DIST_DIR"/

echo "All dist assets ready in ${DIST_DIR}"
