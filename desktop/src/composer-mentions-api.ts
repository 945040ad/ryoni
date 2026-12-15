export type ComposerMentionKind = "bot" | "chat" | "folder" | "file";

export interface ComposerMentionRef {
  kind: ComposerMentionKind;
  id: string;
  botId?: string;
}

export interface ComposerMentionOption extends ComposerMentionRef {
  label: string;
  detail?: string;
}

export interface SharedChat { kind: "project" | "bot"; id: string }

export type ComposerMentionScope = { chatId: string } | { botId: string } | { cwd: string | null };
export type ComposerMentionRequest = { op: "mention-search"; scope: ComposerMentionScope; query: string };
export type ComposerMentionReply = { mentionOptions: ComposerMentionOption[] };
