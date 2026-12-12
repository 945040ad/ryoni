export interface ProwlProject {
  path: string;
  name: string;
  available: boolean;
  indexed: boolean;
  countersUnavailable?: boolean;
  lastIndex?: number;
  queries: number;
  savedTokens: number;
  answerTokens: number;
  policy?: { memory: boolean; sensitive: boolean; shared: boolean; excluded: boolean };
}

export interface ProwlIndexDetails {
  files: number;
  symbols: number;
  edges: number;
  resources: number;
  embedded: number;
  chunks: number;
}

export interface ProwlSnapshot {
  version?: string;
  projects: ProwlProject[];
  incomplete?: boolean;
}

export type ProwlGroup = "Code" | "Git & review" | "Docs & knowledge" | "Memory & artifacts" | "Models & setup";
export interface ProwlField {
  key: string;
  label: string;
  kind?: "text" | "body" | "check" | "folder";
  optional?: boolean;
  choices?: { value: string; label: string }[];
}
export interface ProwlOperation {
  id: string;
  label: string;
  group: ProwlGroup;
  fields: ProwlField[];
  project?: boolean;
  confirm?: string;
}

export type ProwlRequest =
  | { op: "prowl-overview"; refresh?: boolean }
  | { op: "prowl-index-details"; project: string }
  | { op: "prowl-catalog" }
  | { op: "prowl-job"; id: string; cancel?: boolean }
  | { op: "prowl-run"; action: string; project?: string; values?: Record<string, string | boolean>; confirmed?: boolean };

export interface ProwlReply {
  prowlOverview?: ProwlSnapshot;
  prowlIndexDetails?: ProwlIndexDetails;
  prowlCatalog?: { operations: ProwlOperation[]; commands: string };
  prowlJob?: { id: string; pending: boolean; error?: string };
  prowlResult?: { output: string; directory?: string; truncated?: boolean };
}
