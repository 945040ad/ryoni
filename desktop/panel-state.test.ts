import assert from "node:assert/strict";
import { test } from "node:test";
import { closeTab, moveTab, panelTab, replaceTab, showTab, type PanelState } from "./src/lib/panel-state";
import { switchScope } from "./src/lib/use-exit";
import { parsePatch, splitLines } from "./src/lib/patch";

const patch = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -10,3 +10,4 @@ function a() {
 keep
-old
+new
+more
 end
\\ No newline at end of file
`;

test("a patch keeps both line numbers and counts what it skips", () => {
  const [hunk] = parsePatch(patch);
  assert.deepEqual([hunk.header, hunk.skipped], ["function a() {", 9]);
  assert.deepEqual(hunk.lines.map(line => [line.kind, line.old, line.new]), [["context", 10, 10], ["remove", 11, undefined],
    ["add", undefined, 11], ["add", undefined, 12], ["context", 12, 13]]);
  assert.deepEqual(splitLines(hunk.lines).map(row => [row.left?.text, row.right?.text]), [["keep", "keep"], ["old", "new"], [undefined, "more"], ["end", "end"]]);
});

test("panel tabs open once, close to a neighbour and keep their place", () => {
  let state: PanelState = { open: false, tabs: [] } as unknown as PanelState;
  state = showTab(state, panelTab("diff"));
  state = showTab(state, panelTab("files"));
  state = showTab(state, panelTab("diff"));
  assert.equal(state.tabs.length, 2);
  assert.equal(state.open, true);
  const [diff, files] = state.tabs;
  assert.equal(state.active, diff.id);
  assert.equal(closeTab(state, diff.id).active, files.id);
  assert.equal(closeTab(closeTab(state, diff.id), files.id).tabs.length, 0);
  assert.equal(moveTab(state, files.id, diff.id).tabs[0].id, files.id);
  assert.deepEqual(replaceTab(state, files.id, panelTab("terminal", "one")).tabs.map(tab => tab.kind), ["diff", "terminal"]);
});

test("switching chats neither plays the panel's exit nor replays its entrance", () => {
  const a = { scope: "a", mounted: true, still: false };
  // B is closed while A's panel is still mounted: it must go at once.
  assert.deepEqual(switchScope(a, "b", false), { scope: "b", mounted: false, still: false });
  // B is open too: the remounted panel appears without the open move.
  assert.deepEqual(switchScope(a, "b", true), { scope: "b", mounted: true, still: true });
  // Same chat: nothing changes, and closing it clears the carried flag so the next open animates.
  assert.equal(switchScope(a, "a", true), a);
  assert.equal(switchScope({ scope: "b", mounted: true, still: true }, "b", false).still, false);
});
