import { spawn, type ChildProcess } from "node:child_process";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { ChatImageBlock } from "../../chat-images";
import { chatImageBlock, maxToolImageBytes } from "../../chat-images";
import { list, record, text } from "../adapter";
import { obscuraBinary, obscuraEnvironment } from "./obscura";
import { PageRegistry } from "./web";
import { readTarget, untrusted, type AskOwner } from "./read";

// A page that needs clicks or a form gets its own headless browser: one Obscura MCP process per
// chat, started by the first step, closed after five idle minutes and when the chat closes. It is
// never the side panel. ryoni_browser stays the one the owner can watch and take over.
const idleAfter = 300_000;
const stepTimeout = 60_000;
const snapshotChars = 4000;
const mostText = 12_000;
const mostValue = 12_000;
const mostReply = Math.ceil(maxToolImageBytes / 3) * 4 + 64_000;
/** The page's own words for a control. Over-asking is the safe side, so both reads are broad. */
const passwordField = /password|passwd|\bpwd\b|\bcvv\b|\bsecret\b/iu;
/** A control that can send the form, or change what the page holds: button, image, checkbox, radio, submit. */
const canSend = (target: string) => /\bbutton\b|\bsubmit\b|role=("?)(?:button|checkbox|radio|submit)\1|type=("?)(?:submit|image|button|checkbox|radio)\2|\bform\b/iu.test(target);
/** A link is a way to another page, so its destination is what needs the owner, not the click. */
const isLink = (target: string) => /^a\s|\brole=("?)link\1|\bhref=/iu.test(target);
const linkHref = (target: string) => /\bhref=("?)([^"\s>]+)\1/iu.exec(target)?.[2];
/** Enter and Return submit. A name the model gave the key is not what matters; what it does does. */
const submitsKey = (key: string) => /enter|return/iu.test(key);

const cut = (value: string, limit = mostText) => value.length > limit ? `${value.slice(0, limit).trimEnd()}\n(Cut short: the page had more.)` : value;
const words = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit ? value.trim() : "";
/** Only the element's own label and type. A field's value can be the owner's password. */
const described = (value: string) => value.replace(/\bvalue\s*=\s*"[^"]*"/giu, "").replace(/\s+/gu, " ").trim().slice(0, 200);

type Reply = { text: string; image?: ChatImageBlock };

/** Obscura answers a step with text parts, plus one image part for a screenshot. */
function replyOf(result: Record<string, unknown>): Reply {
  const parts = list(result.content).map(record);
  const said = parts.filter(part => part.type === "text" && typeof part.text === "string").map(part => String(part.text)).join("\n").trim();
  if (result.isError === true) throw new Error(cut(said || "That step failed.", 600));
  const image = parts.find(part => part.type === "image");
  return { text: said, ...(image && { image: chatImageBlock(image, maxToolImageBytes) }) };
}

/** What one element is, asked of the page itself when only a selector is known. */
const describeExpression = (selector: string) => `(() => {
  const match = document.querySelector(${JSON.stringify(selector)});
  if (!match) return "missing";
  const element = match.closest("button,input,a,select,textarea") || match;
  const tag = element.tagName.toLowerCase();
  return [tag, "type=" + (element.type || ""), "name=" + (element.name || ""), element.href ? "href=" + element.href : "",
    element.form || element.closest("form") ? "submits a form" : ""]
    .filter(part => part !== "type=" && part !== "name=" && part).join(" ");
})()`;

class ObscuraBrowser {
  private child: ChildProcess | undefined;
  private handshake: Promise<void> | undefined;
  private buffer = "";
  private next = 0;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private queued = 0;
  private generation = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly waiting = new Map<number, (value: { result?: Record<string, unknown>; error?: string }) => void>();

  constructor(private readonly binary: string, private readonly idleMs: number) {}

  private start() {
    const child = spawn(this.binary, ["mcp"], { env: obscuraEnvironment(), stdio: ["pipe", "pipe", "ignore"] });
    this.child = child;
    this.buffer = "";
    child.stdin?.on("error", () => undefined);
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { if (this.child === child) this.read(chunk); });
    child.on("error", () => { if (this.child === child) this.fail("Obscura could not start."); });
    child.on("close", () => { if (this.child === child) this.fail("The page browser closed."); });
    return this.request("initialize", { protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "ryoni", version: "1" } }, AbortSignal.timeout(stepTimeout)).then(({ result, error }) => {
      if (error || !result) throw new Error("Obscura did not start the browser session.");
      this.notify("notifications/initialized");
    }).catch(error => { if (this.child === child) void this.close(); throw error; });
  }

  private read(chunk: string) {
    this.buffer += chunk;
    if (this.buffer.length > mostReply) { void this.close(); return; }
    for (let at = this.buffer.indexOf("\n"); at >= 0; at = this.buffer.indexOf("\n")) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      let message: Record<string, unknown>;
      try { message = record(JSON.parse(line)); } catch { continue; }
      const id = message.id;
      if (typeof id !== "number") continue;
      const settle = this.waiting.get(id);
      if (!settle) continue;
      this.waiting.delete(id);
      const error = record(message.error).message;
      settle({ result: record(message.result), error: typeof error === "string" ? error : undefined });
    }
  }

  private fail(reason: string) {
    for (const settle of this.waiting.values()) settle({ error: reason });
    this.waiting.clear();
    this.child = undefined;
    this.handshake = undefined;
  }

  private write(value: unknown) {
    if (!this.child?.stdin?.writable) throw new Error("The page browser is not running.");
    this.child.stdin.write(JSON.stringify(value) + "\n");
  }

  private notify(method: string) { this.write({ jsonrpc: "2.0", method }); }

  private request(method: string, params: unknown, signal: AbortSignal) {
    signal.throwIfAborted();
    const id = ++this.next;
    return new Promise<{ result?: Record<string, unknown>; error?: string }>((resolve, reject) => {
      const stop = (reason: string) => {
        this.waiting.delete(id);
        clearTimeout(timer);
        signal.removeEventListener("abort", interrupted);
        reject(new Error(reason));
      };
      const timer = setTimeout(() => stop("That step took too long."), stepTimeout);
      const interrupted = () => stop("The step was interrupted.");
      this.waiting.set(id, value => {
        clearTimeout(timer);
        signal.removeEventListener("abort", interrupted);
        value.error ? resolve({ error: value.error }) : resolve({ result: value.result });
      });
      signal.addEventListener("abort", interrupted, { once: true });
      try { this.write({ jsonrpc: "2.0", id, method, params }); } catch (error) {
        stop(error instanceof Error ? error.message : "The page browser is not running.");
      }
    });
  }

  /** One browser per chat, so the steps run in the order the model asked for them. */
  async call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<Reply> {
    clearTimeout(this.idle);
    const generation = this.generation;
    this.queued++;
    const step = this.queue.then(async () => {
      signal.throwIfAborted();
      if (generation !== this.generation) throw new Error("The page browser closed.");
      this.handshake ??= this.start();
      await this.handshake;
      const { result, error } = await this.request("tools/call", { name, arguments: args }, signal)
        .catch(async error => { await this.close(); throw error; });
      if (error) throw new Error(cut(error, 600));
      return replyOf(result ?? {});
    });
    this.queue = step.catch(() => undefined);
    try { return await step; } finally { if (--this.queued === 0) this.rest(); }
  }

  private rest() {
    clearTimeout(this.idle);
    if (!this.child) return;
    this.idle = setTimeout(() => void this.close(), this.idleMs);
    this.idle.unref?.();
  }

  /**
   * Keep the browser open until a whole step is done, approval wait included. Without this the idle
   * timer starts between two calls and a slow owner comes back to a closed session.
   */
  hold() {
    clearTimeout(this.idle);
    this.queued++;
    return () => { if (--this.queued === 0) this.rest(); };
  }

  get running() { return !!this.child; }

  async close() {
    clearTimeout(this.idle);
    this.generation++;
    const child = this.child;
    this.fail("The page browser closed.");
    if (!child) return;
    child.stdin?.end();
    child.kill("SIGTERM");
    setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }, 500).unref?.();
  }
}

export interface BrowseHandle { tool: ToolDefinition; close(): Promise<void> }

/** Nothing to register without Obscura: ryoni_browser stays the only browser this chat has. */
export function webBrowseTool(options: {
  pages?: PageRegistry; ask?: AskOwner; binary?: () => string | undefined; idleMs?: number;
} = {}): BrowseHandle | undefined {
  const binary = (options.binary ?? obscuraBinary)();
  if (!binary) return undefined;
  const pages = options.pages ?? new PageRegistry();
  const ask = options.ask ?? (async () => true);
  const browser = new ObscuraBrowser(binary, options.idleMs ?? idleAfter);
  // The last snapshot is what a ref points at, so a step knows what it is about to touch.
  let snapshot = "";
  let steps: Promise<unknown> = Promise.resolve();
  const shutdown = new AbortController();

  async function describe(ref: string | undefined, selector: string | undefined, signal: AbortSignal) {
    if (selector) return described((await browser.call("browser_evaluate", { expression: describeExpression(selector) }, signal)).text);
    if (!ref) return "";
    if (!snapshot.includes(`ref=${ref} `)) {
      snapshot = (await browser.call("browser_snapshot", { max_chars: snapshotChars }, signal)).text;
      if (!snapshot.includes(`ref=${ref} `)) return "";
    }
    return described(snapshot.split("\n").find(line => line.startsWith(`ref=${ref} `))?.replace(/^ref=\S+\s+/u, "") ?? "");
  }

  /**
   * The page an action runs on, for the approval line. Every step that can move the page clears the
   * cached snapshot, so what is cached is current; after a clear, a max_chars 0 snapshot asks only for
   * the address and the title.
   */
  async function here(stop: AbortSignal) {
    if (snapshot) return snapshotUrl(snapshot);
    const reply = await browser.call("browser_snapshot", { max_chars: 0 }, stop).catch(() => undefined);
    return reply ? snapshotUrl(reply.text) : "the current page";
  }

  // Everything the browser answers with is the page talking: Ryoni's own line goes first, the reply is
  // marked as data, and a closing tag inside it cannot end the block early.
  const step = (action: string, reply: Reply, target?: string) => ({
    content: [...text(reply.text
      ? `Result of ${action} in the agent browser, on ${target || snapshotUrl(snapshot)}.\n${untrusted(target || snapshotUrl(snapshot), cut(reply.text))}`
      : `Done: ${action}`), ...(reply.image ? [reply.image] : [])],
    details: { step: { action, ...(target && { target }) } },
  });

  return {
    close() { shutdown.abort(); return browser.close(); },
    tool: {
      name: "web_browse", label: "Browse a web page",
      description: "Work through one public page that needs clicks or a form, in a headless browser of its own. Open it, snapshot to read its controls and text, then click, fill, type, key, select, wait or screenshot. Nothing here is shown in the user's side panel. Snapshot before you act and use the refs it gives. For a page you only need to read, use web_read instead.",
      parameters: { type: "object", required: ["action"], properties: {
        action: { type: "string", enum: ["open", "snapshot", "click", "fill", "type", "key", "select", "wait", "screenshot", "close"],
          description: "What to do. close ends the browser session." },
        url: { type: "string", minLength: 8, maxLength: 2000, description: "The page to open, for action open." },
        ref: { type: "string", maxLength: 40, description: "An element ref from the last snapshot, e.g. e1-3." },
        selector: { type: "string", maxLength: 600, description: "A CSS selector, when there is no ref." },
        value: { type: "string", maxLength: mostValue, description: "The text for fill, type or select. For sign-in, ask the owner to use the visible browser." },
        key: { type: "string", maxLength: 40, description: "A key name for action key, e.g. Enter, Tab, Escape." },
        seconds: { type: "integer", minimum: 1, maximum: 30, description: "How long to wait for action wait. Defaults to 10." },
      } },
      execute(_id, input, signal) {
        const stop = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
        // Keep the approval and its action together; another step must not replace the page in between.
        const next = steps.then(() => act(input, stop));
        steps = next.catch(() => undefined);
        return next;
      },
    },
  };

  async function act(input: unknown, stop: AbortSignal) {
        // One hold for the whole step, approval wait included: an owner who takes a minute to answer must
        // not come back to a closed browser and a ref that no longer exists.
        const release = browser.hold();
        try {
        stop.throwIfAborted();
        const args = record(input), action = words(args.action, 20);
        const ref = words(args.ref, 40) || undefined, selector = words(args.selector, 600) || undefined;
        if (ref && selector) throw new Error("Choose one element ref or one selector, not both.");
        const value = typeof args.value === "string" && args.value.length <= mostValue ? args.value : undefined;
        const element = ref ?? selector;
        switch (action) {
          case "open": {
            const url = readTarget(args.url);
            if (!url) throw new Error("Use a public http or https address with no credentials in it.");
            if (!pages.exact(url.href) && !await ask("Open a page in the agent browser", url.href)) throw new Error("The owner declined to open that page.");
            pages.note(url.href);
            stop.throwIfAborted();
            const reply = await browser.call("browser_navigate", { url: url.href }, stop);
            snapshot = "";
            return step("open", reply, url.href);
          }
          case "snapshot": {
            const reply = await browser.call("browser_snapshot", { max_chars: snapshotChars }, stop);
            snapshot = reply.text;
            return step("snapshot", reply, words(/^Title:\s*(.+)$/mu.exec(reply.text)?.[1], 160) || undefined);
          }
          case "click": {
            if (!element) throw new Error("Choose an element ref or a selector to click.");
            const target = await describe(ref, selector, stop);
            // A link is a way to another page, so the destination is what the owner is asked about. A
            // control that can send the form, and anything the page will not describe, asks too.
            if (isLink(target)) {
              const href = linkHref(target);
              if (!href) {
                if (!await ask("Open a page in the agent browser", `${element} on ${await here(stop)}: the page does not say where it goes`))
                  throw new Error("The owner declined that click.");
              } else {
                const to = readTarget(href);
                if (!to) throw new Error("That link leaves the public web, so the agent will not follow it.");
                if (!pages.exact(to.href) && !await ask("Open a page in the agent browser", to.href)) throw new Error("The owner declined to open that page.");
                pages.note(to.href);
              }
            } else if (!target || target === "missing" || canSend(target)) {
              if (!await ask("Click a possible submit control", `${target || element} on ${await here(stop)}`)) throw new Error("The owner declined that click.");
            }
            stop.throwIfAborted();
            const clicked = await browser.call("browser_click", { ...(ref && { ref }), ...(selector && { selector }) }, stop);
            snapshot = "";
            return step("click", clicked, target || element);
          }
          case "fill":
          case "type": {
            if (!element) throw new Error("Choose an element ref or a selector for the text.");
            if (value === undefined) throw new Error("Give the text to enter.");
            const target = await describe(ref, selector, stop);
            if ((!target || target === "missing" || passwordField.test(target)) &&
                !await ask("Type into a possible password field", `${target || element} on ${await here(stop)}`))
              throw new Error("The owner declined that step.");
            stop.throwIfAborted();
            await browser.call(action === "fill" ? "browser_fill" : "browser_type",
              { ...(ref && { ref }), ...(selector && { selector }), ...(action === "fill" ? { value } : { text: value }) }, stop);
            snapshot = "";
            return step(action, { text: "Entered text." }, target || element);
          }
          case "key": {
            const key = words(args.key, 40);
            if (!key) throw new Error("Name a key, for example Enter or Tab.");
            if (submitsKey(key) && !await ask("Press Enter in the agent browser", `${key} on ${await here(stop)}: this may submit the form.`))
              throw new Error("The owner declined that key press.");
            stop.throwIfAborted();
            const pressed = await browser.call("browser_press_key", { key, ...(selector && { selector }) }, stop);
            snapshot = "";
            return step("key", pressed, key);
          }
          case "select": {
            if (!selector || value === undefined) throw new Error("Give a selector and the option to select.");
            const target = await describe(undefined, selector, stop);
            // Choosing an option can post the form it sits in.
            if ((!target || target === "missing" || canSend(target)) &&
                !await ask("Change a control in the agent browser", `${target || selector}: this can send the form it belongs to.`))
              throw new Error("The owner declined that change.");
            stop.throwIfAborted();
            const chosen = await browser.call("browser_select_option", { selector, value }, stop);
            snapshot = "";
            return step("select", chosen, target || described(selector));
          }
          case "wait": {
            if (!selector) throw new Error("Give a selector to wait for.");
            const seconds = Math.min(30, Math.max(1, Math.trunc(Number(args.seconds) || 10)));
            const waited = await browser.call("browser_wait_for", { selector, timeout: seconds }, stop);
            snapshot = "";
            return step("wait", waited, selector);
          }
          case "screenshot": {
            // A frame of a step is the chat's own evidence, like a desktop screenshot, so the transcript
            // caches it with the chat's images. The listing cache is for page art and is trimmed.
            const reply = await browser.call("browser_screenshot", {}, stop);
            return step("screenshot", { ...reply, text: reply.text || `Screenshot of ${await here(stop)}` });
          }
          case "close": {
            try { if (browser.running) await browser.call("browser_close", {}, stop); }
            finally { await browser.close(); snapshot = ""; }
            return step("close", { text: "The page browser is closed." });
          }
          default: throw new Error("Choose a browser action.");
        }
        } finally { release(); }
  }
}

/** The address the browser is on, for an approval line. The snapshot starts with it. */
const snapshotUrl = (snapshot: string) => /^URL:\s*(\S+)/mu.exec(snapshot)?.[1] ?? "the current page";
