export const harnessIds = ["omp", "ryoni", "claude", "codex", "opencode", "pi", "little-coder"] as const;
export type HarnessId = typeof harnessIds[number];

export const harnessNames: Record<HarnessId, string> = {
  omp: "OMP", ryoni: "Ryoni", claude: "Claude Code", codex: "Codex", opencode: "OpenCode", pi: "Pi", "little-coder": "little-coder",
};

// what the plan behind the Ember provider gives, for people who have no plan yet
export const emberPlanPage = "https://ai.ryoku.dev/pricing";
export const ryoniProviders = {
  pool: "Model pool", ember: "Ryoku Ember", openai: "OpenAI", anthropic: "Anthropic", google: "Google", openrouter: "OpenRouter",
  mistral: "Mistral", deepseek: "DeepSeek", charm: "Charm Hyper", "openai-codex": "ChatGPT (Codex)", local: "Local server",
} as const;
// subscriptions signed in from Settings instead of an API key
export const signInProviders: Partial<Record<string, string>> = { anthropic: "Sign in with Claude", openai: "Sign in with ChatGPT" };
export interface SignIn { provider: string; state: "waiting" | "done" | "failed"; url?: string; needsCode?: boolean; message?: string }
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
  | { op: "harness-signin"; id: "ryoni"; provider: RyoniProvider }
  | { op: "harness-signin-status"; id: "ryoni"; provider: RyoniProvider }
  | { op: "harness-signin-code"; id: "ryoni"; provider: RyoniProvider; code: string }
  | { op: "harness-enable"; id: HarnessId; enabled: boolean }
  | { op: "harness-default"; id: HarnessId }
  | { op: "harness-install"; id: HarnessId };

export interface HarnessReply {
  harnesses?: HarnessStatus[];
  defaultHarness?: HarnessId;
  signin?: SignIn;
}
