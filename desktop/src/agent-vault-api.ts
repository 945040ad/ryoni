import type { BotAppConnection } from "./connector-app-api";

export interface ProjectTool {
  directory: string;
  command: string;
  variable: string;
  mcpTool?: string;
}

export interface VaultSource {
  id: string;
  name: string;
  kind: "composio" | "api" | "project";
  storage: "local" | "infisical";
  endpoint?: string;
  method?: "GET" | "POST";
  auth?: "bearer" | "x-api-key";
  proxy?: string;
  project?: ProjectTool;
  sessionExpiresAt?: number;
  verifiedAt?: number;
}

export type VaultInput = Omit<VaultSource, "id" | "verifiedAt"> & { secret: string; ca?: string };

export interface VaultEvent {
  at: number;
  resource: string;
  action: string;
  actor: string;
  outcome: "allowed" | "denied" | "failed" | "changed" | "unconfirmed";
}

export interface VaultState {
  status: "new" | "locked" | "open";
  expiresAt?: number;
  sources: VaultSource[];
  apps: BotAppConnection[];
  events: VaultEvent[];
  previousKeys: number;
  variables?: string[];
  discoveredTools?: string[];
}

export type VaultRequest =
  | { action: "status" | "lock" | "import" }
  | { action: "create" | "unlock"; passphrase: string }
  | { action: "save"; input: VaultInput }
  | { action: "schema"; directory: string }
  | { action: "discover"; project: ProjectTool }
  | { action: "check"; id: string }
  | { action: "rotate"; id: string; secret: string; sessionExpiresAt?: number }
  | { action: "remove"; id: string }
  | { action: "revoke"; id: string };
