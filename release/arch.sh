#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export RYONI_BUNDLE="$PWD/out/ryoni"
export RYONI_VERSION
RYONI_VERSION="$(sed -nE 's/^  "version": "([0-9]+\.[0-9]+\.[0-9]+)",$/\1/p' "$RYONI_BUNDLE/desktop/package.json")"
[[ $RYONI_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
out="$PWD/out"
mkdir -p "$out/arch"
cp release/PKGBUILD "$out/arch/"
(
  cd "$out/arch"
  PKGDEST="$out" PKGEXT=.pkg.tar.zst makepkg --nodeps --clean --force
)
cd "$out"
asset="ryoni-$RYONI_VERSION-1-x86_64.pkg.tar.zst"
[[ $(stat -c %s "$asset") -lt 536870912 ]]
[[ $(pacman -Qp "$asset") == "ryoni $RYONI_VERSION-1" ]]
pacman -Qlp "$asset" | grep -E 'usr/(bin/ryoni|share/applications/ryoku-ryoni.desktop|share/icons/.+/ryoni.png)$'
sha256sum "$asset" > "$asset.sha256"
