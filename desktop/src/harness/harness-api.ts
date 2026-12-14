export const harnessIds = ["omp", "claude", "codex", "opencode", "pi", "little-coder"] as const;
export type HarnessId = typeof harnessIds[number];

export const harnessNames: Record<HarnessId, string> = {
  omp: "OMP", claude: "Claude Code", codex: "Codex", opencode: "OpenCode", pi: "Pi", "little-coder": "little-coder",
};

export const isHarness = (value: unknown): value is HarnessId => harnessIds.includes(value as HarnessId);

export interface HarnessModel {
  provider: string;
  id: string;
  name?: string;
  efforts?: string[];
  effort?: string;
  default?: boolean;
  context?: number;
}

export interface HarnessStatus {
  id: HarnessId;
  installed: boolean;
  version?: string;
  /** undefined means the program does not say. */
  signedIn?: boolean;
  account?: string;
  models: HarnessModel[];
  problem?: string;
  enabled: boolean;
  checkedAt: number;
  install?: string;
  signIn?: string;
}

export type HarnessRequest =
  | { op: "harnesses"; refresh?: boolean }
  | { op: "harness-enable"; id: HarnessId; enabled: boolean }
  | { op: "harness-default"; id: HarnessId }
  | { op: "harness-install"; id: HarnessId };

export interface HarnessReply {
  harnesses?: HarnessStatus[];
  defaultHarness?: HarnessId;
}
