import { realpath, stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

/** The real path of a file an answer named, when it is a visible file inside the chat's own folder. */
export async function resultFile(folder: string | undefined, file: unknown) {
  if (!folder || typeof file !== "string" || !file.trim() || file.length > 4096 || /[\p{Cc}\p{Cf}]/u.test(file)) return;
  const base = await realpath(folder).catch(() => undefined);
  if (!base) return;
  const visible = (path: string) => {
    const name = relative(base, path);
    return !!name && !name.split(sep).some(part => part.startsWith("."));
  };
  const requested = resolve(base, file);
  if (!visible(requested)) return;
  const path = await realpath(requested).catch(() => undefined);
  if (path && visible(path) && (await stat(path).catch(() => undefined))?.isFile()) return path;
}
