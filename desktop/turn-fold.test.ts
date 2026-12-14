import { strict as assert } from "node:assert";
import test from "node:test";
import { foldTurns, type TimelineRow } from "./src/lib/turn-fold";
import type { OmpActivity, OmpTranscriptMessage } from "./src/chat/transcript-api";

const tool = (id: string, state: OmpActivity["state"] = "complete", name = "bash"): OmpActivity => ({ id, name, state, kind: "tool" }) as OmpActivity;
const row = (id: string, role: "user" | "bot", at: number, rest: Partial<OmpTranscriptMessage> = {}): TimelineRow => ({ key: id, message: { id, role, text: id, at, ...rest } });
const shape = (rows: ReturnType<typeof foldTurns>): unknown[] => rows.map(item => "worked" in item ? [item.ms, ...shape(item.worked)]
  : "activity" in item ? item.activity.map(step => step.id).join("+") : "message" in item ? item.message.text || "steps" : item.key);

test("a finished turn keeps its answer, and what failed or was shown", () => {
  const rows: TimelineRow[] = [row("ask", "user", 1_000), { key: "a", activity: [tool("read"), tool("broke", "error"), tool("chart", "complete", "ryoni_show")] },
    row("On it", "bot", 4_000), row("done", "bot", 9_000, { endedAt: 11_000 })];
  assert.deepEqual(shape(foldTurns(rows)), ["ask", [10_000, "read", "On it"], "broke+chart", "done"]);
  const running = rows.slice(0, 3);
  running.push(row("Next", "bot", 5_000, { activity: [tool("run", "running")], sequence: [{ kind: "text", text: "Next" }, { kind: "activity", id: "run" }] }));
  assert.deepEqual(foldTurns(running), running, "the running turn is left as it is");
});

test("text written before the last tool call is a step too", () => {
  const rows = [row("ask", "user", 1_000), row("Looking done", "bot", 3_000, { activity: [tool("read")],
    sequence: [{ kind: "text", text: "Looking" }, { kind: "activity", id: "read" }, { kind: "text", text: "done" }] })];
  assert.deepEqual(shape(foldTurns(rows)), ["ask", [2_000, "steps"], "done"]);
});

test("a plain answer, a turn without an answer and several turns stay readable", () => {
  const plain = [row("hi", "user", 1_000), row("hello", "bot", 2_000)];
  assert.deepEqual(foldTurns(plain), plain);
  const stopped: TimelineRow[] = [row("go", "user", 3_000), { key: "b", activity: [tool("cut", "cancelled")] }];
  assert.deepEqual(foldTurns([...plain, ...stopped]), [...plain, ...stopped]);
});
