import { execFile } from "node:child_process";
import { promisify } from "node:util";

const git = (root: string, ...args: string[]) => promisify(execFile)("git", ["-C", root, ...args], { timeout: 4000 }).then(({ stdout }) => stdout.trim(), () => "");

/** What a copy that runs from source is built from. Its package.json keeps v0.1.0: only a release build writes a version. */
export async function sourceCopy(root: string) {
  const [branch, commit] = await Promise.all([git(root, "rev-parse", "--abbrev-ref", "HEAD"), git(root, "rev-parse", "--short", "HEAD")]);
  return { branch, name: [branch === "HEAD" ? "" : branch, commit].filter(Boolean).join(" ") || "source" };
}
