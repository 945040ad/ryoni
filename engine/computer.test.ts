import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createModels, fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, getCurrentTools } from "@earendil-works/pi-ai";
import { Agent } from "@earendil-works/pi-agent-core";
import { addUsage, brief, computerBusy, computerChoice, computerChoices, computerControl, computerSettings, computerSettled, computerStatus, computerTask, keepNewestImages, presence, resetComputer, ryokuStamp, saveComputerModel, taskTitle, watchComputer } from "./src/computer";

const image = { type: "image", data: "AAAA", mimeType: "image/png" };
const pills: any[] = [];
presence.status = json => { pills.push(JSON.parse(json)); };

// hands whose tools record their calls; `act` lets a test step in mid-action
function fakeHands(ran: string[], act: Record<string, (params: any) => Promise<void> | void> = {}) {
  return {
    guide: async () => "Ryoku guide",
    tools: async () => ["screenshot", "click", "type"].map(name => ({
      name, label: name, description: name, parameters: { type: "object", properties: {} },
      execute: async (_id: string, params: unknown) => {
        await act[name]?.(params);
        ran.push(`${name} ${JSON.stringify(params)}`);
        return { content: name === "screenshot" ? [image] : [{ type: "text", text: `${name} ok` }], details: undefined };
      },
    })),
  };
}

function setup(responses: any[]) {
  resetComputer();
  pills.length = 0;
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  faux.setResponses(responses);
  return { models: models as any, model: faux.getModel(), Agent, usageLog: false, hold: 5 };
}

const said = (context: any) => JSON.stringify(context.messages);

test("a computer task plans, acts, sees the result of each action and finishes", async () => {
  const ran: string[] = [];
  const options = setup([
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Open Track 47" }] })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("click", { x: 10, y: 20 })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Open Track 47", done: true }] }), fauxToolCall("done", { summary: "Track 47 is playing." })], { stopReason: "toolUse" }),
  ]);
  const result = await computerTask("Open Track 47", { ...options, hands: fakeHands(ran) });
  assert.equal(result.state, "done");
  assert.equal(result.reply, "Track 47 is playing.");
  // the click came back with a fresh screenshot, without a turn of its own
  assert.deepEqual(ran, ['click {"x":10,"y":20}', 'screenshot {"max_edge":1280}']);
  assert.equal(result.usage.turns, 3);
  assert.ok(pills.some(pill => pill.state === "working" && pill.title === "Open Track 47" && pill.detail === "Clicking"));
  assert.deepEqual(pills.at(-1), { state: "done", title: "Open Track 47", detail: "", say: "Track 47 is playing." });
  const shared = JSON.parse(readFileSync(join(process.env.XDG_RUNTIME_DIR!, "ryoku-agent", "task.json"), "utf8"));
  assert.equal(shared.state, "done");
  assert.equal(shared.id, result.id);
});

test("omitted desktop tool fields may arrive as null, while required fields still validate", async () => {
  const calls: unknown[] = [];
  let snapshotWindow: unknown;
  const options = setup([
    (context: any) => {
      snapshotWindow = getCurrentTools(context.messages).find(tool => tool.name === "ui_snapshot")?.parameters.properties.window;
      return fauxAssistantMessage([fauxToolCall("ui_snapshot", { window: null })], { stopReason: "toolUse" });
    },
    fauxAssistantMessage([fauxToolCall("ui_act", { ref: null, do: "click" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("ui_act", { ref: "e4", do: "click", value: null })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "Ready" })], { stopReason: "toolUse" }),
  ]);
  const hands = {
    guide: async () => "",
    tools: async () => ["ui_snapshot", "ui_act"].map(name => ({
      name, label: name, description: name,
      parameters: { type: "object", additionalProperties: false,
        properties: name === "ui_snapshot" ? { window: { type: "string" } }
          : { ref: { type: "string" }, do: { type: "string", enum: ["click", "set"] }, value: { type: "string" } },
        required: name === "ui_snapshot" ? [] : ["ref", "do"] },
      execute: async (_id: string, args: unknown) => {
        calls.push([name, args]);
        return { content: [{ type: "text", text: "ok" }], details: undefined };
      },
    })),
  };
  const result = await computerTask("Press the button", { ...options, hands });
  assert.equal(result.state, "done", result.reply);
  assert.deepEqual(snapshotWindow, { anyOf: [{ type: "string" }, { type: "null" }] }, "provider-side validation accepts an omitted window");
  assert.deepEqual(calls, [["ui_snapshot", {}], ["ui_act", { ref: "e4", do: "click" }]]);
});

test("cancelling during desktop tool discovery never sends the goal to the model", async () => {
  let sent = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const hands = { ...fakeHands([]), tools: async () => { ready(); await waiting; return []; } };
  const options = setup([() => { sent = true; return fauxAssistantMessage([fauxText("Too late.")]); }]);
  await computerTask("Read the form", { ...options, hands, wait: 0 });
  await started;
  computerControl("cancel");
  release();
  await computerSettled();
  assert.equal(computerStatus()?.state, "cancelled");
  assert.equal(sent, false);
});

test("a plain answer without done still ends the task", async () => {
  let prompt = "";
  const options = setup([fauxAssistantMessage([fauxText("It is **4 pm**, see [the clock](https://time.is).")]),
    (context: any) => { prompt = said(context); return fauxAssistantMessage([fauxText("Yes.")]); }]);
  const result = await computerTask("What time is it?", { ...options, hands: fakeHands([]) });
  assert.equal(result.state, "done");
  assert.equal(result.reply, "It is 4 pm, see the clock.");
  // a follow-up right after knows what "that" was
  await computerTask("is that right?", { ...options, hands: fakeHands([]) });
  assert.match(prompt, /is that right\?\\n\\nEarlier tasks.*What time is it\? -> done: It is 4 pm/);
});

test("the owner's words reach a running task without starting over", async () => {
  let release!: () => void;
  const clicking = new Promise<void>(resolve => { release = resolve; });
  let heard = false;
  const options = setup([
    fauxAssistantMessage([fauxToolCall("click", { x: 1, y: 1 })], { stopReason: "toolUse" }),
    (context: any) => {
      heard = said(context).includes("The owner says: make it blue");
      return fauxAssistantMessage([fauxToolCall("done", { summary: "Made it blue." })], { stopReason: "toolUse" });
    },
  ]);
  const started = computerTask("Draw a box", { ...options, hands: fakeHands([], { click: () => clicking }), wait: 0 });
  assert.equal((await started).state, "working");
  const { id } = await started;
  await assert.rejects(computerTask("wrong window", { ...options, wait: 0, expected: null }), /changed/);
  assert.throws(() => computerControl("cancel", { expected: { id: "old", state: "working" } }), /changed/);
  assert.equal(computerStatus()?.state, "working");
  const steered = await computerTask("make it blue", { ...options, wait: 0, expected: { id: id!, state: "working" } });
  assert.equal(steered.steered, true);
  release();
  await computerSettled();
  assert.equal(heard, true);
  assert.equal(computerStatus()?.reply, "Made it blue.");
});

test("an update waits for a desktop action and a saved pause, then can hand off the engine", async () => {
  const options = setup([
    fauxAssistantMessage([fauxToolCall("click", {})], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "Finished." })], { stopReason: "toolUse" }),
  ]);
  let release!: () => void, started!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const clicking = new Promise<void>(resolve => { started = resolve; });
  const hands = fakeHands([], { click: () => { started(); return wait; } });
  await computerTask("Open the menu", { ...options, hands, wait: 0 });
  await clicking;
  try {
    assert.equal(await computerBusy(), true);
    computerControl("pause");
    assert.equal(await computerBusy(), true, "the click has yet to return");
  } finally { release(); }
  for (let i = 0; i < 100 && await computerBusy(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(await computerBusy(), false);
  const saved = JSON.parse(readFileSync(join(process.env.RYONI_ENGINE_HOME!, "computer-task.json"), "utf8"));
  assert.equal(saved.task.state, "paused");
  computerControl("resume", { ...options, hands });
  await computerSettled();
  assert.equal(computerStatus()?.state, "done");
  assert.equal(await computerBusy(), false);
});

test("a pause that could not be saved still blocks an engine update", async () => {
  const options = setup([fauxAssistantMessage([fauxToolCall("ask", { question: "Which file?" })], { stopReason: "toolUse" })]);
  const temp = join(process.env.RYONI_ENGINE_HOME!, `computer-task.json.${process.pid}.tmp`);
  mkdirSync(temp);
  try {
    const paused = await computerTask("Open the file", { ...options, hands: fakeHands([]), wait: 2000 });
    assert.equal(paused.state, "paused");
    assert.equal(await computerBusy(), true);
  } finally {
    rmdirSync(temp);
    computerControl("cancel");
    await computerSettled();
  }
  assert.equal(await computerBusy(), false);
});

test("a paused task resumes from its plan and notes in a fresh context", async () => {
  let prompt = "";
  const options = setup([
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Find the video", done: true }, { text: "Fill the sheet" }] }),
      fauxToolCall("note", { text: "best video: Tiny City, 41k views" }), fauxToolCall("click", { x: 5, y: 5 })], { stopReason: "toolUse" }),
    (context: any) => {
      prompt = said(context);
      return fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Find the video", done: true }, { text: "Fill the sheet", done: true }] }),
        fauxToolCall("done", { summary: "The sheet is ready." })], { stopReason: "toolUse" });
    },
  ]);
  const hands = fakeHands([], { click: () => { computerControl("pause"); } });
  const paused = await computerTask("Make a sheet of my best videos", { ...options, hands, wait: 2000 });
  assert.equal(paused.state, "paused");
  assert.equal(paused.title, "Fill the sheet");
  assert.equal(pills.at(-1).state, "paused");
  computerControl("resume", { ...options, hands });
  await computerSettled();
  assert.equal(computerStatus()?.state, "done");
  assert.match(prompt, /Goal: Make a sheet of my best videos/);
  assert.match(prompt, /\[x\] Find the video/);
  assert.match(prompt, /best video: Tiny City, 41k views/);
  assert.match(prompt, /paused you/);
});

test("a question waits for the owner's answer, which carries the task on", async () => {
  let prompt = "";
  const options = setup([
    fauxAssistantMessage([fauxToolCall("ask", { question: "Post this to X now?" })], { stopReason: "toolUse" }),
    (context: any) => {
      prompt = said(context);
      return fauxAssistantMessage([fauxToolCall("done", { summary: "Posted." })], { stopReason: "toolUse" });
    },
  ]);
  const frames: string[] = [];
  const stop = watchComputer(task => frames.push(task?.question || task?.state || "idle"));
  const asked = await computerTask("Write a post promoting Ryoni", { ...options, hands: fakeHands([]), wait: 2000 });
  assert.equal(asked.state, "paused");
  assert.equal(asked.question, "Post this to X now?");
  assert.equal(pills.at(-1).state, "waiting");
  await assert.rejects(computerTask("wrong reply", { ...options, wait: 0,
    expected: { id: asked.id!, state: "paused", question: "Different question" } }), /changed/);
  await computerTask("yes, post it", { ...options, wait: 2000, expected: { id: asked.id!, state: "paused", question: asked.question } });
  stop();
  assert.equal(frames[0], "idle");
  assert.ok(frames.includes("Post this to X now?"));
  assert.equal(frames.at(-1), "done");
  await assert.rejects(computerTask("answer to ended task", { ...options, wait: 0, expected: { id: asked.id!, state: "paused" } }), /changed/);
  await computerSettled();
  assert.match(prompt, /You asked: Post this to X now\?\\nThe owner says: yes, post it/);
  assert.equal(computerStatus()?.reply, "Posted.");
});

test("the owner's own typing makes an action wait, not fail", async () => {
  let tries = 0;
  const ran: string[] = [];
  const options = setup([
    fauxAssistantMessage([fauxToolCall("type", { text: "hello" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "Typed." })], { stopReason: "toolUse" }),
  ]);
  const hands = fakeHands(ran, { type: () => { if (++tries < 3) throw new Error("the owner is using the mouse or keyboard. Wait until they stop"); } });
  const result = await computerTask("Type hello", { ...options, hands });
  assert.equal(result.state, "done");
  assert.equal(tries, 3);
  assert.ok(pills.some(pill => pill.detail?.includes("You have the mouse")));
});

test("cancel ends a paused task", async () => {
  const options = setup([fauxAssistantMessage([fauxToolCall("ask", { question: "Which account?" })], { stopReason: "toolUse" })]);
  await computerTask("Post it", { ...options, hands: fakeHands([]), wait: 2000 });
  assert.equal(computerControl("cancel")?.state, "cancelled");
  await computerSettled();
  assert.equal(pills.at(-1).state, "idle");
});

// The owner's machine had an Anthropic key with no credit saved first: every
// task failed at once. A provider that refuses before any step hands over.
// A model wrote "I still need to open X" and stopped, with three plan steps
// open: the job ended there. Open steps now get it going again.
test("a model that stops with plan steps open is sent back to them", async () => {
  let prompt = "";
  const options = setup([
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Take screenshots", done: true }, { text: "Write the post" }] })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("I still need to write the post.")]),
    (context: any) => {
      prompt = said(context);
      return fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Take screenshots", done: true }, { text: "Write the post", done: true }] }),
        fauxToolCall("done", { summary: "The post is written." })], { stopReason: "toolUse" });
    },
  ]);
  const result = await computerTask("Write a post about Ryoni", { ...options, hands: fakeHands([]) });
  assert.match(prompt, /these plan steps are not done: Write the post/);
  assert.equal(result.reply, "The post is written.");
});

test("done with plan steps open is sent back once, then taken", async () => {
  const answers: string[] = [];
  const options = setup([
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Attach the screenshots" }] })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "There is no way to attach images." })], { stopReason: "toolUse" }),
    (context: any) => { answers.push(said(context)); return fauxAssistantMessage([fauxToolCall("done", { summary: "X refused the image." })], { stopReason: "toolUse" }); },
  ]);
  const result = await computerTask("Post with screenshots", { ...options, hands: fakeHands([]) });
  assert.match(answers[0], /Not done yet: Attach the screenshots/);
  assert.equal(result.reply, "X refused the image.");
});

test("a reviewed desktop task starts only on the displayed model and never adds unapproved providers", async () => {
  const { models, model, ...options } = setup([
    fauxAssistantMessage("", { stopReason: "error", errorMessage: "Insufficient credits" }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "Should not run" })], { stopReason: "toolUse" }),
  ]);
  const picked: string[] = [];
  const select = async (choice: { provider: string; id: string }) => { picked.push(choice.provider); return { modelRuntime: models, model }; };
  const run = { ...options, hands: fakeHands([]), select, connected: ["openai", "anthropic"], expected: null };
  saveComputerModel("openai/gpt-6-luna");
  try {
    await assert.rejects(computerTask("Show the form", run), /model changed/);
    await assert.rejects(computerTask("Show the form", { ...run, reviewedModels: ["anthropic/claude-haiku-5-5"] }), /model changed/);
    assert.deepEqual(picked, []);
    const result = await computerTask("Show the form", { ...run, reviewedModels: ["openai/gpt-6-luna"] });
    assert.deepEqual(picked, ["openai"]);
    assert.equal(result.state, "failed");
  } finally { saveComputerModel(""); }
});

test("new desktop tasks and voice follow-ups do not inherit each other's goals and replies", async () => {
  const prompts: string[] = [];
  const options = { ...setup([
    fauxAssistantMessage([fauxText("voice-answer")]),
    (context: any) => { prompts.push(said(context)); return fauxAssistantMessage([fauxText("panel-answer")]); },
    (context: any) => { prompts.push(said(context)); return fauxAssistantMessage([fauxText("finished")]); },
  ]), hands: fakeHands([]) };
  await computerTask("voice-goal", options);
  await computerTask("panel-goal", { ...options, expected: null, connected: ["openai"], reviewedModels: ["openai/gpt-6-luna"] });
  await computerTask("what was it again?", options);
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[0], /voice-goal|voice-answer/);
  assert.doesNotMatch(prompts[1], /panel-goal|panel-answer/);
  assert.match(prompts[1], /voice-answer/);
});

test("a provider that refuses before the first step hands the job to the next one", async () => {
  const { models, model, ...options } = setup([
    fauxAssistantMessage("", { stopReason: "error", errorMessage: '400 {"message":"Your credit balance is too low to access the API."}' }),
    fauxAssistantMessage([fauxToolCall("done", { summary: "Done on the second model." })], { stopReason: "toolUse" }),
  ]);
  const picked: string[] = [];
  const select = async (choice: { provider: string; id: string }) => { picked.push(choice.provider); return { modelRuntime: models, model }; };
  const result = await computerTask("Open Track 47", { ...options, hands: fakeHands([]), select, connected: ["openai", "anthropic"] });
  assert.deepEqual(picked, ["anthropic", "openai"]);
  assert.equal(result.state, "done");
  assert.equal(result.reply, "Done on the second model.");
});

// After an engine restart a paused task came back, and "keep going" started it
// on the first model again: its key had no credit, and since the task already
// had steps it failed instead of handing over. A refusal before the session's
// first step hands over at any point, and the new model gets the brief.
test("a resumed task whose model refuses hands over and keeps its goal", async () => {
  let prompt = "";
  const { models, model, ...options } = setup([
    fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Find the date", done: true }, { text: "Circle it" }] }),
      fauxToolCall("click", { x: 5, y: 5 })], { stopReason: "toolUse" }),
    fauxAssistantMessage("", { stopReason: "error", errorMessage: '400 {"message":"Your credit balance is too low to access the API."}' }),
    (context: any) => { prompt = said(context); return fauxAssistantMessage([fauxToolCall("plan", { steps: [{ text: "Find the date", done: true }, { text: "Circle it", done: true }] }),
      fauxToolCall("done", { summary: "Circled 1991." })], { stopReason: "toolUse" }); },
  ]);
  const picked: string[] = [];
  const select = async (choice: { provider: string; id: string }) => { picked.push(choice.provider); return { modelRuntime: models, model }; };
  const hands = fakeHands([], { click: () => { computerControl("pause"); } });
  const paused = await computerTask("Circle the Linux kernel's first release", { ...options, hands, select, connected: ["openai", "anthropic"], wait: 2000 });
  assert.equal(paused.state, "paused");
  computerControl("resume");
  await computerSettled();
  assert.deepEqual(picked, ["anthropic", "openai"]);
  assert.equal(computerStatus()?.state, "done");
  assert.match(prompt, /Goal: Circle the Linux kernel's first release/);
  assert.match(prompt, /\[x\] Find the date/);
});

// "hold on" cut the model's stream, which ended in a provider error and
// failed the paused task; the owner's "keep going" then had nothing to resume.
test("a stream cut off by a pause or cancel does not fail the task", () => {
  const cut = [{ role: "assistant", content: [], errorMessage: "OpenAI Responses stream ended before a terminal response event" }];
  const usage = () => ({ turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
  assert.doesNotThrow(() => addUsage({ state: "paused", usage: usage() }, cut));
  assert.doesNotThrow(() => addUsage({ state: "cancelled", usage: usage() }, cut));
  assert.throws(() => addUsage({ state: "working", usage: usage() }, cut), /stream ended/);
});

test("a new context is told the goal, what the owner said, the plan, notes and recent actions", () => {
  const text = brief({ goal: "Pitch Ryoni on X", heard: ["use the dark screenshots"], plan: [{ text: "Open Ryoni", done: true }, { text: "Write the post", done: false }],
    notes: ["saved ~/Pictures/Screenshots/Ryoni/home.png"], log: ["click {}"] }, "(fresh)");
  assert.match(text, /^Goal: Pitch Ryoni on X/);
  assert.match(text, /- use the dark screenshots/);
  assert.match(text, /- \[ \] Write the post/);
  assert.match(text, /home\.png/);
  assert.match(text, /Look at the screen first/);
  assert.equal(taskTitle({ goal: "Pitch Ryoni on X", plan: [{ text: "Open Ryoni", done: true }, { text: "Write the post", done: false }] }), "Write the post");
});

test("only the two newest screenshots stay in what the model reads", () => {
  const shot = (n: number) => ({ role: "toolResult", content: [{ type: "text", text: `shot ${n}` }, image] });
  const kept = keepNewestImages([shot(1), shot(2), { role: "user", content: "hi" }, shot(3)]);
  const images = kept.map((m: any) => Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "image").length : 0);
  assert.deepEqual(images, [0, 1, 0, 1]);
  assert.equal((kept[0] as any).content[1].text, "(older screenshot removed)");
});

// The agent uses Ryoni's own providers, set in Ryoni's settings, never the
// pi TUI's sign-ins: the fastest model of the first one connected.
test("the computer model follows Ryoni's connected providers", () => {
  assert.deepEqual(computerChoice(["openai", "anthropic"]), { provider: "anthropic", id: "claude-haiku-5-5" });
  assert.deepEqual(computerChoice(["charm", "openai"]), { provider: "charm", id: "prism-flash" });
  assert.deepEqual(computerChoice(["openai"]), { provider: "openai", id: "gpt-6-luna" });
  assert.deepEqual(computerChoice(["openai", "charm"], "charm/prism-core"), { provider: "charm", id: "prism-core" });
  assert.equal(computerChoice(["mistral"]), undefined);
  assert.deepEqual(computerChoice(["pool"], "pool/auto"), { provider: "pool", id: "auto" });
  assert.deepEqual(computerChoice(["local"], "local/lab/coder-v2"), { provider: "local", id: "lab/coder-v2" });
  // Ember works the desktop when nothing the owner connected can, and goes first while its plan can be used
  assert.deepEqual(computerChoice(["ember"]), { provider: "ember", id: "ember" });
  assert.deepEqual(computerChoice(["ember", "anthropic"]), { provider: "anthropic", id: "claude-haiku-5-5" });
  assert.deepEqual(computerChoices(["ember", "anthropic"], "", true), [{ provider: "ember", id: "ember" }, { provider: "anthropic", id: "claude-haiku-5-5" }]);
  assert.deepEqual(computerChoices(["ember", "anthropic"], "anthropic/claude-haiku-5-5", true)[0], { provider: "anthropic", id: "claude-haiku-5-5" }, "a chosen model stays first");
  assert.deepEqual(computerChoices(["ember", "anthropic"], "", false)[0], { provider: "anthropic", id: "claude-haiku-5-5" }, "not where Ember is refused");
  // Ryoni Auto with nothing left in the pool is answered by Ember, not by a paid key the owner did not pick
  assert.deepEqual(computerChoice(["anthropic", "ember"], "pool/auto"), { provider: "ember", id: "ember" });
  assert.deepEqual(computerChoice(["pool", "ember"], "pool/auto"), { provider: "pool", id: "auto" });
  assert.deepEqual(computerChoice(["anthropic", "ember"], "pool/free"), { provider: "anthropic", id: "claude-haiku-5-5" });
});

// The owner picks the computer model in Ryoni Settings; RYONI_COMPUTER_MODEL
// still wins, and a choice whose provider is not connected falls back.
test("the computer model the owner chose is tried first, then the usual order", () => {
  saveComputerModel("openai/gpt-6.1-terra");
  try {
    assert.deepEqual(computerChoices(["anthropic", "openai", "ember"]).map(c => `${c.provider}/${c.id}`),
      ["openai/gpt-6.1-terra", "anthropic/claude-haiku-5-5", "ember/ember"]);
    assert.deepEqual(computerChoice(["anthropic"]), { provider: "anthropic", id: "claude-haiku-5-5" });
    assert.deepEqual(computerChoice(["openai"], "openai/gpt-6-luna"), { provider: "openai", id: "gpt-6-luna" });
    assert.deepEqual(computerSettings(["ember"]), { model: "openai/gpt-6.1-terra", automatic: { provider: "ember", id: "ember" }, route: ["ember/ember"] });
    assert.throws(() => saveComputerModel("no slash"));
  } finally { saveComputerModel(""); }
  assert.deepEqual(computerChoice(["anthropic", "openai"]), { provider: "anthropic", id: "claude-haiku-5-5" });
});

// A desktop update replaced ryoku while the engine's server kept running the
// old one: computer use missed the update until Ryoni restarted.
test("an updated ryoku binary is noticed, so its server is opened again", () => {
  const bin = mkdtempSync(join(tmpdir(), "ryoku-bin-"));
  const path = process.env.PATH;
  process.env.PATH = bin;
  try {
    assert.equal(ryokuStamp(), "");
    writeFileSync(join(bin, "ryoku"), "#!/bin/sh\n");
    utimesSync(join(bin, "ryoku"), 1000, 1000);
    const before = ryokuStamp();
    assert.match(before, /ryoku 1000000$/);
    assert.equal(ryokuStamp(), before);
    utimesSync(join(bin, "ryoku"), 2000, 2000);
    assert.notEqual(ryokuStamp(), before);
  } finally { process.env.PATH = path; }
});

// A demo run died on one "Connection error.: AggregateError (ETIMEDOUT)".
test("a dropped connection is waited out and the task carries on", async () => {
  let prompt = "";
  const options = setup([
    fauxAssistantMessage([fauxToolCall("note", { text: "row 1 typed" }), fauxToolCall("click", { x: 1, y: 1 })], { stopReason: "toolUse" }),
    fauxAssistantMessage("", { stopReason: "error", errorMessage: "Connection error.: AggregateError (ETIMEDOUT)" }),
    (context: any) => { prompt = said(context); return fauxAssistantMessage([fauxToolCall("done", { summary: "Sheet filled." })], { stopReason: "toolUse" }); },
  ]);
  const result = await computerTask("Fill the sheet", { ...options, hands: fakeHands([]) });
  assert.equal(result.state, "done");
  assert.equal(result.reply, "Sheet filled.");
  assert.match(prompt, /connection dropped/);
  assert.match(prompt, /Fill the sheet/);
  assert.match(prompt, /row 1 typed/);
});

// asked to draw in a canvas app, the agent once dragged closed paths with a
// rectangle tool and drew nothing; the prompt says how a drawing app takes strokes
test("the agent is told to draw inside apps with the mouse", async () => {
  let system = "";
  const options = setup([(context: any) => { system = said(context); return fauxAssistantMessage([fauxText("Drawn.")]); }]);
  await computerTask("Draw a house in Excalidraw", { ...options, hands: fakeHands([]) });
  assert.match(system, /draw inside apps too.*with drag, never annotate/);
  assert.match(system, /shape tool.*two points/);
  assert.match(system, /pen or freedraw tool.*up to 40 points/);
  assert.match(system, /Never draw a signature/);
});
