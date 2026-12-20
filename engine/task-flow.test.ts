import assert from "node:assert/strict";
import { test } from "node:test";
import { initialWorkspace } from "../desktop/test-workspace";
import { newTask, type Workspace } from "../desktop/src/model";
import { partsOf } from "../desktop/src/task-flow-api";
import { workPrompt, checkPrompt, adoptTasks, answerFlow, applyAssign, applyCheck, applyReport, applySum, assignFlow, createFlow, deleteFlow, dueSteps, flowTask, moveFlow, recoverFlows, resumeFlow, stopFlow } from "./src/task-flow";

const base: Workspace = { ...initialWorkspace(), tasks: [] };
const [first, second] = base.bots;
const none = new Set<string>();
const create = (text = "Sort the release notes\nCover sync.", botId?: string) => {
  const { workspace, result } = createFlow(base, { text, botId });
  return { ws: workspace, id: result };
};
const choose = (parts: object[], extra: object = {}) => JSON.stringify({ title: "Sort the notes", reason: "It reads files well.", parts, ...extra });
const part = (bot: string, after: number[] = []) => ({ bot, title: `For ${bot}`, brief: "Do it.", criteria: "It is sorted.", after });
const start = (ws: Workspace, id: string) => ({ ...ws, tasks: ws.tasks.map(task => task.id === id ? moveFlow(flowTask(ws, id), "work") : task) });
const stage = (ws: Workspace, id: string) => flowTask(ws, id).flow.stage;

test("handoffs retain a return link without adding the original chat to either agent prompt", () => {
  const sourceChat = "ryoni://chat/project-thread";
  const request = { text: "Check this excerpt.\n\n> One sentence.", botId: first.id, sourceChat };
  const { workspace, result } = createFlow(base, request);
  const task = flowTask(workspace, result);
  assert.equal(task.flow.sourceChat, sourceChat);
  const dismissed = moveFlow(task, "done", { hiddenFromChat: true });
  assert.equal(moveFlow(dismissed, "ready").flow.hiddenFromChat, undefined);
  assert.ok(!workPrompt(workspace, task).includes(sourceChat));
  assert.ok(!checkPrompt(task, "").includes(sourceChat));
  const { workspace: back, result: key } = createFlow(base, { ...request, sourceChat: `ryoni://bot/${base.threads[0].botId}/${base.threads[0].id}` });
  assert.ok(flowTask(back, key).flow.sourceChat);
  for (const sourceChat of ["https://example.org", "ryoni://bot/scout/gone", "ryoni://chat/project-thread#prompt=x"]) {
    assert.throws(() => createFlow(base, { ...request, sourceChat }), /source conversation/);
  }
  assert.throws(() => createFlow(base, { text: "x".repeat(24001) }), /24,000/);
});

test("a task needs only words, and Controller is asked who does it", () => {
  const { ws, id } = create();
  assert.deepEqual([flowTask(ws, id).title, flowTask(ws, id).detail, flowTask(ws, id).status], ["Sort the release notes", "Cover sync.", "planned"]);
  assert.deepEqual(dueSteps(ws, none), [{ kind: "assign", taskId: id }]);
  assert.deepEqual(dueSteps(ws, new Set([id])), []);
  assert.throws(() => createFlow(base, { text: "  " }));
  assert.throws(() => createFlow(base, { text: "x", botId: "controller" }));
  const picked = create("Sort", first.id);
  assert.deepEqual(dueSteps(picked.ws, none), [{ kind: "work", taskId: picked.id }]);
});

test("a hire gets a home chat and never more than ask", () => {
  const { ws, id } = create();
  const hire = [{ key: "new1", name: "Quill", purpose: "Writes release notes.", access: "full" }, { key: "spare", name: "Spare", purpose: "Nobody uses this one." }];
  const { workspace: next, result } = applyAssign(ws, id, "```json\n" + choose([part("new1")], { hire }) + "\n```");
  const bot = next.bots.find(row => row.name === "Quill")!;
  assert.deepEqual(result, [bot.id]);
  assert.equal(bot.permission, "ask");
  assert.ok(next.threads.some(thread => thread.botId === bot.id));
  assert.equal(next.bots.length, base.bots.length + 1);
  assert.deepEqual([flowTask(next, id).botId, stage(next, id), flowTask(next, id).flow.hired], [bot.id, "ready", true]);
  // A name that exists already is that bot, not a twin.
  const again = applyAssign(ws, id, choose([part("new1")], { hire: [{ ...hire[0], name: first.name.toUpperCase() }] }));
  assert.deepEqual([again.result, flowTask(again.workspace, id).botId], [[], first.id]);
});

test("a plan that names nobody real is refused", () => {
  const { ws, id } = create();
  for (const reply of ["no", choose([]), choose([part("ghost")]), choose([part("controller")])]) assert.throws(() => applyAssign(ws, id, reply));
});

test("parts wait for each other, then Controller sums them up once", () => {
  const { ws, id } = create();
  // A part that waits for itself or a later one would never start, so those are dropped.
  let next = applyAssign(ws, id, choose([part(first.id, [0, 1]), part(second.id, [0])])).workspace;
  const [one, two] = partsOf(next, id);
  assert.deepEqual([one.flow.after, two.flow.after], [[], [one.id]]);
  assert.deepEqual(dueSteps(next, none), [{ kind: "work", taskId: one.id }]);
  const finish = (value: Workspace, taskId: string) => applyCheck(applyReport(start(value, taskId), taskId, { text: "Sorted." }), taskId, '{"accepted":true,"feedback":"Good."}');
  next = finish(next, one.id);
  assert.deepEqual(dueSteps(next, none), [{ kind: "work", taskId: two.id }]);
  next = finish(next, two.id);
  assert.deepEqual(dueSteps(next, none), [{ kind: "sum", taskId: id }]);
  next = applySum(next, id, "Both are sorted.");
  assert.deepEqual([flowTask(next, id).status, flowTask(next, id).flow.report, flowTask(next, id).flow.fresh, flowTask(next, two.id).flow.fresh], ["done", "Both are sorted.", true, undefined]);
  assert.deepEqual(dueSteps(next, none), []);
  assert.equal(deleteFlow(next, id).tasks.length, 0);
});

test("a bot does one task at a time, and a paused one none", () => {
  const one = create("One", first.id);
  const { workspace: ws, result: two } = createFlow(one.ws, { text: "Two", botId: first.id });
  assert.deepEqual(dueSteps(ws, none).map(step => step.taskId), [one.id]);
  const busy = { ...ws, tasks: ws.tasks.map(task => task.id === one.id ? { ...start(ws, one.id).tasks[0], running: { at: 1, threadId: "t" } } : task) };
  assert.deepEqual(dueSteps(busy, new Set([one.id])), []);
  assert.equal(two.length, 36);
  assert.deepEqual(dueSteps({ ...ws, bots: ws.bots.map(bot => bot.id === first.id ? { ...bot, paused: true } : bot) }, none), []);
});

test("weak work goes back twice, then the owner decides", () => {
  const { ws, id } = create("Sort", first.id);
  let next = ws;
  for (const expected of ["ready", "ready", "ask"]) {
    next = applyReport(start(next, id), id, { text: "Done, I think." });
    assert.equal(stage(next, id), "check");
    next = applyCheck(next, id, '{"accepted":false,"feedback":"Show the file."}');
    assert.equal(stage(next, id), expected);
  }
  assert.equal(flowTask(next, id).status, "review");
  next = answerFlow(next, id, "Leave it unsorted.");
  assert.deepEqual([stage(next, id), flowTask(next, id).flow.tries, flowTask(next, id).flow.answer], ["ready", 0, "Leave it unsorted."]);
});

test("a question, an error and a stop each wait for the owner in their own way", () => {
  const { ws, id } = create("Sort", first.id);
  const asked = applyReport(start(ws, id), id, { text: "QUESTION: Which folder?" });
  assert.deepEqual([stage(asked, id), flowTask(asked, id).flow.question], ["ask", "Which folder?"]);
  const failed = applyReport(start(ws, id), id, { text: "No model is connected.", failed: true });
  assert.equal(flowTask(failed, id).flow.log.at(-1)!.kind, "failed");
  assert.equal(stage(resumeFlow(failed, id), id), "ready");
  const stopped = stopFlow(start(ws, id), id);
  assert.equal(stage(stopped, id), "held");
  assert.deepEqual(dueSteps(stopped, none), []);
  // The turn that was cut off ends later. It must not move the task again.
  assert.equal(applyReport(stopped, id, { text: "late", stopped: true }), stopped);
  assert.equal(stage(resumeFlow(stopped, id), id), "ready");
});

test("the owner can hand it to another bot, ask for changes, and nothing is lost over a restart", () => {
  const { ws, id } = create("Sort", first.id);
  assert.throws(() => assignFlow(start(ws, id), id, second.id));
  assert.equal(flowTask(assignFlow(ws, id, second.id), id).botId, second.id);
  const done = applyCheck(applyReport(start(ws, id), id, { text: "Sorted." }), id, '{"accepted":true,"feedback":""}');
  const again = answerFlow(done, id, "Newest first.");
  assert.equal(stage(again, id), "ready");
  assert.match(flowTask(again, id).flow.feedback!, /Newest first/);
  assert.throws(() => answerFlow(start(ws, id), id, "wait"));
  assert.equal(stage(recoverFlows(start(ws, id))!, id), "ready");
  assert.equal(recoverFlows(ws), undefined);
});

test("older tasks join in without starting anything, and scheduled ones stay as they were", () => {
  const row = (title: string, status: "planned" | "review" | "done") => ({ ...newTask(first.id), title, detail: "x", status });
  const tasks = [row("Waiting", "planned"), row("Finished", "review"), row("Scheduled", "planned"), { ...row("From GitHub", "done"), id: "connector:1" }];
  const ws: Workspace = { ...base, tasks, routines: [{ id: "r", botId: first.id, taskId: tasks[2].id, cadence: "Daily", time: "09:00", day: "Monday", paused: false }] };
  const next = adoptTasks(ws)!;
  assert.deepEqual(next.tasks.map(task => task.flow?.stage), ["held", "done", undefined, undefined]);
  assert.equal(next.tasks[1].flow!.fresh, true);
  assert.deepEqual(dueSteps(next, none), []);
  assert.equal(adoptTasks(next), undefined);
});
