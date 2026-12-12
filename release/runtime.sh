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
# The upstream amd64 executable requires glibc 2.43. Keep the same parsers and
# built-in SQLite extensions while isolating them from the host libm version.
revision=173fc779b17008a1a0d495313eaf2ba31c185103
curl -fsSL --retry 3 "https://codeload.github.com/Ryoku-dev/prowl/tar.gz/$revision" -o "$stage/prowl.tgz"
echo "6b9866281debc46ca997b3777d11db5fc6fda20ed8c2cfedbedbf77960d3f5c9  $stage/prowl.tgz" | sha256sum -c -
mkdir "$stage/prowl"
tar -xzf "$stage/prowl.tgz" -C "$stage/prowl" --strip-components=1
cmp "$stage/prowl/LICENSE" desktop/licenses/prowl.txt
install -m644 "$stage/prowl/NOTICE.md" "$out/prowl-NOTICE.md"
CGO_ENABLED=1 go -C "$stage/prowl" build -p 4 -mod=readonly -tags sqlite_fts5,netgo,osusergo -trimpath \
  -ldflags "-s -w -X main.version=v0.17.3 -X main.commit=$revision -linkmode external -extldflags '-static'" \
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
