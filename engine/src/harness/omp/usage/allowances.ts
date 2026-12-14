import { ompEnvironment } from "../environment";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { UsageAllowance } from "../../../../../desktop/src/usage-api";
import { engineHome } from "../../../paths";

const exec = promisify(execFile);
const record = (value: unknown) => value && typeof value === "object" ? value as Record<string, unknown> : {};
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const text = (value: unknown) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) : "";
let checked = 0;
let cached: UsageAllowance[] = [];
let pending: Promise<UsageAllowance[]> | undefined;

async function fetchAllowances(): Promise<UsageAllowance[]> {
  // The default usage action reads reports. The reset and invalidate subcommands mutate provider or OMP state.
  const { stdout } = await exec("omp", ["usage", "--json", "--redact", "--no-extensions"], {
    cwd: engineHome, timeout: 8_000, maxBuffer: 4 * 1024 * 1024, env: { ...ompEnvironment(engineHome), NO_COLOR: "1" },
  });
  const { reports } = record(JSON.parse(stdout));
  if (!Array.isArray(reports)) return [];
  const accounts = new Map<string, number>();
  return reports.flatMap(raw => {
    const report = record(raw), provider = text(report.provider);
    if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(provider) || !Array.isArray(report.limits)) return [];
    const index = (accounts.get(provider) ?? 0) + 1;
    accounts.set(provider, index);
    return report.limits.flatMap(raw => {
      const limit = record(raw), amount = record(limit.amount), window = record(limit.window);
      const label = text(limit.label) || text(window.id);
      const used = number(amount.used), quota = number(amount.limit), remaining = number(amount.remaining);
      const fraction = number(amount.usedFraction);
      const unit = text(amount.unit) || undefined;
      const usedPercent = fraction !== undefined ? 100 * fraction : used !== undefined && quota ? 100 * used / quota : unit === "percent" ? used : undefined;
      if (!label || (usedPercent === undefined && used === undefined && quota === undefined && remaining === undefined)) return [];
      const resetsAt = number(window.resetsAt);
      return [{ provider, label, account: `Account ${index}`, usedPercent, resetsAt, used, limit: quota, remaining, unit }];
    });
  }).slice(0, 120);
}

export function ompUsageAllowances(refresh = false) {
  if (!refresh && Date.now() - checked < 30_000) return Promise.resolve(cached);
  return pending ??= fetchAllowances().then(rows => { checked = Date.now(); return cached = rows; }, () => {
    checked = Date.now();
    return cached = [];
  }).finally(() => { pending = undefined; });
}
