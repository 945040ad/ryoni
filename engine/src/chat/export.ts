import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { stripDesktopBlocks } from "../attachment-context";
import { list, record, string } from "../harness/adapter";
import { readChat } from "../harness/chat-file";
import { OmpError } from "../harness/omp/client";
import { ompEnvironment } from "../harness/omp/environment";
import { displayUserText } from "./transcript";

const exec = promisify(execFile);

export async function exportChat(path: string, cwd: string, output: string, nativeHtml?: () => Promise<unknown>) {
  if (output.toLowerCase().endsWith(".md")) {
    const { branch } = await readChat(path);
    const turns = branch.flatMap(entry => {
      const { role, content } = record(entry.message);
      if (role !== "user" && role !== "assistant") return [];
      const words = typeof content === "string" ? content : list(content).map(record)
        .filter(part => part.type === "text").map(part => string(part.text) ?? "").join("\n");
      const body = (role === "user" ? displayUserText(words) : stripDesktopBlocks(words)).trim();
      return body ? [`## ${role === "user" ? "You" : "Reply"}\n\n${body}`] : [];
    });
    await writeFile(output, `${turns.join("\n\n")}\n`, { mode: 0o600 });
    return;
  }
  const source = await readFile(path, "utf8");
  const render = (input: string) => exec("omp", ["--export", input, output], { env: ompEnvironment(cwd), timeout: 30_000 })
    .catch(() => { throw new OmpError("The export uses OMP, and it could not read this chat."); });
  if (!source.includes("<ryoku-desktop>")) { await (nativeHtml ? nativeHtml() : render(path)); return; }

  // HTML embeds the session, not just the visible transcript. Scrub the copy passed to the exporter.
  const safe = source.split("\n").map(line => {
    if (!line.includes("<ryoku-desktop>")) return line;
    try { return JSON.stringify(JSON.parse(line), (_key, value) => typeof value === "string" ? stripDesktopBlocks(value) : value); }
    catch { return ""; }
  }).join("\n");
  const dir = await mkdtemp(join(tmpdir(), "ryoni-export-"));
  try {
    const copy = join(dir, basename(path));
    await writeFile(copy, safe, { mode: 0o600 });
    await render(copy);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
