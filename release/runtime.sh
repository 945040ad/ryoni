#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -sm) = "Linux x86_64" ]]
out="$PWD/out/runtime"
mkdir -p "$out"
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
# Frozen upstream installer. Its signed manifest authenticates the selected binary.
echo "fc53d509a7b3a937c249646c62f2aa17d9e80f4bd8c3ca941e317c7a784b4623  release/omp-install.sh" | sha256sum -c -
PI_INSTALL_DIR="$out" PI_BUILD_URL=https://build.stencil.so sh release/omp-install.sh --binary --ref v19.5.1
curl -fsSL --retry 3 https://github.com/Ryoku-dev/prowl/releases/download/v0.17.3/prowl-linux-amd64 -o "$stage/prowl"
echo "fad56b4182889a55d072d00bad2ff238fbc4a23ff9c13546be43fe7d1198e6b8  $stage/prowl" | sha256sum -c -
install -m755 "$stage/prowl" "$out/prowl"
ln -sf prowl "$out/prowl-agent"
curl -fsSL --retry 3 https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-24.24.0.tgz -o "$stage/node.tgz"
[[ $(openssl dgst -sha512 -binary "$stage/node.tgz" | openssl base64 -A) == xYN4A7XAcYxmqIBttSk7fqc+bJzsZoID7vOkRt0Q15P21Sjc9NdoOQWk94YYs8LQNaCUhN7P0Kz0quC7Q6+/TA== ]]
tar -xzf "$stage/node.tgz" -C "$stage" package/bin/node package/LICENSE
install -m755 "$stage/package/bin/node" "$out/node"
install -m644 "$stage/package/LICENSE" "$out/node-LICENSE"
node desktop/node_modules/electron/install.js
"$out/node" --version
"$out/prowl" version
"$out/omp" --version
