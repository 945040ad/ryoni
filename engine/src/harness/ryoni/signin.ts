import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { CredentialStore } from "@earendil-works/pi-ai";
import { OmpError } from "../omp/client";

// Sign in to Claude or ChatGPT from Ryoni's settings, never a terminal. The
// engine runs pi-ai's OAuth flow and opens the browser; a code pasted into
// Settings finishes it when the browser cannot call back.
export interface SignIn { provider: string; state: "waiting" | "done" | "failed"; url?: string; needsCode?: boolean; message?: string; userCode?: string }
type Flow = SignIn & { code?: (value: string) => void; abort: AbortController };
type Login = { login(provider: string, type: "oauth", interaction: any, options?: LoginOptions): Promise<unknown> };
type LoginOptions = { agentName?: string; getDeviceId?: () => string };

const flows = new Map<string, Flow>();
const publicView = ({ code: _code, abort: _abort, ...flow }: Flow): SignIn => flow;
const openBrowser = (url: string) => { execFile("xdg-open", [url], () => undefined); };

// ChatGPT names each install by a lasting UUID, the way the pi TUI keeps one.
export function deviceId(file: string): string {
  try { const id = readFileSync(file, "utf8").trim(); if (/^[0-9a-f-]{36}$/i.test(id)) return id; } catch { /* first sign-in */ }
  const id = randomUUID();
  writeFileSync(file, id + "\n", { mode: 0o600 });
  return id;
}

export async function startSignIn(provider: string, runtime: () => Promise<Login>, open = openBrowser, options?: LoginOptions): Promise<SignIn> {
  flows.get(provider)?.abort.abort();
  const flow: Flow = { provider, state: "waiting", abort: new AbortController() };
  flows.set(provider, flow);
  let shown: () => void = () => undefined;
  const urlShown = new Promise<void>(resolve => { shown = resolve; });
  const interaction = {
    signal: flow.abort.signal,
    notify: (event: any) => {
      if (event.type === "auth_url" && event.url) {
        flow.url = event.url;
        open(event.url);
        shown();
      } else if (event.type === "device_code" && event.verificationUri) {
        // GitHub Copilot: the person types this code on the page that opens
        flow.url = event.verificationUri;
        flow.userCode = event.userCode;
        open(event.verificationUri);
        shown();
      } else if (event.type === "progress") flow.message = event.message;
    },
    prompt: (prompt: any) => new Promise<string>((resolve, reject) => {
      // Claude asks browser or copy-code first; its first choice is the browser.
      if (prompt.type === "select" && prompt.options?.length) return resolve(prompt.options[0].id);
      // a question that may be left blank, like Copilot's enterprise domain, takes the usual answer
      if (prompt.type === "text" && /blank for/i.test(prompt.message)) return resolve("");
      if (prompt.type !== "manual_code") return reject(new OmpError("This sign-in needs a step Ryoni cannot show. Use an API key instead."));
      flow.needsCode = true;
      flow.code = resolve;
      prompt.signal?.addEventListener("abort", () => reject(new Error("callback")), { once: true });
    }),
  };
  (await runtime()).login(provider, "oauth", interaction, options)
    .then(() => { flow.state = "done"; flow.message = undefined; })
    .catch((error: Error) => { flow.state = "failed"; flow.message = error.message || "Sign-in did not finish."; })
    .finally(() => { flow.code = undefined; shown(); });
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([urlShown, new Promise(resolve => { timer = setTimeout(resolve, 15_000); })]);
  clearTimeout(timer);
  await new Promise(resolve => setImmediate(resolve));
  return publicView(flow);
}

export function signInStatus(provider: string): SignIn {
  const flow = flows.get(provider);
  return flow ? publicView(flow) : { provider, state: "failed", message: "No sign-in is running." };
}

export function signInCode(provider: string, code: string) {
  const flow = flows.get(provider);
  if (!flow?.code) throw new OmpError("No sign-in is waiting for a code. Start it again.");
  if (!/^[!-~]{4,4096}$/.test(code.trim())) throw new OmpError("Paste the whole code or address the browser shows.");
  flow.code(code.trim());
}

// The pi TUI's keys and sign-ins, copied into Ryoni once so nothing has to be
// entered twice; after that each keeps its own copy.
const piProviders = new Set(["anthropic", "openai", "google", "openrouter", "mistral", "deepseek", "openai-codex"]);
export async function importPiSignIns({ from, marker, store, saveKey }: {
  from: string; marker: string; store: CredentialStore; saveKey: (provider: string, key: string) => void;
}): Promise<string[]> {
  if (existsSync(marker) || !existsSync(from)) return [];
  const pi = JSON.parse(readFileSync(from, "utf8")) as Record<string, any>;
  const moved: string[] = [];
  for (const [provider, credential] of Object.entries(pi)) {
    if (!piProviders.has(provider) || !credential || typeof credential !== "object") continue;
    if (credential.type === "api_key" && typeof credential.key === "string" && provider !== "openai-codex") saveKey(provider, credential.key);
    else if (credential.type === "oauth" && credential.access) await store.modify(provider, async () => credential);
    else continue;
    moved.push(provider);
  }
  writeFileSync(marker, new Date().toISOString() + "\n", { mode: 0o600 });
  return moved;
}
