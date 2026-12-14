import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { engineHome } from "./paths";
import { OmpError } from "./harness/omp/client";

const digest = (id: string) => createHash("sha256").update(id).digest("hex");

export async function openBotHome(botId: string) {
  const name = botId.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 35);
  const home = join(engineHome, "bots", `${name}-${digest(botId).slice(0, 16)}`);
  await mkdir(home, { recursive: true, mode: 0o700 });
  return home;
}

export async function botSessionDirectory(home: string, threadId: string) {
  const key = digest(threadId);
  const directory = join(home, "sessions", key);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const legacy = join(engineHome, "bot-sessions", key);
  const oldFiles = await readdir(legacy, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (!oldFiles.length) return directory;
  const current = new Set(await readdir(directory));
  for (const file of oldFiles) {
    if (!file.isFile() || !file.name.endsWith(".jsonl") || current.has(file.name)) continue;
    const lines = (await readFile(join(legacy, file.name), "utf8")).split("\n");
    const position = lines.findIndex(line => /^\{\s*"type"\s*:\s*"session"/.test(line));
    const header = position >= 0 ? JSON.parse(lines[position]) : undefined;
    if (header?.type !== "session" || typeof header.id !== "string") throw new OmpError("Ryoni could not restore this bot’s saved conversation.");
    // OMP requires the saved workspace path to match the new process workspace.
    lines[position] = JSON.stringify({ ...header, cwd: home });
    const temporary = join(directory, `migration-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, lines.join("\n"), { mode: 0o600, flag: "wx", flush: true });
      await link(temporary, join(directory, file.name)).catch(error => { if (error.code !== "EEXIST") throw error; });
    } finally { await rm(temporary, { force: true }); }
  }
  return directory;
}
