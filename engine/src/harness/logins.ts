// Claude Code, Codex and OpenCode sign in from Settings › Other agents. Each one's own login command
// or server does the work; Ryoni shows the link and code it prints and hands back a pasted code or key.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { HarnessSetup } from "../../../desktop/src/harness/harness-api";
import { list, record, string } from "./adapter";
import { OmpError } from "./omp/client";
import { serve } from "./opencode/opencode";
import { harnessEnvironment, run } from "./process";
import type { SignIn } from "./ryoni/signin";

export type LoginHarness = "claude" | "codex" | "opencode";
export const loginHarness = (id: unknown): id is LoginHarness => id === "claude" || id === "codex" || id === "opencode";

type Flow = SignIn & { code?: (value: string) => void; stop: () => void };
const flows = new Map<string, Flow>();
const view = ({ code: _code, stop: _stop, ...flow }: Flow): SignIn => flow;
const plain = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
// Codex, GitHub and ChatGPT device codes look like 76LL-00FPA
const deviceCode = (text: string) => /\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/.exec(text)?.[1];
// Claude Code's paste prompt has no newline, so its error lands on the same line
const lastLine = (text: string) => plain(text).trim().split("\n").filter(Boolean).pop()?.replace(/^.*prompted >\s*/, "").slice(0, 300);

function begin(key: string, stop: () => void) {
  flows.get(key)?.stop();
  const flow: Flow = { provider: key.split(":")[1], state: "waiting", stop };
  flows.set(key, flow);
  // a sign-in nobody finishes stops by itself
  const timer = setTimeout(() => { if (flow.state === "waiting") fail(flow, "Sign-in timed out. Start it again."); }, 15 * 60_000);
  timer.unref();
  return flow;
}
function fail(flow: Flow, message: string) { flow.state = "failed"; flow.message = message; flow.code = undefined; flow.stop(); }

/** A login command: the link and code it prints are shown, a pasted code goes to its input. */
function command(key: string, program: string, args: string[], options: { input?: string; pastes?: boolean } = {}) {
  // BROWSER=true stops it opening a page itself: Settings opens the one it shows
  const child = spawn(program, args, { cwd: homedir(), env: { ...harnessEnvironment(homedir()), BROWSER: "true" }, stdio: ["pipe", "pipe", "pipe"] });
  const flow = begin(key, () => { if (child.exitCode === null) child.kill("SIGTERM"); });
  child.stdin.on("error", () => undefined);
  let output = "";
  return new Promise<SignIn>(resolve => {
    const shown = () => resolve(view(flow));
    const read = (data: Buffer) => {
      output = (output + data.toString()).slice(-8000);
      const text = plain(output);
      flow.url ??= /https:\/\/\S+/.exec(text)?.[0];
      flow.userCode ??= deviceCode(text);
      if (!flow.url) return;
      if (options.pastes && !flow.code) { flow.needsCode = true; flow.code = value => child.stdin.write(value + "\n"); }
      shown();
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", () => { fail(flow, `Ryoni could not start ${program}.`); shown(); });
    child.once("close", code => {
      if (flow.state === "waiting") {
        if (code === 0) { flow.state = "done"; flow.message = undefined; flow.code = undefined; }
        else fail(flow, lastLine(output) ?? "Sign-in did not finish.");
      }
      shown();
    });
    // a key goes in on stdin, never on the command line where other programs can read it
    if (options.input !== undefined) child.stdin.end(options.input + "\n");
  });
}

/** OpenCode's local server keeps its own sign-ins: an API key, or the browser for the plans it supports. */
async function opencodeLogin(provider: string, method: string, key?: string): Promise<SignIn> {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(provider)) throw new OmpError("Choose a provider.");
  const server = await serve(homedir(), {}, {}, () => undefined);
  const flowKey = `opencode:${provider}`;
  const flow = begin(flowKey, () => void server.close());
  const finish = () => { flow.state = "done"; flow.code = undefined; void server.close(); };
  try {
    if (server.v2) {
      if (method === "key") {
        if (!key || !/^[!-~]{6,8192}$/.test(key)) throw new OmpError("Paste the whole API key.");
        await server.api(`/integration/${provider}/connect/key`, { key });
        finish();
        return view(flow);
      }
      const index = Number(method);
      const integration = list(record(await server.api("/integration")).data).map(record).find(row => row.id === provider);
      const way = list(integration?.methods).map(record).filter(item => item.type === "oauth")[index];
      if (!Number.isInteger(index) || !way) throw new OmpError("OpenCode has no such sign-in for this provider.");
      // the usual answer to each question it asks first, as OpenCode's own picker would preselect
      const answer: Record<string, unknown> = {};
      for (const field of list(way.form).map(record)) {
        const first = string(record(list(field.options)[0]).value);
        if (first) answer[String(field.key)] = first;
        else if (field.required) throw new OmpError("This sign-in needs an answer Ryoni cannot give. Use an API key instead.");
      }
      const started = record(record(await server.api(`/integration/${provider}/connect/oauth`, { methodID: way.id, answer })).data);
      const attempt = String(started.attemptID);
      flow.url = string(started.url);
      flow.userCode = deviceCode(string(started.instructions) ?? "");
      if (!flow.userCode && string(started.instructions)) flow.message = string(started.instructions);
      if (started.mode === "code") {
        flow.needsCode = true;
        flow.code = value => void server.api(`/integration/${provider}/connect/oauth/${attempt}/complete`, { code: value }, "POST", 15 * 60_000)
          .then(finish, (error: Error) => { if (flow.state === "waiting") fail(flow, error instanceof OmpError ? error.message : "Sign-in did not finish."); });
      } else {
        // auto: OpenCode watches the provider itself; the attempt settles when the browser sign-in lands
        void (async () => {
          const deadline = Date.now() + 15 * 60_000;
          while (flow.state === "waiting" && Date.now() < deadline) {
            const status = string(record(record(await server.api(`/integration/${provider}/connect/oauth/${attempt}`).catch(() => ({}))).data).status);
            if (status === "complete") return finish();
            if (status && status !== "pending") return fail(flow, `Sign-in did not finish (${status}).`);
            await wait(2000);
          }
          if (flow.state === "waiting") fail(flow, "Sign-in did not finish.");
        })();
      }
      return view(flow);
    }
    if (method === "key") {
      if (!key || !/^[!-~]{6,8192}$/.test(key)) throw new OmpError("Paste the whole API key.");
      await server.api(`/auth/${provider}`, { type: "api", key }, "PUT");
      finish();
      return view(flow);
    }
    const index = Number(method);
    const way = list(record(await server.api("/provider/auth"))[provider]).map(record)[index];
    if (!Number.isInteger(index) || way?.type !== "oauth") throw new OmpError("OpenCode has no such sign-in for this provider.");
    // the usual answer to each question it asks first, as OpenCode's own picker would preselect
    const inputs: Record<string, string> = {};
    for (const prompt of list(way.prompts).map(record)) {
      const when = record(prompt.when);
      if (string(when.key) && inputs[String(when.key)] !== when.value) continue;
      const first = string(record(list(prompt.options)[0]).value);
      if (first) inputs[String(prompt.key)] = first;
      else throw new OmpError("This sign-in needs an answer Ryoni cannot give. Use an API key instead.");
    }
    const started = record(await server.api(`/provider/${provider}/oauth/authorize`, { method: index, inputs }));
    const instructions = string(started.instructions) ?? "";
    flow.url = string(started.url);
    flow.userCode = deviceCode(instructions);
    if (!flow.userCode && instructions) flow.message = instructions;
    const callback = (code?: string) => server.api(`/provider/${provider}/oauth/callback`, { method: index, ...(code ? { code } : {}) }, "POST", 15 * 60_000)
      .then(finish, (error: Error) => { if (flow.state === "waiting") fail(flow, error instanceof OmpError ? error.message : "Sign-in did not finish."); });
    if (started.method === "code") { flow.needsCode = true; flow.code = value => void callback(value); }
    else void callback();
    return view(flow);
  } catch (error) {
    fail(flow, error instanceof OmpError ? error.message : "OpenCode did not answer.");
    throw error instanceof OmpError ? error : new OmpError("OpenCode did not answer.");
  }
}

export async function startHarnessLogin(id: LoginHarness, provider: string, method: string, key?: string): Promise<SignIn> {
  if (id === "opencode") return opencodeLogin(provider, method, key);
  if (id === "claude") return command("claude:anthropic", "claude", ["auth", "login", ...(method === "console" ? ["--console"] : [])], { pastes: true });
  if (method === "key") {
    if (!key || !/^[!-~]{6,8192}$/.test(key)) throw new OmpError("Paste the whole API key.");
    return command("codex:openai", "codex", ["login", "--with-api-key"], { input: key });
  }
  return command("codex:openai", "codex", ["login", "--device-auth"]);
}

export function harnessLoginStatus(id: LoginHarness, provider: string): SignIn {
  const flow = flows.get(`${id}:${provider}`);
  return flow ? view(flow) : { provider, state: "failed", message: "No sign-in is running." };
}

export function harnessLoginCode(id: LoginHarness, provider: string, code: string) {
  const flow = flows.get(`${id}:${provider}`);
  if (!flow?.code) throw new OmpError("No sign-in is waiting for a code. Start it again.");
  if (!/^[!-~]{4,4096}$/.test(code.trim())) throw new OmpError("Paste the whole code the browser shows.");
  flow.code(code.trim());
}

export async function harnessLogout(id: LoginHarness, provider?: string) {
  if (id === "claude") await run("claude", ["auth", "logout"]);
  else if (id === "codex") await run("codex", ["logout"]);
  else {
    if (!provider || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(provider)) throw new OmpError("Choose a provider.");
    const server = await serve(homedir(), {}, {}, () => undefined);
    try {
      if (server.v2) {
        const creds = list(record(await server.api("/credential")).data).map(record).filter(row => row.integrationID === provider);
        for (const cred of creds) await server.api(`/credential/${cred.id}`, undefined, "DELETE");
      } else await server.api(`/auth/${provider}`, undefined, "DELETE");
    } finally { await server.close(); }
  }
}

// providers people sign in to most, first in the list
const featured = ["opencode", "opencode-go", "anthropic", "openai", "github-copilot", "google", "openrouter", "xai", "deepseek", "groq", "mistral"];

/** What OpenCode can sign in to, and where it already is. */
export async function opencodeSetup(): Promise<HarnessSetup> {
  const server = await serve(homedir(), {}, {}, () => undefined);
  try {
    if (server.v2) {
      const [integrations, credentials] = await Promise.all([
        server.api("/integration").then(reply => list(record(reply).data).map(record)),
        server.api("/credential").then(reply => list(record(reply).data).map(record))]);
      const saved = credentials.map(row => String(row.integrationID));
      const rank = (id: string) => saved.includes(id) ? -1 : featured.includes(id) ? featured.indexOf(id) : featured.length;
      const providers = integrations.flatMap(row => {
        const id = string(row.id);
        if (!id) return [];
        const browser = list(row.methods).map(record).filter(way => way.type === "oauth").map((way, index) => ({ index, label: string(way.label) ?? "Sign in" }));
        return [{ id, name: string(row.name) ?? id, saved: saved.includes(id), connected: list(row.connections).length > 0, browser }];
      }).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
      return { providers };
    }
    const [catalog, ways] = await Promise.all([server.api("/provider").then(record), server.api("/provider/auth").then(record)]);
    // only the names of what is saved, never a key
    let saved: string[] = [];
    try { saved = Object.keys(JSON.parse(readFileSync(join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "opencode", "auth.json"), "utf8"))); } catch { /* none yet */ }
    const connected = new Set(list(catalog.connected).flatMap(id => string(id) ?? []));
    const rank = (id: string) => saved.includes(id) ? -1 : featured.includes(id) ? featured.indexOf(id) : featured.length;
    const providers = list(catalog.all).map(record).flatMap(row => {
      const id = string(row.id);
      if (!id) return [];
      const browser = list(ways[id]).map(record).flatMap((way, index) => way.type === "oauth" ? [{ index, label: string(way.label) ?? "Sign in" }] : []);
      return [{ id, name: string(row.name) ?? id, saved: saved.includes(id), connected: connected.has(id), browser }];
    }).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
    return { providers };
  } finally { await server.close(); }
}
