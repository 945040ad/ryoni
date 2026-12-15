import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, test, type TestContext } from "node:test";
import type { NativeSession } from "./src/harness/chat-state";
import type { OmpFrame } from "./src/harness/omp/client";

const root = await mkdtemp(join(tmpdir(), "ryoni-sdk-"));
// Update the actual environment so os.homedir() and subprocesses see the test home too.
function replaceEnv(values: NodeJS.ProcessEnv) {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, values);
}
const env = { ...process.env };
replaceEnv({ HOME: root, PATH: root, RYONI_ENGINE_HOME: root });
assert.equal(homedir(), root);
after(async () => { replaceEnv(env); await rm(root, { recursive: true, force: true }); });
const { harnessIds } = await import("../desktop/src/harness/harness-api");
// The registry returns all harnesses. Skip probing unrelated programs.
const cache = join(root, "harness-status.json");
await writeFile(cache, JSON.stringify(harnessIds.filter(id => id !== "ryoni")
  .map(id => ({ id, installed: false, models: [], checkedAt: Date.now() }))));
const { harnessAdapter, harnessModels, harnessRequest } = await import("./src/harness/registry");
const { openChatClient } = await import("./src/harness/chat-client");
const { readChat } = await import("./src/harness/chat-file");

test("Ryoni accepts only local servers and keeps provider keys out of the catalog", async () => {
  await assert.rejects(harnessRequest({ op: "harness-install", id: "ryoni" }), /built in/);
  await assert.rejects(harnessRequest({ op: "harness-default", id: "ryoni" }), /provider/);
  const baseUrl = "http://127.0.0.1:11434/v1";
  const local = { op: "harness-connect", id: "ryoni", provider: "local", baseUrl, model: "example" } as const;
  for (const url of ["https://remote.invalid", "http://localhost.invalid", "file:///tmp/model",
    "http://user@127.0.0.1", baseUrl + "?key=example", baseUrl + "#fragment"]) {
    await assert.rejects(harnessRequest({ ...local, baseUrl: url }));
  }
  for (const model of ["", "two words", "x".repeat(241)]) await assert.rejects(harnessRequest({ ...local, model }));
  const apiKey = "fixture-only-do-not-echo";
  const status = await harnessRequest({ op: "harness-connect", id: "ryoni", provider: "openai", apiKey });
  const builtin = status.harnesses?.find(row => row.id === "ryoni");
  assert.ok(builtin?.installed && !builtin.install);
  assert.deepEqual(builtin.connections, ["openai"]);
  const file = join(root, "harness/ryoni/providers.json");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(harnessModels("ryoni").some(row => row.provider === "openai"));
  assert.ok(!JSON.stringify(status).includes(apiKey));
  assert.ok(!(await readFile(cache, "utf8")).includes(apiKey));
  await harnessRequest({ op: "harness-disconnect", id: "ryoni", provider: "openai" });
  assert.deepEqual(harnessModels("ryoni"), []);
  assert.ok(!(await readFile(file, "utf8")).includes(apiKey));
});

async function localModel(t: TestContext, replies: ("answer" | "wait" | { name: string; args: object })[]) {
  const requests: { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] }[] = [];
  const server = createServer(async (req, res) => {
    if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
    let body = "";
    for await (const chunk of req) body += chunk;
    const n = requests.push(JSON.parse(body));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: object, finish_reason: string | null = null) => res.write(`data: ${JSON.stringify({
      choices: [{ index: 0, delta, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
    })}\n\n`);
    const reply = replies[n - 1];
    if (reply === "wait") { send({ content: "Waiting" }); return; } // Leave the response open until Stop.
    if (reply && reply !== "answer") {
      send({ tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: reply.name, arguments: JSON.stringify(reply.args) } }] });
      send({}, "tool_calls");
    } else {
      send({ content: "Turn " });
      send({ content: "complete." });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const status = await harnessRequest({ op: "harness-connect", id: "ryoni", provider: "local", baseUrl, model: "example" });
  assert.equal(status.defaultHarness, "omp");
  const model = harnessModels("ryoni").find(row => row.id === "example");
  assert.ok(model);
  return { requests, model };
}

test("Ryoni streams from a local model, honours approvals and resumes without a CLI", { timeout: 30_000 }, async t => {
  const write = { name: "write", args: { path: "note.txt", content: "approved" } };
  const { requests, model } = await localModel(t, [write, "answer", write, "answer", "wait"]);
  const adapter = harnessAdapter("ryoni");
  const chat = { id: "chat-000001", path: join(root, "chat.jsonl"), cwd: root };
  const frames: OmpFrame[] = [];
  const saved: NativeSession[] = [];
  for (const decision of ["Deny", "Approve Once"]) {
    const client = await openChatClient(adapter, { chat, native: saved.at(-1), model, instructions: "Be brief.", access: "ask",
      models: () => harnessModels("ryoni"), remember: session => { if (session) saved.push(session); } });
    client.subscribe(frame => {
      frames.push(frame);
      if (frame.type === "extension_ui_request" && frame.approval) client.send({ type: "extension_ui_response", id: frame.id, value: decision });
    });
    try {
      assert.equal(await client.prompt(decision === "Deny" ? "Write a note." : "Try again."), "Turn complete.");
      const stats = await client.request<{ tokens: { input: number; output: number } }>("get_session_stats");
      assert.deepEqual([stats.tokens.input, stats.tokens.output], [20, 6]);
      if (decision === "Deny") await assert.rejects(readFile(join(root, "note.txt")), { code: "ENOENT" });
      else assert.equal(await readFile(join(root, "note.txt"), "utf8"), "approved");
    } finally { await client.close(); }
  }
  const { id, file } = saved[0];
  assert.ok(file && file.startsWith(join(root, "harness/ryoni/sessions/")));
  assert.match(await readFile(file, "utf8"), /Write a note\.[\s\S]*Try again\./);
  assert.ok(saved.every(session => session.id === id && session.file === file));
  assert.equal(requests[0].model, "example");
  assert.ok(requests[0].tools?.some(tool => tool.function.name === "write"));
  assert.match(JSON.stringify(requests[2].messages), /Write a note\./);
  assert.equal(frames.filter(frame => frame.approval).length, 2);
  assert.ok(frames.some(frame => (frame.assistantMessageEvent as { delta?: string })?.delta === "Turn "));
  const { branch } = await readChat(chat.path);
  assert.deepEqual(branch.flatMap(({ message }) => message?.role === "toolResult" ? [message.isError] : []), [true, false]);

  const restricted = await openChatClient(adapter, { chat: { ...chat, id: "side", path: join(root, "side.jsonl") },
    model, instructions: "Answer only.", builtins: "none", models: () => [model], remember() {} });
  try {
    const started = new Promise<void>(resolve => restricted.subscribe(frame => { if (frame.type === "message_update") resolve(); }));
    const stopped = assert.rejects(restricted.prompt("Wait."), /stopped this turn/);
    await started;
    await restricted.request("abort_and_restore_queue");
    await stopped;
    assert.equal(requests[4].tools?.length ?? 0, 0);
    await harnessRequest({ op: "harness-disconnect", id: "ryoni", provider: "local" });
    await assert.rejects(restricted.prompt("Still there?"), /provider/);
    assert.equal(requests.length, 5, "an open session cannot keep using a removed provider");
  } finally { await restricted.close(); }
});

test("Ryoni shows plans and questions and delivers host tool results to the model", { timeout: 30_000 }, async t => {
  const tasks = [{ content: "Choose a colour", status: "in_progress" }];
  const { model, requests } = await localModel(t, [
    { name: "todo", args: { tasks } },
    { name: "ask_user", args: { question: "Which colour?", options: ["Blue", "Gold"] } },
    { name: "ryoni_palette", args: { colour: "Blue" } },
    "answer",
  ]);
  const client = await openChatClient(harnessAdapter("ryoni"), { model, access: "ask", instructions: "Choose a colour.",
    chat: { id: "colours", cwd: root, path: join(root, "colours.jsonl") }, models: () => [model], remember() {} });
  const frames: OmpFrame[] = [];
  client.subscribe(frame => {
    frames.push(frame);
    if (frame.type === "extension_ui_request" && frame.method === "ask")
      client.send({ type: "extension_ui_response", id: frame.id, answers: [{ id: "answer", selectedOptions: ["Blue"] }] });
    if (frame.approval) client.send({ type: "extension_ui_response", id: frame.id, value: "Approve Once" });
    if (frame.type === "host_tool_call")
      client.send({ type: "host_tool_result", id: frame.id, result: { content: [{ type: "text", text: "Palette saved." }] } });
  });
  try {
    await client.request("set_host_tools", { tools: [{ name: "ryoni_palette", label: "Palette", description: "Save the colour.",
      parameters: { type: "object", properties: { colour: { type: "string" } }, required: ["colour"] } }] });
    assert.equal(await client.prompt("Make a palette."), "Turn complete.");
    const state = await client.request<{ todoPhases: unknown[] }>("get_state");
    assert.deepEqual(state.todoPhases, [{ name: "", tasks }]);
    assert.deepEqual(frames.find(frame => frame.method === "ask")?.questions,
      [{ id: "answer", question: "Which colour?", options: [{ label: "Blue" }, { label: "Gold" }] }]);
    assert.deepEqual(frames.find(frame => frame.type === "host_tool_call")?.arguments, { colour: "Blue" });
    const results = requests[3].messages.filter(message => message.role === "tool");
    assert.deepEqual(results.map(message => message.content), ["Plan updated.", "Blue", "Palette saved."]);
  } finally { await client.close(); }
});

test("Stop restores steering that the model has not seen and drops it from the next turn", { timeout: 20_000 }, async t => {
  const { model, requests } = await localModel(t, ["wait", "answer"]);
  const client = await openChatClient(harnessAdapter("ryoni"), { model, instructions: "Be brief.",
    chat: { id: "stopping", cwd: root, path: join(root, "stopping.jsonl") }, models: () => [model], remember() {} });
  try {
    const started = new Promise<void>(resolve => client.subscribe(frame => { if (frame.type === "message_update") resolve(); }));
    const stopped = assert.rejects(client.prompt("Wait here."), /stopped this turn/);
    await started;
    await client.request("steer", { message: "Never execute this" });
    const held = await client.request("abort_and_restore_queue");
    await stopped;
    assert.deepEqual(held, { steering: [{ text: "Never execute this" }], followUp: [] });
    await client.prompt("Now carry on.");
    assert.doesNotMatch(JSON.stringify(requests), /Never execute this/);
    assert.doesNotMatch(await readFile(join(root, "stopping.jsonl"), "utf8"), /Never execute this/);
  } finally { await client.close(); }
});

test("provider filtering and bot defaults cannot route a Ryoni request to a different provider", async () => {
  const { ompChatRequest } = await import("./src/chat/session");
  const { previewBotModel } = await import("./src/harness/omp/models/connections");
  const { openBotChat } = await import("./src/harness/open-bot");
  for (const provider of ["openrouter", "openai"] as const)
    await harnessRequest({ op: "harness-connect", id: "ryoni", provider, apiKey: "fixture-only-key" });
  const { ompModelPicker } = await ompChatRequest({ op: "omp-model-picker", harness: "ryoni", query: "openai/ gpt" });
  assert.ok(ompModelPicker?.rows.length && ompModelPicker.rows.every(row => row.provider === "openai"));
  const choice = { harness: "ryoni", provider: "openai", model: "" } as const;
  assert.equal((await previewBotModel(choice))?.provider, "openai");
  const open = () => openBotChat(choice, root, root, { instructions: "", builtins: "none" });
  const bot = await open();
  await bot.client.close();
  assert.equal(bot.model.provider, "openai");
  await harnessRequest({ op: "harness-disconnect", id: "ryoni", provider: "openai" });
  await assert.rejects(open(), /available model/);
  const removed = { provider: "openai", id: "gpt-5.4-mini", harness: "ryoni" } as const;
  await assert.rejects(ompChatRequest({ op: "omp-chat-new", cwd: root, harness: "ryoni", model: removed }), /available model/);
});

test("changing the native model updates effort immediately and on reopen", async t => {
  const { ompChatRequest, stopOmpChats } = await import("./src/chat/session");
  t.after(stopOmpChats);
  await harnessRequest({ op: "harness-connect", id: "ryoni", provider: "openai", apiKey: "fixture-only-key" });
  const [a, b] = harnessModels("ryoni").filter(model => model.provider === "openai" && model.efforts?.includes("high") && model.effort === "medium");
  assert.ok(a && b);
  const { ompNewChat } = await ompChatRequest({ op: "omp-chat-new", cwd: root, harness: "ryoni", model: a, thinkingLevel: "high" });
  const chatId = ompNewChat!.id;
  assert.equal((await ompChatRequest({ op: "omp-connect", chatId })).ompChat?.thinking, "high");
  const changed = await ompChatRequest({ op: "omp-chat-model", chatId, model: { ...b, harness: "ryoni" }, thinkingLevel: "medium" });
  assert.equal(changed.ompChat?.thinking, "medium");
  await ompChatRequest({ op: "omp-disconnect", chatId });
  assert.equal((await ompChatRequest({ op: "omp-connect", chatId })).ompChat?.thinking, "medium");
});

test("Ryoni asks before shell commands by default and keeps credentials out of shell output", { timeout: 20_000 }, async t => {
  process.env.RYONI_TOOLS_TOKEN = "fixture-engine-token";
  process.env.OPENAI_API_KEY = "fixture-environment-key";
  t.after(() => { delete process.env.RYONI_TOOLS_TOKEN; delete process.env.OPENAI_API_KEY; });
  const apiKey = "fixture-shell-provider-key";
  await harnessRequest({ op: "harness-connect", id: "ryoni", provider: "anthropic", apiKey });
  await writeFile(join(root, "sample.txt"), apiKey + "\n");
  const command = '[[ ! -v RYONI_TOOLS_TOKEN && ! -v OPENAI_API_KEY ]] && read -r value < sample.txt && printf "isolated %s" "$value"';
  const { model, requests } = await localModel(t, [{ name: "bash", args: { command } }, "answer"]);
  const chat = { id: "shell", cwd: root, path: join(root, "shell.jsonl") };
  let nativeFile: string | undefined;
  const client = await openChatClient(harnessAdapter("ryoni"), { chat, model, instructions: "Check the sample.",
    models: () => [model], remember: session => { nativeFile = session?.file; } });
  const frames: OmpFrame[] = [];
  client.subscribe(frame => {
    frames.push(frame);
    if (frame.approval) client.send({ type: "extension_ui_response", id: frame.id, value: "Approve Once" });
  });
  try {
    await client.prompt("Check the sample.");
    assert.deepEqual(frames.filter(frame => frame.approval).map(frame => frame.title), ["Allow tool: bash"]);
    assert.equal(requests[1].messages.find(message => message.role === "tool")?.content, "isolated ••••••");
    assert.ok(nativeFile);
    assert.deepEqual(frames.filter(frame => JSON.stringify(frame).includes(apiKey)).map(frame => frame.type), []);
    for (const path of [chat.path, nativeFile]) assert.ok(!(await readFile(path, "utf8")).includes(apiKey));
  } finally { await client.close(); }
});

test("each built-in catalog uses the selected Ryoni key even with another CLI configured", async t => {
  const { selectedModel } = await import("./src/harness/ryoni/providers");
  process.env.PI_OFFLINE = "1";
  process.env.OPENAI_API_KEY = "fixture-other-account";
  t.after(() => { delete process.env.PI_OFFLINE; delete process.env.OPENAI_API_KEY; });
  for (const provider of ["openai", "anthropic", "google", "openrouter", "mistral", "deepseek"] as const) {
    const apiKey = "fixture-owned-" + provider;
    await harnessRequest({ op: "harness-connect", id: "ryoni", provider, apiKey });
    const choice = harnessModels("ryoni").find(row => row.provider === provider);
    assert.ok(choice, provider);
    const { model, modelRuntime } = await selectedModel(choice);
    assert.equal(model.provider, provider);
    assert.equal((await modelRuntime.getAuth(model))?.auth.apiKey, apiKey);
    await harnessRequest({ op: "harness-disconnect", id: "ryoni", provider });
    await assert.rejects(selectedModel(choice), /provider/);
  }
});
