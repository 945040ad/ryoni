export interface UsageTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  tokens: number;
  cost: number;
  calls: number;
}

export interface ChatUsage {
  totals: UsageTotals;
  contextTokens?: number;
  contextLimit?: number;
  beforeCompaction?: number;
}

export interface UsageOverview {
  days: number;
  conversations: number;
  totals: UsageTotals;
  daily: { date: string; tokens: number; cost: number }[];
  providers: { provider: string; totals: UsageTotals }[];
  limited?: boolean;
}

export interface UsageAllowance {
  provider: string;
  label: string;
  account?: string;
  usedPercent?: number;
  resetsAt?: number;
  used?: number;
  limit?: number;
  remaining?: number;
  unit?: string;
}

export type UsageRequest = { op: "usage-overview" } | { op: "usage-allowance"; refresh?: boolean };

export interface UsageReply {
  usageOverview?: UsageOverview;
  usageAllowances?: UsageAllowance[];
}
