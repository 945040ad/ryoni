import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isRyokuPage, type RyokuLook, type RyokuNativeStatus } from "../../desktop/src/ryoku-native-api";
import { OmpError } from "./harness/omp/client";

export async function installed(name: string) {
  for (const directory of (process.env.PATH ?? "").split(delimiter).filter(directory => directory.startsWith("/"))) {
    if (await access(join(directory, name), constants.X_OK).then(() => true, () => false)) return true;
  }
  return false;
}

export function localCommand(program: string, args: string[], timeout = 4000, options: { env?: NodeJS.ProcessEnv; signal?: AbortSignal } = {}) {
  return new Promise<string>((resolve, reject) => {
    execFile(program, args, { timeout, maxBuffer: 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject(new OmpError(stderr.trim().slice(-1800) || stdout.trim().slice(-1800) || `${program} could not complete the request.`));
      else resolve(stdout.trim());
    });
  });
}

let native: { expires: number; value: Promise<RyokuNativeStatus> } | undefined;
/** Drop the cached shell status, for a test that swapped the commands on PATH. */
export function forgetRyokuNative() { native = undefined; }
export async function ryokuNative(look = false): Promise<RyokuNativeStatus> {
  if (!native || native.expires <= Date.now()) native = { expires: Date.now() + 4000, value: Promise.all([
    installed("ryoku-shell"),
    localCommand("ryoport", ["version"]).then(value => /^v?\d+\.\d+(?:\.\d+)?[\w.-]*$/.test(value) ? value : undefined, () => undefined),
  ]).then(([shell, ryoport]) => ({ shell, ryoport })) };
  const status = await native.value;
  if (!status.shell || !look) return status;
  const reader = fileURLToPath(new URL("./lithic-desktop-json", import.meta.url));
  const output = await localCommand(reader, []).then(value => JSON.parse(value) as RyokuLook, () => undefined);
  return { ...status, look: output };
}

export async function openRyokuSettings(page: unknown) {
  if (!isRyokuPage(page)) throw new OmpError("Choose a Ryoku Settings page.");
  if (!await installed("ryoku-shell")) throw new OmpError("Ryoku Settings is unavailable here.");
  if (page === "ryostore") await openDesktopApp("ryostore-app", []);
  else await localCommand("ryoku-shell", ["hub", "open", page]);
}

export async function openRyoport(name?: string) {
  await openDesktopApp("ryoport", name ? ["--select", `machine:${name}`] : ["--page", "machines"]);
}

export async function openDesktopApp(executable: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, { detached: true, stdio: "ignore" });
    child.once("spawn", () => { child.unref(); resolve(); });
    child.once("error", () => reject(new OmpError("The desktop app could not open.")));
  });
}
