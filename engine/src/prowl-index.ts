import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { ProwlIndexDetails } from "../../desktop/src/prowl-api";

export type ProwlIdentity = { project: string; worktree: string };

const idPattern = /^[a-f0-9]{32}$/;
const exec = promisify(execFile);
// Match Prowl's Unicode whitespace test for embeddable chunks.
const hasContent = "trim(c.text, char(9,10,11,12,13,32,133,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288)) <> ''";

export function prowlIdentity(project: unknown, worktree: unknown): ProwlIdentity | undefined {
  if (typeof project === "string" && typeof worktree === "string" && idPattern.test(project) && idPattern.test(worktree)) {
    return { project, worktree };
  }
}

export async function findProwlIndex(path: string, identity?: ProwlIdentity) {
  const home = process.env.PROWL_BRAIN_HOME || join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "prowl-agent", "brain");
  const candidates = [join(path, ".prowl", "index.db"), join(path, ".git", "prowl", "index.db")];
  if (identity) candidates.unshift(join(home, "indexes", identity.project, identity.worktree, "index.db"));
  for (const candidate of candidates) {
    const found = await lstat(candidate).catch(error => {
      if (!["ENOENT", "ENOTDIR"].includes(error?.code)) throw error;
    });
    if (found?.isFile()) return candidate;
  }
}

export function readProwlCounters(file: string) {
  // `prowl status` refreshes the source index. Reading the published counters
  // keeps dashboard loads independent of checkout size and indexing progress.
  const db = new DatabaseSync(file, { readOnly: true, timeout: 500 });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    const metadata = db.prepare("SELECT key, value FROM meta WHERE key IN ('last_index', 'stat_queries', 'stat_answer_bytes', 'stat_baseline_bytes')").all();
    const meta = new Map(metadata.map(row => [String(row.key), Number(row.value)]));
    const value = (key: string) => {
      const count = meta.get(key) ?? 0;
      return Number.isSafeInteger(count) && count > 0 ? count : 0;
    };
    const answer = value("stat_answer_bytes");
    const saved = Math.max(0, value("stat_baseline_bytes") - answer);
    return {
      lastIndex: value("last_index") * 1000 || undefined,
      queries: value("stat_queries"), answerTokens: Math.trunc(answer / 4), savedTokens: Math.trunc(saved * 0.7 / 4),
    };
  } finally { db.close(); }
}

export async function readProwlIndexDetails(file: string): Promise<ProwlIndexDetails | undefined> {
  // Run the larger counts off the engine's event loop so a big index cannot pause chat streaming.
  const query = (vectors: boolean) => `SELECT (SELECT count(*) FROM files) AS files,
    (SELECT count(*) FROM symbols) AS symbols, (SELECT count(*) FROM edges) AS edges,
    (SELECT count(*) FROM resources) AS resources, count(*) AS chunks, ${vectors ? "count(v.rowid)" : "0"} AS embedded
    FROM chunks c ${vectors ? "LEFT JOIN vec_chunks_rowids v ON v.rowid = c.id" : ""} WHERE ${hasContent}`;
  const run = (vectors: boolean) => exec("sqlite3", ["-batch", "-readonly", "-json", "-cmd", ".timeout 1000", file, query(vectors)],
    { timeout: 10000, maxBuffer: 4096 });
  const result = await run(true).catch((error: { stderr?: string }) => {
    if (error.stderr?.includes("no such table: vec_chunks_rowids")) return run(false);
    throw error;
  });
  return (JSON.parse(result.stdout) as ProwlIndexDetails[])[0];
}
