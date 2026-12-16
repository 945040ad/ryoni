import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = await mkdtemp(join(tmpdir(), "ryoni-oni-test-"));
after(() => rm(root, { recursive: true, force: true }));
const cli = process.env.RYONI_TEST_CLI || join(root, "cli.mjs");
if (!process.env.RYONI_TEST_CLI) {
  createRequire(new URL("../desktop/package.json", import.meta.url))("esbuild").buildSync({
    entryPoints: [join(import.meta.dirname, "src/cli.ts")], outfile: cli, bundle: true, platform: "node", format: "esm",
    loader: { ".svg": "text" }, nodePaths: [join(import.meta.dirname, "../desktop/node_modules")],
    banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" },
  });
}

// Neither a real harness nor an account is reachable through this PATH or HOME.
for (const name of ["pi", "omp"]) await writeFile(join(root, name), `#!${process.execPath}
const {appendFileSync}=require("node:fs");
const log=process.env.HOME+"/calls";
const args=process.argv.slice(2), omp=${name === "omp"};
const note=value=>appendFileSync(log, JSON.stringify(value)+"\\n");
const send=value=>console.log(JSON.stringify(value));
note({cwd:process.cwd(), args, pid:process.pid, inherited:process.env.RYONI_TOOLS_TOKEN});
if(omp) send({type:"ready",supportedProtocolVersions:[2]});
require("node:readline").createInterface({input:process.stdin}).on("line", line=>{
  const req=JSON.parse(line), id=req.id;
  note(req);
  const reply=data=>send({type:"response",success:true,id,data});
  if(req.type==="negotiate_protocol") return reply({});
  if(req.type==="get_state") {
    if(args.includes("local/no-images")) return reply({model:{provider:"local",id:"no-images",input:["text"]}});
    if(args.includes("local/saved")) return reply({sessionFile:"history.jsonl",model:{provider:"local",id:"saved"}});
    return reply({model:{provider:"local",id:"vendor/chat:v1"}});
  }
  if(req.type!=="prompt") return process.exit(2);
  if(req.message.includes("missing login")) return send({type:"response",id,success:false,error:"No API key found for sensitive-provider"});
  reply({agentInvoked:true});
  if(req.message.includes("no credits") || req.message.includes("successful retry")) {
    const errorMessage='400 invalid_request_error: Your credit balance is too low to access the API. sensitive details';
    send({type:"message_end",message:{role:"assistant",stopReason:"error",errorMessage}});
    if(req.message.includes("no credits")) return send(omp?{type:"prompt_result",id,status:"failed"}:{type:"agent_settled"});
  }
  if(req.message.includes("usage limit")) {
    const error="429 rate limit: sensitive details";
    if(omp) return send({type:"prompt_result",id,status:"failed",error:{message:error}});
    send({type:"message_end",message:{role:"assistant",stopReason:"error",errorMessage:error}});
    return send({type:"agent_settled"});
  }
  const update=(type,delta)=>send({type:"message_update",assistantMessageEvent:{type,delta}});
  update("thinking_delta","private");
  update("text_delta","Two ");
  if(req.message.includes("hold open")) {setInterval(()=>{},1000);return}
  if(req.message.includes("simulate failure")) {
    send({type:"message_end",message:{role:"assistant",stopReason:"error",errorMessage:"sensitive details"}});
    return send(omp?{type:"prompt_result",id,status:"failed"}:{type:"agent_settled"});
  }
  update("text_delta","🌱");
  send({type:"message_end",message:{role:"assistant",stopReason:"stop",content:[{type:"text",text:"Two 🌱"}]}});
  send(omp?{type:"prompt_result",id,status:"completed"}:{type:"agent_settled"});
});
`, { mode: 0o700 });

const request = {
  harness: "pi", provider: "local", model: "vendor/chat:v1",
  messages: [
    {role: "system", content: "sensitive rules"},
    {role: "user", content: [{type: "text", text: "sensitive selection"}, {type: "image_url", image_url: {url: "data:image/png;base64,AQID"}}]},
    {role: "assistant", content: "First answer"},
    {role: "user", content: "/quit or explain @/tmp/example and @~/notes"},
  ],
};

async function run(input, cancel = false) {
  const home = await mkdtemp(join(root, "home-"));
  const env = { HOME: home, PATH: root, TMPDIR: home, RYONI_TOOLS_TOKEN: "forbidden" };
  const proc = spawn(process.execPath, [cli, "oni-helper"], { cwd: home, env, timeout: 8_000, killSignal: "SIGKILL" });
  const closed = once(proc, "close");
  let stdout = "", stderr = "";
  proc.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; if (cancel && !proc.killed) proc.kill("SIGTERM"); });
  proc.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
  proc.stdin.on("error", error => assert.equal(error.code, "EPIPE"));
  proc.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  const [code, signal] = await closed;
  assert.equal(signal, null);
  assert.equal(stderr, "");
  const calls = await readFile(join(home, "calls"), "utf8").catch(() => "");
  const lines = text => text.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  assert.deepEqual(await readdir(home), calls ? ["calls"] : [], "no chat, project or temporary folder remains");
  return { code, calls: lines(calls), frames: lines(stdout) };
}

for (const harness of ["pi", "omp"]) {
  test(harness + " sends the conversation and inline image privately and streams only the answer", async () => {
    const {code, calls, frames} = await run({...request, harness});
    assert.equal(code, 0);
    assert.deepEqual(frames, [{delta:"Two "}, {delta:"🌱"}, {done:true}]);
    const [{args, cwd, inherited}] = calls;
    assert.equal(inherited, undefined);
    assert.match(cwd, /home-[^/]+\/.+/);
    for (const option of ["--no-session", "--no-tools", "--no-skills", "--no-context-files", "--no-extensions",
      ...(harness === "pi" ? ["--no-mcp", "--no-prompt-templates"] : ["--no-rules", "--offline"])]) assert.ok(args.includes(option), option);
    assert.doesNotMatch(args.join(" "), /sensitive|First answer|quit|AQID/);
    assert.ok(args.includes("local/vendor/chat:v1"));
    const {message, images} = calls.find(row => row.type === "prompt");
    assert.match(message, /sensitive rules.*sensitive selection.*First answer.*\/quit/s);
    if (harness === "omp") assert.ok(!message.includes("@"), "OMP expands file mentions even with --no-tools");
    assert.deepEqual(JSON.parse(message).at(-1), request.messages.at(-1));
    assert.deepEqual(images, [{type:"image", mimeType:"image/png", data:"AQID"}]);
  });
  test(harness + " rejects substitutions, text-only image requests and saved sessions before disclosing a selection", async () => {
    for (const model of ["unavailable", "no-images", "saved"]) {
      const {code, calls, frames} = await run({...request, harness, model});
      assert.equal(code, 1);
      assert.match(frames[0].error, model === "no-images" ? /image/i : /model/i);
      assert.equal(calls.at(-1).type, "get_state");
    }
  });
  test(harness + " never reports success for a failed partial turn or exposes raw errors", async () => {
    const {code, frames} = await run({...request, harness, messages: [{role:"user",content:"simulate failure"}]});
    assert.equal(code, 1);
    assert.ok(frames.at(-1).error);
    assert.doesNotMatch(JSON.stringify(frames), /sensitive|done/);
  });
  test(harness + " distinguishes provider credit, login and usage failures without revealing raw details", async () => {
    for (const [content, message] of [["no credits", /credit balance.*another provider/i], ["missing login", /sign in/i], ["usage limit", /limit.*later/i]]) {
      const { code, frames } = await run({ ...request, harness, messages: [{ role: "user", content }] });
      assert.equal(code, 1);
      assert.equal(frames.length, 1);
      assert.match(frames[0].error, message);
      assert.doesNotMatch(frames[0].error, /sensitive|connection|invalid_request_error/);
    }
  });
  test(harness + " clears a previous error after a successful retry", async () => {
    const { code, frames } = await run({ ...request, harness, messages: [{ role: "user", content: "successful retry" }] });
    assert.equal(code, 0);
    assert.deepEqual(frames, [{delta:"Two "}, {delta:"🌱"}, {done:true}]);
  });
  test(harness + " stops its child on cancellation", async () => {
    const {calls, frames} = await run({...request, harness, messages: [{role:"user", content:"hold open"}]}, true);
    assert.equal(frames[0].delta, "Two ");
    assert.ok(!frames.some(frame => frame.done));
    assert.throws(() => process.kill(calls[0].pid, 0), {code: "ESRCH"});
  });
}

test("invalid, oversized, tool-enabled or external content never reaches a harness", async () => {
  for (const input of ["{", "x".repeat(16 * 1024 * 1024 + 1), {...request,harness:"codex"}, {...request,provider:"--extension"},
    {...request,messages:[{role:"tool",content:"ignored"}]}, {...request,messages:[{role:"user",content:[{type:"image_url",image_url:{url:"file:///etc/passwd"}}]}]}]) {
    const {code, calls, frames} = await run(input);
    assert.equal(code, 1);
    assert.deepEqual(calls, []);
    assert.ok(frames[0].error);
  }
});

// The built-in Ryoni harness: Ember by default, any provider saved in Ryoni otherwise.
// Its SDK is a dynamic import, so this CLI sits beside the engine's node_modules.
const sdkCli = process.env.RYONI_TEST_CLI || join(import.meta.dirname, "node_modules/.cache/ryoni-oni-cli.mjs");
if (!process.env.RYONI_TEST_CLI) await import("node:fs/promises").then(fs => fs.cp(cli, sdkCli));
async function ryoni(input, providers, extra = {}) {
  const home = await mkdtemp(join(root, "ryoni-"));
  await mkdir(join(home, "harness", "ryoni"), { recursive: true });
  if (providers) await writeFile(join(home, "harness", "ryoni", "providers.json"), JSON.stringify(providers));
  const env = { HOME: home, PATH: root, TMPDIR: home, RYONI_ENGINE_HOME: home, ...extra };
  const proc = spawn(process.execPath, [sdkCli, "oni-helper"], { cwd: home, env, timeout: 8_000, killSignal: "SIGKILL" });
  let stdout = "";
  proc.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
  proc.stdin.end(JSON.stringify(input));
  const [code] = await once(proc, "close");
  const saved = await readFile(join(home, "harness", "ryoni", "providers.json"), "utf8").catch(() => "");
  return { code, saved, frames: stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) };
}

test("ryoni without a Ryoku Account asks to sign in instead of failing silently", async () => {
  const { code, frames } = await ryoni({ ...request, harness: "ryoni", provider: "ember", model: "ember" });
  assert.equal(code, 1);
  assert.match(frames.at(-1).error, /Sign in to your Ryoku Account/);
});

async function fakeModel(seen) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", chunk => { body += chunk; }).on("end", () => {
      seen.push({ ...JSON.parse(body), path: req.url, authorization: req.headers.authorization });
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const content of ["Two ", "words"]) res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content } }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

test("ryoni streams a reply from a provider saved in Ryoni", async () => {
  const seen = [];
  const server = await fakeModel(seen);
  try {
    const local = { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "fixture", contextWindow: 32768 };
    const text = { ...request, messages: [{ role: "user", content: "sensitive selection" }] };
    const { code, frames } = await ryoni({ ...text, harness: "ryoni", provider: "local", model: "fixture" }, { local });
    assert.equal(code, 0, JSON.stringify(frames) + JSON.stringify(seen));
    assert.deepEqual(frames, [{ delta: "Two " }, { delta: "words" }, { done: true }]);
    assert.match(JSON.stringify(seen[0].messages), /Oni Helper/);
    assert.match(JSON.stringify(seen[0].messages), /sensitive selection/);
  } finally { server.close(); }
});

test("ryoni connects Ember from the Ryoku Account on the first ask and never saves its key", async () => {
  const seen = [];
  const server = await fakeModel(seen);
  const hub = await mkdtemp(join(root, "hub-"));
  await writeFile(join(hub, "ryoku-hub"), `#!/bin/sh\n[ "$1 $2" = "account ember" ] && echo '{"key":"emb_fixture_device_key","model":"ember"}'\n`, { mode: 0o700 });
  try {
    const extra = { PATH: hub + ":" + root, RYOKU_ACCOUNTS_URL: `http://127.0.0.1:${server.address().port}` };
    const text = { ...request, messages: [{ role: "user", content: "sensitive selection" }] };
    const { code, frames, saved } = await ryoni({ ...text, harness: "ryoni", provider: "ember", model: "ember" }, undefined, extra);
    assert.equal(code, 0, JSON.stringify(frames));
    assert.deepEqual(frames.at(-1), { done: true });
    assert.equal(seen[0].path, "/v1/ember/chat/completions");
    assert.equal(seen[0].model, "ember");
    assert.equal(seen[0].authorization, "Bearer emb_fixture_device_key");
    assert.deepEqual(JSON.parse(saved), { ember: "account" });
  } finally { server.close(); }
});

test("ryoni skips a provider it does not know instead of refusing every saved provider", async () => {
  const seen = [];
  const server = await fakeModel(seen);
  try {
    const local = { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "fixture", contextWindow: 32768 };
    const text = { ...request, messages: [{ role: "user", content: "hello" }] };
    const { code, frames } = await ryoni({ ...text, harness: "ryoni", provider: "local", model: "fixture" }, { local, "from-a-newer-ryoni": "x".repeat(12) });
    assert.equal(code, 0, JSON.stringify(frames));
    assert.deepEqual(frames.at(-1), { done: true });
  } finally { server.close(); }
});
