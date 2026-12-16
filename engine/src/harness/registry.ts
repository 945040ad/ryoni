import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { harnessIds, harnessNames, isHarness, type HarnessId, type HarnessModel, type HarnessReply, type HarnessRequest, type HarnessStatus } from "../../../desktop/src/harness/harness-api";
import { engineHome } from "../paths";
import type { HarnessAdapter } from "./adapter";
import { claude } from "./claude/claude";
import { codex } from "./codex/codex";
import { defaultHarness, harnessOff, setDefaultHarness, setHarnessOff } from "./chat-state";
import { OmpError } from "./omp/client";
import { opencode } from "./opencode/opencode";
import { littleCoder, pi } from "./pi/pi";
import { ryoni } from "./ryoni/ryoni";
import { agentDir, changeProvider, runtime } from "./ryoni/providers";
import { deviceId, signInCode, signInStatus, startSignIn } from "./ryoni/signin";
import { harnessEnvironment, missing, run } from "./process";

const adapters: Record<Exclude<HarnessId, "omp">, HarnessAdapter> = { ryoni, claude, codex, opencode, pi, "little-coder": littleCoder };
export const harnessAdapter = (id: Exclude<HarnessId, "omp">) => adapters[id];

const file = join(engineHome, "harness-status.json"), fresh = 10 * 60_000;
type Found = Omit<HarnessStatus, "enabled" | "install" | "signIn">;
const found = new Map<HarnessId, Found>(load());
const checking = new Map<HarnessId, Promise<Found>>();

// The last answer is kept, so the model picker opens at once and a check runs behind it.
function load(): [HarnessId, Found][] {
  try { return (JSON.parse(readFileSync(file, "utf8")) as Found[]).filter(row => isHarness(row?.id) && row.id !== "ryoni" && Array.isArray(row.models)).map(row => [row.id, row]); } catch { return []; }
}

function check(id: HarnessId) {
  const running = checking.get(id);
  if (running) return running;
  const task = (async (): Promise<Found> => {
    const result = id === "omp" ? await run("omp", ["--version"]).then(version => ({ installed: true, version: version.replace(/^\D*/, ""), models: [] }), error => ({ installed: !missing(error), models: [] }))
      : await adapters[id].probe();
    const row = { id, checkedAt: Date.now(), ...result };
    // A check that failed once should not empty the picker.
    if (id !== "ryoni" && row.installed && !row.models.length && "problem" in row && row.problem) row.models = found.get(id)?.models ?? [];
    found.set(id, row);
    if (id !== "ryoni") {
      const tmp = `${file}.${id}.new`;
      await writeFile(tmp, JSON.stringify([...found.values()].filter(item => item.id !== "ryoni")), { mode: 0o600 }).then(() => rename(tmp, file)).catch(() => undefined);
    }
    return row;
  })().finally(() => { checking.delete(id); });
  checking.set(id, task);
  return task;
}

const status = (row: Found): HarnessStatus => ({ ...row, enabled: !harnessOff(row.id), ...(row.id === "omp" || row.id === "ryoni" ? {} : { install: `npm install -g ${adapters[row.id].install.join(" ")}`, signIn: adapters[row.id].signIn }) });

export async function harnesses(refresh = false) {
  return Promise.all(harnessIds.map(async id => {
    const row = found.get(id);
    if (row && !refresh) { if (Date.now() - row.checkedAt > fresh) void check(id); return status(row); }
    return status(await check(id));
  }));
}

/** What the last check found, without waiting for one. */
export const knownHarnesses = () => [...found.values()].map(status);

export const harnessModels = (id: HarnessId): HarnessModel[] => found.get(id)?.models ?? [];
export async function readyModels(id: HarnessId) { return found.has(id) ? harnessModels(id) : (await check(id)).models; }

export function usableHarness(value: unknown): HarnessId {
  if (!isHarness(value)) throw new OmpError("Choose a harness.");
  if (value !== "omp" && harnessOff(value)) throw new OmpError(`${harnessNames[value]} is turned off in Settings › Harnesses.`);
  if (found.get(value)?.installed === false) throw new OmpError(`${harnessNames[value]} is not installed. Install it in Settings › Harnesses.`);
  return value;
}

const installing = new Map<HarnessId, Promise<void>>();
function install(id: Exclude<HarnessId, "omp" | "ryoni">) {
  const running = installing.get(id);
  if (running) return running;
  // In the user's own folder, so it needs no password. Claude Code and OpenCode put their program in place with a script of their own.
  const task = new Promise<void>((resolve, reject) => {
    execFile("npm", ["install", "--global", "--prefix", join(homedir(), ".local"), id === "claude" || id === "opencode" ? `--allow-scripts=${adapters[id].install[0]}` : "--ignore-scripts", "--no-fund", "--no-audit", ...adapters[id].install.map(name => `${name}@latest`)],
      { env: harnessEnvironment(homedir()), timeout: 5 * 60_000, maxBuffer: 4 * 1024 * 1024 }, error => error ? reject(error) : resolve());
  }).catch(error => { throw new OmpError(missing(error) ? `Installing needs npm. Install Node.js first, then try again.` : `${harnessNames[id]} did not install. Run this in a terminal to see why: npm install -g ${adapters[id].install.join(" ")}`); })
    .finally(() => { installing.delete(id); });
  installing.set(id, task);
  return task;
}

// The desktop's Ryoku Account makes this computer's Ember key; nobody types or sees one.
function emberKey(): Promise<string> {
  return new Promise((resolve, reject) => execFile("ryoku-hub", ["account", "ember"], { timeout: 60_000 }, (error, stdout) => {
    let key: unknown;
    try { key = JSON.parse(stdout).key; } catch { /* refused below */ }
    if (!error && typeof key === "string" && key.startsWith("emb_")) resolve(key);
    else reject(new OmpError("Sign in to your Ryoku Account in Ryoku Settings first. Ember comes with Ryoku Ember."));
  }));
}

export async function harnessRequest(request: HarnessRequest): Promise<HarnessReply> {
  if (request.op !== "harnesses" && !isHarness(request.id)) throw new OmpError("Choose a harness.");
  if (request.op === "harness-signin") return { signin: await startSignIn(request.provider, () => runtime(), undefined,
    { agentName: "Ryoni", getDeviceId: () => deviceId(join(agentDir, "device-id")) }) };
  if (request.op === "harness-signin-code") signInCode(request.provider, request.code);
  if (request.op === "harness-signin-status" || request.op === "harness-signin-code") {
    const signin = signInStatus(request.provider);
    if (signin.state !== "done") return { signin };
    await checking.get("ryoni");
    await check("ryoni");
    return { signin, harnesses: await harnesses(false), defaultHarness: defaultHarness() };
  }
  if (request.op === "harness-connect" || request.op === "harness-disconnect") {
    if (request.op === "harness-connect" && request.provider === "ember" && !request.apiKey) request = { ...request, apiKey: await emberKey() };
    changeProvider(request);
    await checking.get("ryoni");
    await check("ryoni");
  } else if (request.op === "harness-enable") {
    if (request.id === "omp") throw new OmpError("OMP stays on. Ryoni needs it for bots and shared settings.");
    await setHarnessOff(request.id, !request.enabled);
  } else if (request.op === "harness-default") {
    usableHarness(request.id);
    if (request.id === "ryoni" && !(await readyModels("ryoni")).length) throw new OmpError("Connect a Ryoni provider first.");
    await setDefaultHarness(request.id);
  } else if (request.op === "harness-install") {
    if (request.id === "omp") throw new OmpError("Ryoni installs OMP with its own updates.");
    if (request.id === "ryoni") throw new OmpError("The Ryoni harness is built in.");
    await install(request.id);
    await setHarnessOff(request.id, false);
    await check(request.id);
  }
  return { harnesses: await harnesses(request.op === "harnesses" && request.refresh), defaultHarness: defaultHarness() };
}
