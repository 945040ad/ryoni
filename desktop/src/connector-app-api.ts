import type { VaultRequest, VaultState } from "./agent-vault-api";

export type BotAppRoute = "vault" | "vendor" | "google" | "composio" | "custom" | "manifest";

export type ConnectorTarget = { kind: "project"; chatId?: string; cwd?: string } | { kind: "bot"; id: string };

export interface ConnectorManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  url: string;
  description?: string;
  tools?: string[];
}

export function parseConnectorManifest(value: unknown): ConnectorManifest | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { schemaVersion, id, name, url, description, tools } = value as Partial<ConnectorManifest>;
  if (schemaVersion !== 1 || typeof id !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(id) ||
    typeof name !== "string" || !name.trim() || name.length > 80 || typeof url !== "string" || url.length > 2048 ||
    (description !== undefined && (typeof description !== "string" || description.length > 500)) ||
    (tools !== undefined && (!Array.isArray(tools) || !tools.length || tools.length > 200 ||
      !tools.every(tool => typeof tool === "string" && /^[\w./:-]{1,160}$/.test(tool))))) return;
  return { schemaVersion, id, name: name.trim(), url, description, tools: tools && [...new Set(tools)] };
}

export interface ConnectorToolInfo {
  name: string;
  title?: string;
  description?: string;
}

export interface BotAppConnection {
  id: string;
  app: string;
  name: string;
  route: BotAppRoute;
  host: string;
  toolCount: number;
  vaultId?: string;
  projectPath?: string;
  reconnect?: boolean;
  enabled: boolean;
  projectAccess: boolean;
  chatIds?: string[];
  botIds: string[];
  checkedAt?: number;
  lastUsedAt?: number;
  manifest?: Omit<ConnectorManifest, "url">;
}

export interface BotAppSetup {
  route: BotAppRoute;
  app: string;
  name?: string;
  url?: string;
  site?: string;
  token?: string;
  clientId?: string;
  clientSecret?: string;
  manifest?: ConnectorManifest;
  replaceId?: string;
  vaultId?: string;
}

export interface BotAppFlow {
  id: string;
  stage: "connecting" | "browser" | "connected" | "failed";
  browserUrl?: string;
  connectionId?: string;
  error?: string;
}

export type BotAppsRequest =
  | { op: "agent-vault"; request: VaultRequest }
  | { op: "bot-apps-list"; botId?: string }
  | { op: "bot-apps-connect"; botId?: string; setup: BotAppSetup }
  | { op: "bot-apps-status" | "bot-apps-cancel"; botId?: string; flowId: string }
  | { op: "bot-apps-search"; botId?: string; vaultId: string; query: string }
  | { op: "bot-apps-disconnect"; botId?: string; connectionId: string }
  | { op: "bot-apps-access"; connectionId: string; target: ConnectorTarget; enabled: boolean }
  | { op: "bot-apps-enabled"; connectionId: string; enabled: boolean }
  | { op: "bot-apps-tools"; connectionId: string };

export interface BotAppsReply {
  vault?: VaultState;
  botApps?: BotAppConnection[];
  botAppFlow?: BotAppFlow;
  botAppError?: string;
  connectorTools?: ConnectorToolInfo[];
  connectorSearch?: { slug: string; name: string }[];
}
