import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { engineRequest } from "./transport";
import { engineHome, handoffPath, runHome, supervisorPath } from "./paths";

const exec = promisify(execFile);
const unit = "ryoni-runtime.service";
const systemctl = (...args: string[]) => exec("systemctl", ["--user", ...args], { encoding: "utf8", timeout: 12_000 });
const absent = (error: unknown) => ["ENOENT", "ECONNREFUSED"].includes((error as NodeJS.ErrnoException).code ?? "");

const unitName = /^[a-z0-9][a-z0-9_.@-]{0,100}\.service$/i;

export async function recordSupervisor() {
  const supervisor = process.env.RYONI_SYSTEMD_UNIT;
  if (supervisor && unitName.test(supervisor)) await writeFile(supervisorPath, supervisor, { mode: 0o600 });
}

export async function supervisorStarting() {
  const standardHome = join(userInfo().homedir, ".local/state", "ryoku", "ryoni-engine");
  const supervisor = await readFile(supervisorPath, "utf8").catch(() => engineHome === standardHome ? unit : "");
  if (!unitName.test(supervisor)) return false;
  const state = await systemctl("show", supervisor, "--property=ActiveState", "--value").then(result => result.stdout.trim(), () => "");
  return ["active", "activating", "reloading", "deactivating"].includes(state);
}

async function backgroundStatus() {
  const [manager, enabled, running] = await Promise.all([
    systemctl("show-environment").then(() => true, () => false),
    systemctl("is-enabled", unit).then(({ stdout }) => /^enabled/.test(stdout), () => false),
    systemctl("is-active", unit).then(() => true, () => false),
  ]);
  return { available: manager, enabled, running };
}

async function releaseRuntime() {
  try { await engineRequest({ op: "background-release" }); }
  catch (error) { if (!absent(error)) throw error; return; }
  for (let attempt = 0; attempt < 60; attempt++) {
    await wait(100);
    try { await engineRequest({ op: "get" }); }
    catch (error) { if (absent(error)) return; throw error; }
  }
  throw new Error("The current engine has not stopped. Try switching on the service again.");
}

export async function backgroundRuntime(action?: string) {
  if (action === "check-update") {
    await engineRequest({ op: "background-check" }).catch(error => { if (!absent(error)) throw error; });
    return true;
  }
  if (action === "finish-update") {
    const status = await backgroundStatus();
    await mkdir(runHome, { recursive: true, mode: 0o700 });
    await writeFile(handoffPath, "", { flag: "wx", mode: 0o600 });
    try {
      // A new task might have started while the package manager was running.
      await releaseRuntime();
      if (status.running) {
        await systemctl("daemon-reload");
        await systemctl("restart", unit);
      }
      return true;
    } finally { await rm(handoffPath, { force: true }); }
  }
  if (action === "status") return backgroundStatus();
  if (action !== "enable" && action !== "disable") throw new Error("Choose a background service action.");
  const status = await backgroundStatus();
  if (!status.available) throw new Error("The systemd user manager is unavailable on this device.");
  if (action === "disable") {
    if (status.enabled) await systemctl("disable", unit);
    return backgroundStatus();
  }
  const file = process.env.RYONI_RUNTIME_UNIT;
  if (!file || !isAbsolute(file)) throw new Error("The Ryoni service file could not be found.");
  await mkdir(runHome, { recursive: true, mode: 0o700 });
  await writeFile(handoffPath, "", { flag: "wx", mode: 0o600 }).catch(() => { throw new Error("A background service change is already in progress."); });
  try {
    if (!status.running) await releaseRuntime();
    try { await systemctl("enable", "--now", file); }
    catch { throw new Error("Could not enable the Ryoni user service."); }
    for (let attempt = 0; attempt < 50; attempt++) {
      try { await engineRequest({ op: "get" }); return await backgroundStatus(); }
      catch (error) { if (!absent(error)) throw error; }
      await wait(100);
    }
    throw new Error("The service is installed. Ryoni is still waiting for its engine to start.");
  } finally { await rm(handoffPath, { force: true }); }
}
