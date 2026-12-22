import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { defaultVisualBrowser as preferences, type VisualBrowserReply } from "../desktop/src/visual-browser-api";
import { blockedPage } from "./src/blocked-page";

const { visualBrowserRequest, visualBrowserTool, watchVisualBrowser, closeVisualBrowsers } = await import("./src/visual-browser");
const { runHome } = await import("./src/paths");
const signal = new AbortController().signal;
const testTool = (scope: string, agent = true) => visualBrowserTool(() => scope, () => ({ ...preferences, agent }));
const action = (scope: string, request: import("../desktop/src/visual-browser-api").VisualBrowserAction) =>
  visualBrowserRequest({ op: "visual-browser-action", scope, ...request }, preferences);

function watch(scope: string) {
  const seen: VisualBrowserReply[] = [];
  const stop = watchVisualBrowser(scope, reply => seen.push(reply));
  return { seen, stop, async until(match: (reply: VisualBrowserReply) => boolean, start = 0) {
    for (let i = 0; i < 200; i++) {
      const hit = seen.slice(start).find(match);
      if (hit) return hit;
      await wait(30);
    }
    assert.fail(`No matching browser update for ${scope}`);
  } };
}

test("the agent requires an address and an active page", async () => {
  const tool = testTool("omp-vb-no-page");
  for (const url of [undefined, "", "about:blank", "   "]) {
    for (const action of ["open", "new"]) {
      await assert.rejects(tool.run({ action, url }, signal), /Give the page address to open/u);
    }
  }
  for (const action of ["snapshot", "tabs", "screenshot", "key", "click"]) {
    await assert.rejects(tool.run({ action }, signal), /Open a page first/u);
  }
});

test("launch failure and access off reach the watcher without an empty frame", async t => {
  await mkdir(runHome, { recursive: true });
  const previous = process.env.RYONI_CHROMIUM;
  process.env.RYONI_CHROMIUM = join(runHome, "missing-chromium");
  t.after(() => { if (previous === undefined) delete process.env.RYONI_CHROMIUM; else process.env.RYONI_CHROMIUM = previous; });
  for (const agent of [true, false]) {
    const scope = `omp-vb-failure-${agent}`;
    const viewer = watch(scope);
    t.after(viewer.stop);
    const expected = agent ? /needs Chromium/u : /access is off/u;
    await assert.rejects(testTool(scope, agent).run({ action: "open", url: "https://example.org" }, signal), expected);
    const { problem } = await viewer.until(reply => !!reply.problem);
    assert.match(problem?.reason ?? "", expected);
    assert.equal(problem?.url, "https://example.org/");
    assert.ok(viewer.seen.every(reply => reply.problem || reply.pending || reply.visualBrowser), "no bare empty frame");
  }
});

test("the wall detector distinguishes blocks from regular content", () => {
  for (const evidence of [
    { url: "https://www.mobygames.com/?__cf_chl_rt_tk=x", title: "Just a moment..." },
    { url: "https://www.google.com/sorry/index" },
    { url: "https://steamdb.info/", text: "You have been banned on SteamDB" },
    { url: "https://example.org/form", frames: ["https://www.google.com/recaptcha/api2/anchor"] },
  ]) assert.equal(blockedPage(evidence), true);
  assert.equal(blockedPage({ url: "https://example.org/article", text: "word ".repeat(1000) + "captcha" }), false);
  assert.equal(blockedPage({ url: "https://example.org/article", frames: ["https://www.google.com/maps/embed"] }), false);
});

test("browser steps project the host, not the path, on start and after reload", async () => {
  const { applyTranscriptEvent, transcriptEntry } = await import("./src/chat/transcript");
  const detail: Parameters<typeof applyTranscriptEvent>[0] = {};
  const identity = { toolCallId: "call-hk", toolName: "ryoni_browser" };
  applyTranscriptEvent(detail, { type: "tool_execution_start", ...identity,
    args: { action: "open", url: "https://steamdb.info/app/367520/screenshots/?token=x" } });
  assert.equal(detail.streamActivity?.[0].summary, "open · steamdb.info");
  assert.ok(detail.streamActivity?.[0].startedAt);
  const result = { ...identity, details: { step: { action: "open", host: "steamdb.info", title: "Screenshots" } } };
  applyTranscriptEvent(detail, { type: "tool_execution_end", ...identity, result });
  assert.equal(detail.streamActivity?.[0].summary, "open · steamdb.info");
  const saved = transcriptEntry({ role: "toolResult", ...result }, "chat", 0);
  assert.equal(saved?.type === "result" && saved.value.summary, "open · steamdb.info");
});

test("Chromium keeps a blocked tab, recovers on a new page, and reports a crash", {
  skip: !existsSync("/usr/bin/chromium") || !process.env.RYONI_TEST_CHROMIUM,
}, async t => {
  await mkdir(runHome, { recursive: true });
  const scratch = await mkdtemp(join(tmpdir(), "ryoni-vb-"));
  const pidFile = join(scratch, "pid"), wrapper = join(scratch, "chromium");
  await writeFile(wrapper, `#!/bin/sh\nexport PATH=/usr/bin:/bin\necho $$ > ${JSON.stringify(pidFile)}\nexec /usr/bin/chromium "$@"\n`, { mode: 0o700 });
  const browser = process.env.RYONI_CHROMIUM;
  process.env.RYONI_CHROMIUM = wrapper;
  const server = createServer((request, response) => {
    response.setHeader("content-type", "text/html");
    if (request.url === "/blocked") {
      void wait(700).then(() => response.end("<title>Just a moment...</title>Checking your browser"));
    } else response.end("<title>Local page</title><h1>Real page</h1>");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const scope = "omp-vb-real", origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const viewer = watch(scope), tool = testTool(scope);
  t.after(async () => {
    viewer.stop();
    server.close();
    await closeVisualBrowsers();
    if (browser === undefined) delete process.env.RYONI_CHROMIUM; else process.env.RYONI_CHROMIUM = browser;
    await rm(scratch, { recursive: true, force: true });
  });
  await action(scope, { action: "navigate", url: "about:blank" });
  await action(scope, { action: "release" });
  await assert.rejects(tool.run({ action: "snapshot" }, signal), /Open a page first/u);
  const refused = assert.rejects(tool.run({ action: "open", url: `${origin}/blocked` }, signal), /blocked automated browsing/u);
  const progress = await viewer.until(reply => !!reply.pending);
  assert.deepEqual(progress.pending, { action: "open", url: `${origin}/blocked` });
  await refused;
  const blocked = await viewer.until(reply => !!reply.problem);
  assert.equal(blocked.problem?.kind, "blocked");
  assert.match(blocked.visualBrowser?.tabs[0].url ?? "", /\/blocked$/u);
  assert.equal(blocked.visualBrowser?.action, "Blocked by 127.0.0.1", "the last action must not say it opened the page");
  const at = viewer.seen.length;
  const step = await tool.run({ action: "open", url: `${origin}/ok` }, signal);
  assert.deepEqual(typeof step !== "string" && step.details?.step, { action: "open", host: "127.0.0.1", title: "Local page" });
  await viewer.until(reply => !!reply.visualBrowser?.frame && !reply.problem, at);
  process.kill(Number((await readFile(pidFile, "utf8")).trim()), "SIGKILL");
  const closed = await viewer.until(reply => reply.problem?.kind === "closed", at);
  assert.match(closed.problem?.url ?? "", /\/ok$/u);
  await tool.run({ action: "open", url: `${origin}/ok` }, signal);
  const stopped = viewer.seen.length;
  await action(scope, { action: "stop" });
  await viewer.until(reply => !reply.visualBrowser && !reply.problem, stopped);
  assert.ok(viewer.seen.slice(stopped).every(reply => !reply.problem));
});

test("opening an address that already has a tab switches to it instead of adding another", {
  skip: !existsSync("/usr/bin/chromium") || !process.env.RYONI_TEST_CHROMIUM,
}, async t => {
  await mkdir(runHome, { recursive: true });
  const server = createServer((_request, response) => { response.setHeader("content-type", "text/html"); response.end("<title>Same page</title><h1>One</h1>"); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const scope = "omp-vb-same", origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const tool = testTool(scope), browser = process.env.RYONI_CHROMIUM;
  process.env.RYONI_CHROMIUM = "/usr/bin/chromium";
  t.after(async () => {
    server.close();
    await closeVisualBrowsers();
    if (browser === undefined) delete process.env.RYONI_CHROMIUM; else process.env.RYONI_CHROMIUM = browser;
  });
  await tool.run({ action: "open", url: `${origin}/a` }, signal);
  await tool.run({ action: "new", url: `${origin}/b` }, signal);
  await tool.run({ action: "new", url: `${origin}/a` }, signal);
  const state = (await visualBrowserRequest({ op: "visual-browser-state", scope }, preferences)).visualBrowser;
  assert.equal(state?.tabs.length, 2, "the same address is one tab");
  assert.match(state?.tabs.find(tab => tab.id === state.active)?.url ?? "", /\/a$/u, "and it is the one in front");
});
