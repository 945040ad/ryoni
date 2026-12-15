import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import { OmpError } from "../omp/client";

// Ryoni's own sign-ins (Claude, ChatGPT), apart from the pi TUI's: a private
// file the model runtime reads and refreshes. One engine owns it, so a queue
// keeps two refreshes from writing over each other.
export function fileCredentials(file: string): CredentialStore {
  let queue: Promise<unknown> = Promise.resolve();
  const load = (): Record<string, Credential> => {
    try { return JSON.parse(readFileSync(file, "utf8")); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw new OmpError("Ryoni could not read its sign-ins. Check the file's permissions.");
    }
  };
  const save = (all: Record<string, Credential>) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + "." + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
      renameSync(tmp, file);
    } finally { rmSync(tmp, { force: true }); }
  };
  const modify: CredentialStore["modify"] = (id, fn) => {
    const run = queue.then(async () => {
      const all = load();
      const next = await fn(all[id]);
      if (next === undefined) delete all[id];
      else all[id] = next;
      save(all);
      return next;
    });
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    read: async id => load()[id],
    list: async () => Object.entries(load()).map(([providerId, credential]) => ({ providerId, type: credential.type })),
    modify,
    delete: async id => { await modify(id, async () => undefined); },
  };
}
