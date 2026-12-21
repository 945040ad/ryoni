import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import { localCommand } from "../../ryoku-native";

// Obscura is Ryoku's own light browser engine: it renders a page without Chromium, so reading one
// costs seconds instead of a browser window. It is always spawned with an argument array, never a
// shell, and never with --allow-private-network, so a page an agent asks for cannot reach the
// owner's own network.
const fallbackBinary = "/usr/bin/obscura";
const pageTimeout = 15;
const killAfter = 20_000;
const mostBytes = 1024 * 1024;

const executable = (path: string) => {
  try { accessSync(path, constants.X_OK); return true; } catch { return false; }
};

/** RYONI_OBSCURA first, then a directory on PATH, then the packaged location. */
export function obscuraBinary() {
  const named = process.env.RYONI_OBSCURA?.trim();
  const onPath = (process.env.PATH ?? "").split(delimiter).filter(directory => directory.startsWith("/")).map(directory => join(directory, "obscura"));
  return [named, ...onPath, fallbackBinary].find(path => path?.startsWith("/") && executable(path));
}

let found: { at: number; value?: string } | undefined;

/** The Settings row says which engine agents use, so the version is read once a minute at most. */
export async function obscuraVersion() {
  const binary = obscuraBinary();
  if (!binary) return undefined;
  if (!found || found.at + 60_000 < Date.now()) {
    found = { at: Date.now(), value: await localCommand(binary, ["--version"], 4000, { env: obscuraEnvironment() })
      .then(text => /^obscura \d+\.\d+(?:\.\d+)?[\w.-]*$/u.test(text.trim()) ? text.trim().slice(8, 40) : undefined, () => undefined) };
  }
  return found.value;
}

/** An inherited variable must never widen what Obscura may reach. */
export function obscuraEnvironment() {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR"]) env[name] = process.env[name];
  return env;
}

export interface ObscuraPage { markdown: string; truncated: boolean }

// A full-page dump can spend the whole model budget on menus. Read the main region and drop
// navigation landmarks before the cap; fall back to the body on pages without a main region.
const readableText = `(() => {
  const root = document.querySelector("[itemprop=articleBody], main article, [role=main] article") ||
    document.querySelector("main, [role=main], article") || document.body;
  if (!root) return "";
  root.querySelectorAll("nav, aside, header, footer, [role=navigation], [role=complementary], [role=doc-toc], [aria-hidden=true]")
    .forEach(node => node.remove());
  return root.innerText.split("\\n").map(line => line.trim()).filter(Boolean).join("\\n");
})()`;

/** The child is killed on abort, on the cap, and once too much has arrived. */
export function obscuraMarkdown(url: string, options: { signal: AbortSignal; binary?: string; ms?: number; bytes?: number } = { signal: new AbortController().signal }): Promise<ObscuraPage> {
  const binary = options.binary ?? obscuraBinary();
  if (!binary) return Promise.reject(new Error("Obscura is not installed."));
  if (options.signal.aborted) return Promise.reject(new Error("The read was interrupted."));
  return new Promise<ObscuraPage>((resolve, reject) => {
    const child = spawn(binary, ["fetch", url, "--eval", readableText, "--timeout", String(pageTimeout), "--quiet"],
      { env: obscuraEnvironment(), stdio: ["ignore", "pipe", "ignore"] });
    const blocks: Buffer[] = [];
    let size = 0, truncated = false, settled = false;
    const timer = setTimeout(() => finish(new Error(`Reading ${url} timed out.`)), options.ms ?? killAfter);
    const onStop = () => finish(new Error("The read was interrupted."));
    options.signal.addEventListener("abort", onStop, { once: true });
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onStop);
      child.kill("SIGKILL");
      if (error) reject(error);
      else resolve({ markdown: Buffer.concat(blocks).toString("utf8"), truncated });
    }
    child.stdout?.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > (options.bytes ?? mostBytes)) {
        blocks.push(chunk.subarray(0, Math.max(0, (options.bytes ?? mostBytes) - (size - chunk.byteLength))));
        truncated = true;
        finish();
        return;
      }
      blocks.push(chunk);
    });
    child.on("error", error => finish(error instanceof Error ? error : new Error("Obscura could not start.")));
    // A page cut at the byte cap is killed on purpose, so its exit status is not a failure.
    child.on("close", code => finish(truncated || code === 0 ? undefined : new Error("Obscura could not read that page.")));
  });
}
