import { createHash } from "node:crypto";
import { lstatSync, realpathSync, createWriteStream, createReadStream } from "node:fs";
import { lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";

const repository = "https://github.com/Ryoku-dev/ryoni/releases";
const api = "https://api.github.com/repos/Ryoku-dev/ryoni/releases";
const archive = "ryoni-linux-x86_64.tar.gz";
const versionPattern = /^(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})$/;
export type Installation = "user" | "hub" | "package" | "development" | "manual";
export type Release = { version: string; size: number; digest: string };

export function installation(root: string, base: string, hub: boolean): Installation {
  if (root === "/opt/ryoni") return hub ? "hub" : "package";
  if (lstatSync(join(root, "desktop/src"), { throwIfNoEntry: false })?.isDirectory()) return "development";
  try {
    if (lstatSync(join(base, ".installed")).isFile() && lstatSync(join(base, "app")).isSymbolicLink()
      && lstatSync(join(base, "releases")).isDirectory() && realpathSync(join(base, "app")) === root
      && realpathSync(join(base, "releases")) === dirname(root) && /^\d+\.\d+\.\d+-[a-f0-9]{16}$/.test(basename(root))
      && lstatSync(join(root, "release/install.sh")).isFile()) return "user";
  } catch { /* A manually unpacked bundle has no owner marker. */ }
  return "manual";
}

export function newer(candidate: string, installed: string): boolean {
  if (!versionPattern.test(candidate) || !versionPattern.test(installed)) return false;
  const current = installed.split(".").map(Number);
  for (const [index, value] of candidate.split(".").map(Number).entries()) {
    if (value !== current[index]) return value > current[index];
  }
  return false;
}

export function releasePage(version: string) {
  if (!versionPattern.test(version)) throw new Error("Invalid release.");
  return repository + "/tag/ryoni-v" + version;
}

function assetUrl(version: string, name: string) {
  return repository + "/download/ryoni-v" + version + "/" + name;
}

// A release built from unstable-dev updates from that branch's prereleases. Every other build stays on stable.
export function parseRelease(value: unknown, kind: Installation, unstable = false): Release {
  const result = value as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  const version = typeof result?.tag_name === "string" && result.tag_name.startsWith("ryoni-v") ? result.tag_name.slice(7) : "";
  if (!versionPattern.test(version) || result.draft !== false || result.prerelease !== unstable || !Array.isArray(result.assets)) {
    throw new Error("Invalid release metadata.");
  }
  const name = kind === "hub" || kind === "package" ? "ryoni-" + version + "-1-x86_64.pkg.tar.zst" : archive;
  const assets = result.assets.filter(item => item?.name === name);
  const asset = assets[0];
  if (assets.length !== 1 || asset.state !== "uploaded" || asset.browser_download_url !== assetUrl(version, name)
    || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > 2 ** 30
    || typeof asset.digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
    throw new Error("Incomplete Ryoni release.");
  }
  return { version, size: asset.size, digest: asset.digest.slice(7) };
}

export async function latestRelease(kind: Installation, unstable = false) {
  const response = await fetch(api + (unstable ? "?per_page=30" : "/latest"), { redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Ryoni-Desktop" } });
  if (!response.ok) throw new Error("Release service unavailable.");
  const found: unknown = await response.json();
  if (!unstable || !Array.isArray(found)) return parseRelease(found, kind, unstable);
  // GitHub puts v0.1.9 before v0.1.10 when both came out on the same day.
  const number = (item: { tag_name?: unknown }) => String(item.tag_name).replace("ryoni-v", "");
  const builds = found.filter(item => item?.prerelease === true && item.draft === false && versionPattern.test(number(item)));
  return parseRelease(builds.reduce((best, item) => best && !newer(number(item), number(best)) ? best : item, undefined), kind, unstable);
}

const pendingArchive = (base: string) => join(base, ".ryoni-update.tar.gz");

// Only a fresh release lookup can authorize reuse of a download from an earlier session.
export async function cachedRelease(base: string, release: Release) {
  const path = pendingArchive(base);
  const file = await lstat(path).catch(() => undefined);
  if (!file?.isFile()) return;
  if (file.size === release.size) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest("hex") === release.digest) return path;
  }
  await rm(path, { force: true });
}

export async function downloadRelease(base: string, release: Release, cancel: AbortSignal, report: (bytes: number) => void) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(30 * 60_000)]);
  let response = await fetch(assetUrl(release.version, archive), { signal, redirect: "manual" });
  if (response.status === 302) {
    const url = new URL(response.headers.get("location") || "");
    await response.body?.cancel();
    if (!["https://release-assets.githubusercontent.com", "https://objects.githubusercontent.com"].includes(url.origin)) {
      throw new Error("Invalid download host.");
    }
    response = await fetch(url, { signal, redirect: "error" });
  }
  if (!response.ok || !response.body) throw new Error("Download unavailable.");
  const folder = await mkdtemp(join(base, ".update-"));
  const path = join(folder, archive);
  try {
    const hash = createHash("sha256");
    let received = 0;
    const reader = response.body.getReader();
    await pipeline(async function* () {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > release.size) throw new Error("Unexpected size.");
          hash.update(value);
          yield value;
          report(received);
        }
      } finally { await reader.cancel().catch(() => {}); }
    }, createWriteStream(path, { flags: "wx", mode: 0o600 }), { signal });
    if (received !== release.size || hash.digest("hex") !== release.digest) throw new Error("Unverified archive.");
    signal.throwIfAborted();
    await rename(path, pendingArchive(base));
    return pendingArchive(base);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
