#!/usr/bin/env bash
set -euo pipefail
REPO="hamodeyabosharifaladdin-boop/sonic3air"
TAG="web-build-latest"
DIST_DIR="../Oxygen/sonic3air/build/_emscripten/dist"
mkdir -p "$DIST_DIR"
for FILE in sonic3air_web.js sonic3air_web.wasm sonic3air.data loader.js; do
  URL="https://github.com/${REPO}/releases/download/${TAG}/${FILE}"
  curl -fL "$URL" -o "${DIST_DIR}/${FILE}"
done
echo "WebAssembly dist assets ready in ${DIST_DIR}"
