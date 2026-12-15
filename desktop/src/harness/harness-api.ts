export const harnessIds = ["omp", "ryoni", "claude", "codex", "opencode", "pi", "little-coder"] as const;
export type HarnessId = typeof harnessIds[number];

export const harnessNames: Record<HarnessId, string> = {
  omp: "OMP", ryoni: "Ryoni", claude: "Claude Code", codex: "Codex", opencode: "OpenCode", pi: "Pi", "little-coder": "little-coder",
};

export const ryoniProviders = {
  openai: "OpenAI", anthropic: "Anthropic", google: "Google", openrouter: "OpenRouter",
  mistral: "Mistral", deepseek: "DeepSeek", charm: "Charm Hyper", local: "Local server",
} as const;
export type RyoniProvider = keyof typeof ryoniProviders;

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
  connections?: RyoniProvider[];
  models: HarnessModel[];
  problem?: string;
  enabled: boolean;
  checkedAt: number;
  install?: string;
  signIn?: string;
}

export type HarnessRequest =
  | { op: "harnesses"; refresh?: boolean }
  | { op: "harness-connect"; id: "ryoni"; provider: RyoniProvider; apiKey?: string; baseUrl?: string; model?: string; contextWindow?: number }
  | { op: "harness-disconnect"; id: "ryoni"; provider: RyoniProvider }
  | { op: "harness-enable"; id: HarnessId; enabled: boolean }
  | { op: "harness-default"; id: HarnessId }
  | { op: "harness-install"; id: HarnessId };

export interface HarnessReply {
  harnesses?: HarnessStatus[];
  defaultHarness?: HarnessId;
}
