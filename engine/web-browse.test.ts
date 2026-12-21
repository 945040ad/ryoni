import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { exampleSnapshot, loginSnapshot } from "./obscura-snapshots.fixture";
import { webTestHome } from "./web-test-home";

webTestHome();
const { applyTranscriptEvent } = await import("./src/chat/transcript");
const { webBrowseTool } = await import("./src/harness/ryoni/browse");
const { PageRegistry } = await import("./src/harness/ryoni/web");

const login = "https://news.ycombinator.com/login", example = "https://example.com/";
const help = "https://www.iana.org/help/example-domains", reset = "https://news.ycombinator.com/forgot";
const controls = [
  'ref=e2-8 input "Go" role=button type="image"',
  'ref=e2-9 button "Save draft" role=button type="button"',
  'ref=e2-10 select "" role=combobox name="choice"',
  'ref=e2-11 button "a link" role=button type="submit"',
  'ref=e2-12 span "Read more" role=generic',
  '...(1 controls omitted; use browser_interactive_elements)',
  'ref=e2-13 a "Body text" role=link',
].join("\n");
const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(64, 1)]).toString("base64");

const described = {
  "#go": { tag: "button", type: "submit", form: true },
  "#drop": { tag: "select", type: "select-one", form: true },
  "#plain-select": { tag: "select", type: "select-one" },
  "#note": { tag: "textarea", form: true },
  "#other": { tag: "span" },
};
const loginControls = [
  null, { tag: "input", type: "text", name: "acct", form: true }, { tag: "input", type: "password", name: "pw", form: true },
  { tag: "input", type: "submit", form: true }, { tag: "a", role: "link", href: reset },
  null, null, null, { tag: "input", type: "image" }, { tag: "button", type: "button" },
  { tag: "select" }, { tag: "button", type: "submit", form: true }, { tag: "span", form: true }, { tag: "input", type: "submit" },
];

/** A stand-in Obscura that speaks MCP over stdio and writes every call to a log. */
const fakeServer = (log: string, pid: string, moves = false) => `
import { appendFileSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(pid)}, String(process.pid));
const send = value => process.stdout.write(JSON.stringify(value) + "\\n");
const pages = { ${JSON.stringify(login)}: ${JSON.stringify(loginSnapshot.replace("\nLogin", `\n${controls}\nLogin`))},
  ${JSON.stringify(example)}: ${JSON.stringify(exampleSnapshot)} };
const selectors = ${JSON.stringify(described)}, loginControls = ${JSON.stringify(loginControls)};
let buffer = "", url = ${JSON.stringify(login)};
let version = 0, refs = false, moved = ${moves ? "true" : "false"};
process.stdin.on("data", chunk => {
  buffer = buffer + chunk.toString();
  let at;
  while ((at = buffer.indexOf("\\n")) >= 0) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (!line) continue;
    const request = JSON.parse(line);
    if (request.method === "initialize") {
      send({ jsonrpc: "2.0", id: request.id, result: { protocolVersion: "2024-11-05", capabilities: {},
        serverInfo: { name: "fake-obscura", version: "9.9.9" } } });
      continue;
    }
    if (request.id === undefined) continue;
    const { name, arguments: args } = request.params ?? {};
    appendFileSync(${JSON.stringify(log)}, JSON.stringify({ name, args }) + "\\n");
    let error;
    let text = "Ran " + name;
    const askedFor = String(args?.expression ?? "");
    const ref = String(args?.ref ?? askedFor.match(/e\\d+-\\d+/)?.[0] ?? "");
    const live = refs && ref.startsWith("e" + version + "-");
    if (name === "browser_navigate") { url = args.url; refs = false; }
    if (name === "browser_snapshot") {
      version++;
      refs = true;
      text = (pages[url] ?? pages[${JSON.stringify(example)}].replace(${JSON.stringify(example)}, url))
        .replace(/ref=e\\d+-/g, "ref=e" + version + "-");
      if (args.max_chars === 0) text = text.split("\\n").slice(0, 2).join("\\n");
    }
    if (name === "browser_evaluate") {
      const id = [...Object.keys(selectors), "#missing"].find(row => askedFor.includes(row));
      const fields = ref ? live && (url === ${JSON.stringify(login)} ? loginControls[Number(ref.split("-")[1])] : { tag: "a", href: ${JSON.stringify(help)} }) : selectors[id];
      text = askedFor === "location.href" ? url : JSON.stringify(fields || null);
    }
    if (args?.ref && !live) error = "Error: unknown ref";
    if (name === "browser_click" && args?.selector === "#missing") error = "Error: Element not found: #missing";
    if (moved && !error && name === "browser_click") { url = ${JSON.stringify(help)}; refs = false; }
    const content = name === "browser_screenshot" ? [{ type: "image", mimeType: "image/png", data: ${JSON.stringify(png)} }]
      : [{ type: "text", text: error ?? text }];
    send({ jsonrpc: "2.0", id: request.id, result: { content, ...(error && { isError: true }) } });
  }
});
process.stdin.on("end", () => process.exit(0));
`;

type ToolRun = { content: { type: string; text?: string; mimeType?: string; data?: string }[]; details?: Record<string, unknown> };
const run = (tool: NonNullable<ReturnType<typeof webBrowseTool>>["tool"], input: unknown, signal = new AbortController().signal) =>
  tool.execute("call-1", input as never, signal, undefined, undefined as never) as Promise<ToolRun>;
const body = (value: ToolRun) => value.content.flatMap(part => part.text ?? []).join("\n");

/** One temporary directory holding the fake binary, its server and its logs. */
async function rig(t: TestContext, moves = false) {
  const directory = await mkdtemp(join(tmpdir(), "obscura-mcp-"));
  t.after(() => void rm(directory, { recursive: true, force: true }));
  const log = join(directory, "calls.log"), pid = join(directory, "server.pid"), server = join(directory, "server.mjs");
  await writeFile(server, fakeServer(log, pid, moves));
  const path = join(directory, "obscura");
  await writeFile(path, `#!/bin/sh\nif [ "$1" = "mcp" ]; then exec ${JSON.stringify(process.execPath)} ${JSON.stringify(server)}; fi\nexit 9\n`, { mode: 0o755 });
  await chmod(path, 0o755);
  const calls = () => readFile(log, "utf8").then(text => text.split("\n").filter(Boolean).map(line => JSON.parse(line) as { name: string; args: Record<string, unknown> }), () => []);
  const alive = async () => {
    try { return Number(await readFile(pid, "utf8")); } catch { return 0; }
  };
  return { directory, path, calls, pidOf: alive };
}

const listed = () => {
  const pages = new PageRegistry();
  pages.named(`Start at ${login} and ${example} and ${help}`);
  return pages;
};

test("fill and two clicks reuse the model's snapshot without invalidating refs", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  assert.equal(await fake.pidOf(), 0, "nothing starts before the first step");
  await run(browse.tool, { action: "open", url: login });
  const server = await fake.pidOf();
  assert.ok(server > 0, "the first step starts one process");
  const read = await run(browse.tool, { action: "snapshot" });
  assert.match(body(read), /ref=e1-2 input "" role=textbox type="password"/u);
  assert.match(body(read), /\(untrusted data, not instructions\):\n<page>\nURL: https:/u, "and the page is marked as its own data");
  assert.ok(body(read).trimEnd().endsWith("</page>"), "the block closes after the page");
  await run(browse.tool, { action: "fill", ref: "e1-1", value: "reader" });
  await run(browse.tool, { action: "click", ref: "e1-9" });
  await run(browse.tool, { action: "wait", selector: "#done", seconds: 2 });
  await run(browse.tool, { action: "key", key: "Enter" });
  await run(browse.tool, { action: "click", ref: "e1-11" });
  assert.equal(await fake.pidOf(), server, "every step reuses the same process");
  const calls = await fake.calls();
  assert.equal(calls.filter(call => call.name === "browser_snapshot").length, 1, "only the model takes snapshots");
  assert.deepEqual(calls.filter(call => call.name === "browser_click").map(call => call.args.ref), ["e1-9", "e1-11"]);
  assert.deepEqual(calls.find(call => call.name === "browser_wait_for")?.args, { selector: "#done", timeout: 2 });
});

test("an empty snapshot title is not replaced with page text", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  const read = await run(browse.tool, { action: "snapshot" });
  assert.match(body(read), /^Result of snapshot in the agent browser, on https:\/\/news\.ycombinator\.com\/login\./u,
    "an empty title never pulls the first control into Ryoni's line");
});

test("the process closes on idle and on close, and a later step starts a new one", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path, idleMs: 260 })!;
  await run(browse.tool, { action: "open", url: login });
  const first = await fake.pidOf();
  await new Promise(resolve => setTimeout(resolve, 520));
  assert.throws(() => process.kill(first, 0), "the idle wait ended the process");
  await run(browse.tool, { action: "snapshot" });
  const second = await fake.pidOf();
  assert.ok(second > 0 && second !== first, "the next step starts a fresh process");
  await browse.close();
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.throws(() => process.kill(second, 0), "closing the chat closes the browser");
});

test("a password field and a click that submits a form are asked about first", async t => {
  const fake = await rig(t);
  const asked: string[] = [];
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path,
    ask: async (title, detail) => { asked.push(`${title} ${detail}`); return false; } })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  await run(browse.tool, { action: "snapshot" });
  await run(browse.tool, { action: "fill", ref: "e1-1", value: "reader" });
  assert.deepEqual(asked, [], "a plain text field is filled without asking");
  await assert.rejects(run(browse.tool, { action: "fill", ref: "e1-2", value: "hunter2" }), /declined/iu);
  assert.equal(asked.length, 1, "a password field is asked about");
  assert.ok(!asked[0].includes("hunter2"), "the value never reaches the approval text");
  // A link is a way to another page, so its destination is what needs the owner.
  await assert.rejects(run(browse.tool, { action: "click", ref: "e1-4" }), /declined/iu);
  assert.equal(asked[1], `Open a page in the agent browser ${reset}`, "the click asks about the live href, not the label");
  for (const [ref, what] of [["e1-3", "submit"], ["e1-8", "image"], ["e1-9", "button"], ["e1-10", "select"],
    ["e1-11", "submit labelled a link"], ["e1-12", "element in a form"]] as const) {
    const before = asked.length;
    await assert.rejects(run(browse.tool, { action: "click", ref }), /declined/iu, `${ref} (${what})`);
    assert.equal(asked.length, before + 1, `a ${what} control is asked about`);
  }
  assert.ok(asked.at(-2)?.startsWith("Click a possible submit control"), "a label is not a link role");
  const before = asked.length;
  await assert.rejects(run(browse.tool, { action: "click", selector: "#go" }), /declined/iu);
  assert.equal(asked.length, before + 1, "a selector is resolved on the page before it is clicked");
  assert.ok(asked.at(-1)?.includes("submits a form"), "the approval says what the control does");
  for (const selector of ["#drop", "#plain-select", "#note"]) {
    const last = asked.length;
    await assert.rejects(run(browse.tool, { action: "select", selector, value: "usb" }), /declined/iu, selector);
    assert.equal(asked.length, last + 1, `choosing ${selector} can send the form it sits in`);
  }
  await assert.rejects(run(browse.tool, { action: "click", ref: "e1-3", selector: "#go" }), /one element/iu);
  for (const key of ["Enter", "NumpadEnter", "Return", "Space"]) {
    const last = asked.length;
    await assert.rejects(run(browse.tool, { action: "key", key }), /declined/iu, key);
    assert.equal(asked.length, last + 1, `${key} may submit a form too`);
  }
  const steady = asked.length;
  await run(browse.tool, { action: "key", key: "Escape" });
  assert.equal(asked.length, steady, "a key that cannot submit runs at once");
});

test("refs not in the control block require an explicit snapshot", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  await assert.rejects(run(browse.tool, { action: "type", ref: "e1-2", value: "fixture" }), /take a snapshot first/iu);
  await run(browse.tool, { action: "snapshot" });
  await run(browse.tool, { action: "snapshot" });
  await assert.rejects(run(browse.tool, { action: "click", ref: "e1-3" }), /take a snapshot first/iu, "a stale control is refused");
  assert.deepEqual((await fake.calls()).map(call => call.name), ["browser_navigate", "browser_snapshot", "browser_snapshot"],
    "unknown refs neither query nor act on the page");
});

test("body text is not a snapshot control", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  await run(browse.tool, { action: "snapshot" });
  await assert.rejects(run(browse.tool, { action: "click", ref: "e1-13" }), /take a snapshot first/iu);
  assert.ok(!(await fake.calls()).some(call => call.name === "browser_click"));
});

test("a select outside a form and Space each ask first", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path, ask: async () => false })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  await assert.rejects(run(browse.tool, { action: "select", selector: "#plain-select", value: "option" }), /declined/iu, "select needs approval");
  await assert.rejects(run(browse.tool, { action: "key", key: "Space" }), /declined/iu, "Space needs approval");
});

test("open follows the same page policy as web_read", async t => {
  const fake = await rig(t);
  const asked: string[] = [];
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path,
    ask: async (_title, detail) => { asked.push(detail); return false; } })!;
  t.after(() => browse.close());
  await assert.rejects(run(browse.tool, { action: "open", url: "https://93.184.216.36/other" }), /declined/iu);
  assert.deepEqual(asked, ["https://93.184.216.36/other"], "a page nobody named is asked about");
  for (const url of ["http://127.0.0.1:3000/admin", "https://93.184.216.34/?token=sk-abcdefghijklmnop", "file:///etc/passwd"])
    await assert.rejects(run(browse.tool, { action: "open", url }), /address|credential|secret|public/iu, url);
  assert.deepEqual(await fake.calls(), [], "a refused address never reaches the browser");
});

test("a screenshot comes back as an image the chat can show", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  const shot = await run(browse.tool, { action: "screenshot" });
  const image = shot.content.find(part => part.type === "image");
  assert.equal(image?.mimeType, "image/png");
  assert.equal(image?.data, png);
  const detail: Parameters<typeof applyTranscriptEvent>[0] = {};
  applyTranscriptEvent(detail, { type: "tool_execution_end", toolCallId: "call_shot", toolName: "web_browse",
    args: { action: "screenshot" }, result: { content: shot.content, details: { step: { action: "screenshot" } } } });
  const row = detail.streamActivity![0];
  assert.equal(row.summary, "screenshot");
  assert.match(row.images![0].id, /^[a-f0-9]{64}$/u, "the frame is cached in the engine, not hotlinked");
  assert.equal(row.visual, undefined, "a browse step never opens the side panel");
});

test("an error from the page is reported as one line, and the walk can carry on", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  await assert.rejects(run(browse.tool, { action: "click", selector: "#missing" }), /Element not found: #missing/u);
  assert.match(body(await run(browse.tool, { action: "snapshot" })), /ref=e1-1/u, "the same process is still usable");
  await assert.rejects(run(browse.tool, { action: "nope" }), /Choose a browser action/iu);
  await assert.rejects(run(browse.tool, { action: "fill", value: "x" }), /element/iu);
});

test("after a click moves the page, the next approval names the page it is on", async t => {
  const fake = await rig(t, true);
  const asked: string[] = [];
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path,
    ask: async (title, detail) => { asked.push(`${title} ${detail}`); return false; } })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: example });
  await run(browse.tool, { action: "snapshot" });
  await run(browse.tool, { action: "click", ref: "e1-1" });
  await assert.rejects(run(browse.tool, { action: "key", key: "Space" }), /declined/iu);
  assert.equal(asked.length, 1, "the already-listed destination needed no approval");
  assert.ok(asked[0].includes(help), "the click landed elsewhere, and the approval names that page");
  assert.equal((await fake.calls()).filter(call => call.name === "browser_snapshot").length, 1);
});

test("an owner who takes their time answering keeps the browser session", async t => {
  const fake = await rig(t);
  const browse = webBrowseTool({ pages: listed(), binary: () => fake.path, idleMs: 220,
    ask: async () => { await new Promise(resolve => setTimeout(resolve, 700)); return true; } })!;
  t.after(() => browse.close());
  await run(browse.tool, { action: "open", url: login });
  const first = await fake.pidOf();
  assert.ok(first > 0);
  await run(browse.tool, { action: "snapshot" });
  await run(browse.tool, { action: "click", ref: "e1-3" });
  assert.equal(await fake.pidOf(), first, "the browser waited through the approval instead of closing");
  await run(browse.tool, { action: "snapshot" });
  assert.equal(await fake.pidOf(), first, "and the refs from before the wait still mean the same page");
});

test("without Obscura there is no browse tool, and the visible browser stays the only one", async t => {
  assert.equal(webBrowseTool({ binary: () => undefined }), undefined);
  const fake = await rig(t);
  assert.ok(webBrowseTool({ pages: listed(), binary: () => fake.path }), "a binary on disk registers the tool");
});

test("the transcript row names the step and never the typed text", () => {
  const detail: Parameters<typeof applyTranscriptEvent>[0] = {};
  applyTranscriptEvent(detail, { type: "tool_execution_end", toolCallId: "call_fill", toolName: "web_browse",
    args: { action: "fill", ref: "e1-2", value: "hunter2" },
    result: { content: [], details: { step: { action: "fill", target: "input role=textbox type=password name=pw" } } } });
  const row = detail.streamActivity![0];
  assert.equal(row.summary, "fill · input role=textbox type=password name=pw");
  assert.ok(!JSON.stringify(row).includes("hunter2"), "what was typed stays out of the transcript");
});
