import { realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

/** The files a chat's activity rows say the bot read or wrote, children included. */
export function touchedFiles(messages: { activity?: { touched?: string; children?: unknown[] }[] }[]) {
  const out = new Set<string>();
  const walk = (rows: { touched?: string; children?: unknown[] }[] | undefined) => {
    for (const row of rows ?? []) {
      if (row.touched) out.add(row.touched);
      walk(row.children as typeof rows);
    }
  };
  for (const message of messages) walk(message.activity);
  return out;
}

/** The real path of a file an answer named: a visible file in the chat's folder, or one the bot itself read or wrote. */
export async function resultFile(folder: string | undefined, file: unknown, touched: ReadonlySet<string> | (() => Promise<ReadonlySet<string>>) = new Set()) {
  if (!folder || typeof file !== "string" || !file.trim() || file.length > 4096 || /[\p{Cc}\p{Cf}]/u.test(file)) return;
  const base = await realpath(folder).catch(() => undefined);
  if (!base) return;
  const visible = (path: string) => {
    const name = relative(base, path);
    return !!name && !name.split(sep).some(part => part.startsWith("."));
  };
  const requested = resolve(base, file);
  const path = await realpath(requested).catch(() => undefined);
  if (!path || !(await stat(path).catch(() => undefined))?.isFile()) return;
  if (visible(requested) && visible(path)) return path;
  // Outside the folder: only a file the bot touched, never a link, never under a dot folder.
  if (!relative(base, requested).startsWith("..")) return;
  // Read lazily: parsing the transcript is only worth it for a file outside the folder.
  const list = typeof touched === "function" ? await touched() : touched;
  if (![...list].some(item => resolve(base, item) === requested)) return;
  const dir = await realpath(dirname(requested)).catch(() => undefined);
  const plain = (name: string) => !name.split(sep).some(part => part.startsWith("."));
  if (dir && path === join(dir, basename(requested)) && plain(path)) return path;
}
