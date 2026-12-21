import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentBrowserProgress, AgentBrowserState, agentBrowserWork, browserPageAddress } from "./src/components/visual-agent-state";
import type { OmpActivity } from "./src/chat/transcript-api";
import type { VisualBrowserReply, VisualBrowserState } from "./src/visual-browser-api";

const url = "https://steamdb.info/app/367520/screenshots/";
const running: OmpActivity = { id: "open", kind: "tool", name: "ryoni_browser", visual: "browser", state: "running", summary: "open · steamdb.info" };
const controls = { retry: () => {}, takeControl: () => {}, close: () => {} };
const render = (props: Partial<Parameters<typeof AgentBrowserState>[0]> = {}) =>
  renderToStaticMarkup(createElement(AgentBrowserState, { ...controls, ...props }));

const errors: { problem: NonNullable<VisualBrowserReply["problem"]>; sentence: string; action?: string }[] = [
  { problem: { reason: "The page did not respond.", url }, sentence: "The page did not respond.", action: "Try again" },
  { problem: { kind: "blocked", reason: "Blocked", url }, sentence: "steamdb.info blocked the agent. Take control to continue, or close.", action: "Take control" },
  { problem: { kind: "missing", reason: "Visual Browser needs Chromium. Install Chromium or set RYONI_CHROMIUM.", url }, sentence: "Visual Browser needs Chromium. Install Chromium or set RYONI_CHROMIUM." },
  { problem: { kind: "closed", reason: "Chromium stopped unexpectedly.", url }, sentence: "The browser closed. Open it again to continue.", action: "Start again" },
];

for (const { problem, sentence, action } of errors) {
  test(`the ${problem.kind ?? "failed open"} state says what happened and how to recover`, () => {
    const html = render({ problem, framed: problem.kind === "blocked" });
    assert.ok(html.includes(`<strong role="alert">${sentence}</strong>`));
    assert.match(html, /<button[^>]*>Close<\/button>/u);
    if (action) assert.ok(html.includes(`>${action}</button>`));
    else assert.doesNotMatch(html, /Try again|Take control|Start again/u);
    assert.doesNotMatch(html, /Browse with your agent|role="progressbar"/u);
  });
}

test("only a running agent step shows progress; an older frame gets a chip", () => {
  const work = agentBrowserWork(running, undefined, false);
  assert.deepEqual(work, { label: "Opening steamdb.info…", host: "steamdb.info" });
  assert.match(render({ work }), /<strong>Opening steamdb\.info…<\/strong>/u);
  assert.match(render({ work, framed: true }), /data-placement="chip"/u);
  assert.match(renderToStaticMarkup(createElement(AgentBrowserProgress, { work })), /role="progressbar"/u);
  const complete = { ...running, state: "complete" } as const;
  const idle = agentBrowserWork(complete, undefined, false);
  assert.equal(renderToStaticMarkup(createElement(AgentBrowserProgress, { work: idle })), "");
  assert.doesNotMatch(render({ agent: complete, userOpened: true }), /Browse with your agent/u);
  assert.equal(agentBrowserWork({ ...running, summary: "snapshot" }, undefined, false), undefined);
  assert.deepEqual(agentBrowserWork(undefined, { action: "new", url }, false), work);
});

test("only a user-opened empty panel shows the invitation", () => {
  assert.match(render({ userOpened: true }), /<strong>Browse with your agent<\/strong>/u);
  assert.doesNotMatch(render({ userOpened: false }), /Browse with your agent/u);
});

test("about:blank has no viewable address, even with a frame payload", () => {
  const state: VisualBrowserState = { active: "tab", tabs: [{ id: "tab", url: "about:blank", title: "New tab" }],
    viewport: "fit", control: "user", width: 1280, height: 800, revision: 1, frame: "stale" };
  assert.equal(browserPageAddress(state), "");
  assert.equal(browserPageAddress({ ...state, tabs: [{ ...state.tabs[0], url }] }), url);
  const html = render({ blank: true, userOpened: true });
  assert.match(html, /<strong>New tab\. Enter an address above\.<\/strong>/u);
  assert.doesNotMatch(html, /<img|Browse with your agent/u);
});
