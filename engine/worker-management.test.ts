import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("Controller manages workers through an isolated OMP provider", async t => {
  const root = await mkdtemp(join(tmpdir(), "ryoni-workers-"));
  const agent = join(root, "omp", "agent");
  const home = join(root, "home");
  await mkdir(agent, { recursive: true });
  await mkdir(home, { recursive: true });
  const env = {
    RYONI_ENGINE_HOME: join(root, "engine"), HOME: home, XDG_CONFIG_HOME: join(home, "config"),
    XDG_STATE_HOME: join(home, "state"), XDG_DATA_HOME: join(home, "data"), XDG_CACHE_HOME: join(home, "cache"),
    PI_CONFIG_DIR: join(root, "omp"), PI_CODING_AGENT_DIR: agent, OMP_PROFILE: "default",
  };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  Object.assign(process.env, env);
  t.after(async () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  await writeFile(join(agent, "models.yml"), `providers:
  mock-provider:
    baseUrl: http://127.0.0.1:1/v1
    api: openai-completions
    auth: none
    models:
      - id: swift
        name: Swift Luna 6
        input: [text, image]
        cost: { input: 0.1, output: 0.2, cacheRead: 0, cacheWrite: 0 }
      - id: smart
        name: Smart Luna 5.6
        reasoning: true
        cost: { input: 4, output: 8, cacheRead: 0, cacheWrite: 0 }
`);
  await writeFile(join(agent, "config.yml"), "modelRoles:\n  default: mock-provider/smart\n  smol: mock-provider/swift\n");
  const { openStore } = await import("./src/store");
  const { botAutomationTools, saveAutomation } = await import("./src/bot-automation");
  const { botModelSelection, openBotSession } = await import("./src/harness/omp/models/connections");
  const { openOmp } = await import("./src/harness/omp/client");
  const { pendingConversationApprovals, answerConversationApproval } = await import("./src/conversation-approvals");
  const store = await openStore();
  const { initialWorkspace } = await import("../desktop/test-workspace");
  store.read().workspace = initialWorkspace();
  const sent: string[] = [];
  const origin = { id: "home", title: "Manager", kind: "bot" as const, botId: "controller", fullAccess: false };
  const tools = botAutomationTools(store, () => origin, id => sent.push(id));
  const execute = async (input: Record<string, unknown>, index = 0) => {
    const value = await tools[index].run(input, AbortSignal.timeout(20000));
    assert.equal(typeof value, "string");
    return JSON.parse(String(value));
  };
  async function pending() {
    for (let i = 0; i < 100; i++) {
      const entry = pendingConversationApprovals()[0];
      if (entry) return entry;
      await delay(100);
    }
    throw new Error("No owner approval was requested.");
  }
  await t.test("model lookup resolves the actual default and exposes safe availability, price and effort metadata", async () => {
    const catalog = await execute({ action: "models", provider: "mock-provider", query: "Swift mock" });
    assert.equal(catalog.defaultModel.id, "smart");
    assert.equal(catalog.routineCandidate.id, "swift");
    assert.equal(catalog.total, 1);
    assert.equal(catalog.models[0].estimatedUsdPerMillionTokens.output, 0.2);
    assert.ok(catalog.models[0].thinkingLevels.includes("low"));
    assert.ok(!JSON.stringify(catalog).includes("127.0.0.1"));
    const version = await execute({ action: "models", provider: "mock-provider", query: "6 Luna" });
    assert.deepEqual(version.models.map((m: { id: string }) => m.id), ["swift"]);
    const before = await execute({ action: "inspect", botId: "demo:disk" });
    assert.equal(before.effectiveModel.id, "smart");
    assert.deepEqual(sent.splice(0), ["demo:disk"]);
  });
  await t.test("owner denial rejects an elevated hire without creating a bot", async () => {
    const job = execute({ action: "create", name: "Movie", permission: "full", workload: "routine" });
    const request = await pending();
    assert.equal(request.action, "hire");
    assert.match(request.detail!, /Full access/);
    assert.match(request.detail!, /mock-provider\/swift/);
    answerConversationApproval(request.id, false);
    await assert.rejects(job, /did not approve/);
    assert.equal(store.read().revision, 0);
    assert.deepEqual(sent, []);
  });
  origin.fullAccess = true;
  const created = await execute({ action: "create", workload: "routine", name: "Movie", jobTitle: "Video editor", permission: "ask", character: "Kitsune" });
  const botId = created.id;
  const current = () => store.read().workspace.bots.find(bot => bot.id === botId)!;
  await t.test("a trusted Controller can select and reconfigure a worker, preserving its chat and portrait", async () => {
    assert.equal(created.model, "swift");
    assert.equal(created.character, "Kitsune");
    assert.equal(current().character, "rocket");
    assert.equal(created.permission, "ask");
    const prior = current();
    const chat = store.read().workspace.selectedThreads[botId];
    const result = await execute({ action: "update", botId, model: "smart", provider: "mock-provider", thinkingLevel: "low", permission: "full", purpose: "Compress movies" });
    assert.equal(result.status, "updated");
    assert.equal(result.effectiveModel.thinkingLevel, "low");
    assert.equal(current().model, "smart");
    assert.equal(current().permission, "full");
    assert.equal(current().jobTitle, prior.jobTitle);
    assert.equal(current().character, prior.character);
    assert.equal(store.read().workspace.selectedThreads[botId], chat);
    assert.deepEqual(sent.splice(0), [botId, botId]);
    assert.deepEqual(pendingConversationApprovals(), []);
    const inherited = await execute({ action: "update", botId, provider: "auto", thinkingLevel: "medium" });
    assert.equal(inherited.effectiveModel.id, "smart");
    assert.equal(botModelSelection(current(), store.read().workspace.preferences.sharedModel).thinkingLevel, "medium");
    assert.equal((await openStore()).read().workspace.bots.at(-1)?.thinkingLevel, "medium");
    await execute({ action: "assign", title: "Check audio", prompt: "Check the new clip.", botId });
    await execute({ action: "list", botId: "demo:disk" }, 1);
    assert.deepEqual(sent.splice(0), [botId, botId, "demo:disk"]);
  });
  await t.test("the next turn in an existing session uses the new model and resets stale effort", async () => {
    const workspace = join(root, "worker");
    const dir = join(workspace, "sessions");
    await mkdir(dir, { recursive: true });
    const timestamp = new Date().toISOString();
    const history = [
      { type: "session", version: 3, id: "test", cwd: workspace },
      { type: "model_change", id: "716a4055", parentId: null, model: "mock-provider/smart" },
      { type: "thinking_level_change", id: "716a4056", parentId: "716a4055", thinkingLevel: "minimal" },
      { type: "message", id: "716a4057", parentId: "716a4056",
        message: { role: "user", content: [{ type: "text", text: "test" }], timestamp: Date.now() } },
    ];
    await writeFile(join(dir, "test.jsonl"), history.map(row => JSON.stringify({ ...row, timestamp })).join("\n") + "\n");
    async function resume(model: string, thinkingLevel?: string) {
      const client = await openOmp(workspace, ["--session-dir", dir]);
      try {
        const result = await openBotSession(client, { provider: "mock-provider", model, thinkingLevel }, dir);
        assert.equal(result.resumed, true);
        const state = await client.request<{ model: { id: string }; thinkingLevel: string }>("get_state");
        assert.equal(state.model.id, model);
        return state.thinkingLevel;
      } finally { await client.close(); }
    }
    assert.equal(await resume("swift", "low"), "low");
    assert.equal(await resume("smart"), "high");
  });
  await t.test("invalid choices, project chats, self-edits and workers cannot elevate access", async () => {
    const revision = store.read().revision;
    await assert.rejects(execute({ action: "update", botId: "controller", permission: "full" }), /Only the owner/);
    await assert.rejects(execute({ action: "update", botId, permission: "invalid" }), /Choose read-only/);
    await assert.rejects(execute({ action: "update", botId, model: "missing" }), /exact harness, provider/);
    await assert.rejects(execute({ action: "update", botId, thinkingLevel: "maximum" }), /supported reasoning/);
    const project = botAutomationTools(store, () => ({ id: "project", kind: "project", title: "Project" }))[0];
    await assert.rejects(project.run({ action: "update", botId, permission: "full" }, AbortSignal.timeout(2000)), /Only Controller/);
    await assert.rejects(project.run({ action: "create", name: "External", permission: "ask" }, AbortSignal.timeout(2000)), /Only Controller/);
    assert.deepEqual(botAutomationTools(store, () => ({ ...origin, botId })).map(tool => tool.name), ["ryoni_automations"]);
    assert.equal(store.read().revision, revision);
    assert.deepEqual(sent, []);
  });
  await t.test("approval only applies to the settings and worker the owner reviewed", async () => {
    origin.fullAccess = false;
    const job = execute({ action: "update", botId, permission: "ask", model: "swift" });
    const ask = await pending();
    assert.equal(ask.action, "configure");
    assert.match(ask.detail!, /Full access → Ask for approval/);
    assert.match(ask.detail!, /mock-provider\/swift/);
    await store.write(({ workspace }) => ({
      workspace: { ...workspace, bots: workspace.bots.map(bot => bot.id === botId ? { ...bot, permission: "read-only" } : bot) },
      result: undefined,
    }));
    answerConversationApproval(ask.id, true);
    await assert.rejects(job, /worker changed/);
    assert.equal(current().permission, "read-only");
    assert.deepEqual(sent, []);
  });
  await t.test("only project-created automations carry their source chat, including after edits", async () => {
    const project = { id: "project-a", title: "First project chat", kind: "project" as const };
    const automation = botAutomationTools(store, () => project).find(tool => tool.name === "ryoni_automations")!;
    const job = automation.run({ action: "create", title: "Daily review", prompt: "Read the status", botId,
      cadence: "Daily", time: "08:30" }, AbortSignal.timeout(3000));
    const request = await pending();
    assert.equal(request.action, "schedule");
    answerConversationApproval(request.id, true);
    await job;
    const routine = store.read().workspace.routines.find(row => row.sourceChatId === project.id);
    assert.ok(routine);
    await saveAutomation(store, { op: "automation-save", automation: { ...routine, time: "09:15" } });
    assert.equal(store.read().workspace.routines.find(row => row.id === routine.id)?.sourceChatId, project.id);
    const other = await saveAutomation(store, { op: "automation-save", automation: { ...routine, id: "manual-test" } });
    assert.equal(store.read().workspace.routines.find(row => row.id === other)?.sourceChatId, undefined);
  });
});
