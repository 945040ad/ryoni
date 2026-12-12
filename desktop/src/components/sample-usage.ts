import type { ProwlSnapshot } from "../prowl-api";
import type { UsageAllowance, UsageOverview } from "../usage-api";

// An opt-in, in-memory preview for an empty dashboard. Never write into the engine.
export function sampleUsage() {
  const days = [18, 29, 13, 9, 36, 24, 47, 32, 17, 6, 22, 38, 60, 23, 27, 31, 11, 25, 54, 44, 28, 15, 7, 16, 32, 68, 47, 52, 37, 24];
  const daily = days.map((value, i) => {
    const day = new Date();
    day.setDate(day.getDate() + i + 1 - days.length);
    return { date: day.toISOString().slice(0, 10), tokens: value * 1000, cost: value * .012 };
  });
  const total = days.reduce((sum, count) => sum + count, 0);
  const totals = (count: number) => ({ tokens: count * 1000, cost: count * .012, calls: count, input: count * 760,
    output: count * 240, cacheRead: 0, cacheWrite: 0 });
  const overview: UsageOverview = { days: days.length, conversations: 24, daily, totals: totals(total),
    providers: [{ provider: "openai", totals: totals(total - 282) }, { provider: "anthropic", totals: totals(282) }] };
  const allowances: UsageAllowance[] = [{ provider: "openai", label: "Weekly usage", usedPercent: 32 },
    { provider: "anthropic", label: "Session", usedPercent: 52 }];
  const prowl: ProwlSnapshot = { version: "sample", projects: ["Atlas", "Marina", "Studio"].map((name, index) => ({
    name, indexed: true, available: true, path: name, queries: 80 + index * 42, savedTokens: 82400 + index * 34000, answerTokens: 22000,
  })) };
  return { overview, allowances, prowl };
}
