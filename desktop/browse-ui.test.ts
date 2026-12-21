import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageCard, PageCards } from "./src/components/chat/page-card";
import { WorkedFor } from "./src/components/chat/transcript";
import { readWhen } from "./src/lib/relative-time";
import { pageGroup, pageLabel } from "./src/lib/page-cards";
import { nextPanelOpen, opensPanel } from "./src/lib/visual-open";
import { foldTurns, labelsForActivity, stays } from "./src/lib/turn-fold";
import { actionPhrase } from "./src/lib/tool-phrase";
import { LiveTurnStatus } from "./src/components/live-turn-status";
import type { OmpActivity, OmpPage } from "./src/chat/transcript-api";

const read = (id: string, page: Partial<OmpPage> = {}): OmpActivity => ({ id, name: "web_read", kind: "tool", state: "complete",
  page: { url: `https://93.184.216.34/${id}`, title: `Page ${id}`, ...page } });
const picks: OmpActivity = { id: "picks", name: "show_picks", kind: "tool", state: "complete",
  picks: [{ name: "Keychron V3", why: "Hot swappable under the budget." }] };

test("a finished read keeps its page card on screen", () => {
  assert.equal(stays(read("board")), true, "the card is what the owner came for");
  assert.equal(stays({ id: "bare", name: "web_read", kind: "tool", state: "complete" }), false, "a read with no card folds away");
  assert.equal(stays({ id: "broke", name: "web_read", kind: "tool", state: "error" }), true, "a failed read still shows");
  assert.equal(stays(read("blocked", { blocked: true })), true, "a blocked page keeps its card so the owner can open it");
});

test("a blocked card reports the refusal and shows its host once, without read time", () => {
  const row = read("blocked", { title: "93.184.216.34", blocked: true, blockedReason: "HTTP 429", readAt: new Date().toISOString() });
  const html = renderToStaticMarkup(createElement(PageCard, { row }));
  assert.match(html, />Blocked</u, "the card names the blocked state");
  assert.match(html, /HTTP 429/u, "the card gives the reason");
  assert.equal(html.match(/93\.184\.216\.34/gu)?.length, 1, "the host is shown once");
  assert.doesNotMatch(html, /Just read/u, "a refusal is not a completed read");
});

test("the reads of one turn sit together, open unless picks take the space", () => {
  const other: OmpActivity = { id: "shell", name: "bash", kind: "tool", state: "complete" };
  const group = pageGroup([read("a"), other, read("b"), picks]);
  assert.deepEqual(group.rows.map(row => row.id), ["a", "b"]);
  assert.deepEqual(group.rest.map(row => row.id), ["shell", "picks"], "the other steps stay where they were");
  assert.equal(group.open, false, "the picks are the answer, so the cards start folded");
  assert.equal(pageGroup([read("a"), read("b")]).open, true, "with no picks the cards are already open");
  assert.deepEqual(pageGroup([other]).rows, []);
});

test("a single read follows the fold rule when the turn has picks", () => {
  const { rows, open } = pageGroup([read("a"), picks]);
  const html = renderToStaticMarkup(createElement(PageCards, { rows, open }));
  assert.match(html, /<details class="omp-activity-group omp-pages">/u, "one read with picks starts folded");
  assert.match(html, /Read 1 page/u);
  assert.doesNotMatch(renderToStaticMarkup(createElement(PageCards, { rows, open: true })), /<details/u);
});

test("a page card reserves the picture well on the first paint", () => {
  const row = read("board", { image: { id: "a".repeat(64), mimeType: "image/png", name: "Board" } });
  assert.match(renderToStaticMarkup(createElement(PageCard, { row })), /class="omp-page-shot"/u,
    "the picture well is present before the image loads");
});

test("a date older than a week is not followed by ago", () => {
  const now = Date.parse("2026-12-21T12:00:00Z"), old = "2026-12-13T12:00:00Z";
  const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(Date.parse(old));
  assert.equal(readWhen(old, now), `Read ${date}`, "a calendar date is not a duration");
  assert.equal(readWhen("2026-12-20T12:00:00Z", now), "Read 1d ago");
});

test("the step row says how many pages were read", () => {
  assert.equal(pageLabel(1), "Read 1 page");
  assert.equal(pageLabel(3), "Read 3 pages");
});

test("searching, reading and picking in the chat never opens the side panel", () => {
  const step = (id: string, name: string, rest: Partial<OmpActivity> = {}): OmpActivity =>
    ({ id, name, kind: "tool", state: "running", ...rest }) as OmpActivity;
  const chat = [step("search", "web_search", { sources: [{ url: "https://93.184.216.34/a", title: "Boards" }] }),
    step("read", "web_read", { page: { url: "https://93.184.216.34/a", title: "Boards" } }),
    step("walk", "web_browse", { summary: "click · e1-3" }),
    step("picks", "show_picks", { picks: [{ name: "Keychron V3", why: "Hot swappable." }] })];
  assert.equal(opensPanel(chat), undefined, "the work stays in the chat");
  assert.equal(opensPanel(undefined), undefined);
  assert.equal(opensPanel([]), undefined);
  assert.equal(opensPanel([step("images", "web_images", { summary: "open · steamdb.info", state: "complete" })]), undefined);
  assert.equal(opensPanel([step("name", "browser")]), undefined, "a row with no surface of its own opens nothing");
});

const browserStep = (summary?: string, state: OmpActivity["state"] = "running"): OmpActivity => ({
  id: "browser", name: "ryoni_browser", kind: "tool", visual: "browser", summary, state, startedAt: 1000,
});

test("an addressed agent opening can show the panel after 400 ms, or on success", () => {
  const opening = browserStep("open · steamdb.info");
  assert.equal(opensPanel([opening], 1100), undefined);
  assert.equal(opensPanel([opening], 1399), undefined);
  assert.equal(nextPanelOpen([opening], 1100), 1400);
  assert.equal(nextPanelOpen([opening], 1400), Infinity, "the timer need not rearm after opening");
  assert.equal(opensPanel([opening], 1400), opening);
  assert.equal(opensPanel([opening], 1500), opening);
  assert.equal(opensPanel([browserStep("new · steamdb.info")], 1500)?.id, "browser");
  const complete = browserStep(opening.summary, "complete");
  assert.equal(opensPanel([complete], 1100), complete);
  assert.equal(nextPanelOpen([complete], 1100), Infinity);
  assert.equal(opensPanel([{ ...opening, id: "parent", visual: undefined, children: [complete] }], 1100), complete);
});

test("browser errors, hostless steps and non-opening pending steps never show the panel", () => {
  assert.equal(opensPanel([browserStep("open · steamdb.info", "error")], 1500), undefined);
  assert.equal(opensPanel([browserStep("open · steamdb.info", "cancelled")], 1500), undefined);
  for (const summary of [undefined, "open", "open · about:blank", "snapshot · steamdb.info", "tabs", "screenshot", "key", "open · https://example.org/path"]) {
    assert.equal(opensPanel([browserStep(summary)], 1500), undefined);
    assert.equal(opensPanel([browserStep(summary, "complete")], 1500), undefined);
  }
  assert.equal(opensPanel([browserStep("reload · steamdb.info")], 1500), undefined);
  const screen = { ...browserStep(), id: "screen", name: "computer", visual: "computer" as const };
  assert.equal(opensPanel([screen], 1100), screen);
});

test("the browser names the host in action and live status text", () => {
  assert.equal(actionPhrase("open · steamdb.info", true), "opening steamdb.info");
  assert.equal(actionPhrase("open · steamdb.info", false), "opened steamdb.info");
  const markup = renderToStaticMarkup(createElement(LiveTurnStatus, { output: { busy: true, streamActivity: [browserStep("open · steamdb.info")] } }));
  assert.match(markup, /Opening steamdb\.info<\/span>/u);
  assert.doesNotMatch(markup, /in the browser/u);
});

test("the folded browser line counts unique sites and blocked sites, not steps", () => {
  const opened = browserStep("open · example.org", "complete");
  const reload = browserStep("reload · example.org", "complete");
  const blocked = { ...browserStep("open · steamdb.info", "error"), error: "steamdb.info blocked automated browsing." };
  assert.equal(labelsForActivity([opened, reload, browserStep("snapshot", "complete"), blocked]), "Visited 2 sites · 1 blocked");
  assert.equal(labelsForActivity([opened, reload]), "Visited 1 site");
  assert.equal(labelsForActivity([browserStep("open", "complete")]), "Used the browser");

  const [, work, visible] = foldTurns([
    { key: "asked", message: { id: "asked", role: "user", at: 100, text: "Open two pages" } },
    { key: "steps", activity: [opened, blocked] },
    { key: "answer", message: { id: "answer", role: "bot", at: 500, text: "One site blocked browsing." } },
  ]);
  assert.ok("worked" in work && "activity" in visible);
  assert.deepEqual(visible.activity, [blocked]);
  assert.deepEqual(work.browserRows, [blocked]);
  assert.equal(labelsForActivity([opened, ...work.browserRows], work.failed), "Visited 2 sites · 1 blocked");
});

test("a blocked-only turn shows a summary without folding the error", () => {
  const blocked = { ...browserStep("open · steamdb.info", "error"), error: "steamdb.info blocked automated browsing." };
  const [, work, visible] = foldTurns([
    { key: "asked", message: { id: "asked", role: "user", at: 100, text: "Open the page" } },
    { key: "step", activity: [blocked] },
    { key: "answer", message: { id: "answer", role: "bot", at: 500, text: "The site blocked browsing." } },
  ]);
  assert.ok("worked" in work && "activity" in visible);
  assert.deepEqual(visible.activity, [blocked]);
  assert.deepEqual(work.worked, []);
  const html = renderToStaticMarkup(createElement(WorkedFor, { ms: work.ms, items: work.browserRows, failed: work.failed, children: null }));
  assert.match(html, /Visited 1 site · 1 blocked/u);
  assert.doesNotMatch(html, /<details/u);
});
