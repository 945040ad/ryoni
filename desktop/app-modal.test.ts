import assert from "node:assert/strict";
import { test } from "node:test";
import { appModalOpen, appModalSelector } from "./src/lib/app-modal";
import { defaultVisualBrowser } from "./src/visual-browser-api";
import { visualBrowserRequest } from "../engine/src/visual-browser";

interface Surface { classes?: string[]; attrs?: string[] }

// Node has no DOM. This matches the two forms the selector list uses: a class and an attribute.
function root(surfaces: Surface[]) {
  return {
    querySelector: (selector: string) =>
      surfaces.find(({ classes = [], attrs = [] }) => selector.split(", ").some(part =>
        part.startsWith(".") ? classes.includes(part.slice(1)) : attrs.includes(part.slice(1, -1)))) ?? null,
  };
}

const shell: Surface[] = [{ classes: ["app-shell"] }, { classes: ["visual-workspace"] }, { classes: ["omp-thread-menu", "panel-add-menu"] }];

test("the panel counts a dialog while it is on screen", () => {
  assert.equal(appModalOpen(root(shell)), false);
  const surfaces: Surface[] = [
    { classes: ["settings-modal-popup"], attrs: ["data-app-modal"] },
    { classes: ["settings-modal-backdrop"] },
    { classes: ["overlay-content"], attrs: ["data-app-modal"] },
    { classes: ["overlay-scrim"] },
    { classes: ["ssh-dialog"] },
    { attrs: ["data-app-modal"] },
  ];
  for (const surface of surfaces) assert.equal(appModalOpen(root([...shell, surface])), true, appModalSelector);
  assert.equal(appModalOpen(root(shell)), false, "a closed dialog leaves nothing marked");
});

test("menus and panel chrome are not modals", () => {
  assert.equal(appModalOpen(root([{ classes: ["panel-add-menu"] }, { classes: ["choice-select-popup"] }, { classes: ["visual-stage"] }])), false);
});

test("pausing a page nobody has open is a no-op", async () => {
  assert.deepEqual(await visualBrowserRequest({ op: "visual-browser-action", scope: "omp-chat-one", action: "pause" }, defaultVisualBrowser), {});
  assert.deepEqual(await visualBrowserRequest({ op: "visual-browser-action", scope: "bot-scout-1", action: "pause" }, defaultVisualBrowser), {});
});

test("pausing needs a conversation scope", async () => {
  await assert.rejects(() => visualBrowserRequest({ op: "visual-browser-action", scope: "somewhere", action: "pause" }, defaultVisualBrowser),
    /Open a conversation/);
});
