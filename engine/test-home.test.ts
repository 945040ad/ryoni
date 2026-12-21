import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { runUnderTest, testHomeProblem } from "./src/test-home";

// A test bundle that resolves no engine home writes pictures and chats into the owner's own Ryoni
// state folder, so the engine refuses to load its paths that way.
const owner = mkdtempSync(join(tmpdir(), "ryoni-guard-"));
const real = join(owner, ".local/state", "ryoku", "ryoni-engine");

test("a test run on the owner's engine home is refused", () => {
  assert.match(testHomeProblem({ NODE_TEST_CONTEXT: "child", HOME: owner }, "web-search.test.mjs", real) ?? "",
    /owner's Ryoni state/u);
});

test("an engine home nested under the owner's state folder is refused too", () => {
  const nested = join(real, "nested");
  assert.match(testHomeProblem({ HOME: owner, RYONI_ENGINE_HOME: nested, NODE_TEST_CONTEXT: "1" }, "x.test.cjs", nested) ?? "",
    /owner's Ryoni state/u);
});

test("an isolated XDG state root does not permit writing to the owner's default state", () => {
  assert.match(testHomeProblem({ HOME: owner, XDG_STATE_HOME: join(owner, "isolated"), NODE_TEST_CONTEXT: "child" },
    "x.test.mjs", real) ?? "", /owner's Ryoni state/u);
});

test("a temporary engine home is accepted", () => {
  const home = join(owner, "tmp-home");
  assert.equal(testHomeProblem({ HOME: owner, RYONI_ENGINE_HOME: home, NODE_TEST_CONTEXT: "1" }, "x.test.mjs", home), undefined);
});

test("the engine itself is never refused", () => {
  assert.equal(testHomeProblem({ HOME: owner }, join(owner, "server.mjs"), real), undefined);
});

test("a bundle named like a test is a test run, a server is not", () => {
  assert.equal(runUnderTest({}, join(owner, "web-search.test.mjs")), true);
  assert.equal(runUnderTest({}, join(owner, "picks.test.cjs")), true);
  assert.equal(runUnderTest({}, join(owner, "server.mjs")), false);
  assert.equal(runUnderTest({ NODE_TEST_CONTEXT: "child" }, join(owner, "server.mjs")), true);
});

// The guard has to bite when the engine loads its paths, not only when a test asks about it.
test("loading the engine paths on the owner's home throws", t => {
  // The suite runs from engine/ and from a bundle under desktop/, so find the file rather than assume it.
  const here = [process.cwd(), dirname(process.cwd()), join(process.cwd(), ".."), dirname(dirname(process.cwd()))]
    .map(at => resolve(at, "engine/src/paths.ts")).find(existsSync)
    ?? resolve(process.argv[1] ?? "", "../../engine/src/paths.ts");
  assert.ok(existsSync(here), `engine/src/paths.ts is not reachable from ${process.cwd()}`);
  const probe = join(owner, "probe.mjs");
  writeFileSync(join(owner, "probe.ts"), `import { engineHome } from ${JSON.stringify(here)};\nconsole.log(engineHome);\n`);
  require("esbuild").buildSync({ entryPoints: [join(owner, "probe.ts")], outfile: probe, bundle: true, platform: "node", format: "esm" });
  t.after(() => rmSync(owner, { recursive: true, force: true }));
  const run = (env: NodeJS.ProcessEnv) => execFileSync(process.execPath, [probe], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, ...env },
  });
  const state = join(owner, ".local/state");
  assert.equal(run({ HOME: owner, XDG_STATE_HOME: state }).trim(), real, "the real engine still resolves the owner's folder");
  assert.equal(run({ HOME: owner, XDG_STATE_HOME: state, RYONI_ENGINE_HOME: join(owner, "tmp-home"), NODE_TEST_CONTEXT: "child" }).trim(),
    join(owner, "tmp-home"));
  assert.throws(() => run({ HOME: owner, XDG_STATE_HOME: state, NODE_TEST_CONTEXT: "child" }), error => {
    assert.match((error as { stderr?: string }).stderr ?? "", /owner's Ryoni state/u);
    return true;
  });
});
