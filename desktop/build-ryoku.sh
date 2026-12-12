#!/usr/bin/env bash
set -euo pipefail
go -C ../native build -trimpath -o "$PWD/../engine/dist/lithic-desktop-json" ./cmd/lithic-desktop-json
