import { ompEnvironment } from "../environment";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { parseDocument } from "yaml";
import type { OmpSkill, OmpSkillDetail } from "../../../../../desktop/src/harness/omp/library-api";

const exec = promisify(execFile);
type Agent = { item: OmpSkill; file: string; text: string };
let cached: Promise<Agent[]> | undefined;

export function ompBundledAgents() {
  return cached ??= load().catch(() => []);
}

async function load(): Promise<Agent[]> {
  const directory = await mkdtemp(join(tmpdir(), "ryoni-omp-agents-"));
  try {
    await exec("omp", ["agents", "unpack", "--dir", directory, "--json"], { cwd: directory, env: ompEnvironment(directory), timeout: 5000, maxBuffer: 262144 });
    const files = (await readdir(directory, { withFileTypes: true })).filter(entry => entry.isFile() && /^[\w-]+\.md$/.test(entry.name));
    return Promise.all(files.map(async ({ name: file }) => {
      const text = await readFile(join(directory, file), "utf8");
      const name = basename(file, ".md");
      const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
      const metadata = header && parseDocument(header).toJS({ maxAliasCount: 8 });
      const item: OmpSkill = { id: `omp-agent:${name}`, name, description: typeof metadata?.description === "string" ? metadata.description : "",
        path: `omp://agents/${name}`, source: "bundled:agent", origin: "preinstalled", kind: "agent", hidden: false };
      return { item, file, text };
    }));
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export async function viewOmpBundledAgent(id: string, file?: string): Promise<OmpSkillDetail> {
  const agent = (await ompBundledAgents()).find(row => row.item.id === id);
  if (!agent || file && agent.file !== file) throw new Error("This bundled OMP agent is unavailable.");
  const document = { path: agent.file, kind: "markdown" as const };
  return { files: [document], selected: { ...document, text: agent.text, editable: false } };
}
