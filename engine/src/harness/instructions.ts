import { spawn, type SpawnOptionsWithoutStdio } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const promptFlags = new Set(["--system-prompt", "--append-system-prompt", "--system-prompt-file", "--append-system-prompt-file"]);

/** A bot's notes must stay out of process listings. Keep its private file only for this child, including reloads. */
export function spawnHarness(command: string, args: string[], options: SpawnOptionsWithoutStdio) {
  if (!args.some(arg => promptFlags.has(arg))) return spawn(command, args, options);
  const folder = mkdtempSync(join(tmpdir(), "ryoni-prompt-"));
  const cleanup = () => {
    try { rmSync(folder, { recursive: true, force: true }); }
    catch { console.warn("Ryoni could not remove a temporary prompt file."); }
  };
  try {
    const flags = args.map((arg, index) => {
      if (!promptFlags.has(args[index - 1])) return arg;
      const path = join(folder, `${index}.md`);
      writeFileSync(path, arg, { mode: 0o600, flag: "wx" });
      return path;
    });
    const child = spawn(command, flags, options);
    child.once("close", cleanup);
    return child;
  } catch (error) {
    cleanup();
    throw error;
  }
}
