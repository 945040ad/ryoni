#!/usr/bin/env bash
# Run the packaged native harness without access to the build tree's SDK.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
tar --zstd -xf out/ryoni-*-x86_64.pkg.tar.zst -C "$work" opt/ryoni
app="$work/opt/ryoni"
# Older Hub versions start a package manager for every file under a five-minute deadline.
[[ ! -e "$app/engine/node_modules" && $(find "$app" ! -type d | wc -l) -lt 600 ]] || {
  echo "Too many files for older Ryoku Hub updaters." >&2
  exit 1
}
"$app/runtime/node" release/ryoni-smoke.mjs "$app"
