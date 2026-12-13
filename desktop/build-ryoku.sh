#!/usr/bin/env bash
set -euo pipefail
go -C ../native build -trimpath -o "$PWD/../engine/dist/lithic-desktop-json" ./cmd/lithic-desktop-json
runtime=../engine/dist/varlock
rm -rf "$runtime"
mkdir "$runtime"
cp -a node_modules/varlock/{bin,dist,package.json,BUNDLED_ICONS_LICENSES.md} "$runtime/"
find "$runtime" -name '*.map' -delete
