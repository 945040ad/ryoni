import { randomBytes, randomUUID } from "node:crypto";
import { appendFile, lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseMasked } from "../secret-mask";
import { record } from "./adapter";

/** One line of a chat. Every harness writes the same file, in the format OMP uses for its own sessions, so OMP can open a
 *  chat that Codex or Claude Code worked in and find everything there. */
export interface ChatEntry { id: string; parentId: string | null; type: string; timestamp: string; message?: Record<string, unknown>; [key: string]: unknown }

export const newEntryId = () => randomBytes(4).toString("hex");

export async function readChat(path: string) {
  const entries = new Map<string, ChatEntry>();
  let header: Record<string, unknown> | undefined, leaf: string | null = null;
  const content = await readFile(path, "utf8").catch(error => { if (error.code === "ENOENT") return ""; throw error; });
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    let value: Record<string, unknown>;
    try { value = record(parseMasked(line)); } catch { continue; }
    if (value.type === "session") { header ??= value; continue; }
    if (typeof value.id !== "string") continue;
    entries.set(value.id, value as ChatEntry);
    leaf = value.id;
  }
  return { header, entries, leaf, branch: branchTo(entries, leaf) };
}

export function branchTo(entries: ReadonlyMap<string, ChatEntry>, leaf: string | null) {
  const branch: ChatEntry[] = [], seen = new Set<string>();
  for (let id = leaf; id && !seen.has(id);) {
    seen.add(id);
    const entry = entries.get(id);
    if (!entry) break;
    branch.push(entry);
    id = entry.parentId;
  }
  return branch.reverse();
}

/** Appends to a chat, creating it on the first message. Only one harness holds a chat at a time. */
export class ChatWriter {
  private leaf: string | null = null;
  private ready?: Promise<void>;
  private queue = Promise.resolve();
  constructor(readonly path: string, private readonly session: { id: string; cwd: string; title?: string; parent?: string }) {}

  /** Materialize a titled conversation even when its first turn belongs to a bot. */
  open() {
    return this.ready ??= (async () => {
      if ((await lstat(this.path).catch(() => undefined))?.isFile()) { this.leaf = (await readChat(this.path)).leaf; return; }
      await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
      await appendFile(this.path, `${JSON.stringify({ type: "session", version: 3, id: this.session.id, timestamp: new Date().toISOString(), cwd: this.session.cwd,
        ...(this.session.title ? { title: this.session.title, titleSource: "user" } : {}),
        ...(this.session.parent ? { parentSession: this.session.parent, forkTrigger: "fork" } : {}) })}\n`, { mode: 0o600 });
    })();
  }

  append(type: string, fields: Record<string, unknown>, parent?: string | null) {
    const task = this.queue.then(async () => {
      await this.open();
      const entry = { type, ...fields, id: newEntryId(), parentId: parent === undefined ? this.leaf : parent, timestamp: new Date().toISOString() };
      // Through the same filter as reading, so a secret the agent printed is never written down.
      const line = JSON.stringify(parseMasked(JSON.stringify(entry)));
      await appendFile(this.path, `${line}\n`, { mode: 0o600 });
      this.leaf = entry.id;
      return entry.id;
    });
    this.queue = task.then(() => undefined, () => undefined);
    return task;
  }

  message(message: Record<string, unknown>) { return this.append("message", { message }); }
  /** Goes back to an earlier point. What came after stays in the file, as a branch nobody follows. */
  moveTo(parent: string | null) { return this.append("custom", { customType: "ryoni-moved" }, parent); }
  async exists() { return !!(await lstat(this.path).catch(() => undefined))?.isFile(); }
  settled() { return this.queue; }
}

/** A copy of a chat up to one point, under a new ID. */
export async function copyChat(from: string, to: string, header: { id: string; cwd: string; title?: string }, upTo: string | null) {
  const { entries } = await readChat(from);
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  const lines = [{ type: "session", version: 3, id: header.id, timestamp: new Date().toISOString(), cwd: header.cwd, title: header.title, parentSession: from, forkTrigger: "fork" },
    ...branchTo(entries, upTo)];
  await writeFile(to, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`, { mode: 0o600, flag: "wx" });
}

/** The title sits at the top, so a list of chats reads it without opening the rest. OMP keeps its own in a padded line
 *  above that and writes over it in place, so that line has to stay exactly as long. */
export async function renameChat(path: string, title: string) {
  const content = await readFile(path, "utf8").catch(() => undefined);
  if (content === undefined) return;
  const lines = content.split("\n"), at = lines.findIndex(line => /^\{\s*"type"\s*:\s*"session"/.test(line));
  if (at < 0) return;
  lines[at] = JSON.stringify({ ...JSON.parse(lines[at]), title, titleSource: "user" });
  const slot = lines.findIndex(line => line.startsWith('{"type":"title"'));
  if (slot >= 0) {
    const line = (shown: string, pad = "") => JSON.stringify({ ...JSON.parse(lines[slot]), title: shown, updatedAt: new Date().toISOString(), pad });
    const size = Buffer.byteLength(lines[slot]);
    let shown = title;
    while (shown && Buffer.byteLength(line(shown)) > size) shown = shown.slice(0, -1);
    lines[slot] = line(shown, " ".repeat(Math.max(0, size - Buffer.byteLength(line(shown)))));
  }
  const temporary = `${path}.${newEntryId()}.new`;
  await writeFile(temporary, lines.join("\n"), { mode: 0o600, flag: "wx", flush: true });
  await rename(temporary, path);
}

export const newChatId = randomUUID;
