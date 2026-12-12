import { glob, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

export async function sshAliases(directory = join(homedir(), ".ssh")) {
  const seen = new Set<string>();
  const names = new Set<string>();
  async function inspect(path: string, depth: number) {
    if (depth > 10 || seen.size >= 160 || names.size >= 400) return;
    const canonical = await realpath(path).catch(() => undefined);
    if (!canonical || seen.has(canonical)) return;
    const details = await stat(canonical).catch(() => undefined);
    if (!details?.isFile() || details.size > 512 * 1024) return;
    seen.add(canonical);

    const input = await readFile(canonical, "utf8").catch(() => "");
    for (const line of input.split(/\r?\n/)) {
      const match = /^\s*(host|include)(?:\s*=\s*|\s+)(.*)$/i.exec(line);
      if (!match) continue;
      const values = [...match[2].matchAll(/"([^"]*)"|'([^']*)'|([^\s#]+)/g)].map(value => value[1] ?? value[2] ?? value[3]);
      if (match[1].toLowerCase() === "host") {
        for (const name of values) {
          if (/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,249}$/.test(name)) names.add(name);
          if (names.size >= 400) return;
        }
      } else {
        for (const source of values) {
          const pattern = source.startsWith("~/") ? join(homedir(), source.slice(2)) : isAbsolute(source) ? source : join(directory, source);
          const paths: string[] = [];
          for await (const found of glob(pattern)) {
            paths.push(found);
            if (paths.length >= 160) break;
          }
          for (const found of paths.sort()) await inspect(found, depth + 1);
        }
      }
    }
  }
  await inspect(join(directory, "config"), 0);
  return [...names].sort((a, b) => a.localeCompare(b));
}
