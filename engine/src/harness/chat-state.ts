import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { harnessIds, isHarness, type HarnessId } from "../../../desktop/src/harness/harness-api";
import type { OmpChatModel } from "../../../desktop/src/chat/chat-api";
import { engineHome } from "../paths";

/** A harness's own session for a chat, and the last line of the chat it has seen. */
export interface NativeSession { id: string; file?: string; upTo: string | null }
export interface ChatHarness { harness: HarnessId; model?: OmpChatModel; effort?: string; native?: Partial<Record<HarnessId, NativeSession>>; used: number }
interface Saved { default?: HarnessId; off?: HarnessId[]; chats: Record<string, ChatHarness> }

const file = join(engineHome, "harnesses.json");
// ponytail: one small JSON file, a table of its own if people keep thousands of switched chats.
const most = 3000;
let saved: Saved = load();
let writing = Promise.resolve();

function load(): Saved {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Saved;
    const chats = Object.fromEntries(Object.entries(value.chats ?? {}).filter(([, row]) => isHarness(row?.harness)));
    return { default: isHarness(value.default) ? value.default : undefined, off: value.off?.filter(isHarness), chats };
  } catch { return { chats: {} }; }
}

function save() {
  const rows = Object.entries(saved.chats);
  if (rows.length > most) saved.chats = Object.fromEntries(rows.sort(([, a], [, b]) => b.used - a.used).slice(0, most));
  const data = JSON.stringify(saved);
  return writing = writing.then(async () => {
    const temporary = `${file}.${randomUUID()}.new`;
    await writeFile(temporary, data, { mode: 0o600, flag: "wx" });
    await rename(temporary, file);
  }).catch(() => console.warn("Ryoni could not save which harness each chat uses."));
}

export const defaultHarness = (): HarnessId => saved.default ?? "omp";
/** What other harnesses keep on disk about a chat. OpenCode has a database instead, which nothing here reads. */
export const nativeFiles = (chatId: string) => Object.values(saved.chats[chatId]?.native ?? {}).flatMap(native => native?.file ?? []);
export const harnessOff = (id: HarnessId) => !!saved.off?.includes(id);
export const chatHarness = (chatId: string): ChatHarness | undefined => saved.chats[chatId];
export const harnessOf = (chatId: string): HarnessId => saved.chats[chatId]?.harness ?? "omp";

export function setDefaultHarness(id: HarnessId) { saved = { ...saved, default: id, off: saved.off?.filter(item => item !== id) }; return save(); }
export function setHarnessOff(id: HarnessId, off: boolean) {
  const rest = harnessIds.filter(item => item !== id && saved.off?.includes(item));
  saved = { ...saved, off: off ? [...rest, id] : rest, default: off && saved.default === id ? undefined : saved.default };
  return save();
}

export function updateChatHarness(chatId: string, change: Partial<Omit<ChatHarness, "used">>) {
  const previous = saved.chats[chatId];
  saved.chats[chatId] = { ...previous, ...change, harness: change.harness ?? previous?.harness ?? "omp", native: { ...previous?.native, ...change.native }, used: Date.now() };
  return save();
}

/** Keeps a harness's session for a chat. A fork starts with the model its chat uses now, not the one it was opened with. */
export function rememberNative(from: string, chatId: string, harness: HarnessId, native: NativeSession | undefined) {
  const now = saved.chats[from];
  return updateChatHarness(chatId, { harness, model: now?.model, effort: now?.effort, native: { [harness]: native } });
}
