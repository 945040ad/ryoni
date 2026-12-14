import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { OmpSkillComparison, OmpSkillRevision } from "../../../../../desktop/src/harness/omp/library-api";
import { engineHome } from "../../../paths";

type Row = OmpSkillRevision & { digest: string; text: string; pending: number };
const fields = "id, version, path, time, change, restored_from AS restoredFrom";
let database: DatabaseSync | undefined;

function store() {
  if (!database) {
    database = new DatabaseSync(join(engineHome, "skill-history.sqlite"));
    database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS skill_revisions (
        id INTEGER PRIMARY KEY,
        skill TEXT NOT NULL,
        path TEXT NOT NULL,
        version INTEGER NOT NULL,
        time INTEGER NOT NULL,
        change TEXT NOT NULL,
        restored_from INTEGER,
        digest TEXT NOT NULL,
        text TEXT NOT NULL,
        pending INTEGER NOT NULL DEFAULT 0,
        UNIQUE (skill, path, version)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS skill_history_order ON skill_revisions (skill, id DESC);
    `);
  }
  return database;
}

export function skillDigest(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

type SkillFile = { skill: string; path: string };

function latest(file: SkillFile, pending: number) {
  return store().prepare(`SELECT ${fields}, digest, text, pending FROM skill_revisions
    WHERE skill = ? AND path = ? AND pending = ? ORDER BY version DESC LIMIT 1`).get(file.skill, file.path, pending) as Row | undefined;
}

function put(file: SkillFile, text: string, version: number, change: OmpSkillRevision["change"], restoredFrom: number | undefined, pending: boolean) {
  const result = store().prepare(`INSERT INTO skill_revisions
    (skill, path, version, time, change, restored_from, digest, text, pending) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(file.skill, file.path, version, Date.now(), change, restoredFrom ?? null, skillDigest(text), text, pending ? 1 : 0);
  return Number(result.lastInsertRowid);
}

export function finishSkillChange(id: number, written: boolean) {
  store().prepare(written ? "UPDATE skill_revisions SET pending = 0 WHERE id = ? AND pending = 1"
    : "DELETE FROM skill_revisions WHERE id = ? AND pending = 1").run(id);
}

export function observeSkillFile(file: SkillFile, text: string) {
  const digest = skillDigest(text);
  const pending = latest(file, 1);
  if (pending) finishSkillChange(pending.id, pending.digest === digest);
  const current = latest(file, 0);
  if (current?.digest === digest) return { revision: digest, version: current.version };
  const version = (current?.version ?? 0) + 1;
  put(file, text, version, current ? "external" : "original", undefined, false);
  return { revision: digest, version };
}

export function stageSkillChange(file: SkillFile, text: string, version: number, restoredFrom?: number) {
  return put(file, text, version, restoredFrom === undefined ? "edited" : "restored", restoredFrom, true);
}

export function skillHistory(skill: string): OmpSkillRevision[] {
  return store().prepare(`SELECT ${fields} FROM skill_revisions WHERE skill = ? AND pending = 0 ORDER BY id DESC LIMIT 100`)
    .all(skill) as unknown as OmpSkillRevision[];
}

export function compareSkillChange(skill: string, id: number): OmpSkillComparison | undefined {
  if (!Number.isSafeInteger(id) || id < 1) return;
  const found = store().prepare(`SELECT ${fields}, text FROM skill_revisions WHERE skill = ? AND id = ? AND pending = 0`)
    .get(skill, id) as (OmpSkillRevision & { text: string }) | undefined;
  if (!found) return;
  const { text, ...revision } = found;
  const previous = store().prepare("SELECT text FROM skill_revisions WHERE skill = ? AND path = ? AND version < ? AND pending = 0 ORDER BY version DESC LIMIT 1")
    .get(skill, revision.path, revision.version);
  return { revision, before: typeof previous?.text === "string" ? previous.text : "", after: text };
}
