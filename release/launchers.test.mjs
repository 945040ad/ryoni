import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// The desktop vendors this tree under apps/ryoni and its pre-push hook runs
// ShellCheck from the desktop root with these flags. A repo-relative source=
// path only resolves from this repo's root, so check both layouts.
const root = new URL("..", import.meta.url).pathname;
const scripts = ["bin/ryoku-ryoni", "bin/ryoku-ryoni-engine", "bin/runtime.sh"];
const flags = ["-x", "-s", "bash", "--severity=warning"];
const missing = spawnSync("shellcheck", ["--version"]).error !== undefined;

function shellcheck(cwd, prefix) {
  const run = spawnSync("shellcheck", [...flags, ...scripts.map((s) => prefix + s)], { cwd, encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

test("launchers pass ShellCheck from this repo's root", { skip: missing }, () => shellcheck(root, ""));

test("launchers pass ShellCheck inside the desktop at apps/ryoni", { skip: missing }, () => {
  const parent = mkdtempSync(join(tmpdir(), "ryoni-desktop-"));
  try {
    cpSync(join(root, "bin"), join(parent, "apps/ryoni/bin"), { recursive: true });
    shellcheck(parent, "apps/ryoni/");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
