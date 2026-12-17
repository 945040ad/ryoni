import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, createWriteStream, createReadStream } from "node:fs";
import { lstat, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";

const repository = "https://github.com/Ryoku-dev/ryoni/releases";
const api = "https://api.github.com/repos/Ryoku-dev/ryoni/releases";
const archive = "ryoni-linux-x86_64.tar.gz";
const versionPattern = /^(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})$/;
export type Installation = "user" | "hub" | "package" | "development" | "manual";
export type Release = { version: string; size: number; digest: string };
export class ReleaseCheckError extends Error {}

export function automaticCheckDue(state: { automatic: boolean; lastCheck: number; unstable?: boolean }, failed: boolean, now = Date.now()) {
  const interval = (state.unstable ? 1 : 24) * 60 * 60_000;
  return state.automatic && (failed || !state.lastCheck || now - state.lastCheck >= interval);
}

const hubRoot = "/opt/ryoni";

// A local frontend can opt into updates for its exact Hub build. Never follow an arbitrary owner as an install target.
export function updateRoot(root: string, hub = hubRoot) {
  if (root === hub || !lstatSync(join(root, "update-owner"), { throwIfNoEntry: false })?.isSymbolicLink()
    || lstatSync(join(root, "desktop/src"), { throwIfNoEntry: false })) return root;
  try {
    if (realpathSync(join(root, "update-owner")) === hub && realpathSync(join(root, "electron")) === join(hub, "electron")
      && readFileSync(join(root, "desktop/package.json")).equals(readFileSync(join(hub, "desktop/package.json")))) return hub;
  } catch { /* A detached frontend has no package to update. */ }
  return root;
}

export function installation(root: string, base: string, hub: boolean): Installation {
  if (root === hubRoot) return hub ? "hub" : "package";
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

function assetName(kind: Installation, version: string) {
  return kind === "hub" || kind === "package" ? "ryoni-" + version + "-1-x86_64.pkg.tar.zst" : archive;
}

function verifiedMetadata(version: string, size: number, digest: string): Release {
  if (!Number.isSafeInteger(size) || size < 1 || size > 2 ** 30 || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new ReleaseCheckError("The Ryoni release has an invalid file size or checksum.");
  }
  return { version, size, digest };
}

// A release built from unstable-dev updates from that branch's prereleases. Every other build stays on stable.
export function parseRelease(value: unknown, kind: Installation, unstable = false): Release {
  const result = value as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  const version = typeof result?.tag_name === "string" && result.tag_name.startsWith("ryoni-v") ? result.tag_name.slice(7) : "";
  if (!versionPattern.test(version) || result.draft !== false || result.prerelease !== unstable || !Array.isArray(result.assets)) {
    throw new ReleaseCheckError("GitHub returned invalid Ryoni release information.");
  }
  const name = assetName(kind, version);
  const assets = result.assets.filter(item => item?.name === name);
  const asset = assets[0];
  if (assets.length !== 1 || asset.state !== "uploaded" || asset.browser_download_url !== assetUrl(version, name)
    || typeof asset.digest !== "string" || !asset.digest.startsWith("sha256:")) {
    throw new ReleaseCheckError("The Ryoni release is missing a verified download. Try again later.");
  }
  return verifiedMetadata(version, asset.size, asset.digest.slice(7));
}

async function fetchAsset(version: string, name: string, signal: AbortSignal, method: "GET" | "HEAD" = "GET") {
  let response = await fetch(assetUrl(version, name), { method, signal, redirect: "manual" });
  if (response.status === 302) {
    await response.body?.cancel();
    const url = new URL(response.headers.get("location") || "");
    if (!["https://release-assets.githubusercontent.com", "https://objects.githubusercontent.com"].includes(url.origin)) {
      throw new Error("Invalid download host.");
    }
    response = await fetch(url, { method, signal, redirect: "error" });
  }
  if (response.status !== 200) throw new Error("Download unavailable.");
  return response;
}

// GitHub's public releases page and download servers remain available when the
// shared anonymous API quota is exhausted. Never take a download URL from HTML.
async function publishedVersion(unstable: boolean, signal: AbortSignal) {
  const response = await fetch(repository + (unstable ? "" : "/latest"), {
    signal, redirect: "manual", headers: { "Accept-Language": "en" },
  });
  if (!unstable && response.status === 302) {
    await response.body?.cancel();
    const target = response.headers.get("location") || "";
    const version = target.slice((repository + "/tag/ryoni-v").length);
    if (versionPattern.test(version) && target === releasePage(version)) return version;
  }
  if (unstable && response.ok) {
    let latest = "";
    // Only inspect GitHub's title block, never badges or links in the release notes.
    for (const section of (await response.text()).split('<section id="release-ryoni-v').slice(1)) {
      const version = section.split('"', 1)[0];
      if (!versionPattern.test(version)) continue;
      const link = 'href="/Ryoku-dev/ryoni/releases/tag/ryoni-v' + version + '"';
      const end = section.indexOf("</div>");
      if (end < 0 || end > 2048) continue;
      const header = section.slice(0, end);
      if (!header.includes(link) || !header.includes(">Pre-release</span>")) continue;
      if (!latest || newer(version, latest)) latest = version;
    }
    if (latest) return latest;
  }
  throw new ReleaseCheckError("Couldn’t confirm a published Ryoni release for this channel.");
}

async function publishedRelease(kind: Installation, unstable: boolean) {
  const signal = AbortSignal.timeout(15000);
  const version = await publishedVersion(unstable, signal);
  const name = assetName(kind, version);
  const [asset, checksum] = await Promise.all([
    fetchAsset(version, name, signal, "HEAD"),
    fetchAsset(version, name + ".sha256", signal),
  ]);
  const length = asset.headers.get("content-length") || "";
  const line = await checksum.text();
  if (line.slice(64) !== "  " + name + "\n") throw new ReleaseCheckError("The Ryoni checksum doesn’t match the release file.");
  return verifiedMetadata(version, /^\d+$/.test(length) ? Number(length) : 0, line.slice(0, 64));
}

export function rateLimitMessage(until: number) {
  const time = new Date(Math.ceil(until / 60_000) * 60_000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return "GitHub is limiting requests. Try again after " + time + ".";
}

export async function latestRelease(kind: Installation, unstable = false, limit = { until: 0 }): Promise<Release> {
  const response = limit.until > Date.now() ? undefined : await fetch(api + (unstable ? "?per_page=30" : "/latest"), {
    redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Ryoni-Desktop" },
  }).catch(() => undefined);
  if (response?.ok) {
    const found: unknown = await response.json().catch(() => undefined);
    if (!unstable) return parseRelease(found, kind);
    // Releases may arrive out of order, or still be uploading.
    let latest: Release | undefined;
    for (const item of Array.isArray(found) ? found : []) {
      if (!item?.prerelease || item.draft) continue;
      try {
        const release = parseRelease(item, kind, true);
        if (!latest || newer(release.version, latest.version)) latest = release;
      } catch (error) {
        if (!(error instanceof ReleaseCheckError)) throw error;
      }
    }
    if (latest) return latest;
    throw new ReleaseCheckError("GitHub returned no complete Ryoni prereleases. Try again later.");
  }
  if (response) {
    await response.body?.cancel();
    const limited = response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after");
    if (response.status === 429 || (response.status === 403 && limited)) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000 || 0;
      const retry = Number(response.headers.get("retry-after")) * 1000 || 0;
      limit.until = Math.max(reset, Date.now() + retry);
      if (limit.until <= Date.now() || !Number.isFinite(limit.until)) limit.until = Date.now() + 60_000;
    }
  }
  try {
    return await publishedRelease(kind, unstable);
  } catch (error) {
    if (limit.until > Date.now()) throw new ReleaseCheckError(rateLimitMessage(limit.until));
    if (error instanceof ReleaseCheckError) throw error;
    if (response) throw new ReleaseCheckError("GitHub couldn’t provide a Ryoni release (HTTP " + response.status + "). Try again later.");
    throw new ReleaseCheckError("Couldn’t reach GitHub. Check your connection and try again.");
  }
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
  const response = await fetchAsset(release.version, archive, signal);
  if (!response.body) throw new Error("Download unavailable.");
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

/** The version installed at root when it is newer than the running one: updated from outside this window. */
export async function installedNewerThan(root: string, current: string) {
  const version: unknown = await readFile(join(root, "desktop/package.json"), "utf8").then(text => JSON.parse(text).version, () => undefined);
  return typeof version === "string" && newer(version, current) ? version : undefined;
}
