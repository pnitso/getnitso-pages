#!/bin/sh
# Packs the 3D bucket (tools/bucket3d/main.js + three.js) into bucket3d/bucket.js. Run from the repo root, then raise ?v= in index.html.
set -e
D=/tmp/hq3d-build; mkdir -p "$D" bucket3d; [ -d "$D/node_modules/three" ] || (cd "$D" && npm i --silent --no-audit --no-fund three@0.188.0 esbuild)
NODE_PATH="$D/node_modules" "$D/node_modules/.bin/esbuild" tools/bucket3d/main.js --bundle --minify --format=esm --target=es2020 --alias:three/addons="$D/node_modules/three/examples/jsm" --alias:three="$D/node_modules/three" --outfile=bucket3d/bucket.js --log-level=warning
ls -la bucket3d/bucket.js
