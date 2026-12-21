import { execFile } from "node:child_process";
import { spawnHarness } from "./instructions";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { parseMasked } from "../secret-mask";
import { OmpError } from "./omp/client";
import { providerEnvironment } from "./omp/environment";

// Where each program keeps its own settings. Anything else from Ryoni's own environment stays out.
const own = ["CODEX_HOME", "CODEX_API_KEY", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX",
  "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "LITTLE_CODER_MODELS_FILE", "LLAMACPP_BASE_URL", "LLAMACPP_API_KEY", "OLLAMA_BASE_URL", "LMSTUDIO_BASE_URL"];

export function harnessEnvironment(cwd: string, extra: NodeJS.ProcessEnv = {}) {
  const env = providerEnvironment(cwd);
  for (const key of own) if (process.env[key] !== undefined) env[key] = process.env[key];
  // Where Ryoni installs them, which a desktop session does not always search.
  env.PATH = [env.PATH, join(homedir(), ".local/bin")].filter(Boolean).join(":");
  return { ...env, ...extra };
}

const exec = promisify(execFile);
export async function run(command: string, args: string[], timeout = 12_000, env = harnessEnvironment(process.cwd()), signal?: AbortSignal) {
  const { stdout, stderr } = await exec(command, args, { env, timeout, maxBuffer: 8 * 1024 * 1024, signal });
  return (stdout || stderr).trim();
}

export const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

/** A program that speaks one JSON value per line. */
export function jsonProcess(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; name: string; signal?: AbortSignal },
  receive: (value: Record<string, unknown>) => void, closed: (reason?: string) => void) {
  const child = spawnHarness(command, args, { cwd: options.cwd, env: options.env, stdio: ["pipe", "pipe", "pipe"] });
  let problem = "", over = false;
  const done = new Promise<void>(resolve => {
    const finish = (reason?: string) => { if (over) return; over = true; closed(reason); resolve(); };
    child.once("error", error => finish(missing(error) ? `${options.name} is not installed. Install it in Settings › All harnesses.` : `Ryoni could not start ${options.name}.`));
    child.once("close", () => finish(lastLine(problem)));
  });
  child.stdin.on("error", () => undefined);
  child.stderr.on("data", (data: Buffer) => { problem = (problem + data.toString()).slice(-4000); });
  createInterface({ input: child.stdout }).on("line", line => {
    if (!line.trimStart().startsWith("{")) return;
    let value: Record<string, unknown>;
    try { value = parseMasked(line) as Record<string, unknown>; } catch { return; }
    receive(value);
  });
  async function close() {
    if (over) return;
    child.stdin.end();
    if (await Promise.race([done.then(() => true), wait(1200, false, { ref: false })])) return;
    child.kill("SIGTERM");
    if (!await Promise.race([done.then(() => true), wait(1500, false, { ref: false })])) child.kill("SIGKILL");
  }
  // A stop ends the program as close does, so it can still save its own settings.
  if (options.signal?.aborted) void close();
  else options.signal?.addEventListener("abort", () => void close(), { once: true });
  return {
    pid: child.pid,
    send(value: unknown) { if (!over) child.stdin.write(`${JSON.stringify(value)}\n`); },
    close,
  };
}

function lastLine(output: string) {
  // Terminal colours and key-like words have no place in a message to the user.
  const line = output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").split("\n").map(row => row.trim()).filter(Boolean).at(-1);
  return line && line.length < 300 && !/(?:key|token|secret|password|authorization)\S*\s*[:=]/i.test(line) ? line : undefined;
}

/** Requests over {@link jsonProcess}: each waits for the answer with its number. */
export function pendingReplies(name: string) {
  const waiting = new Map<string, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();
  let next = 0;
  return {
    id: () => `ryoni-${++next}`,
    wait: (id: string, timeout = 30_000) => new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new OmpError(`${name} took too long to answer.`)); }, timeout);
      waiting.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    }),
    settle(id: unknown, value: Record<string, unknown>, error?: string) {
      const entry = waiting.get(String(id));
      if (!entry) return false;
      waiting.delete(String(id));
      if (error === undefined) entry.resolve(value); else entry.reject(new OmpError(error));
      return true;
    },
    fail(reason: string) { for (const entry of waiting.values()) entry.reject(new OmpError(reason)); waiting.clear(); },
  };
}

/** The same while the program tries again by itself. */
export const retrying = (name: string, reason?: string) =>
  /rate limit|too many requests|\b429\b/i.test(reason ?? "") ? `${name} has to wait for its limit. Trying again.` : `${name} lost its connection to the model. Trying again.`;

/** The reason a program gives, in words that say what to do. */
export function readableFailure(name: string, reason = "") {
  if (/unauthenticated|unauthorized|not logged in|log ?in|invalid api key|api key required|credential|\b401\b|\b403\b/i.test(reason)) return `${name} is not signed in. Sign in from Settings › All harnesses, then send again.`;
  if (/rate limit|too many requests|quota|usage limit|\b429\b/i.test(reason)) return `${name} reached its usage limit. Try again later, or carry on in another harness.`;
  if (/context (?:window|length|overflow)|too long|maximum context/i.test(reason)) return `This chat is too long for the model in ${name}. Choose one with more context.`;
  if (/overloaded|connection|timed out|econn|fetch failed|\b50[0-9]\b/i.test(reason)) return `${name} lost its connection to the model. Try sending again.`;
  const line = reason.split("\n").map(row => row.trim()).find(Boolean);
  return line && line.length < 240 && !/(?:key|token|secret|password)\S*\s*[:=]/i.test(line) ? `${name}: ${line}` : `${name} could not finish this turn. Try again.`;
}
