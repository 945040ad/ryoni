// Signing Claude Code, Codex and OpenCode in from Settings, against small fakes of each program
// that print what the real ones print. Keys must reach them on stdin, never on the command line.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const bin = await mkdtemp(join(tmpdir(), "ryoni-logins-"));
const log = join(bin, "log");
process.env.PATH = `${bin}:${process.env.PATH}`;
process.env.HOME = bin;
process.env.XDG_DATA_HOME = join(bin, "data");

const fake = (name: string, body: string) => writeFile(join(bin, name), `#!/usr/bin/env node\nconst fs = require("fs"), log = ${JSON.stringify(log)};\n` +
  `fs.appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");\n${body}`).then(() => chmod(join(bin, name), 0o755));

before(async () => {
  await fake("claude", `
    console.log("Opening browser to sign in…\\nIf the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?state=abc");
    process.stdout.write("Paste code here if prompted > ");
    process.stdin.once("data", data => { const ok = String(data).trim() === "good-code"; if (!ok) console.error("Invalid code"); process.exit(ok ? 0 : 1); });`);
  await fake("codex", `
    const args = process.argv.slice(2);
    if (args.includes("--with-api-key")) { let key = ""; process.stdin.on("data", d => key += d).on("end", () => { fs.writeFileSync(log + ".key", key.trim()); process.exit(0); }); }
    else if (args.includes("--device-auth")) { console.log("1. Open this link\\n   https://auth.openai.com/codex/device\\n2. Enter this one-time code\\n   7XQZ-K4M2P"); setTimeout(() => process.exit(0), 400); }
    else process.exit(0);`);
  // OpenCode's local server: the sign-in routes Ryoni calls, behind its password
  await fake("opencode", `
    const http = require("http"), auth = "Basic " + Buffer.from("opencode:" + process.env.OPENCODE_SERVER_PASSWORD).toString("base64");
    const saved = {};
    const server = http.createServer((req, res) => {
      let body = ""; req.on("data", d => body += d).on("end", () => {
        if (req.headers.authorization !== auth) { res.writeHead(401); return res.end(); }
        fs.appendFileSync(log, JSON.stringify([req.method, req.url, body]) + "\\n");
        const send = value => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
        if (req.url === "/provider/auth") return send({ "github-copilot": [{ type: "oauth", label: "Login with GitHub Copilot", prompts: [
          { type: "select", key: "deploymentType", options: [{ label: "GitHub.com", value: "github.com" }, { label: "Enterprise", value: "enterprise" }] },
          { type: "text", key: "enterpriseUrl", when: { key: "deploymentType", op: "eq", value: "enterprise" } }] }] });
        if (req.url === "/provider") return send({ all: [{ id: "github-copilot", name: "GitHub Copilot" }, { id: "openrouter", name: "OpenRouter" }], connected: Object.keys(saved) });
        if (req.url === "/config") return send({});
        if (req.url === "/config/providers") return send({ providers: [], default: {} });
        if (req.url === "/provider/github-copilot/oauth/authorize") return send({ url: "https://github.com/login/device", method: "auto", instructions: "Enter code: CC28-7989" });
        if (req.url === "/provider/github-copilot/oauth/callback") return setTimeout(() => send(true), 300);
        if (req.method === "PUT" && req.url.startsWith("/auth/")) { saved[req.url.slice(6)] = JSON.parse(body); return send(true); }
        if (req.method === "DELETE") { delete saved[req.url.slice(6)]; return send(true); }
        res.writeHead(404); res.end("{}");
      });
    });
    if (process.argv[2] === "--version") { console.log("1.19.6"); process.exit(0); }
    server.listen(0, "127.0.0.1", () => console.log("opencode server listening on http://127.0.0.1:" + server.address().port));
    process.on("SIGTERM", () => process.exit(0));`);
});
after(() => rm(bin, { recursive: true, force: true }));

const { harnessLoginCode, harnessLoginStatus, startHarnessLogin } = await import("./src/harness/logins");
const { opencode } = await import("./src/harness/opencode/opencode");
const lines = async () => (await readFile(log, "utf8").catch(() => "")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
async function settled(id: "claude" | "codex" | "opencode", provider: string) {
  for (let i = 0; i < 60; i++) { const state = harnessLoginStatus(id, provider); if (state.state !== "waiting") return state; await wait(50); }
  return harnessLoginStatus(id, provider);
}

test("Claude Code shows its sign-in link and finishes with a pasted code", async () => {
  const started = await startHarnessLogin("claude", "anthropic", "");
  assert.equal(started.state, "waiting");
  assert.equal(started.url, "https://claude.ai/oauth/authorize?state=abc");
  assert.equal(started.needsCode, true);
  harnessLoginCode("claude", "anthropic", "good-code");
  assert.equal((await settled("claude", "anthropic")).state, "done");
});

test("a wrong code fails with what Claude Code said", async () => {
  await startHarnessLogin("claude", "anthropic", "console");
  assert.deepEqual((await lines()).at(-1), ["auth", "login", "--console"]);
  harnessLoginCode("claude", "anthropic", "bad-code");
  const result = await settled("claude", "anthropic");
  assert.equal(result.state, "failed");
  assert.equal(result.message, "Invalid code");
});

test("Codex shows its device code, and takes a key on stdin only", async () => {
  const device = await startHarnessLogin("codex", "openai", "");
  assert.equal(device.url, "https://auth.openai.com/codex/device");
  assert.equal(device.userCode, "7XQZ-K4M2P");
  assert.equal((await settled("codex", "openai")).state, "done");
  const key = "sk-test-secret-key-123";
  assert.equal((await startHarnessLogin("codex", "openai", "key", key)).state, "done");
  assert.equal(await readFile(log + ".key", "utf8"), key);
  assert.ok(!(await readFile(log, "utf8")).includes(key), "the key reached a command line");
});

test("OpenCode signs in through its own server: a key, or a device code with its questions answered", async () => {
  const keyed = await startHarnessLogin("opencode", "openrouter", "key", "sk-or-test-key");
  assert.equal(keyed.state, "done");
  assert.ok((await lines()).some(row => row[0] === "PUT" && row[1] === "/auth/openrouter" && JSON.parse(row[2]).key === "sk-or-test-key"));
  const device = await startHarnessLogin("opencode", "github-copilot", "0");
  assert.equal(device.url, "https://github.com/login/device");
  assert.equal(device.userCode, "CC28-7989");
  const asked = (await lines()).find(row => row[1] === "/provider/github-copilot/oauth/authorize");
  // GitHub.com, and no enterprise address since that question only follows Enterprise
  assert.deepEqual(JSON.parse(asked![2]), { method: 0, inputs: { deploymentType: "github.com" } });
  assert.equal((await settled("opencode", "github-copilot")).state, "done");
});

test("OpenCode with no models says so instead of asking for a terminal", async () => {
  const found = await opencode.probe();
  assert.equal(found.installed, true);
  assert.equal(found.models.length, 0);
  assert.equal(found.signedIn, false);
  assert.equal(found.problem, "OpenCode has no providers yet.");
});
