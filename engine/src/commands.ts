import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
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

export async function openDesktopApp(executable: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, { detached: true, stdio: "ignore" });
    child.once("spawn", () => { child.unref(); resolve(); });
    child.once("error", () => reject(new OmpError("The desktop app could not open.")));
  });
}
