import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HarnessAdapter, HarnessEvents, HarnessStart } from "./src/harness/adapter";
import type { NativeSession } from "./src/harness/chat-state";
import type { OmpFrame } from "./src/harness/omp/client";

/** A harness that is only a script: it records what it is told and answers when the test says so. */
function scripted(id: "claude" | "codex") {
  const told: string[] = [], starts: HarnessStart[] = [];
  let events!: HarnessEvents, sessions = 0, spoken = 0;
  const adapter: HarnessAdapter = {
    id, command: id, install: [id], probe: async () => ({ installed: true, models: [] }),
    async start(options, handlers) {
      starts.push(options); events = handlers;
      events.native(options.resume ?? `${id}-${++sessions}`);
      return { send: async text => { told.push(text); }, steer: async text => { told.push(`steer: ${text}`); }, interrupt: async () => events.end({ aborted: true }), close: async () => undefined };
    },
  };
  const say = (text: string) => { events.step(); events.delta("text", `t${++spoken}`, text); };
  const go = (text: string) => events.delta("text", `t${spoken}`, text);
  return { adapter, told, starts, say, go, get events() { return events; } };
}

test("one chat file goes from harness to harness and each reads only what it missed", async t => {
  const root = await mkdtemp(join(tmpdir(), "ryoni-harness-"));
  process.env.RYONI_ENGINE_HOME = join(root, "engine");
  t.after(() => rm(root, { recursive: true, force: true }));
  const { openChatClient } = await import("./src/harness/chat-client");
  const { readChat, renameChat } = await import("./src/harness/chat-file");
  const path = join(root, "chat.jsonl"), native: Record<string, NativeSession | undefined> = {};
  const open = async (harness: ReturnType<typeof scripted>) => {
    const { id } = harness.adapter;
    const client = await openChatClient(harness.adapter, { chat: { id: "chat-000001", path, cwd: root }, instructions: "Be brief.", models: () => [], native: native[id],
      remember: (session, chat) => { if (chat === "chat-000001") native[id] = session; } });
    const frames: OmpFrame[] = [];
    client.subscribe(frame => { frames.push(frame); });
    return { client, frames };
  };
  const heard = async (harness: ReturnType<typeof scripted>, count: number) => { while (harness.told.length < count) await new Promise(resolve => setTimeout(resolve, 5)); };
  const spoken = async () => (await readChat(path)).branch.flatMap(entry => {
    const message = entry.message as { role: string; content: { type: string; text?: string; name?: string }[] } | undefined;
    return message ? [`${message.role}: ${message.content.map(block => block.text ?? block.name).join("")}`] : [];
  });

  const claude = scripted("claude"), codex = scripted("codex");
  let { client } = await open(claude);
  let turn = client.prompt("The word is walrus");
  await heard(claude, 1);
  assert.equal(claude.told[0], "The word is walrus", "a new chat has nothing to catch up on");
  claude.say("Noted.");
  claude.events.toolStart({ id: "1", name: "bash", args: { command: "ls" } });
  claude.events.toolEnd("1", { content: [{ type: "text", text: "a.txt" }] });
  claude.say("One file.");
  claude.events.usage({ input: 10, output: 5, cost: 0.5 });
  claude.events.end({});
  assert.equal(await turn, "One file.");
  await client.close();
  assert.deepEqual(await spoken(), ["user: The word is walrus", "assistant: Noted.bash", "toolResult: a.txt", "assistant: One file."]);

  ({ client } = await open(codex));
  turn = client.prompt("What was it?");
  await heard(codex, 1);
  assert.match(codex.told[0], /The word is walrus[\s\S]*What was it\?$/, "the next harness is told what was said before");
  codex.say("Walrus.");
  codex.events.end({});
  await turn;
  await client.close();

  const back = await open(claude);
  client = back.client;
  turn = client.prompt("Go on");
  await heard(claude, 2);
  assert.equal(claude.starts[1].resume, "claude-1", "a harness that comes back goes on in its own session");
  assert.equal(claude.starts[1].spent, 0.5);
  assert.match(claude.told[1], /Walrus\.[\s\S]*Go on$/);
  assert.doesNotMatch(claude.told[1], /The word is walrus/, "and is only told what it missed");

  claude.say("First half,");
  await client.request("steer", { message: "Shorter" });
  claude.go(" second half.");
  await client.request("follow_up", { message: "And then?" });
  claude.say("Short.");
  claude.events.end({});
  await heard(claude, 4);
  claude.say("Done.");
  claude.events.end({});
  await turn;
  assert.deepEqual((await spoken()).slice(-6), ["user: Go on", "assistant: First half, second half.", "user: Shorter", "assistant: Short.", "user: And then?", "assistant: Done."],
    "a message sent during an answer comes after it");
  await client.request("follow_up", { message: "One more" });
  await heard(claude, 5);
  await client.request("abort_and_restore_queue");
  assert.ok(back.frames.some(frame => frame.type === "session_settled"));

  const { tree } = await client.request<{ tree: { entry: { id: string } }[] }>("get_tree");
  const { editorText } = await client.request<{ editorText: string }>("fork", { entryId: (await readChat(path)).branch.find(entry => (entry.message as { role?: string })?.role === "user" && JSON.stringify(entry).includes("What was it?"))!.id });
  assert.equal(tree.length, 1);
  assert.equal(editorText, "What was it?");
  const forked = await client.request<{ sessionId: string; sessionFile: string }>("get_state");
  assert.notEqual(forked.sessionFile, path);
  assert.equal((await readChat(forked.sessionFile)).branch.filter(entry => entry.type === "message").length, 4, "a fork keeps what came before that message");
  turn = client.prompt("Another way");
  await heard(claude, 6);
  assert.equal(claude.starts.at(-1)!.resume, undefined);
  assert.match(claude.told[5], /The word is walrus/);
  claude.events.end({ error: "" });
  await assert.rejects(turn);
  await client.close();

  // OMP writes over this first line in place, so a new title may not change how long it is.
  const slot = { type: "title", v: 1, title: "", updatedAt: "2026-01-01T00:00:00.000Z", pad: " ".repeat(150) };
  await writeFile(path, `${JSON.stringify(slot)}\n${await readFile(path, "utf8")}`);
  await renameChat(path, "Größe des Walrosses");
  const first = (await readFile(path, "utf8")).split("\n")[0];
  assert.equal(JSON.parse(first).title, "Größe des Walrosses");
  assert.equal(Buffer.byteLength(first), Buffer.byteLength(JSON.stringify(slot)));
});

test("a model picked in the middle of a chat is the one it opens with next time", async () => {
  const { chatHarness, rememberNative, updateChatHarness } = await import("./src/harness/chat-state");
  const first = { provider: "a", id: "first" }, picked = { provider: "a", id: "picked" };
  await updateChatHarness("chat", { harness: "pi", model: first });
  await rememberNative("chat", "chat", "pi", { id: "native", upTo: null });
  await updateChatHarness("chat", { model: picked, effort: "high" });
  await rememberNative("chat", "chat", "pi", { id: "native", upTo: "line" });
  await rememberNative("chat", "fork", "pi", { id: "other", upTo: "line" });
  for (const id of ["chat", "fork"]) assert.deepEqual([chatHarness(id)?.model, chatHarness(id)?.effort], [picked, "high"]);
});
