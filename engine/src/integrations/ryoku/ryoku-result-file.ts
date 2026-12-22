import { realpath, stat } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { OmpError } from "../../harness/omp/client";
import { installed, openDesktopApp } from "../../commands";
import { ryokuHere } from "./ryoku-native";

export async function ryokuResultFile(folder: string | undefined, file: unknown, action: unknown) {
  if (action !== "check" && action !== "files" && action !== "editor") throw new OmpError("Choose Files or Editor.");
  if (!folder || typeof file !== "string" || !file.trim() || file.length > 4096 || /[\p{Cc}\p{Cf}]/u.test(file)
    || !await ryokuHere() || !await installed("ryoku-app")) return false;
  const base = await realpath(folder).catch(() => undefined);
  if (!base) return false;
  const visible = (path: string) => {
    const name = relative(base, path);
    return !!name && !name.split(sep).some(part => part.startsWith("."));
  };
  const requested = resolve(base, file);
  if (!visible(requested)) return false;
  const path = await realpath(requested).catch(() => undefined);
  if (!path || !visible(path) || !(await stat(path).catch(() => undefined))?.isFile()) return false;
  if (action !== "check") await openDesktopApp("ryoku-app", [action, "--", action === "files" ? dirname(path) : path]);
  return true;
}
