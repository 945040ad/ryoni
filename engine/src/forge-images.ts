import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { githubAssetUrl } from "../../desktop/electron/github-asset-url.mjs";

const exec = promisify(execFile);
const max = 5 * 1024 * 1024;
const cache = new Map<string, Promise<string | undefined>>();

function mime(data: Buffer) {
  if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (/^GIF8[79]a$/.test(data.toString("ascii", 0, 6))) return "image/gif";
  if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (data.toString("ascii", 4, 12) === "ftypavif") return "image/avif";
}

async function readImage(response: Response) {
  if (!response.body || Number(response.headers.get("content-length")) > max) { await response.body?.cancel(); return; }
  const reader = response.body.getReader();
  const blocks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) return;
      blocks.push(chunk.value);
    }
    const data = Buffer.concat(blocks, size);
    const type = mime(data);
    if (type) return `data:${type};base64,${data.toString("base64")}`;
  } finally { await reader.cancel().catch(() => undefined); }
}

async function load(url: URL) {
  const stop = AbortSignal.timeout(9_000);
  let token = "";
  for (let redirect = 0; redirect < 5; redirect++) {
    // The account token is scoped to GitHub itself. Signed asset redirects need no credentials.
    const headers: Record<string, string> = { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif" };
    if (token && url.hostname === "github.com") headers.authorization = `Bearer ${token}`;
    const response = await fetch(url, { redirect: "manual", signal: stop, headers });
    if (response.ok && !response.headers.get("content-type")?.includes("text/html")) return readImage(response);
    await response.body?.cancel();
    if (url.hostname === "github.com" && !token && [200, 401, 403, 404].includes(response.status)) {
      token = (await exec("gh", ["auth", "token", "--hostname", "github.com"], { timeout: 1800, maxBuffer: 4096 })).stdout.trim();
      if (token) continue;
    }
    const location = response.headers.get("location");
    const next = location && response.status >= 300 && response.status < 400 ? githubAssetUrl(new URL(location, url).href) : undefined;
    if (!next) return;
    url = next;
  }
}

export function forgeImage(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 3000) return;
  const url = githubAssetUrl(raw);
  if (!url) return;
  const existing = cache.get(url.href);
  if (existing) return existing;
  const value = load(url).catch(() => undefined);
  cache.set(url.href, value);
  if (cache.size > 14) cache.delete(cache.keys().next().value!);
  void value.then(data => { if (!data && cache.get(url.href) === value) cache.delete(url.href); });
  return value;
}
