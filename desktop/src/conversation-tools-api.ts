import type { ProjectTool } from "./agent-vault-api";

export interface ConversationApproval {
  id: string;
  vault?: boolean;
  projectTool?: ProjectTool & { method: string; endpoint: string; header: string; arguments?: string };
  action: "vault" | "team" | "configure" | "read" | "create" | "rename" | "draft" | "send" | "settle" | "snooze" | "wake" | "schedule" | "hire" | "assign" | "tool" | "connector-access" | "ryoport" | "ryoport-view" | "ryoku-desktop";
  origin: { id: string; title: string; kind: "project" | "bot"; fullAccess?: boolean };
  target: string;
  detail?: string;
}

export type ConversationToolsRequest =
  | { op: "conversation-approval"; approvalId: string; allow: boolean }
  | { op: "omp-chat-draft"; chatId: string; text: string };

export interface ConversationToolsReply {
  conversationApprovals?: ConversationApproval[];
}
