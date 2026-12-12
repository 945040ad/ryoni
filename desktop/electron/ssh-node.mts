import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { streamSsh } from "./ssh-file-transfer.mjs";
import { login, node, quote, sshNodeRelease } from "./ssh-remote.mjs";
import type { SshSession } from "./ssh-session.mjs";

// Pinned to the official release's SHA-256 values.
const hashes = {
  x64: "d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2",
  arm64: "2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152",
};
type NodeArch = keyof typeof hashes;

const runtimeCheck = 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<13))process.exit(1);require("node:sqlite");';
const checkNode = `command -v node >/dev/null && ${node(runtimeCheck)} >/dev/null 2>&1`;

export async function checkSshHost(session: SshSession) {
  const report = `
if ${checkNode}; then node_ready=yes; else node_ready=no; fi
if command -v flock >/dev/null; then lock=yes; else lock=no; fi
if command -v omp >/dev/null; then omp=yes; else omp=no; fi
if command -v git >/dev/null; then git=yes; else git=no; fi
if command -v tar >/dev/null && command -v xz >/dev/null && command -v sha256sum >/dev/null; then installer=yes; else installer=no; fi
printf '\\nRYONI_PREREQS %s %s %s %s %s %s %s\\n' "$node_ready" "$lock" "$omp" "$git" "$installer" "$(uname -s)" "$(uname -m)"
`;
  const output = await session.exec(login(report));
  const row = output.trim().split(/\r?\n/).reverse().find(line => line.startsWith("RYONI_PREREQS "));
  if (!row) throw new Error("The SSH host did not report its runtime prerequisites.");
  const [, available, lock, omp, git, supportsInstaller, system, machine] = row.split(/\s+/);
  if (lock !== "yes") throw new Error("The SSH host needs flock from util-linux.");
  const arch: NodeArch | undefined = system === "Linux" && supportsInstaller === "yes"
    ? machine === "x86_64" ? "x64" : machine === "aarch64" ? "arm64" : undefined
    : undefined;
  if (available !== "yes" && !arch) {
    throw new Error("The SSH host needs Node.js 22.13 or newer, or a Linux x64/arm64 host with tar, xz, and sha256sum for automatic setup.");
  }
  return { omp: omp === "yes", git: git === "yes", node: available === "yes", provision: available === "yes" ? undefined : arch };
}

export async function provisionSshNode(session: SshSession, arch: NodeArch) {
  const tag = `node-${sshNodeRelease}-linux-${arch}`;
  const digest = hashes[arch];
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  await mkdir(cache, { recursive: true, mode: 0o700 });
  const temporary = await mkdtemp(join(cache, "ryoni-node-"));
  try {
    const archive = join(temporary, "payload.tar.xz");
    const wait = AbortSignal.timeout(120_000);
    const response = await fetch(`https://nodejs.org/dist/${sshNodeRelease}/${tag}.tar.xz`, { signal: wait, redirect: "error" });
    if (!response.ok || !response.body) throw new Error("Could not download the SSH host runtime from Node.js.");
    const hash = createHash("sha256");
    let bytes = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, next) {
      bytes += chunk.length;
      if (bytes > 64 * 1024 * 1024) { next(new Error("The Node.js runtime archive exceeds the expected download size.")); return; }
      hash.update(chunk); next(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>), meter, createWriteStream(archive, { mode: 0o600 }), { signal: wait });
    if (hash.digest("hex") !== digest) throw new Error("The downloaded Node.js runtime did not match its published checksum.");
    const install = `
set -eu
root="\${XDG_DATA_HOME:-$HOME/.local/share}/ryoni-ssh"
target="$root/node-${sshNodeRelease}"
mkdir -p "$root"
stage=$(mktemp -d "$root/.node-install.XXXXXX")
trap 'rm -rf "$stage"' EXIT
cat > "$stage/archive"
printf '%s  %s\\n' ${quote(digest)} "$stage/archive" | sha256sum -c >/dev/null
mkdir -p "$stage/payload/bin"
tar -xJf "$stage/archive" -C "$stage/payload/bin" --strip-components=2 ${quote(tag + "/bin/node")}
"$stage/payload/bin/node" -e ${quote(runtimeCheck)} >/dev/null 2>&1
if [ ! -x "$target/bin/node" ]; then mv -T "$stage/payload" "$target"; fi
"$target/bin/node" -e ${quote(runtimeCheck)} >/dev/null 2>&1
`;
    await streamSsh(session, install, child => {
      child.stdout.resume();
      return pipeline(createReadStream(archive), child.stdin, { signal: wait });
    });
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
