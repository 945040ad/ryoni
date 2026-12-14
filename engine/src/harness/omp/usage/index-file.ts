import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { UsageTotals } from "../../../../../desktop/src/usage-api";

const exec = promisify(execFile);

interface IndexedUsage {
  groups: (UsageTotals & { provider: string; date: string })[];
  sessions: string[];
  entries: string[];
  offsets: Record<string, [offset: number, modified: number]>;
}

export async function readOmpUsageIndex(roots: string[], since: number, until: number): Promise<IndexedUsage | undefined> {
  const candidates = roots.map(root => {
    const parent = dirname(root);
    return join(basename(parent) === "agent" ? dirname(parent) : parent, "stats.db");
  });
  const files = await Promise.all(candidates.map(path => lstat(path).then(file => file.isFile() && path, () => false)));
  const path = files.find((value): value is string => typeof value === "string");
  if (!path) return;
  // Read the existing index without opening OMP's stats server or triggering a full rescan.
  const query = `WITH recent AS MATERIALIZED (
    SELECT session_file, entry_id, provider, timestamp, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, cost_total
    FROM messages WHERE timestamp BETWEEN ${Math.trunc(since)} AND ${Math.trunc(until)} GROUP BY provider, entry_id, timestamp
  ), totals AS (
    SELECT provider, date(timestamp / 1000, 'unixepoch') AS day,
      sum(input_tokens) AS input, sum(output_tokens) AS output,
      sum(cache_read_tokens) AS cacheRead, sum(cache_write_tokens) AS cacheWrite,
      sum(total_tokens) AS tokens, sum(cost_total) AS cost, count(*) AS calls
    FROM recent GROUP BY provider, day
  ) SELECT json_object(
    'groups', json((SELECT json_group_array(json_object('provider',provider,'date',day,'input',input,'output',output,
      'cacheRead',cacheRead,'cacheWrite',cacheWrite,'tokens',tokens,'cost',cost,'calls',calls)) FROM totals)),
    'sessions', json((SELECT json_group_array(DISTINCT session_file) FROM recent)),
    'entries', json((SELECT json_group_array(provider || '/' || entry_id || '/' || timestamp) FROM recent)),
    'offsets', json((SELECT json_group_object(session_file,json_array(offset,last_modified)) FROM file_offsets))
  ) AS payload;`;
  try {
    const { stdout } = await exec("sqlite3", ["-batch", "-readonly", "-json", "-cmd", ".timeout 1000", path, query], {
      timeout: 8_000, maxBuffer: 24 * 1024 * 1024,
    });
    const [row] = JSON.parse(stdout) as { payload?: string }[];
    return row?.payload ? JSON.parse(row.payload) as IndexedUsage : undefined;
  } catch { return undefined; }
}
