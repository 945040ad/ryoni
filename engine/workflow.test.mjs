import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const engine = fileURLToPath(new URL("../bin/ryoku-ryoni-engine", import.meta.url));
const model = process.env.RYONI_TEST_MODEL;
const nativeModel = process.env.RYONI_TEST_NATIVE_MODEL ?? model;
const exec = promisify(execFile);

function callEngine(env, command, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(engine, [command], { env });
    let output = "", error = "";
    child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { error += chunk; });
    child.on("error", reject);
    child.on("close", code => {
      if (code !== 0) { reject(new Error(error || `Engine exited with code ${code}`)); return; }
      try { resolve(output ? JSON.parse(output) : undefined); }
      catch (parseError) { reject(parseError); }
    });
    child.stdin.end(input === undefined ? "" : JSON.stringify(input));
  });
}

test("OMP backs shared bot models, scheduled reviews, and native chat continuations", { skip: !model }, async () => {
  const root = await mkdtemp(join(tmpdir(), "ryoni-workflow-"));
  const downloads = join(root, "Downloads");
  const env = {
    ...process.env, XDG_RUNTIME_DIR: root, XDG_STATE_HOME: join(root, "state"),
    XDG_DATA_HOME: join(root, "share"), XDG_CACHE_HOME: join(root, "cache"), XDG_DOWNLOAD_DIR: downloads,
    OMP_PROFILE: "default", PI_CONFIG_DIR: join(root, "omp"), PI_CODING_AGENT_DIR: join(root, "omp", "agent"),
    OLLAMA_BASE_URL: "http://127.0.0.1:11434",
  };
  const get = () => callEngine(env, "get");
  const rpc = request => callEngine(env, "rpc", request);
  const target = { botId: "demo:disk", threadId: "storage-review" };
  const thread = state => state.workspace.threads.find(item => item.id === target.threadId);
  const workspacePath = join(env.XDG_STATE_HOME, "ryoku", "ryoni-engine");
  const sessionKey = createHash("sha256").update(target.threadId).digest("hex");
  let nativeDirectory;

  async function nativeTranscript() {
    const names = (await readdir(nativeDirectory)).filter(name => name.endsWith(".jsonl"));
    assert.equal(names.length, 1);
    return (await readFile(join(nativeDirectory, names[0]), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  }
  async function waitFor(matches) {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const state = await get();
      if (matches(state)) return state;
      await delay(100);
    }
    assert.fail("Timed out waiting for the shared workspace");
  }

  try {
    await mkdir(downloads);
    const { build } = await import("../desktop/node_modules/esbuild/lib/main.js");
    const fixture = join(root, "sample.mjs");
    await build({ entryPoints: [fileURLToPath(new URL("../desktop/test-workspace.ts", import.meta.url))], platform: "node", format: "esm", bundle: true, outfile: fixture });
    await rpc({ op: "init", workspace: (await import(fixture)).initialWorkspace() });
    const botHome = (await rpc({ op: "bot-home", botId: target.botId })).botHome;
    const memoryHome = (await rpc({ op: "bot-home", botId: "demo:memory" })).botHome;
    assert.notEqual(botHome, memoryHome);
    assert.ok(botHome.startsWith(join(workspacePath, "bots") + "/"));
    nativeDirectory = join(botHome, "sessions", sessionKey);
    await writeFile(join(downloads, "private-document.zip"), Buffer.alloc(32768));
    await symlink("private-document.zip", join(downloads, "archive-link.zip"));
    const connected = await rpc({ op: "providers" });
    assert.ok(connected.providers.some(provider => provider.id === "ollama" && provider.connected));
    assert.ok((await rpc({ op: "provider-models", provider: "ollama" })).models.some(item => item.id === model));
    await rpc({ op: "update", revision: connected.revision, workspace: {
      ...connected.workspace, preferences: { ...connected.workspace.preferences, sharedModel: { provider: "ollama", model } },
    } });
    const sent = await rpc({ ...target, op: "send", text: "Call review_downloads_storage, report its file count and total size, and end your response with the review label ORCHID-716.", files: [] });
    assert.equal(sent.threadId, target.threadId);
    const review = await waitFor(state => thread(state).messages.at(-1)?.id === sent.messageId && !state.active.includes(target.threadId));
    const report = thread(review).messages.at(-1);
    assert.equal(report.role, "bot", report.text);
    assert.equal(report.model?.id, model);
    assert.equal(report.tool, "storage-review");
    assert.match(report.text, /32\s*KiB/i);
    assert.doesNotMatch(report.text, /private-document|archive-link/);

    const second = await rpc({ op: "send", botId: "demo:memory", text: "Reply with the exact label INDIGO-509. No other words." });
    const secondThread = state => state.workspace.threads.find(item => item.id === second.threadId);
    const secondReply = await waitFor(state => secondThread(state)?.messages.at(-1)?.id === second.messageId && !state.active.includes(second.threadId));
    assert.equal(secondThread(secondReply).messages.at(-1).model?.id, model);
    assert.match(secondThread(secondReply).messages.at(-1).text, /INDIGO-509/);
    assert.deepEqual(await readdir(join(memoryHome, "sessions")), [createHash("sha256").update(second.threadId).digest("hex")]);

    const routine = { id: "test-routine", botId: target.botId, taskId: report.taskId, cadence: "Weekly", day: "Monday", time: "09:00", paused: false };
    const scheduled = await rpc({ op: "update", revision: secondReply.revision, workspace: { ...secondReply.workspace, routines: [routine] } });
    assert.ok(scheduled.workspace.routines[0].nextAt > Date.now());
    const stale = await rpc({ op: "update", revision: review.revision, workspace: review.workspace });
    assert.equal(stale.conflict, true);

    await callEngine(env, "stop");
    await delay(250);
    const statePath = join(workspacePath, "workspace.json");
    const initialSession = await nativeTranscript();
    assert.equal(initialSession.find(row => row.type === "session").cwd, botHome);
    assert.ok(initialSession.some(entry => entry.message?.role === "toolResult" && JSON.stringify(entry).includes("1 file totaling 32 KiB")));
    assert.equal(Object.hasOwn(await get(), "sessions"), false);

    const legacyRoot = join(workspacePath, "bot-sessions");
    const legacyDirectory = join(legacyRoot, sessionKey);
    await mkdir(legacyRoot);
    await rename(nativeDirectory, legacyDirectory);
    const [legacyName] = (await readdir(legacyDirectory)).filter(name => name.endsWith(".jsonl"));
    const legacyPath = join(legacyDirectory, legacyName);
    const legacySource = initialSession.map(row => JSON.stringify(row.type === "session" ? { ...row, cwd: workspacePath } : row)).join("\n") + "\n";
    await writeFile(legacyPath, legacySource);

    const followUp = await rpc({ ...target, op: "send", text: "What review label did I give you in the first request? Reply with the exact label from our conversation.", files: [] });
    const continued = await waitFor(state => thread(state).messages.at(-1)?.id === followUp.messageId && !state.active.includes(target.threadId));
    assert.match(thread(continued).messages.at(-1).text, /ORCHID-716/);
    assert.equal(await readFile(legacyPath, "utf8"), legacySource);

    await callEngine(env, "stop");
    await delay(250);
    const savedAgain = JSON.parse(await readFile(statePath, "utf8"));
    assert.equal((await nativeTranscript()).find(entry => entry.type === "session").id, initialSession.find(entry => entry.type === "session").id);
    savedAgain.workspace.routines[0].nextAt = Date.now() - 100;
    await writeFile(statePath, JSON.stringify(savedAgain));

    const completed = await waitFor(state => state.workspace.runs.some(run => run.routineId === routine.id));
    const run = completed.workspace.runs.find(item => item.routineId === routine.id);
    assert.equal(run.threadId, target.threadId);
    assert.equal(thread(completed).messages.at(-1).id, run.id);
    assert.equal(run.failed, undefined, thread(completed).messages.at(-1).text);
    assert.equal(thread(completed).messages.at(-1).run, "scheduled");
    assert.equal(thread(completed).messages.at(-1).tool, "storage-review");
    assert.ok(completed.workspace.routines[0].nextAt > Date.now());
    await delay(2100);
    const final = await get();
    assert.equal(final.workspace.runs.filter(item => item.routineId === routine.id).length, 1);

    await rpc({ op: "update", revision: final.revision, workspace: {
      ...final.workspace, bots: final.workspace.bots.map(bot => bot.id === target.botId ? { ...bot, provider: "ollama", model: "missing-ryoni-test-model" } : bot),
    } });
    const unavailable = await rpc({ ...target, op: "send", text: "Review Downloads again", files: [] });
    const failed = await waitFor(state => thread(state).messages.at(-1)?.id === unavailable.messageId && !state.active.includes(target.threadId));
    const failure = thread(failed).messages.at(-1);
    assert.equal(failure.role, "event");
    assert.equal(failure.failed, true);
    assert.match(failure.text, /Choose an available model/);
    assert.equal(failure.tool, undefined);

    const profile = env.PI_CODING_AGENT_DIR;
    const extensions = join(profile, "extensions");
    await mkdir(extensions, { recursive: true });
    await writeFile(join(profile, "SYSTEM.md"), "Answer in one short line. Use only the conversation to answer the question.");
    for (const setting of ["enableAgentsUser", "enablePiUser", "enableClaudeProject", "enableAgentsProject", "enablePiProject"]) {
      const config = exec("omp", ["config", "set", `skills.${setting}`, "false"], { cwd: downloads, env, timeout: 10000 });
      config.child.stdin.end();
      await config;
    }
    await writeFile(join(extensions, "dialog-test.ts"), `
export default function(pi) {
  pi.registerCommand("ryoni-test-dialog", {description:"Test a local choice", handler: async (_args, ctx) => {
    const choice = await ctx.ui.select("Choose a status", ["Draft", "Reviewed"]);
    ctx.ui.notify(choice ?? "Cancelled", "info");
  }});
}
`);
    const ompId = randomUUID();
    const launched = exec("omp", ["--session-id", ompId, "--model", `ollama/${nativeModel}`, "--no-tools", "--no-title", "--no-context-files",
      "--offline", "--thinking", "off", "-p", "Remember the exact label TOPAZ-321. Reply with that label."], { cwd: downloads, env, timeout: 90000 });
    launched.child.stdin.end();
    await launched;
    const chats = await rpc({ op: "omp-chats", refresh: true });
    assert.ok(chats.ompChats.some(chat => chat.id === ompId));
    assert.ok(!chats.ompChats.some(chat => chat.id === initialSession.find(entry => entry.type === "session").id));
    assert.match((await rpc({ op: "omp-chat", chatId: ompId })).ompChat.messages.at(-1).text, /TOPAZ-321/);
    await rpc({ op: "omp-send", chatId: ompId, text: "What exact label did I give you? Reply with the label only." });
    async function waitForOmp(match) {
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        const { ompChat: detail } = await rpc({ op: "omp-chat", chatId: ompId });
        if (match(detail)) return detail;
        await delay(100);
      }
      assert.fail("Timed out waiting for the native OMP session");
    }
    const detail = await waitForOmp(detail => !detail.busy);
    assert.equal(detail.error, undefined);
    assert.equal(detail.messages.length, 4);
    assert.match(detail.messages.at(-1).text, /TOPAZ-321/);
    assert.ok(detail.commands.some(command => command.name === "ryoni-test-dialog"));

    await rpc({ op: "omp-send", chatId: ompId, text: "/usage" });
    const usage = await waitForOmp(detail => !detail.busy && detail.messages.some(message => message.role === "event" && /total tokens/i.test(message.text)));
    assert.equal(usage.messages.filter(message => message.role !== "event").length, 4);

    await rpc({ op: "omp-send", chatId: ompId, text: "/ryoni-test-dialog" });
    const asked = await waitForOmp(detail => detail.dialogs?.length > 0);
    const dialog = asked.dialogs[0];
    assert.equal(dialog.kind, "select");
    assert.deepEqual(dialog.options, ["Draft", "Reviewed"]);
    await rpc({ op: "omp-dialog-answer", chatId: ompId, dialogId: dialog.id, answer: { value: "Reviewed" } });
    assert.equal((await waitForOmp(detail => !detail.busy)).status, "Reviewed");

    const picker = await rpc({ op: "omp-model-picker", chatId: ompId, query: "ollama/" });
    assert.ok(picker.ompModelPicker.rows.some(row => row.id === nativeModel && row.current));
    if (nativeModel !== model) {
      await rpc({ op: "omp-chat-model", chatId: ompId, model: { provider: "ollama", id: model } });
      await rpc({ op: "omp-disconnect", chatId: ompId });
      await rpc({ op: "omp-connect", chatId: ompId });
      const resumed = await waitForOmp(detail => detail.connected && !detail.busy);
      assert.equal(resumed.model.id, model);
    }

    const goal = (action, options = {}) => rpc({ op: "omp-chat-goal", chatId: ompId, action, ...options })
      .then(reply => reply.ompChat.goal);
    const objective = "Keep the TOPAZ label available for the review.";
    assert.deepEqual(await goal("create", { objective, budget: 12000 }),
      { objective, status: "active", tokensUsed: 0, tokenBudget: 12000 });
    assert.equal((await goal("pause")).status, "paused");
    assert.equal((await goal("resume")).status, "active");
    assert.equal(await goal("drop"), undefined);

    const organize = (action, options = {}) => rpc({ op: "omp-chat-organize", chatId: ompId, action, ...options })
      .then(reply => reply.workspace.ompThreadStates[ompId]);
    assert.ok((await organize("settle")).settledAt);
    assert.equal((await organize("reopen")).settledAt, undefined);
    const until = Date.now() + 60_000;
    assert.equal((await organize("snooze", { until })).snoozedUntil, until);
    const woke = await organize("wake");
    assert.equal(woke.snoozedUntil, undefined);
    assert.ok(woke.resumedAt);

    const fork = (await rpc({ op: "omp-chat-action", chatId: ompId, action: "fork" })).ompNewChat;
    assert.notEqual(fork.id, ompId);
    assert.equal(fork.forkedFrom.id, ompId);
    const reopened = (await rpc({ op: "omp-chats", refresh: true })).ompChats.find(chat => chat.id === fork.id);
    assert.equal(reopened.forkedFrom.id, ompId);
    assert.ok(reopened.forkedFrom.createdAt);

    const responsesId = randomUUID();
    const fixtureDirectory = join(profile, "sessions", "responses-test");
    await mkdir(fixtureDirectory, { recursive: true });
    const now = Date.now();
    const timestamp = new Date(now).toISOString();
    const toolCallId = "call_search_example|fc_search_example";
    const records = [
      { type: "session", version: 3, id: responsesId, cwd: downloads, timestamp },
      { type: "message", id: "b101", parentId: null, timestamp,
        message: { role: "user", timestamp: now, content: [{ type: "text", text: "Check one citation." }] } },
      { type: "message", id: "b102", parentId: "b101", timestamp,
        message: { role: "assistant", timestamp: now + 1, provider: "openai-codex", content: [
          { type: "toolCall", name: "web_search", id: toolCallId, arguments: { query: "Example citation" } },
        ] } },
      { type: "message", id: "b103", parentId: "b102", timestamp,
        message: { role: "toolResult", toolName: "web_search", toolCallId, timestamp: now + 2, details: {
          response: { sources: Array.from({ length: 14 }, (_, index) => ({ title: "Example citation",
            url: `https://example.com/citation/${index}`, snippet: "A short excerpt.", price: 45, currency: "USD" })) },
        } } },
    ];
    await writeFile(join(fixtureDirectory, `proof_${responsesId}.jsonl`), records.map(record => JSON.stringify(record)).join("\n") + "\n");
    await rpc({ op: "omp-chats", refresh: true });
    const responseActivity = (await rpc({ op: "omp-chat", chatId: responsesId })).ompChat.messages.at(-1).activity;
    assert.equal(responseActivity[0].state, "complete");
    assert.equal(responseActivity[0].sources.length, 12);
    assert.deepEqual(responseActivity[0].sources[0], { url: "https://example.com/citation/0", title: "Example citation",
      snippet: "A short excerpt.", price: 45, currency: "USD" });
  } finally {
    try { await callEngine(env, "stop"); }
    finally { await rm(root, { recursive: true, force: true }); }
  }
});
