export type RyokuAgentAccess = "read" | "change" | "confirm";

export interface RyokuAgentOperation {
  id: string;
  label: string;
  access: RyokuAgentAccess;
  source?: "wm" | "desktop";
  hint?: string;
  arguments: { name: string; type: string; choices?: string[] }[];
}

export interface RyokuAgentManifest {
  version: 1;
  live: boolean;
  provider?: string;
  capabilities?: string[];
  operations: RyokuAgentOperation[];
}

export interface RyokuAgentInfo {
  manifest: RyokuAgentManifest;
  prompt: string;
}

export interface RyokuReferenceCommand {
  id: string;
  group: string;
  title: string;
  command: string;
  description: string;
  tool: string;
  level?: string;
  requires?: string;
  editions?: string[];
  compositors?: string[];
  tags?: string[];
  privileged?: boolean;
  danger?: boolean;
}

export interface RyokuCommandReference {
  groups: { id: string; label: string }[];
  commands: RyokuReferenceCommand[];
  total: number;
}

export type RyokuAgentRequest = { op: "ryoku-agent-info" } | { op: "ryoku-agent-reference" };

export interface RyokuAgentReply {
  ryokuAgentInfo?: RyokuAgentInfo;
  ryokuCommandReference?: RyokuCommandReference;
}
