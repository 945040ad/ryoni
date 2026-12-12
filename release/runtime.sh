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
# Build the same Prowl Engine revision on every host, independent of its libm.
revision=d2df50e6371946313d8ff38a335fefcfd6c83d91
curl -fsSL --retry 3 "https://codeload.github.com/neur0map/prowl-engine/tar.gz/$revision" -o "$stage/prowl.tgz"
echo "1d4fb16387588a72bf9379a59ad7cad8bb3a771081882af2fb02094711a0f452  $stage/prowl.tgz" | sha256sum -c -
mkdir "$stage/prowl"
tar -xzf "$stage/prowl.tgz" -C "$stage/prowl" --strip-components=1
cmp "$stage/prowl/LICENSE" desktop/licenses/prowl.txt
install -m644 "$stage/prowl/NOTICE.md" "$out/prowl-NOTICE.md"
CGO_ENABLED=1 go -C "$stage/prowl" build -p 4 -mod=readonly -tags sqlite_fts5,netgo,osusergo -trimpath \
  -ldflags "-s -w -X main.commit=$revision -X main.managedBy=Ryoni -linkmode external -extldflags '-static'" \
  -o "$out/prowl" ./cmd/prowl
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
