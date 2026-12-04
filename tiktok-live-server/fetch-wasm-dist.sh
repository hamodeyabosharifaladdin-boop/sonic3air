#!/usr/bin/env bash
set -euo pipefail
REPO="hamodeyabosharifaladdin-boop/sonic3air"
BRANCH="tiktok-live-integration"
TAG="web-build-latest"
DIST_DIR="./dist"
mkdir -p "$DIST_DIR"

for FILE in sonic3air_web.js sonic3air_web.wasm sonic3air.data loader.js; do
  URL="https://github.com/${REPO}/releases/download/${TAG}/${FILE}"
  curl -fL "$URL" -o "${DIST_DIR}/${FILE}"
done

RAW_BASE="https://raw.githubusercontent.com/${REPO}/${BRANCH}/Oxygen/sonic3air/build/_emscripten/dist"
for FILE in sonic3air_web.html tiktok-bridge.js index.html manifest.json worker.js icon.png addToHome.png share.svg; do
  curl -fL "${RAW_BASE}/${FILE}" -o "${DIST_DIR}/${FILE}"
done

echo "All dist assets ready in ${DIST_DIR}"
