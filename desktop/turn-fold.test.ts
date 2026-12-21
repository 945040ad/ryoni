import { strict as assert } from "node:assert";
import test from "node:test";
import { foldLiveSteps, foldTurns, labelsForActivity, type TimelineRow } from "./src/lib/turn-fold";
import { chatBrowserUrl, ompSourceUrl, projectCitation, type OmpActivity, type OmpPick, type OmpSource, type OmpTranscriptMessage } from "./src/chat/transcript-api";

const tool = (id: string, state: OmpActivity["state"] = "complete", name = "bash"): OmpActivity => ({ id, name, state, kind: "tool" }) as OmpActivity;
const row = (id: string, role: "user" | "bot", at: number, rest: Partial<OmpTranscriptMessage> = {}): TimelineRow => ({ key: id, message: { id, role, text: id, at, ...rest } });
const shape = (rows: ReturnType<typeof foldTurns>): unknown[] => rows.map(item => "worked" in item ? [item.ms, ...shape(item.worked)]
  : "activity" in item ? item.activity.map(step => step.id).join("+") : "message" in item ? item.message.text || "steps" : item.key);

test("live progress keeps failures, subagents, answers and the current operation in order", () => {
  const activity = (row: OmpActivity) => ({ kind: "activity" as const, id: row.id, activity: row });
  const thought = (id: string) => ({ id, kind: "thinking" as const, text: id });
  const rows = foldLiveSteps([thought("a"), activity(tool("b")), thought("c"), activity(tool("d", "error")), thought("e"),
    { id: "f", kind: "text", text: "Ready." }, activity(tool("g", "running")),
    activity({ ...tool("parent"), children: [{ ...tool("worker"), kind: "subagent" }] }),
    activity({ ...tool("source"), sources: [{ title: "Docs", url: "https://example.org" }] }), thought("h")], true);
  assert.deepEqual(rows.map(row => row.kind === "steps" ? row.parts.map(part => part.id) : row.id),
    [["a", "b", "c"], "d", ["e"], "f", "g", "parent", "source", "h"]);
});

test("activity counts distinct files without hiding other calls", () => {
  const file = (id: string, summary: string, name = "read") => ({ ...tool(id, "complete", name), summary });
  const reads = [file("1", "Menu.tsx"), file("2", "./Menu.tsx")];
  const edits = [file("3", "Menu.tsx", "edit"), file("4", "Menu.tsx", "write")];
  assert.equal(labelsForActivity([...reads, ...edits]), "Read 1 file · Changed 1 file");
  assert.equal(labelsForActivity([...reads, file("5", "other/Menu.tsx"), ...edits, tool("run")]), "Ran 1 command · Read 2 files · 2 other actions");
  assert.equal(labelsForActivity([file("1", "truncated…"), file("2", "truncated…")]), "Read 2 files");
  assert.equal(labelsForActivity([tool("a"), tool("b")]), "Ran 2 commands");
});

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

test("file links stay inside the current project and never accept external URL schemes", () => {
  assert.deepEqual(projectCitation("src/index.ts:23"), { path: "src/index.ts", line: 23 });
  assert.deepEqual(projectCitation("./docs/Read%20me.md#L7-L9"), { path: "docs/Read me.md", line: 7 });
  assert.deepEqual(projectCitation("/project/src/menu.ts", "/project"), { path: "src/menu.ts", line: undefined });
  for (const url of ["/projects/other", "//host/share", "file:///file", "../key", "./%2e%2e/other", "https://site.test/a.js",
    "data:text/plain,a", "javascript:alert(1)", "bad%00file", "bad%zz", "notes.md?x=1", "#heading"]) {
    assert.equal(projectCitation(url, "/project"), undefined, url);
  }
  assert.equal(ompSourceUrl("https://example.org/news?a=123#value"), "https://example.org/news");
  assert.equal(ompSourceUrl("https://user@example.org/news"), undefined);
});

test("only explicit chat links support loopback HTTP, without credentials or query data", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    const origin = "http://" + host + ":4173";
    assert.equal(chatBrowserUrl(origin + "/about?user=abc#heading"), origin + "/about");
    assert.equal(ompSourceUrl(origin), undefined);
  }
  for (const url of ["http://localhost.bad.test", "http://user@localhost", "ftp://127.0.0.1", "http://localhost/" + "a".repeat(80),
    "http://example.org", "http://192.168.1.1", "file:///tmp/test"]) assert.equal(chatBrowserUrl(url), undefined);
});

test("completed tool parents cannot hide a failed child or visual output behind a work summary", () => {
  const items = [{ ...tool("tool"), children: [tool("bad", "error")] }, { ...tool("browser"), images: [{ id: "screen" }] } as OmpActivity];
  const rows = [row("ask", "user", 100), row("done", "bot", 200, { activity: items })];
  assert.deepEqual(foldTurns(rows), rows);
});

test("a finished web search keeps its listing on screen with the snippet and price", () => {
  const listing: OmpSource = { title: "Best budget mechanical keyboards", url: "https://example.org/keys",
    snippet: "Ten tested picks under $100.", site: "Tom's Hardware", price: 89.99, currency: "USD", rating: 4.6,
    favicon: { id: "a".repeat(64), mimeType: "image/png", name: "Site icon" } };
  const search: OmpActivity = { ...tool("search", "complete", "web_search"), summary: "keyboards", sources: [listing] };
  const rows: TimelineRow[] = [row("ask", "user", 100), { key: "a", activity: [tool("read"), search] },
    row("done", "bot", 900, { endedAt: 1000 })];
  assert.deepEqual(shape(foldTurns(rows)), ["ask", [900, "read"], "search", "done"]);
  const kept = foldTurns(rows).find(item => "activity" in item);
  assert.deepEqual(kept && "activity" in kept ? kept.activity[0].sources : undefined, [listing]);
});

test("a finished turn keeps its recommended picks on screen, above the answer", () => {
  const cards: OmpPick[] = [{ name: "Fuunji", why: "Tsukemen worth the queue.", url: "https://example.org/fuunji",
    price: 1200, currency: "JPY", rating: 4.5, badge: "Best value", image: { id: "b".repeat(64), mimeType: "image/jpeg", name: "Pick image" } }];
  const picks: OmpActivity = { ...tool("picks", "complete", "show_picks"), summary: "Ramen in Shinjuku", picks: cards };
  const rows: TimelineRow[] = [row("ask", "user", 100), { key: "a", activity: [tool("read"), picks] },
    row("done", "bot", 900, { endedAt: 1000 })];
  assert.deepEqual(shape(foldTurns(rows)), ["ask", [900, "read"], "picks", "done"], "the cards are not a step to fold away");
  const kept = foldTurns(rows).find(item => "activity" in item);
  assert.deepEqual(kept && "activity" in kept ? kept.activity[0].picks : undefined, cards);
  assert.deepEqual(foldLiveSteps([{ id: "p", kind: "activity", activity: picks }, { id: "t", kind: "text", text: "Go early." }], false)
    .map(part => part.kind === "steps" ? part.parts.map(step => step.id) : part.id), ["p", "t"], "live too");
});
