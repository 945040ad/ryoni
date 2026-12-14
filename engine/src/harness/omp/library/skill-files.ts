import { constants } from "node:fs";
import { access, open, readdir, realpath, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { parseDocument } from "yaml";
import type { OmpSkill, OmpSkillDetail, OmpSkillFile } from "../../../../../desktop/src/harness/omp/library-api";
import { compareSkillChange, finishSkillChange, observeSkillFile, skillDigest, skillHistory, stageSkillChange } from "./skill-history";

const textFormats = new Set([".txt", ".json", ".yaml", ".yml", ".toml", ".js", ".jsx", ".ts", ".tsx", ".sh", ".py", ".html", ".css",
  ".rs", ".go", ".mdx", ".xml", ".csv", ".sql", ".rb", ".diff", ".ps1", ".ini", ".lua", ".env.example"]);
const imageFormats = new Map([[".png", "image/png"], [".jpeg", "image/jpeg"], [".jpg", "image/jpeg"], [".gif", "image/gif"], [".webp", "image/webp"]]);
const textLimit = 275_000;
const readOnlyProviders = /^(?:omp-plugins|claude-plugins|memory)(?::|$)/i;

export function skillLocation(source: string, path: string, profile: string, project?: string): Pick<OmpSkill, "origin" | "registry" | "starter"> {
  const [provider, level] = source.toLowerCase().split(":");
  if (["omp-managed", "memory", "autolearn"].includes(provider)) return { origin: "generated" };
  if (["builtin", "built-in", "bundled", "embedded", "omp-builtin", "omp-bundled", "omp-default"].includes(provider)) return { origin: "preinstalled" };
  if (provider === "skillshare" || provider === "registry") {
    const match = /(?:^|\/)skillshare\/(@[^/]+\/[^/]+)\/([^/]+)\/SKILL\.md$/i.exec(path);
    return { origin: "registry", registry: { scope: level === "project" ? "project" : "global", package: match?.[1], version: match?.[2] } };
  }
  const within = (root: string) => {
    const child = relative(root, path);
    return child !== ".." && !child.startsWith(".." + sep) && !isAbsolute(child);
  };
  if (process.env.OMP_PROFILE === "ryoni" && process.env.RYONI_STARTER_SKILLS?.split(" ").some(name =>
    name && path === join(profile, "skills", name, "SKILL.md"))) return { origin: "preinstalled", starter: true };
  if (level === "project") return { origin: "project" };
  if (provider === "native" && level === "user" || within(join(profile, "skills"))) return { origin: "profile" };
  return { origin: project && within(project) ? "project" : "global" };
}

function type(path: string): OmpSkillFile["kind"] {
  const ext = extname(path).toLowerCase();
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (imageFormats.has(ext)) return "image";
  if (textFormats.has(ext) || ext === "") return "text";
  return "binary";
}

async function files(root: string, entry: string) {
  const inventory: OmpSkillFile[] = [{ path: entry, kind: "markdown" }];
  async function walk(folder: string, depth: number) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const item of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (inventory.length >= 160) return;
      if (item.name.startsWith(".") || item.name === "node_modules") continue;
      const absolute = join(folder, item.name);
      const path = relative(root, absolute);
      if (item.isDirectory() && depth < 4) await walk(absolute, depth + 1);
      if (item.isFile() && path !== entry) inventory.push({ path, kind: type(path) });
    }
  }
  await walk(root, 0);
  return inventory;
}

async function content(path: string, kind: OmpSkillFile["kind"]) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > (kind === "image" ? 2_000_000 : textLimit)) return {};
    if (kind === "image") return { image: await handle.readFile("base64"), mime: imageFormats.get(extname(path).toLowerCase()) };
    if (kind === "binary") return {};
    const bytes = await handle.readFile();
    if (bytes.includes(0)) return {};
    try { return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), mode: stat.mode }; }
    catch { return {}; }
  } finally { await handle.close(); }
}

function provenance(markdown: string | undefined): OmpSkillDetail["provenance"] {
  const header = markdown && /^---\r?\n([\s\S]{0,32000}?)\r?\n---(?:\r?\n|$)/.exec(markdown)?.[1];
  if (!header) return;
  const document = parseDocument(header);
  if (document.errors.length) return;
  const data = document.toJS({ maxAliasCount: 16 })?.["x-omp-provenance"];
  if (!data || typeof data !== "object") return;
  const date = (key: string) => typeof data[key] === "string" && Number.isFinite(Date.parse(data[key])) ? data[key].slice(0, 40) : undefined;
  const count = (...keys: string[]) => {
    const value = keys.map(key => data[key]).find(Array.isArray);
    return value?.length ?? 0;
  };
  return { created: date("createdAt") ?? date("created"), updated: date("updatedAt") ?? date("updated"),
    projects: count("projectPaths", "sourceProjects", "projects"), sessions: count("sessionIds", "sourceSessions", "sessions") };
}

async function locate(skill: OmpSkill, file?: string) {
  const actual = await realpath(skill.path);
  const root = dirname(actual), entry = basename(actual);
  const inventory = await files(root, entry);
  const selected = inventory.find(item => item.path === (file ?? entry));
  if (!selected) throw new Error("This file is unavailable in the skill.");
  const requested = join(root, selected.path);
  if (await realpath(requested) !== requested) throw new Error("This file is unavailable in the skill.");
  const preview = await content(requested, selected.kind);
  const localStarter = skill.starter && requested === skill.path;
  const writable = typeof preview.text === "string" && (localStarter || skill.origin !== "preinstalled") && skill.origin !== "registry" &&
    !readOnlyProviders.test(skill.source) && (await realpath(dirname(skill.path))) === root &&
    await Promise.all([access(requested, constants.W_OK), access(dirname(requested), constants.W_OK)]).then(() => true, () => false);
  return { actual, root, entry, inventory, document: selected, requested, preview, writable, file: { skill: skillDigest(actual), path: selected.path } };
}

export async function viewOmpSkill(skill: OmpSkill, file?: string): Promise<OmpSkillDetail> {
  const { actual, root, entry, inventory, document, preview, writable, file: ref } = await locate(skill, file);
  let origin: OmpSkillDetail["provenance"];
  if (skill.origin === "generated") {
    try { origin = provenance(document.path === entry ? preview.text : (await content(actual, "markdown")).text); }
    catch { /* The document remains readable when its provenance header is invalid. */ }
  }
  const tracked = writable && typeof preview.text === "string" ? observeSkillFile(ref, preview.text) : undefined;
  return { root, files: inventory, selected: { ...document, text: preview.text, image: preview.image, mime: preview.mime,
    editable: writable, ...tracked }, history: skillHistory(ref.skill), provenance: origin };
}

function frontmatter(text: string) {
  const block = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  if (block === undefined) return;
  const doc = parseDocument(block);
  if (doc.errors.length) return;
  return doc.toJS({ maxAliasCount: 16 });
}

function validateInstructions(before: string, after: string) {
  let previous, next;
  try { previous = frontmatter(before); next = frontmatter(after); } catch { throw new Error("Fix the YAML frontmatter before saving."); }
  if (typeof previous?.name === "string" && next?.name !== previous.name) {
    throw new Error("Keep the existing skill name in the frontmatter so OMP can find it.");
  }
  if (typeof previous?.description === "string" && (typeof next?.description !== "string" || !next.description.trim())) {
    throw new Error("Keep a description in the skill frontmatter.");
  }
  if (/^(?:\uFEFF)?---\r?\n/.test(after) && (!next || typeof next !== "object")) {
    throw new Error("Fix the YAML frontmatter before saving.");
  }
}

export async function changeOmpSkill(skill: OmpSkill, version: number) {
  const actual = await realpath(skill.path);
  const comparison = compareSkillChange(skillDigest(actual), version);
  if (!comparison) throw new Error("This skill revision is unavailable.");
  return comparison;
}

export async function saveOmpSkill(skill: OmpSkill, file: string, revision: string, text?: string, restore?: number): Promise<OmpSkillDetail> {
  const current = await locate(skill, file);
  if (!current.writable || typeof current.preview.text !== "string") throw new Error("This skill file is read-only.");
  const tracked = observeSkillFile(current.file, current.preview.text);
  if (tracked.revision !== revision) throw new Error("This file changed on disk. Your draft is still open. Load the latest file before saving.");
  const prior = restore === undefined ? undefined : compareSkillChange(current.file.skill, restore);
  if (restore !== undefined && prior?.revision.path !== file) throw new Error("Choose a saved version of this file.");
  const next = prior?.after ?? text;
  if (typeof next !== "string" || next.includes("\0") || Buffer.byteLength(next, "utf8") > textLimit) throw new Error("Keep skill files under 275 KB of UTF-8 text.");
  if (current.document.path === current.entry) validateInstructions(current.preview.text, next);
  if (next === current.preview.text) return viewOmpSkill(skill, file);
  const folder = dirname(current.requested);
  const temporary = join(folder, `.ryoni-${randomUUID()}.new`);
  let pending: number | undefined;
  let written = false;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(next, "utf8");
      await handle.chmod((current.preview.mode ?? 0o644) & 0o777);
      await handle.sync();
    } finally { await handle.close(); }
    pending = stageSkillChange(current.file, next, tracked.version + 1, prior?.revision.version);
    const onDisk = await content(current.requested, current.document.kind);
    if (onDisk.text !== current.preview.text || await realpath(current.requested) !== current.requested) {
      throw new Error("This file changed on disk. Your draft is still open. Load the latest file before saving.");
    }
    await rename(temporary, current.requested);
    written = true;
    finishSkillChange(pending, true);
  } finally {
    if (pending !== undefined && !written) finishSkillChange(pending, false);
    await rm(temporary, { force: true });
  }
  return viewOmpSkill(skill, file);
}
