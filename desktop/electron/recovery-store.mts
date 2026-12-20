import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const limits = { view: 512, draft: 150_000, side: 150_000, positions: 1024, media: 5_400_000 } as const;

export function desktopRecovery(key: unknown, value?: unknown, environment?: string): string | null | boolean {
  if (typeof key !== "string") return false;
  const name = /^(view)$|^(draft|side|positions|media)\.(?:omp|bot|task)-[a-z0-9:-]{1,105}$/i.exec(key);
  if (!name) return false;
  const limit = limits[(name[1] ?? name[2]) as keyof typeof limits];
  const directory = join(app.getPath("userData"), "recovery", environment ?? "");
  const path = join(directory, key);
  try {
    if (value === undefined) return readFileSync(path, "utf8");
    if (value === null) {
      rmSync(path, { force: true });
      return true;
    }
    if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > limit) return false;
    mkdirSync(directory, { mode: 0o700, recursive: true });
    // Chromium batches localStorage writes. A rename commits the draft before acknowledging the edit.
    const staging = path + ".new";
    writeFileSync(staging, value, { mode: 0o600 });
    renameSync(staging, path);
    return true;
  } catch {
    return value === undefined ? null : false;
  }
}
