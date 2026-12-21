import { randomUUID } from "node:crypto";
import { cp, readFile, lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import type { ProjectChatAccess, Workspace } from "../../../desktop/src/model";
import { chatTrashDays, type OmpThreadState } from "../../../desktop/src/chat/thread-state";
import { chatHarness, putChatRecord, takeChatRecord, type ChatHarness } from "../harness/chat-state";
import { OmpError } from "../harness/omp/client";
import { engineHome } from "../paths";
import type { Entry } from "./saved-chats";

export interface DeletedChat { id: string; title: string; cwd: string; deletedAt: number; own: boolean }
/** What Ryoni keeps beside the transcript, so undo returns the chat as the owner left it. */
export interface ChatRecords { draft?: string; state?: OmpThreadState; access?: ProjectChatAccess; staged?: Entry }
interface Kept extends DeletedChat { record?: ChatHarness; data?: ChatRecords; moved: { name: string; from: string }[] }

const day = 86_400_000;
const root = join(engineHome, "chat-trash");
const hiddenFile = join(engineHome, "hidden-chats.json");
const chatId = /^[a-z0-9][a-z0-9-]{5,89}$/i;
const most = 2000;
let hidden: Promise<string[]> | undefined;
let ids: Promise<Set<string>> | undefined;

/** A chat that is still running, or waiting on the owner, is not safe to take away yet. */
export function deleteBlocker(activity?: { working?: boolean; attention?: boolean }) {
  if (activity?.working) return "Stop this conversation before deleting it.";
  if (activity?.attention) return "Answer what this conversation is waiting for, then delete it.";
}

/** Sessions live in OMP's own folder; a chat Ryoni wrote is only Ryoni's data inside these. */
export function chatDataRoots(sessionRoots: string[]) {
  return [...new Set([...sessionRoots, join(engineHome, "harness")].map(path => path.endsWith(sep) ? path.slice(0, -1) : path))];
}

const inside = (path: string, roots: string[]) => roots.some(root => path === root || path.startsWith(root + sep));
const safe = (path: string) => isAbsolute(path) && resolve(path) === path;
const isFile = async (path: string) => !!(await lstat(path).catch(() => undefined))?.isFile();
const view = ({ id, title, cwd, deletedAt, own }: Kept): DeletedChat => ({ id, title, cwd, deletedAt, own });
const kept = (id: string) => join(root, id);
/** Ryoni writes a chat as <time>_<id>.jsonl, so the name tells an adoption from someone else's file. */
function namedFor(entry: Entry, path: string) {
  const name = basename(path);
  return name === `${entry.id}.jsonl` || name.endsWith(`_${entry.id}.jsonl`);
}

/** Only a chat Ryoni created, that Ryoni can still point at, may have its data moved away. */
export function ryoniWroteChat(entry: Entry, roots: string[]) {
  const record = chatHarness(entry.id);
  return !!record && record.harness !== "omp" && safe(entry.path) && inside(entry.path, roots) && namedFor(entry, entry.path);
}

async function moveInto(from: string, to: string) {
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  try { await rename(from, to); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await rm(from, { recursive: true, force: true });
  }
}

async function moveToTrash(entry: Entry) {
  const dir = kept(entry.id);
  const moved: { name: string; from: string }[] = [];
  const children = entry.path.replace(/\.jsonl$/, "");
  if (await isFile(entry.path)) { await moveInto(entry.path, join(dir, "chat.jsonl")); moved.push({ name: "chat.jsonl", from: entry.path }); }
  if (moved.length && (await lstat(children).catch(() => undefined))?.isDirectory() && inside(children, [dirname(entry.path)])) {
    await moveInto(children, join(dir, "children"));
    moved.push({ name: "children", from: children });
  }
  for (const [harness, native] of Object.entries(chatHarness(entry.id)?.native ?? {})) {
    const file = native?.file;
    const extension = /^[.][a-z0-9]{1,8}$/i.test(extname(file ?? "")) ? extname(file!) : ".file";
    if (!file || !safe(file) || !inside(file, [engineHome]) || !(await isFile(file))) continue;
    await moveInto(file, join(dir, "native", harness + extension));
    moved.push({ name: join("native", harness + extension), from: file });
  }
  return moved;
}

async function readKept(id: string): Promise<Kept | undefined> {
  if (!chatId.test(id)) return;
  const value = await readFile(join(kept(id), "manifest.json"), "utf8").then(text => JSON.parse(text) as Kept).catch(() => undefined);
  if (!value || value.id !== id || !Number.isSafeInteger(value.deletedAt) || !Array.isArray(value.moved)) return;
  return { ...value, own: value.own === true, moved: value.moved.filter(item => typeof item?.from === "string" && safe(item.from)) };
}

function readHidden() {
  return hidden ??= readFile(hiddenFile, "utf8")
    .then(text => (JSON.parse(text) as unknown[]).filter((id): id is string => typeof id === "string" && chatId.test(id)).slice(-most))
    .catch(() => [] as string[]);
}

async function changeHidden(change: (ids: string[]) => string[]) {
  const next = change(await readHidden());
  const temporary = `${hiddenFile}.${randomUUID()}.new`;
  await writeFile(temporary, JSON.stringify(next.slice(-most)), { mode: 0o600, flag: "wx" });
  await rename(temporary, hiddenFile);
  hidden = Promise.resolve(next.slice(-most));
}

function changed() { ids = undefined; }

async function purge(id: string) {
  await rm(kept(id), { recursive: true, force: true });
  changed();
}

/** Deletions older than the window are gone, so the kept data cannot pile up forever. */
async function sweep() {
  for (const row of await rows()) if (row.deletedAt < Date.now() - chatTrashDays * day) await purge(row.id);
}

async function rows() {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(entries.filter(entry => entry.isDirectory() && chatId.test(entry.name)).map(entry => readKept(entry.name)));
  return found.filter((row): row is Kept => !!row).sort((left, right) => right.deletedAt - left.deletedAt);
}

export async function deletedChats(): Promise<DeletedChat[]> {
  await sweep();
  return (await rows()).map(view);
}

export async function deleteStoredChat(entry: Entry, roots: string[], data: ChatRecords): Promise<DeletedChat> {
  if (!entry || typeof entry.id !== "string" || !chatId.test(entry.id) || typeof entry.title !== "string") {
    throw new OmpError("This chat is unavailable.");
  }
  const own = ryoniWroteChat(entry, roots);
  const dir = kept(entry.id);
  const deletedAt = Date.now();
  await rm(dir, { recursive: true, force: true });
  const moved = own ? await moveToTrash(entry) : [];
  const record = own ? takeChatRecord(entry.id) : undefined;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, "manifest.json"), JSON.stringify({ id: entry.id, title: entry.title, cwd: entry.cwd, deletedAt, own, record, data, moved }),
    { mode: 0o600 });
  if (!own) await changeHidden(current => [...new Set([...current, entry.id])]);
  changed();
  return { id: entry.id, title: entry.title, cwd: entry.cwd, deletedAt, own };
}

export async function restoreStoredChat(id: string): Promise<{ chat: DeletedChat; data: ChatRecords } | undefined> {
  const record = await readKept(id);
  if (!record) return;
  // A file the owner made again is newer than the trash copy, so it is left alone.
  for (const item of record.moved) {
    if (!inside(join(kept(id), item.name), [root]) || await lstat(item.from).catch(() => undefined)) continue;
    await moveInto(join(kept(id), item.name), item.from);
  }
  if (record.record) await putChatRecord(id, record.record);
  await rm(kept(id), { recursive: true, force: true });
  await changeHidden(current => current.filter(item => item !== id));
  changed();
  return { chat: view(record), data: record.data ?? {} };
}

/** Delete now: the kept data goes, a chat that was only hidden stays out of the list. */
export async function purgeStoredChat(id: string) {
  if (!chatId.test(id)) throw new OmpError("This chat is unavailable.");
  await purge(id);
}

/** Chats the list must not show, whether their files are kept or only their record was hidden. */
export function trashedChatIds() {
  return ids ??= (async () => new Set([...(await rows()).map(row => row.id), ...(await readHidden())]))();
}

export function withoutChatRecords(workspace: Workspace, id: string): { next: Workspace; data: ChatRecords } {
  const next = { ...workspace };
  const data: ChatRecords = {};
  const draft = workspace.ompDrafts?.[id];
  if (draft !== undefined) { data.draft = draft; next.ompDrafts = Object.fromEntries(Object.entries(workspace.ompDrafts ?? {}).filter(([key]) => key !== id)); }
  const state = workspace.ompThreadStates?.[id];
  if (state) { data.state = state; next.ompThreadStates = Object.fromEntries(Object.entries(workspace.ompThreadStates ?? {}).filter(([key]) => key !== id)); }
  const access = workspace.ompChatAccess?.[id];
  if (access) { data.access = access; next.ompChatAccess = Object.fromEntries(Object.entries(workspace.ompChatAccess ?? {}).filter(([key]) => key !== id)); }
  return { next, data };
}

export function withChatRecords(workspace: Workspace, id: string, data: ChatRecords): Workspace {
  const next = { ...workspace };
  if (data.draft !== undefined) next.ompDrafts = { ...workspace.ompDrafts, [id]: data.draft };
  if (data.state) next.ompThreadStates = { ...workspace.ompThreadStates, [id]: data.state };
  if (data.access) next.ompChatAccess = { ...workspace.ompChatAccess, [id]: data.access };
  return next;
}
