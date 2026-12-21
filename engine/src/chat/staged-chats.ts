import { randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Entry } from "./saved-chats";
import { OmpError } from "../harness/omp/client";
import { engineHome } from "../paths";

const index = join(engineHome, "omp-staged-chats.json");
let cache: Promise<Map<string, Entry>> | undefined;
let pending = Promise.resolve();

export function stagedOmpChats() {
  return cache ??= (async () => {
    const raw: unknown = await readFile(index, "utf8").then(text => JSON.parse(text)).catch(() => []);
    const entries = Array.isArray(raw) ? raw as Entry[] : [];
    const available = await Promise.all(entries.slice(-140).map(async entry => {
      if (!entry || typeof entry.id !== "string" || !/^[a-z0-9][a-z0-9-]{5,89}$/i.test(entry.id) ||
        typeof entry.path !== "string" || !isAbsolute(entry.path) || typeof entry.cwd !== "string" || !isAbsolute(entry.cwd) ||
        typeof entry.title !== "string" || !entry.title || !Number.isFinite(entry.updated)) return;
      // A native transcript replaces the pending record as soon as OMP materializes it.
      if ((await lstat(entry.path).catch(() => undefined))?.isFile()) return;
      return [entry.id, entry] as const;
    }));
    return new Map(available.filter(row => row !== undefined));
  })();
}

function changeStaged(update: (current: Map<string, Entry>) => Map<string, Entry> | undefined | Promise<Map<string, Entry> | undefined>) {
  const task = pending.then(async () => {
    const next = await update(await stagedOmpChats());
    if (!next) return;
    const temporary = `${index}.${randomUUID()}.new`;
    try {
      await writeFile(temporary, JSON.stringify([...next.values()]), { mode: 0o600, flush: true, flag: "wx" });
      await rename(temporary, index);
      cache = Promise.resolve(next);
    } finally { await rm(temporary, { force: true }); }
  });
  pending = task.catch(() => undefined);
  return task;
}

export function updateStagedOmpChat(entry: Entry, action: "sync" | "create" | "draft" | "discard" = "sync") {
  return changeStaged(async current => {
    const prior = current.get(entry.id);
    if (action === "sync" && !prior) return;
    if (action === "draft" && prior) return;
    if (action === "discard" && !prior?.draftOnly) return;
    const next = new Map(current);
    if (action === "discard" || (await lstat(entry.path).catch(() => undefined))?.isFile()) {
      if (!prior) return;
      next.delete(entry.id);
    } else {
      if (!prior && current.size >= 140) throw new OmpError("There are too many unsent conversations. Send an existing draft before creating another.");
      // A deliberately created conversation survives clearing its composer.
      next.set(entry.id, { ...entry, draftOnly: action === "draft" || prior?.draftOnly });
    }
    return next;
  });
}

/** Delete holds the pending record in the chat trash until it expires or comes back. */
export function forgetStagedOmpChat(id: string) {
  return changeStaged(current => current.has(id) ? new Map([...current].filter(([key]) => key !== id)) : undefined);
}

export function retireStagedOmpChats(saved: Entry[]) {
  return changeStaged(current => {
    const persisted = saved.filter(entry => current.get(entry.id)?.path === entry.path);
    if (!persisted.length) return;
    const next = new Map(current);
    for (const entry of persisted) next.delete(entry.id);
    return next;
  });
}
