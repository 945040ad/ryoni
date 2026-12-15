import { opendir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { ForgeCheckout, ForgeDiscovery } from "../../desktop/src/source-control-api";
import { projectDirectory } from "./projects/projects";
import { resolveRepository } from "./source-control";

const skipped = new Set(["node_modules", "vendor", "__pycache__", "venv", "target", "build", "dist", "out", "coverage", "secrets", "credentials"]);

// A workspace can itself be a repo whose .gitignore hides every child checkout.
// Walk real directories breadth first. Read Git configuration only at checkout boundaries.
export async function discoverRepositories(cwd: string): Promise<ForgeDiscovery> {
  const root = await projectDirectory(cwd);
  const home = await realpath(homedir()).catch(() => homedir());
  const repositories: ForgeCheckout[] = [];
  if (root === sep || root === home) return { root, repositories, incomplete: true };

  const queue = [root];
  const deadline = Date.now() + 6000;
  let entries = 0, markers = 0, incomplete = false, stopped = false;

  async function inspect(folder: string) {
    let checkout = false;
    try {
      for await (const entry of await opendir(folder, { bufferSize: 128 })) {
        if (stopped || ++entries > 500_000 || Date.now() > deadline) { stopped = true; break; }
        if (entry.name === ".git") {
          if (++markers > 512) { stopped = true; break; }
          checkout = entry.isDirectory() || entry.isFile();
        } else if (entry.isDirectory() && !entry.name.startsWith(".") && !skipped.has(entry.name)) {
          if (queue.length >= 50_000) { incomplete = true; continue; }
          const path = join(folder, entry.name);
          if (path !== home) queue.push(path);
        }
      }
    } catch { incomplete = true; }
    if (checkout) {
      const result = await resolveRepository(folder, true).catch(() => undefined);
      if (result && result.cwd === folder) repositories.push(result);
    }
  }

  for (let index = 0; index < queue.length && !stopped;) {
    if (Date.now() > deadline) { stopped = true; break; }
    const batch = queue.slice(index, index + 8);
    index += batch.length;
    await Promise.all(batch.map(inspect));
  }
  // A source subfolder can still use its enclosing project. A folder grouping
  // nested repos must never pull in that parent as an unrelated extra result.
  if (!markers && !incomplete && !stopped) {
    const parent = await resolveRepository(root).catch(() => undefined);
    if (parent) repositories.push(parent);
  }
  repositories.sort((a, b) => a.cwd.localeCompare(b.cwd));
  return { root, repositories, incomplete: incomplete || stopped };
}
