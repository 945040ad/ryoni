import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = await mkdtemp(join(tmpdir(), "ryoni-start-test-"));
after(() => rm(root, { recursive: true, force: true }));
createRequire(new URL("../desktop/package.json", import.meta.url))("esbuild").buildSync({
  entryPoints: [join(import.meta.dirname, "src/cli.ts")], outfile: join(root, "cli.mjs"), bundle: true, platform: "node", format: "esm",
  loader: { ".svg": "text" }, nodePaths: [join(import.meta.dirname, "../desktop/node_modules")],
  banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" },
});
// a stand-in engine: answers on the socket the CLI looks for
await writeFile(join(root, "server.mjs"), `
  import { createServer } from "node:http";
  createServer((req, res) => { req.resume(); req.on("end", () => res.end("{}")); }).listen(process.env.TEST_SOCKET);
  setTimeout(() => process.exit(0), 10_000);`);

test("a request right after the engine steps aside still starts the new one", async () => {
  const home = join(root, "home");
  const run = join(home, "ryoni-" + createHash("sha256").update(home).digest("hex").slice(0, 14));
  await mkdir(run, { recursive: true });
  // the old engine still holds the start lock for a moment after its socket is gone
  const old = spawn("flock", [join(run, "start.lock"), "sleep", "1.5"], { stdio: "ignore" });
  await new Promise(resolve => setTimeout(resolve, 200));
  const env = { PATH: process.env.PATH, HOME: home, RYONI_ENGINE_HOME: home, TEST_SOCKET: join(run, "engine.sock") };
  const output = await new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [join(root, "cli.mjs"), "rpc"], { env, timeout: 15_000 }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin.end(JSON.stringify({ op: "get" }));
  });
  old.kill();
  assert.equal(output, "{}");
});
