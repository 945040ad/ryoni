// A finished turn opens to its steps, not to a second summary of the same steps.
import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OmpActivityGroup, WorkedFor } from "./src/components/chat/transcript";
import type { OmpActivity } from "./src/chat/transcript-api";

const tool = (id: string, name: string, summary: string) => ({ id, name, kind: "tool", state: "complete", summary }) as OmpActivity;
const steps = [tool("a", "read", "Menu.tsx"), tool("b", "read", "Tab.tsx"), tool("c", "bash", "npm test")];
const summaries = (html: string) => html.match(/<summary/gu)?.length ?? 0;

test("an opened Worked for fold has one summary line, not a second one over the same steps", () => {
  const html = renderToStaticMarkup(createElement(WorkedFor, { ms: 6000, items: steps }, createElement(OmpActivityGroup, { items: steps })));
  assert.equal(summaries(html), 1);
  assert.match(html, /Worked for 6s/u);
  assert.match(html, /Menu\.tsx/u, "the steps are still listed");
});

test("outside a fold, a run of steps still folds behind its own summary", () => {
  assert.equal(summaries(renderToStaticMarkup(createElement(OmpActivityGroup, { items: steps }))), 1);
});
