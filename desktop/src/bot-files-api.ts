import type { Bot } from "./model";

export const botMemoryLimit = 12_000;

export function appendBotNote(current: string, note: string) {
  const entry = "- " + note.trim().replaceAll("\n", "\n  ");
  const duplicate = ("\n" + current + "\n").includes("\n" + entry + "\n");
  const next = current + (current && !current.endsWith("\n") ? "\n" : "") + entry + "\n";
  return { next, duplicate, over: next.length > botMemoryLimit };
}

export const botDocuments = ["SOUL.md", "SYSTEM.md", "MEMORY.md"] as const;
export type BotDocumentName = typeof botDocuments[number];
export type BotTurnMode = "chat" | "automation" | "connector";

export interface BotFileEntry {
  name: string;
  path: string;
  directory: boolean;
}
export interface BotFileDocument {
  path: string;
  text: string;
  revision: string;
}
export type BotFilesRequest =
  | { op: "bot-files"; botId: string; path?: string }
  | { op: "bot-file-read" | "bot-file-image"; botId: string; path: string }
  | { op: "bot-file-import"; botId: string; sources: string[] }
  | { op: "bot-document-save"; botId: string; path: BotDocumentName; text: string; revision: string; expectedMemoryUse?: Bot["memoryUse"] }
  | { op: "bot-effective-prompt"; botId: string; mode: BotTurnMode };

export interface BotFilesReply {
  botFiles?: BotFileEntry[];
  botFile?: BotFileDocument;
  botFileImage?: string;
  botFileImport?: { imported: string[]; skipped: string[] };
  botPrompt?: string;
  botDocuments?: Record<BotDocumentName, string>;
  botFileError?: string;
}
