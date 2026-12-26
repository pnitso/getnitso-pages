#!/bin/sh
# Packs the 3D HQ map (tools/hq3d/main.js + three.js) into one file the page loads: hq3d/hq.js. Run from the repo root after changing main.js or world.js.
set -e
D=/tmp/hq3d-build; mkdir -p "$D"; [ -d "$D/node_modules/three" ] || (cd "$D" && npm i --silent --no-audit --no-fund three@0.188.0 esbuild)
NODE_PATH="$D/node_modules" "$D/node_modules/.bin/esbuild" tools/hq3d/main.js --bundle --minify --format=esm --target=es2020 --alias:three/addons="$D/node_modules/three/examples/jsm" --alias:three="$D/node_modules/three" --outfile=hq3d/hq.js --log-level=warning
ls -la hq3d/hq.js
