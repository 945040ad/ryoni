#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$PWD/out/ryoni"
rm -rf -- "$stage"
mkdir -p "$stage"/{desktop,engine/dist,bin,release}
cp -a desktop/{dist,dist-electron,licenses,package.json} "$stage/desktop/"
cp -a engine/dist/{cli.mjs,server.mjs,lithic-desktop-json} "$stage/engine/dist/"
cp -a engine/dist/varlock "$stage/engine/dist/"
cp -a bin/{ryoku-ryoni,ryoku-ryoni-engine,runtime.sh} "$stage/bin/"
cp -a LICENSE units ryoku-ryoni.desktop "$stage/"
install -Dm644 skills/preset "$stage/skills/preset"
while read -r -a batch; do
  for name in "${batch[@]:1}"; do
    install -Dm644 "skills/$name/SKILL.md" "$stage/skills/$name/SKILL.md"
  done
done < skills/preset
cp release/omp-install.sh install.sh "$stage/release/"
cp -a desktop/node_modules/electron/dist "$stage/electron"
mkdir "$stage/runtime"
cp -a out/runtime/{omp,prowl,prowl-agent,rtk,node,node-LICENSE} "$stage/runtime/"
cp out/runtime/prowl-NOTICE.md "$stage/desktop/licenses/"
rsvg-convert -w 256 -h 256 release/ryoni.svg -o "$stage/ryoni.png"
node release/notices.mjs > "$stage/desktop/licenses/dependencies.txt"
desktop-file-validate "$stage/ryoku-ryoni.desktop"
node release/audit.mjs "$stage"
chmod -R a+rX "$stage"
cd out
tar --owner=0 --group=0 -cf - ryoni | gzip -3 > ryoni-linux-x86_64.tar.gz
sha256sum ryoni-linux-x86_64.tar.gz > ryoni-linux-x86_64.tar.gz.sha256
