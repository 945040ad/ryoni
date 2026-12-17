import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { VaultRequest } from "../desktop/src/agent-vault-api";
import type { BotAppsRequest, ConnectorTarget } from "../desktop/src/connector-app-api";

test("Agent Vault enforces the desktop session, scope and consent across both chat and worker host tools", async t => {
  const home = await mkdtemp(join(tmpdir(), "ryoni-vault-"));
  const previous = process.env.RYONI_ENGINE_HOME;
  process.env.RYONI_ENGINE_HOME = home;
  const original = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.RYONI_ENGINE_HOME;
    else process.env.RYONI_ENGINE_HOME = previous;
    await rm(home, { recursive: true, force: true });
  });
  const { openBotApps } = await import("./src/bot-apps");
  const { pendingConversationApprovals, answerConversationApproval } = await import("./src/conversation-approvals");
  const key = randomUUID(), token = randomUUID(), passphrase = randomUUID(), owner = randomUUID();
  const previousFile = join(home, "bot-apps.json");
  const file = join(home, "agent-vault.enc");
  await writeFile(previousFile, JSON.stringify([{ id: "old", app: "figma", name: "Figma", route: "composio", botIds: ["alpha"],
    enabled: true, projectAccess: true, url: "https://backend.composio.dev/old-session", credentials: { header: { name: "x-api-key", value: key } } }]));
  let broker = await openBotApps(id => ["alpha", "beta", "controller"].includes(id));
  t.after(() => broker.close());
  const request = (req: BotAppsRequest) => broker.handle(req, owner);
  const manage = (req: VaultRequest) => request({ op: "agent-vault", request: req });
  const signal = new AbortController().signal;
  const chat = (id: string) => broker.tools({ kind: "project" }, () => ({ kind: "project", id, title: "Test" }))[0];
  const bot = (id: string) => broker.tools({ kind: "bot", id }, () => ({ kind: "bot", id, title: "Full access", fullAccess: true }))[0];
  const grant = (connectionId: string, target: ConnectorTarget, enabled = true) => request({ op: "bot-apps-access", target, enabled, connectionId });
  function decision(allow: boolean) {
    const [pending] = pendingConversationApprovals();
    assert.equal(pending.action, "vault");
    assert(!JSON.stringify(pending).includes(key));
    assert(!JSON.stringify(pending).includes(token));
    answerConversationApproval(pending.id, allow);
  }
  assert.equal((await manage({ action: "status" })).vault?.status, "new");
  assert.equal((await manage({ action: "create", passphrase })).vault?.previousKeys, 1);
  assert((await manage({ action: "create", passphrase })).botAppError);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal(await chat("chat-one").run({ action: "apps" }, signal), "[]");
  const imported = (await manage({ action: "import" })).vault!;
  const project = imported.sources[0].id;
  assert(!JSON.stringify(imported).includes(key));
  const saved = await readFile(previousFile, "utf8");
  assert(!saved.includes(key) && !saved.includes("old-session"));
  assert((await broker.handle({ op: "agent-vault", request: { action: "remove", id: project } }, randomUUID())).botAppError);
  assert.throws(() => broker.requireOwner("untrusted"));
  for (const endpoint of ["http://service.test", "https://user:key@service.test/", "https://service.test/?token=bad"]) {
    assert((await manage({ action: "save", input: { kind: "api", storage: "local", name: "Unsafe", secret: token, method: "GET", auth: "bearer", endpoint } })).botAppError);
  }
  const created = (await manage({ action: "save", input: { kind: "api", storage: "local", name: "Deployment status", secret: token,
    method: "GET", auth: "bearer", endpoint: "https://service.test/release" } })).vault!;
  const id = created.apps[0].id;
  assert.equal(bot("alpha"), undefined);
  const worker = { kind: "bot" as const, id: "alpha" };
  assert((await grant(id, { kind: "bot", id: "controller" })).botAppError);
  await grant(id, worker);
  await grant(id, { kind: "project", chatId: "chat-one" });
  assert.equal(bot("beta"), undefined);
  assert.equal(await chat("chat-two").run({ action: "apps" }, signal), "[]");
  assert.match(String(await chat("chat-one").run({ action: "apps" }, signal)), /Deployment status/);
  assert.equal((await broker.handle({ op: "bot-apps-list" })).botApps?.length, 1);
  assert((await broker.handle({ op: "bot-apps-enabled", connectionId: id, enabled: false })).botAppError);
  let sent = 0;
  globalThis.fetch = async (target, init) => {
    assert.equal(String(target), "https://service.test/release");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + token);
    sent++;
    return Response.json({ success: true, note: token, password: "hidden-password" });
  };
  const call = { action: "call", app: id, tool: "request" };
  await assert.rejects(chat("chat-two").run(call, signal));
  await assert.rejects(chat("chat-one").run({ ...call, arguments: { url: "https://other.test" } }, signal));
  const rejected = bot("alpha").run(call, signal);
  decision(false);
  await assert.rejects(rejected, /did not approve/);
  assert.equal(sent, 0);
  const accepted = bot("alpha").run(call, signal);
  await manage({ action: "save", input: { kind: "api", storage: "local", name: "Separate API", secret: randomUUID(),
    method: "GET", auth: "bearer", endpoint: "https://other.test/check" } });
  assert.equal(pendingConversationApprovals().length, 1);
  const unrelated = (await manage({ action: "status" })).vault!.sources.at(-1)!;
  await manage({ action: "remove", id: unrelated.id });
  decision(true);
  assert.deepEqual(JSON.parse(String(await accepted)), { success: true, note: "[hidden]", password: "[hidden]" });
  assert.equal(sent, 1);
  const canceled = assert.rejects(chat("chat-one").run(call, signal));
  await grant(id, { kind: "project", chatId: "chat-one" }, false);
  await canceled;
  assert.equal(pendingConversationApprovals().length, 0);
  const waiting = assert.rejects(bot("alpha").run(call, signal));
  await manage({ action: "lock" });
  await waiting;
  assert.equal(sent, 1);
  assert.equal(bot("alpha"), undefined);
  broker.close();
  broker = await openBotApps(value => value === "alpha");
  assert.equal((await manage({ action: "status" })).vault?.status, "locked");
  assert((await manage({ action: "unlock", passphrase: randomUUID() })).botAppError);
  const unlocked = (await manage({ action: "unlock", passphrase })).vault!;
  assert(unlocked.events.some(e => e.outcome === "denied"));
  assert(unlocked.events.some(e => e.outcome === "allowed"));
  assert(!JSON.stringify(unlocked).includes(token));
  assert(bot("alpha"));
  await request({ op: "bot-apps-enabled", connectionId: id, enabled: false });
  assert.equal(bot("alpha"), undefined);
  await request({ op: "bot-apps-enabled", connectionId: id, enabled: true });
  const rotating = assert.rejects(bot("alpha").run(call, signal));
  await manage({ action: "rotate", id: created.sources[1].id, secret: randomUUID() });
  await rotating;
  assert.equal(pendingConversationApprovals().length, 0);
  await manage({ action: "remove", id: created.sources[1].id });
  assert.equal(bot("alpha"), undefined);

  let user = "", executionCount = 0, deleted = 0, wrongUser = false;
  let wrongSession = false, relinkOnCreate = false, wrongConfig = false, revokeCalls = 0, echoKey = false;
  globalThis.fetch = async (target, init) => {
    const url = new URL(String(target));
    assert.equal(url.origin, "https://backend.composio.dev");
    assert.equal(new Headers(init?.headers).get("x-api-key"), key);
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.pathname.endsWith("/toolkits")) return Response.json({ items: [{ slug: "figma", name: echoKey ? key : "Figma" }] });
    if (url.pathname.endsWith("/session")) {
      assert.deepEqual(body.toolkits, { enable: ["figma"] });
      assert.equal(body.workbench.enable || body.proxy_execute.enable || body.manage_connections.enable, false);
      if (!user) user = body.user_id;
      else {
        assert.equal(body.user_id, user);
        assert.deepEqual(body.connected_accounts, { figma: ["ca_1"] });
        assert.deepEqual(body.auth_configs, { figma: "config_1" });
        assert.equal(body.multi_account.require_explicit_selection, true);
        assert.deepEqual(body.tools, { figma: { enable: ["FIGMA_GET_FILE"] } });
        if (relinkOnCreate) wrongConfig = true;
      }
      return Response.json({ session_id: "session_a", config: { user_id: user, toolkits: { enabled: ["figma"] },
        tools: { figma: { enabled: ["FIGMA_GET_FILE"] } }, auth_configs: body.auth_configs,
        connected_accounts: wrongSession ? { figma: ["ca_other"] } : body.connected_accounts, instant: false,
        manage_connections: { enabled: false }, workbench: { enable: false }, proxy_execute: { enable: false } } });
    }
    if (url.pathname.endsWith("/link")) return Response.json({ connected_account_id: "ca_1", redirect_url: "https://connect.composio.dev/link/a" });
    if (url.pathname.endsWith("/connected_accounts/ca_1")) return Response.json({ user_id: wrongUser ? "other" : user, id: "ca_1",
      status: "ACTIVE", is_disabled: false, toolkit: { slug: "figma" }, auth_config: { id: wrongConfig ? "config_2" : "config_1", is_disabled: false }, data: { private: "credential" } });
    if (url.pathname.endsWith("/connected_accounts/ca_1/revoke")) {
      assert.equal(init?.method, "POST");
      revokeCalls++;
      return Response.json({ connected_account: { id: revokeCalls === 1 ? "ca_other" : "ca_1", status: "REVOKED" } });
    }
    if (url.pathname.endsWith("/tools")) {
      assert.equal(url.searchParams.get("toolkit_slug"), "figma");
      return Response.json({ items: [{ slug: "FIGMA_GET_FILE", toolkit: { slug: "figma" } }, { slug: "OTHER_ACTION", toolkit: { slug: "other" } }] });
    }
    if (url.pathname.endsWith("/execute")) {
      assert.equal(body.account, "ca_1");
      assert.equal(body.tool_slug, "FIGMA_GET_FILE");
      assert.deepEqual(body.arguments, { file: "requested" });
      executionCount++;
      return Response.json({ result_type: "completed", data: { label: "Design", extra: key } });
    }
    if (init?.method === "DELETE") { deleted++; return Response.json({}); }
    throw new Error("Unexpected route");
  };
  echoKey = true;
  const reflected = await request({ op: "bot-apps-search", vaultId: project, query: "figma" });
  assert(reflected.botAppError && !JSON.stringify(reflected).includes(key));
  echoKey = false;
  assert.equal((await request({ op: "bot-apps-search", vaultId: project, query: "figma" })).connectorSearch?.[0].slug, "figma");
  const setup = await request({ op: "bot-apps-connect", setup: { route: "composio", app: "figma", vaultId: project, replaceId: "old" } });
  const status = () => request({ op: "bot-apps-status", flowId: setup.botAppFlow!.id });
  let result = await status();
  for (let attempt = 0; attempt < 50 && !result.botApps && !result.botAppFlow?.error; attempt++) {
    await wait(60);
    result = await status();
  }
  assert.equal(result.botAppFlow?.stage, "connected", result.botAppFlow?.error);
  assert.equal(result.botApps?.length, 1);
  assert.deepEqual(result.botApps![0].botIds, []);
  assert.equal(result.botApps![0].projectAccess, false);
  const app = result.botApps![0].id;
  await grant(app, { kind: "project" });
  const actions = String(await chat("chat-two").run({ action: "tools", app }, signal));
  assert.match(actions, /FIGMA_GET_FILE/);
  assert.doesNotMatch(actions, /OTHER_ACTION|credential/);
  const args = { file: "requested" };
  const run = () => chat("chat-two").run({ action: "call", app, tool: "FIGMA_GET_FILE", arguments: args }, signal);
  const response = run();
  args.file = "replaced";
  decision(true);
  assert.equal(JSON.parse(String(await response)).extra, "[hidden]");
  assert.equal(executionCount, 1);
  assert.equal(deleted, 2);
  wrongUser = true;
  const invalid = run();
  decision(true);
  await assert.rejects(invalid, /does not match/);
  assert.equal(executionCount, 1);
  await assert.rejects(chat("chat-two").run({ action: "call", app, tool: "COMPOSIO_REMOTE_BASH_TOOL" }, signal));
  wrongUser = false;
  wrongSession = true;
  const mismatch = run();
  decision(true);
  await assert.rejects(mismatch, /did not confirm/);
  wrongSession = false;
  relinkOnCreate = true;
  const relinked = run();
  decision(true);
  await assert.rejects(relinked, /account changed/);
  assert.equal(executionCount, 1);
  assert.equal(deleted, 4);
  relinkOnCreate = wrongConfig = false;
  const revoke = { action: "revoke", id: app } as const;
  assert((await broker.handle({ op: "agent-vault", request: revoke }, randomUUID())).botAppError);
  assert.equal(revokeCalls, 0);
  const pending = assert.rejects(run());
  assert.match((await manage(revoke)).botAppError!, /paused/);
  await pending;
  assert.equal(pendingConversationApprovals().length, 0);
  assert.equal(await chat("chat-two").run({ action: "apps" }, signal), "[]");
  assert.equal((await manage({ action: "status" })).vault!.apps[0].enabled, false);
  const removed = (await manage(revoke)).vault!;
  assert.equal(removed.apps.length, 0);
  assert.equal(removed.events[0].action, "Revoked in Composio");
  assert.equal(revokeCalls, 2);
  assert.equal(executionCount, 1);
  await t.test("the owner scopes a Varlock command to one folder and approves the exact worker call", async () => {
    const variable = "SERVICE_TOKEN";
    await writeFile(join(home, ".env.schema"), "# @plugin(never-execute)\nSERVICE_TOKEN=hidden\nSECOND_KEY=\nPATH=\n");
    const schema = await manage({ action: "schema", directory: home });
    assert.deepEqual(schema.vault?.variables, [variable, "SECOND_KEY"]);
    await writeFile(join(home, "test tool.mjs"), [
      'import {writeFile} from "node:fs/promises";',
      'import {request} from "node:http";',
      'await writeFile("started","true");',
      'const env=process.env;',
      'const denied=await new Promise((resolve,reject)=>{',
      ' const req=request(env.HTTPS_PROXY,{method:"CONNECT",path:"blocked.invalid:443",headers:{host:"blocked.invalid:443"}});',
      ' req.on("connect",(response,socket)=>{socket.destroy();resolve(response.statusCode)});req.on("error",reject);req.end();',
      '});',
      'console.log(JSON.stringify({denied,placeholder:env.SERVICE_TOKEN?.startsWith("ryoni-"), unknown:!!env.OTHER_CREDENTIAL,',
      '  realKey:Object.values(env).some(v=>v.includes(' + JSON.stringify(token) + ')),',
      '  proxy:!!env.HTTPS_PROXY, ca:!!env.NODE_EXTRA_CA_CERTS, argument:process.argv[2]}));',
    ].join("\n"));
    const input = { kind: "project", name: "Test command", storage: "local", method: "GET", auth: "bearer",
      endpoint: "https://example.test/releases", secret: token, project: { directory: home, variable, command: 'node "test tool.mjs" "$(no-expansion)"' } } as const;
    for (const bad of ["NODE_OPTIONS", "LD_PRELOAD", "PATH", "VARLOCK_SECRET", "BAD_TOKEN\nEVIL_TOKEN"]) {
      assert((await manage({ action: "save", input: { ...input, project: { ...input.project, variable: bad } } })).botAppError);
    }
    const saved = (await manage({ action: "save", input })).vault!;
    assert(!JSON.stringify(saved).includes(token));
    const link = saved.apps[0];
    await grant(link.id, { kind: "project" });
    const tools = (cwd: string) => broker.tools({ kind: "project" }, () => ({ kind: "project", cwd, title: "Test", id: "chat-one" }))[0];
    assert.equal(await tools(tmpdir()).run({ action: "apps" }, signal), "[]");
    assert.match(String(await tools(home).run({ action: "apps" }, signal)), /Test command/);
    const action = { action: "call", app: link.id, tool: "run" };
    await assert.rejects(tools(home).run({ ...action, arguments: { command: "anything" } }, signal));
    const denied = tools(home).run(action, signal);
    assert(pendingConversationApprovals()[0].detail?.includes(input.project.command));
    decision(false);
    await assert.rejects(denied, /did not approve/);
    await assert.rejects(stat(join(home, "started")));
    await grant(link.id, worker);
    const approved = bot("alpha").run(action, signal);
    decision(true);
    assert.deepEqual(JSON.parse(String(await approved)).output, { denied: 403, placeholder: true, unknown: false, realKey: false,
      proxy: true, ca: true, argument: "$(no-expansion)" });
    await writeFile(join(home, "test tool.mjs"), [
      'import {writeFileSync} from "node:fs";',
      'process.on("SIGTERM", () => {});',
      'writeFileSync("running", String(process.pid));',
      'setTimeout(() => writeFileSync("late","still running"), 5000);',
    ].join("\n"));
    const running = assert.rejects(bot("alpha").run(action, signal));
    decision(true);
    for (let i = 0; i < 90 && !await stat(join(home, "running")).catch(() => false); i++) await wait(40);
    const childPid = Number(await readFile(join(home, "running"), "utf8"));
    await manage({ action: "lock" });
    await running;
    await wait(250);
    assert.throws(() => process.kill(childPid, 0), /ESRCH/);
    await manage({ action: "unlock", passphrase });
    await manage({ action: "remove", id: link.vaultId! });
  });
  await t.test("a local MCP server exposes just its selected tool after an owner check", async () => {
    await writeFile(join(home, "server.mjs"), [
      'import {createInterface} from "node:readline";',
      'const inputSchema={type:"object", properties:{build:{type:"string"}}};',
      'for await(const line of createInterface({input:process.stdin})) {',
      ' const {id,method,params} = JSON.parse(line); if (id === undefined) continue;',
      ' const result = method==="initialize" ? {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"local",version:"1"}} :',
      ' method==="tools/list" ? {tools:[{name:"other",inputSchema},{name:"check",inputSchema}]} :',
      ' {content:[{type:"text",text:params.name+" "+params.arguments.build+" "+process.env.SERVICE_TOKEN}]};',
      ' console.log(JSON.stringify({jsonrpc:"2.0",id,result}));',
      '}',
    ].join("\n"));
    const probe = { action: "discover", project: { directory: home, variable: "", command: "node server.mjs" } } as const;
    assert((await broker.handle({ op: "agent-vault", request: probe }, randomUUID())).botAppError);
    assert.deepEqual((await manage(probe)).vault?.discoveredTools, ["check", "other"]);
    const saved = (await manage({ action: "save", input: { kind: "project", name: "Build check", storage: "local", method: "POST",
      auth: "x-api-key", endpoint: "https://example.test/build", secret: token,
      project: { directory: home, variable: "SERVICE_TOKEN", command: "node server.mjs", mcpTool: "check" } } })).vault!;
    const link = saved.apps[0];
    await grant(link.id, worker);
    assert.equal(bot("alpha"), undefined);
    const check = await manage({ action: "check", id: link.vaultId! });
    assert(check.vault?.sources.find(source => source.id === link.vaultId)?.verifiedAt, check.botAppError);
    const tools = JSON.parse(String(await bot("alpha").run({ action: "tools", app: link.id }, signal))).tools;
    assert.deepEqual(tools.map((tool: { name: string }) => tool.name), ["check"]);
    assert.equal(tools[0].inputSchema.properties.build.type, "string");
    const action = { action: "call", app: link.id, arguments: { build: "ready" } };
    await assert.rejects(bot("alpha").run({ ...action, tool: "other" }, signal));
    const call = bot("alpha").run({ ...action, tool: "check" }, signal);
    decision(true);
    const answer = String(await call);
    assert.match(answer, /check ready \[hidden\]/);
    assert(!answer.includes(token));
    await manage({ action: "rotate", id: link.vaultId!, secret: randomUUID() });
    assert.equal(bot("alpha"), undefined);
    await manage({ action: "remove", id: link.vaultId! });
  });
  await t.test("renewing an expired Infisical session preserves its grants and requires a new approval", async () => {
    const ca = execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(home, "ca-key"), "-days", "1",
      "-subj", "/CN=session.test", "-addext", "basicConstraints=critical,CA:TRUE"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const saved = (await manage({ action: "save", input: { kind: "api", storage: "infisical", secret: token, ca, name: "Managed",
      endpoint: "https://example.test/data", method: "GET", auth: "bearer", proxy: "http://127.0.0.1:9",
      sessionExpiresAt: Date.now() + 300 } })).vault!;
    const link = saved.apps[0];
    await grant(link.id, worker);
    const run = () => bot("alpha").run({ action: "call", app: link.id, tool: "request" }, signal);
    const cancelled = assert.rejects(run());
    assert.equal(pendingConversationApprovals().length, 1);
    await wait(350);
    await cancelled;
    assert.equal(bot("alpha"), undefined);
    const renewed = (await manage({ action: "rotate", id: link.vaultId!, secret: randomUUID(), sessionExpiresAt: Date.now() + 60_000 })).vault!;
    assert.deepEqual(renewed.apps[0].botIds, ["alpha"]);
    const second = run();
    decision(false);
    await assert.rejects(second, /did not approve/);
    await manage({ action: "remove", id: link.vaultId! });
  });
  const clock = Date.now;
  try {
    Date.now = () => clock() + 16 * 60_000;
    assert.equal((await manage({ action: "status" })).vault?.status, "locked");
    assert.equal(await chat("chat-two").run({ action: "apps" }, signal), "[]");
  } finally { Date.now = clock; }
  broker.close();
  const bytes = await readFile(file);
  for (const fragment of [key, token, user, passphrase, "Deployment status", "ca_1"]) assert(!bytes.includes(fragment));
  bytes[bytes.length - 1] ^= 1;
  await writeFile(file, bytes);
  assert((await manage({ action: "unlock", passphrase })).botAppError);
});

test("long app responses remain valid JSON and mask known credentials before truncation", async () => {
  const { boundedResult, newSource, safeOutput } = await import("./src/agent-vault-transport");
  const secret = randomUUID();
  const source = newSource({ name: "Design", secret, storage: "local", kind: "composio" });
  const encoded = boundedResult(safeOutput({ echo: secret, payload: '"'.repeat(32000) }, source));
  assert(encoded.length <= 28000);
  assert(!encoded.includes(secret));
  assert(JSON.parse(encoded).truncated);
});

test("Infisical uses the configured CONNECT proxy, its CA, and a placeholder on the inner request", async t => {
  const { newSource, vaultRequest, checkSession } = await import("./src/agent-vault-transport");
  const home = await mkdtemp(join(tmpdir(), "ryoni-proxy-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "key", "-out", "cert", "-days", "1",
    "-subj", "/CN=service.test", "-addext", "subjectAltName=DNS:service.test", "-addext", "basicConstraints=critical,CA:TRUE"],
    { cwd: home, stdio: "ignore" });
  const secret = randomUUID(), ca = await readFile(join(home, "cert"), "utf8");
  const proxy = createServer();
  let decisions = "discovery";
  const tls = httpsServer({ key: await readFile(join(home, "key")), cert: ca }, (req, res) => {
    if (req.method === "HEAD") {
      assert.equal(req.headers.authorization, undefined);
      assert.equal(req.url, "/api/v1/agent-vault/session/services");
      res.writeHead(200, { "x-agent-vault-api-url": "https://service.test/api", "x-agent-vault-decision": decisions });
      return res.end();
    }
    assert.equal(req.headers.authorization, "Bearer agent-vault");
    assert.equal(req.headers["proxy-authorization"], undefined);
    assert.equal(req.url, "/v1/status");
    res.end(JSON.stringify({ result: "ok" }));
  });
  proxy.on("connect", (req, socket) => {
    if (req.url === "app.infisical.com:443") {
      socket.end("HTTP/1.1 200 Connection Established\r\nX-Agent-Vault-Api-Url: https://service.test/api\r\n\r\n");
      return;
    }
    assert.equal(req.url, "service.test:443");
    assert.equal(req.headers["proxy-authorization"], "Basic " + Buffer.from("x-agent-vault:" + secret).toString("base64"));
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    tls.emit("connection", socket);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  t.after(() => { proxy.close(); tls.close(); });
  const address = proxy.address();
  assert(address && typeof address !== "string");
  const input = { name: "Check", endpoint: "https://service.test/v1/status", method: "GET", auth: "bearer", kind: "api",
    storage: "infisical", secret, ca, proxy: "http://127.0.0.1:" + address.port } as const;
  assert.throws(() => newSource({ ...input, proxy: "http://example.org" }));
  assert.throws(() => newSource({ ...input, ca: "bad certificate" }));
  assert.throws(() => newSource({ ...input, sessionExpiresAt: Date.now() - 1 }));
  await assert.rejects(vaultRequest({ ...newSource(input), sessionExpiresAt: Date.now() - 1 }, "", AbortSignal.timeout(4000)), /expired/);
  await checkSession(newSource(input), AbortSignal.timeout(4000));
  decisions = "forward";
  await assert.rejects(checkSession(newSource(input), AbortSignal.timeout(4000)), /Could not verify/);
  const result = await vaultRequest(newSource(input), "", AbortSignal.timeout(4000));
  assert.deepEqual(result, { result: "ok" });
});

test("OMP keeps profiles, model credentials and desktop sockets while dropping unrelated variables", async () => {
  const { ompEnvironment } = await import("./src/harness/omp/environment");
  const keep = { HOME: "/home/owner", PI_CODING_AGENT_DIR: "/profile", OMP_PROFILE: "user", OPENAI_API_KEY: randomUUID(),
    HTTPS_PROXY: "http://proxy.example", WAYLAND_DISPLAY: "wayland-0", LIBEI_SOCKET: "ryoku-eis-0", SSH_AUTH_SOCK: "/socket", PATH: "/bin" };
  assert.deepEqual(ompEnvironment("/project", { ...keep, NODE_OPTIONS: "-r other", COMPOSIO_API_KEY: randomUUID(),
    INFISICAL_TOKEN: randomUUID(), AWS_SECRET_ACCESS_KEY: randomUUID(), PRIVATE_API_KEY: randomUUID(), PWD: "/tmp" }),
    { ...keep, PWD: "/project" });
});
