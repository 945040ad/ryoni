import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { app, ipcMain } from "electron";
import { sourceCopy } from "./source-copy.mjs";

const run = promisify(execFile);
const root = join(import.meta.dirname, "../..");
const release = join(root, "release/omp-install.sh");
const day = 86_400_000;
const stable = "https://build.stencil.so/api/products/omp/latest/linux-x86_64?channel=stable";

async function version(executable: string, arg: string) {
  try {
    const { stdout } = await run(executable, [arg], { timeout: 8000 });
    return stdout.match(/\b(?:v)?(\d+\.\d+\.\d+)\b/)?.[1];
  } catch { return undefined; }
}

async function rtkUsage() {
  if (!process.env.RYONI_RTK || !process.env.RTK_DB_PATH || !existsSync(process.env.RTK_DB_PATH)) return;
  try {
    const { stdout } = await run(process.env.RYONI_RTK, ["gain", "--format", "json"], { timeout: 2500, maxBuffer: 65536 });
    const { total_commands: commands, total_saved: saved } = JSON.parse(stdout).summary;
    if (Number.isSafeInteger(commands) && commands > 0 && Number.isSafeInteger(saved) && saved >= 0) return { commands, saved };
  } catch { /* RTK may be updating its history while About opens. */ }
}

async function updateOmp() {
  const destination = process.env.RYONI_OMP_DIR;
  if (!destination || !existsSync(release)) throw new Error("Use the installed desktop to manage OMP.");
  const response = await fetch(stable, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Could not check the OMP release service.");
  const next: unknown = (await response.json() as { build?: { version?: unknown } }).build?.version;
  if (typeof next !== "string" || !/^\d+\.\d+\.\d+$/.test(next)) throw new Error("Invalid release.");
  const current = await version("omp", "--version");
  if (current && current.localeCompare(next, "en", { numeric: true }) >= 0) return "OMP is up to date.";
  await mkdir(destination, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(destination, ".install-"));
  try {
    await run("/bin/sh", [release, "--binary", "--ref", "v" + next], {
      timeout: 600000, env: { ...process.env, PI_INSTALL_DIR: temp, PI_BUILD_URL: "https://build.stencil.so" },
    });
    const binary = join(temp, "omp");
    if (await version(binary, "--version") !== next) throw new Error("Version check failed.");
    await rename(binary, join(destination, "omp"));
    return "OMP updated. New sessions will use v" + next + ".";
  } finally { await rm(temp, { recursive: true, force: true }); }
}

export function registerUpdates(renderer: string) {
  const file = join(app.getPath("userData"), "runtime-updates.json");
  let pending: Promise<string> | undefined;
  let lastCheck = 0;
  let automatic = false;
  let message = "";
  const ready = readFile(file, "utf8").then(text => {
    const prefs = JSON.parse(text);
    automatic = prefs.automatic === true;
    if (Number.isSafeInteger(prefs.lastCheck)) lastCheck = prefs.lastCheck;
  }).catch(() => {});
  async function save() {
    await writeFile(file + ".tmp", JSON.stringify({ automatic, lastCheck }), { mode: 0o600 });
    await rename(file + ".tmp", file);
  }
  function check() {
    return pending ??= updateOmp().catch(() => "Update failed. Your installed version is unchanged. Try again later.")
      .then(async result => { lastCheck = Date.now(); message = result; await save(); return result; })
      .finally(() => { pending = undefined; });
  }
  function checkIfDue() {
    if (automatic && Date.now() - lastCheck >= day) void check().catch(() => {});
  }
  void ready.then(checkIfDue);
  const timer = setInterval(checkIfDue, 3600000);
  timer.unref();
  let actions = Promise.resolve();
  ipcMain.handle("ryoni:runtime", async (event, action: unknown, enabled?: unknown) => {
    if (event.senderFrame?.url !== renderer || event.senderFrame.parent) throw new Error("Invalid request.");
    await ready;
    if (action === "set" && typeof enabled === "boolean") {
      const write = actions.then(async () => {
        automatic = enabled;
        if (pending) await pending;
        await save();
        checkIfDue();
      });
      actions = write.catch(() => {});
      await write;
    } else if (action === "check") await check();
    else if (action !== "read") throw new Error("Invalid update option.");
    const [source, omp, prowl, rtk, usage] = await Promise.all([existsSync(join(root, "desktop/src")) ? sourceCopy(root).then(copy => copy.name) : undefined, version("omp", "--version"), version("prowl", "--version"),
      process.env.RYONI_RTK && version(process.env.RYONI_RTK, "--version"), rtkUsage()]);
    return { version: app.getVersion(), source, omp, prowl, rtk, usage, rtkDisabled: process.env.RTK_DISABLED === "1",
      automatic, pending: !!pending, lastCheck, message };
  });
}
