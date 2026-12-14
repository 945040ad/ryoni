import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { engineHome } from "../paths";

/** Instructions can hold the user's saved notes, and anyone on the computer can read a command line. So they go in a private file. */
export async function instructionsFile(content: string) {
  const folder = join(engineHome, "harness");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, `instructions-${createHash("sha256").update(content).digest("hex").slice(0, 20)}.md`);
  await writeFile(path, content, { mode: 0o600, flag: "wx" }).catch(error => { if (error.code !== "EEXIST") throw error; });
  return path;
}
