// A routine is one row on the bot's home: its task is not listed a second time.
import "./sidebar-dom-stub";
import { strict as assert } from "node:assert";
import test from "node:test";
import { routineRowWords, routineState, unsavedRoutine, workTasks } from "./src/lib/bot-routines";
import type { Routine, Run, Task } from "./src/model";

const task = (id: string, title: string) => ({ id, title }) as Task;
const routine = { id: "r1", botId: "b", taskId: "t1", cadence: "Weekly", time: "09:00", day: "Monday", paused: true } as Routine;
const run = (id: string, at: number, extra: Partial<Run> = {}) => ({ id, botId: "b", taskId: "t1", threadId: "th", at, routineId: "r1", ...extra }) as Run;

test("the task behind a routine is not listed under Tasks", () => {
  const tasks = [task("t1", "Monday research digest"), task("t2", "Plain task")];
  assert.deepEqual(workTasks(tasks, [routine]).map(item => item.id), ["t2"]);
  assert.deepEqual(workTasks(tasks, []).map(item => item.id), ["t1", "t2"]);
});

test("the routine row carries its schedule and its newest run", () => {
  assert.match(routineRowWords(routine, []), /^Monday at /);
  assert.doesNotMatch(routineRowWords(routine, []), /last run/);
  const words = routineRowWords(routine, [run("a", 1_000), run("b", 5_000_000, { failed: true }), run("c", 2_000, { routineId: "other" })]);
  assert.match(words, / · last run failed /);
});

test("the editor form counts as unsaved once any field differs from the saved routine", () => {
  assert.equal(unsavedRoutine(routine, { ...routine }), false);
  assert.equal(unsavedRoutine(routine, { ...routine, botId: "other" }), true, "a changed bot");
  assert.equal(unsavedRoutine(routine, { ...routine, time: "10:00" }), true, "a changed time");
  assert.equal(unsavedRoutine(routine, { ...routine, startsOn: "2026-12-30" }), true, "a field the saved routine did not have");
});

test("the routine row still says when its task needs the owner", () => {
  const live = { ...routine, paused: false } as Routine;
  assert.equal(routineState(live, { ...task("t1", "x"), status: "review" } as Task), "Needs you");
  assert.equal(routineState(live, { ...task("t1", "x"), status: "done" } as Task), "");
  assert.equal(routineState(routine, { ...task("t1", "x"), status: "review" } as Task), "Paused");
  assert.equal(routineState({ ...live, completed: true } as Routine, { ...task("t1", "x"), status: "review" } as Task), "Complete");
});
