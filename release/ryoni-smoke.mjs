// Exercise the shipped desktop protocol with no provider account, standalone CLI or real workspace.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const home = await mkdtemp(join(tmpdir(), "ryoni-smoke-"));
const project = join(home, "project");
const engine = resolve(process.argv[2], "bin/ryoku-ryoni-engine");
const env = { HOME: home, PATH: "/usr/bin:/bin", LANG: "C.UTF-8", XDG_RUNTIME_DIR: home, DBUS_SESSION_BUS_ADDRESS: "unix:path=" + home + "/no-bus" };
if (process.env.RYONI_CHROMIUM) env.RYONI_CHROMIUM = process.env.RYONI_CHROMIUM;
function rpc(action) {
  return new Promise((done, fail) => {
    const child = execFile(engine, [action ? "rpc" : "stop"], { env, cwd: home, timeout: 30000 }, (error, output) => {
      if (error) return fail(error);
      try { done(action ? JSON.parse(output) : undefined); } catch (e) { fail(e); }
    });
    child.stdin.end(JSON.stringify(action));
  });
}

const requests = [];
let decision;
const server = createServer(async (req, res) => {
  if (req.method === "GET") {
    res.setHeader("content-type", "text/html");
    return res.end(req.url === "/keyboard" ? `<!doctype html><title>Keyboard</title>
      <input autofocus oninput="document.title=this.value" onfocus="document.title='Field'">
      <button onfocus="document.title='Button'" onclick="document.title='Clicked'">Test</button>
      <script>onkeydown=e=>{if(e.key==='Escape')document.title='Escaped'}</script>` : "");
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const message = JSON.parse(body);
  requests.push(message);
  const answer = JSON.stringify(message.messages).includes("Check the handoff") ? "QUESTION: Which document?"
    : message.tools?.some(t => t.function.name === "task") ? "Review complete" : "Evidence from the reviewer";
  res.writeHead(200, { "content-type": "text/event-stream" });
  const reply = (delta, finish_reason = null) => res.write("data: " + JSON.stringify({
    choices: [{ index: 0, delta, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
  }) + "\n\n");
  if (decision) {
    const call = (name, args) => ({ index: 0, id: name + requests.length, type: "function", function: { name, arguments: JSON.stringify(args) } });
    const write = content => call("write", { path: decision.path, content });
    const step = decision.calls++;
    if (decision.order === "handoff" && step < 2) {
      // A model can accidentally ask the worker to choose instead of preserving the owner's request.
      const tool = step === 0 ? call("load_tool", { name: "ryoni_tasks" })
        : call("ryoni_tasks", { action: "assign", botId: "reviewer", title: "Save choice", prompt: "Please choose either pine or plum. Write the choice." });
      reply({ tool_calls: [tool] });
      reply({}, "tool_calls");
    } else if (step === 0) {
      const ask = call("ryoni_ask_owner", { question: "Pine or plum?" });
      const calls = [ask];
      if (decision.order === "after") calls.push(write("pine"));
      if (decision.order === "before") calls.unshift(write("pine"));
      reply({ tool_calls: calls.map((tool, index) => ({ ...tool, index })) });
      reply({}, "tool_calls");
    } else if (step === 1) {
      // A second model call must only happen once the owner answers.
      reply({ tool_calls: [write(JSON.stringify(message.messages).includes("Choose plum") ? "plum" : "pine")] });
      reply({}, "tool_calls");
    } else {
      reply({ content: step === 2 ? "Saved plum." : '{"accepted":true}' });
      reply({}, "stop");
    }
  } else if (requests.length === 1) {
    const tasks = ["Code", "Tests"].map(description => ({ description, assignment: "Check " + description }));
    reply({ tool_calls: [{ index: 0, id: "delegation", type: "function", function: { name: "task", arguments: JSON.stringify({ tasks }) } }] });
    reply({}, "tool_calls");
  } else {
    reply({ content: answer });
    reply({}, "stop");
  }
  res.end("data: [DONE]\n\n");
});

try {
  await mkdir(project);
  await writeFile(join(project, "AGENTS.md"), "Follow the fixture rules.\n" + "Example project rule.\n".repeat(300) + "End of rules.");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const catalog = await rpc({ op: "harness-connect", id: "ryoni", provider: "local",
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1", model: "tiny", contextWindow: 4096 });
  assert.equal(catalog.defaultHarness, "ryoni");
  const [model] = catalog.harnesses.find(row => row.id === "ryoni").models;
  assert.equal(model.context, 4096);
  const review = await rpc({ op: "omp-chat-new", harness: "ryoni", cwd: project, model, permission: "ask" });
  const chatId = review.ompNewChat.id;
  const draft = "Check this project.";
  await rpc({ op: "omp-chat-draft", chatId, text: "Check this" });
  await rpc({ op: "omp-chat-draft", chatId, text: draft });
  const cleared = (await rpc({ op: "omp-chat-new", harness: "ryoni", cwd: project, model })).ompNewChat.id;
  await rpc({ op: "omp-chat-draft", chatId: cleared, text: "Discard this draft" });
  await rpc({ op: "omp-chat-draft", chatId: cleared, text: "" });
  const socket = join(home, (await readdir(home)).find(name => name.startsWith("ryoni-")), "engine.sock");
  await access(socket);
  await rpc();
  await assert.rejects(access(socket), { code: "ENOENT" }, "stop must retire the old listener before a new request");
  const restored = await rpc({ op: "omp-chats", refresh: true });
  assert.ok(!restored.ompChats.some(row => row.id === cleared), "discarding the only draft must not leave an empty chat");
  const pending = restored.ompChats.filter(row => row.id === chatId);
  assert.equal(pending.length, 1, "an unsent first draft must reopen after an engine restart");
  assert.equal(pending[0].cwd, project);
  assert.equal(pending[0].harness, "ryoni");
  assert.equal(pending[0].model.id, model.id);
  assert.equal(restored.workspace.ompDrafts[chatId], draft);
  assert.equal(restored.workspace.ompChatAccess[chatId], "ask");
  assert.deepEqual((await rpc({ op: "omp-chat", chatId })).ompChat.messages, []);
  await rpc({ op: "omp-chat-draft", chatId, text: "" });
  await rpc({ op: "omp-chat-draft", chatId, text: draft });
  assert.equal(requests.length, 0);
  const fresh = await rpc({ op: "omp-chat-new", harness: "ryoni", cwd: project, model });
  const goalChat = fresh.ompNewChat.id;
  assert.equal(fresh.workspace.ompChatAccess[goalChat], "full");
  assert.equal(fresh.workspace.bots.find(bot => bot.id === "controller").permission, "full");
  assert.equal(fresh.workspace.preferences.sharedModel.harness, "ryoni");
  let { ompChat: chat } = await rpc({ op: "omp-send", chatId, text: draft });
  let approvals = 0;
  for (let i = 0; i < 100 && (chat.busy || chat.queued || !requests.length); i++) {
    if (chat.dialogs?.length) {
      const dialog = chat.dialogs[0];
      assert.match(dialog.title, /task/);
      approvals++;
      await rpc({ op: "omp-dialog-answer", chatId, dialogId: dialog.id, answer: { value: "Approve Once" } });
    }
    await wait(80);
    chat = (await rpc({ op: "omp-chat", chatId })).ompChat;
    assert.ifError(chat.error);
  }
  assert.equal(approvals, 1);
  assert.match(JSON.stringify(chat.messages), /Review complete/);
  const sent = await rpc({ op: "omp-chats", refresh: true });
  assert.equal(sent.workspace.ompDrafts?.[chatId], undefined);
  assert.equal(sent.ompChats.filter(row => row.id === chatId).length, 1);
  console.log("An unsent first message reopened with its project, model and access and sent once.");
  assert.equal(requests.length, 4);
  const [first, ...rest] = requests;
  assert.equal(first.max_tokens ?? first.max_completion_tokens, 512);
  assert.match(JSON.stringify(first.messages), /fixture rules/);
  assert.match(JSON.stringify(first.messages), /RTK/);
  assert.ok(first.tools.some(t => t.function.name === "ryoni_prowl"));
  const optional = first.tools.find(t => t.function.name === "load_tool").function.parameters.properties.name.enum;
  for (const tool of ["ryoni_workspace", "ryoni_bots", "ryoni_tasks"]) assert.ok(optional.includes(tool), tool);
  for (const request of rest.slice(0, 2))
    assert.deepEqual(request.tools.map(t => t.function.name).sort(), ["ls", "read", "ryoni_prowl"]);
  assert.match(JSON.stringify(rest[2].messages), /Evidence from the reviewer/);
  const { ompSubagents: agents } = await rpc({ op: "omp-chat-subagents", chatId });
  assert.equal(agents.length, 2);
  for (const agent of agents) {
    assert.equal(agent.status, "completed");
    assert.equal(agent.tokens, 13);
    const page = await rpc({ op: "omp-chat-subagents", chatId, agentId: agent.id });
    assert.match(JSON.stringify(page.ompSubagentMessages), /Evidence from the reviewer/);
  }
  // A handed-off task has interactive tools, but it isn't a personal chat.
  const botId = "reviewer", threadId = "private-chat", path = "MEMORY.md";
  const note = "Prefer violet headings.";
  const { workspace, revision } = await rpc({ op: "get" });
  workspace.bots.push({ id: botId, name: "Scout", icon: "bot", purpose: "Review a draft", instructions: "", systemPrompt: "",
    memory: "", memoryUse: "chat", permission: "read-only", capabilities: [], harness: "ryoni", provider: model.provider, model: model.id });
  workspace.threads.push({ id: threadId, botId, title: "Home Chat", messages: [], draft: "", files: [] });
  assert.ok(!(await rpc({ op: "update", workspace, revision })).conflict);
  const { botFile } = await rpc({ op: "bot-file-read", botId, path });
  assert.ok((await rpc({ op: "bot-document-save", botId, path, text: note, revision: botFile.revision })).botFile);
  for (const op of ["draft", "send", "bot-queue"]) {
    const over = { op, botId, threadId, action: "add", text: "x".repeat(24001) };
    await assert.rejects(rpc(over), /24,?000/);
  }
  assert.equal((await rpc({ op: "get" })).workspace.threads.find(thread => thread.id === threadId).draft, "");
  async function promptFor(action) {
    const start = requests.length;
    const { taskId } = await rpc(action);
    for (let i = 0; i < 80; i++) {
      const status = await rpc({ op: "get" });
      const idle = taskId ? status.workspace.tasks.find(task => task.id === taskId)?.flow.stage === "ask" : !status.active.includes(threadId);
      if (idle && requests.length > start) return JSON.stringify(requests[start].messages);
      await wait(100);
    }
    throw new Error("No bot response for " + action.op);
  }
  assert.ok((await promptFor({ op: "send", text: "Hello", threadId, botId })).includes(note));
  const handoff = { op: "omp-chat-goal", chatId: goalChat, action: "create", botId, objective: "Check the handoff" };
  assert.ok(!(await promptFor(handoff)).includes(note), "direct chat notes reached a delegated task");
  const linked = await rpc({ op: "omp-chat-goal", chatId: goalChat, action: "get" });
  const flow = linked.workspace.tasks.find(task => task.id === linked.taskId).flow;
  assert.equal(flow.sourceChat, "ryoni://chat/" + goalChat);
  assert.equal(flow.goal, true);
  assert.equal(flow.project, project);
  assert.equal(flow.question, "Which document?");
  await rpc({ op: "omp-chat-goal", chatId: goalChat, action: "drop" });
  assert.equal((await rpc({ op: "omp-chat-goal", chatId: goalChat, action: "get" })).taskId, undefined);
  const updated = await rpc({ op: "get" });
  updated.workspace.bots.find(bot => bot.id === botId).memoryUse = "all";
  assert.ok(!(await rpc({ op: "update", workspace: updated.workspace, revision: updated.revision })).conflict);
  assert.ok((await promptFor(handoff)).includes(note), "tasks opted in to notes should receive them");

  // A question must pause the entire turn, even with a write in the same tool batch.
  const setup = await rpc({ op: "get" });
  setup.workspace.preferences.sharedModel = { harness: "ryoni", provider: model.provider, model: model.id };
  setup.workspace.bots.find(bot => bot.id === botId).permission = "full";
  assert.ok(!(await rpc({ op: "update", workspace: setup.workspace, revision: setup.revision })).conflict);
  for (const order of ["separate", "after", "before"]) {
    await rpc({ op: "omp-chat-goal", chatId: goalChat, action: "drop" });
    decision = { order, calls: 0, path: join(project, order + ".txt") };
    await promptFor({ ...handoff, objective: "Ask which tree to save, then write my answer." });
    const state = await rpc({ op: "omp-chat-goal", chatId: goalChat, action: "get" });
    const task = status => status.workspace.tasks.find(task => task.id === state.taskId);
    assert.equal(task(state).flow.question, "Pine or plum?");
    await assert.rejects(access(decision.path), { code: "ENOENT" }, "a worker wrote before its owner answered");
    assert.equal(decision.calls, 1, "the model kept running after asking the owner");
    const question = state.workspace.threads.find(thread => thread.id === task(state).threadId).messages.at(-1);
    assert.equal(question.activity.find(row => row.name === "ryoni_ask_owner").state, "complete");
    let resumed = await rpc({ op: "task-answer", taskId: state.taskId, text: "Choose plum" });
    for (let i = 0; i < 80 && task(resumed).flow.stage !== "done"; i++) {
      await wait(100);
      resumed = await rpc({ op: "get" });
    }
    assert.equal(task(resumed).flow.stage, "done");
    assert.equal(await readFile(decision.path, "utf8"), "plum");
    decision = undefined;
  }
  console.log("Owner questions paused writes, then resumed with the answer.");

  decision = { order: "handoff", calls: 0 };
  await rpc({ op: "omp-send", chatId: goalChat, text: "Give Scout the following job. Ask me to choose either pine or plum, then write it." });
  for (let i = 0; i < 80; i++) {
    await wait(100);
    const current = (await rpc({ op: "omp-chat", chatId: goalChat })).ompChat;
    assert.ifError(current.error);
    if (!current.busy && !current.queued) break;
  }
  const saved = (await rpc({ op: "get" })).workspace.tasks.find(row => row.title === "Save choice");
  assert.equal(saved?.flow.stage, "ask", "the worker ran before the owner made their choice");
  assert.equal(saved.flow.question, "Please choose either pine or plum.");
  assert.equal(saved.flow.sourceChat, "ryoni://chat/" + goalChat);
  assert.equal(saved.threadId, undefined);
  assert.equal(decision.calls, 3, "unexpected worker activity");
  decision = undefined;
  console.log("An owner decision survived a rephrased assignment in a project chat.");

  if (env.RYONI_CHROMIUM) {
    const scope = "omp-" + chatId;
    const browser = (action, extra = {}) => rpc({ op: "visual-browser-action", scope, action, ...extra });
    const key = text => browser("key", { text });
    const expectTitle = async title => {
      let seen;
      for (let i = 0; i < 20; i++) {
        const { visualBrowser } = await rpc({ op: "visual-browser-state", scope });
        seen = visualBrowser.tabs.find(tab => tab.id === visualBrowser.active)?.title;
        if (seen === title) return;
        await wait(50);
      }
      assert.equal(seen, title);
    };
    try {
      await browser("navigate", { url: "http://127.0.0.1:" + server.address().port + "/keyboard" });
      await browser("click", { x: 24, y: 15 });
      await expectTitle("Field");
      await key("Tab");
      await expectTitle("Button");
      await key("Shift+Tab");
      await expectTitle("Field");
      await browser("type", { text: "A" });
      await key(" ");
      await browser("type", { text: "B" });
      await expectTitle("A B");
      await key("Tab");
      await key(" ");
      await expectTitle("Clicked");
      await key("Escape");
      await expectTitle("Escaped");
    } finally { await browser("stop"); }
    console.log("Browser keyboard navigation and activation passed.");
  }

  // The Hub build expands its SDK once, even across parallel reviews. Wait
  // for engine shutdown before removing the disposable home to check cleanup.
  const sdkDirs = async () => (await readdir(join(home, ".local/state/ryoku/ryoni-engine"))).filter(f => f.startsWith(".sdk-"));
  const compact = (await readdir(resolve(process.argv[2], "engine/dist"))).includes("sdk.sha256");
  assert.equal((await sdkDirs()).length, compact ? 1 : 0);
  if (compact) {
    await rpc();
    for (let i = 0; i < 100 && (await sdkDirs()).length; i++) await wait(50);
    assert.deepEqual(await sdkDirs(), []);
  }
  // Ryoku Hub replaces the engine file under a running engine: once idle it steps aside for the new build
  await rpc({ op: "get" });
  const entry = resolve(process.argv[2], "engine/dist/server.mjs");
  const { atime, mtime } = await stat(entry);
  await utimes(entry, atime, new Date(mtime.getTime() + 60_000));
  try {
    for (let i = 0; i < 100 && await access(socket).then(() => true, () => false); i++) await wait(100);
    await assert.rejects(access(socket), "a replaced engine kept running");
    assert.equal((await rpc({ op: "harness-catalog", id: "ryoni" })).catalog.length > 0, true);
  } finally { await utimes(entry, atime, mtime); }
  console.log("Packaged Ryoni passed the 4K context, approval, parallel review, bot memory and replaced engine checks.");
} finally {
  await rpc().catch(() => {});
  server.closeAllConnections();
  server.close();
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
