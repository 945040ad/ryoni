import { browserViewports, type VisualBrowserAction, type VisualBrowserPreferences, type VisualBrowserReply,
  type VisualBrowserRequest, type VisualBrowserState, type VisualTab } from "../../desktop/src/visual-browser-api";
import type { HostTool } from "./chat/host-tools";
import { inspectBrowserElement } from "./browser-inspection";
import { openChromium } from "./chromium-pipe";
import { OmpError } from "./harness/omp/client";
import { setTimeout as wait } from "node:timers/promises";

type Owner = VisualBrowserState["control"];
type Target = { targetId: string; type: string; title: string; url: string };
type DevTools = Awaited<ReturnType<typeof openChromium>>;
type Session = { cdp: DevTools; state: VisualBrowserState; pages: Map<string, string>; preferences: VisualBrowserPreferences; queue: Promise<unknown> };
const sessions = new Map<string, Promise<Session>>();
const viewports = Object.keys(browserViewports);
const accessOff = "Agent access is off in Ryoni Settings › Browser and computer.";
const agentActions = ["open", "new", "tabs", "select", "close", "snapshot", "screenshot", "click", "type", "key", "scroll", "back", "forward", "reload"];

function address(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096) throw new OmpError("Enter a web address.");
  const text = value.trim();
  if (text === "about:blank") return text;
  const local = /^(?:(?:[\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(text);
  try {
    const url = new URL(/^[\w+.-]+:\/\//.test(text) ? text : `${local ? "http" : "https"}://${text}`);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  throw new OmpError("Use an HTTP or HTTPS address.");
}

function number(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function limit(value: number, upper: number, lower = 0) { return Math.min(upper, Math.max(lower, value)); }
function changed(session: Session, action?: string) {
  session.state.revision++;
  if (action) session.state.action = action;
}

async function tabs(session: Session) {
  const { targetInfos } = await session.cdp.call<{ targetInfos: Target[] }>("Target.getTargets");
  const targets = targetInfos.filter(target => target.type === "page");
  const ordered = new Map<string, VisualTab>();
  for (const tab of session.state.tabs) ordered.set(tab.id, tab);
  for (const { targetId: id, title, url } of targets) ordered.set(id, { id, title: title.slice(0, 240), url: url.slice(0, 4096) });
  const live = new Set(targets.map(target => target.targetId));
  session.state.tabs = [...ordered.values()].filter(tab => live.has(tab.id));
  for (const id of session.pages.keys()) if (!live.has(id)) session.pages.delete(id);
  if (!session.state.active || !live.has(session.state.active)) session.state.active = session.state.tabs.at(-1)?.id;
  return session.state.tabs;
}

async function page(session: Session, target = session.state.active) {
  if (!target) throw new OmpError("Open a browser tab first.");
  const current = session.pages.get(target);
  if (current) return current;
  const { sessionId } = await session.cdp.call<{ sessionId: string }>("Target.attachToTarget", { targetId: target, flatten: true });
  await applyViewport(session, sessionId);
  session.pages.set(target, sessionId);
  return sessionId;
}

async function applyViewport(session: Session, id: string) {
  const { width, height } = session.state;
  const color = session.preferences.appearance;
  await session.cdp.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, id);
  await session.cdp.call("Emulation.setEmulatedMedia", { features: color === "system" ? [] : [{ name: "prefers-color-scheme", value: color }] }, id);
}

function sessionFor(scope: string, preferences: VisualBrowserPreferences) {
  let current = sessions.get(scope);
  if (!current) {
    if (sessions.size >= 8) throw new OmpError("Close an unused visual browser session to open another.");
    const opening = openChromium().then(async cdp => {
      cdp.onClose(() => { if (sessions.get(scope) === opening) sessions.delete(scope); });
      const { width, height } = browserViewports[preferences.viewport];
      const session: Session = { cdp, preferences, pages: new Map(), queue: Promise.resolve(),
        state: { control: "agent", viewport: preferences.viewport, width, height, tabs: [], revision: 1 } };
      try { await tabs(session); return session; }
      catch (error) { await cdp.close(); throw error; }
    }).catch(error => {
      if (sessions.get(scope) === opening) sessions.delete(scope);
      throw error;
    });
    sessions.set(scope, opening);
    current = opening;
  }
  return current;
}

async function serialize<T>(session: Session, work: () => Promise<T>) {
  const next = session.queue.then(work);
  session.queue = next.catch(() => undefined);
  return next;
}

async function screenshot(session: Session) {
  const capture = async () => (await session.cdp.call<{ data: string }>(
    "Page.captureScreenshot", { format: "jpeg", quality: 78, fromSurface: true }, await page(session))).data;
  try { return await capture(); }
  catch (error) {
    if (!(error instanceof OmpError) || !/not attached|cannot find context/i.test(error.message) || !session.state.active) throw error;
    session.pages.delete(session.state.active);
    await wait(60);
    return capture();
  }
}

async function navigate(session: Session, url: string, id: string) {
  const navigation = await session.cdp.call<{ errorText?: string }>("Page.navigate", { url }, id);
  if (navigation.errorText) throw new OmpError(`Could not load that page (${navigation.errorText}).`);
  if (url === "about:blank") return;
  const deadline = Date.now() + 1200;
  while (Date.now() < deadline) {
    const { result } = await session.cdp.call<{ result: { value?: boolean } }>("Runtime.evaluate", {
      expression: "location.href !== 'about:blank' && document.readyState !== 'loading'", returnByValue: true,
    }, id).catch(() => ({ result: { value: false } }));
    if (result.value) break;
    await wait(75);
  }
}

const pausePage = `(() => {
  for (const media of document.querySelectorAll("video, audio")) media.pause();
})()`;

// A page keeps playing when the panel is hidden, covered or minimized. No session and no media stay silent.
async function pauseMedia(session: Session): Promise<VisualBrowserReply> {
  if (!session.state.active) return {};
  const id = await page(session).catch(() => undefined);
  if (id) await session.cdp.call("Runtime.evaluate", { expression: pausePage, returnByValue: true }, id).catch(() => undefined);
  return {};
}

async function snapshot(session: Session) {
  const ax = await session.cdp.call<{ nodes: { ignored?: boolean; role?: { value?: string }; name?: { value?: string } }[] }>(
    "Accessibility.getFullAXTree", { depth: 18 }, await page(session));
  return ax.nodes.filter(node => !node.ignored && node.name?.value).slice(0, 150)
    .map(node => `${node.role?.value ?? "element"}: ${node.name!.value!.slice(0, 180)}`).join("\n").slice(0, 12000);
}

async function selectorPoint(session: Session, selector: string) {
  if (!selector || selector.length > 600) throw new OmpError("Provide a valid CSS selector.");
  const result = await session.cdp.call<{ result: { value?: { x: number; y: number } } }>("Runtime.evaluate", {
    expression: `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return null;
      element.scrollIntoView({ block: "center", inline: "center" });
      const { left, top, right, bottom } = element.getBoundingClientRect();
      if (right <= left || bottom <= top) return null;
      return { x: (Math.max(0, left) + Math.min(innerWidth, right)) / 2,
        y: (Math.max(0, top) + Math.min(innerHeight, bottom)) / 2 };
    })()`, returnByValue: true,
  }, await page(session));
  if (!result.result.value) throw new OmpError("No visible page element matched that selector.");
  return result.result.value;
}

const namedKeys: Record<string, number> = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, " ": 32 };

async function act(session: Session, action: VisualBrowserAction, by: Owner) {
  const { state, cdp } = session;
  if (by === "agent" && state.control === "user") throw new OmpError("The user has browser control. Wait until they return it before using this tab.");
  if (action.action === "take" || action.action === "release") {
    state.control = action.action === "take" ? "user" : "agent";
    changed(session, state.control === "user" ? "You took control" : "Control returned to the agent");
    return;
  }
  if (action.action === "stop") { await cdp.close(); return; }
  if (action.action === "viewport") {
    if (!viewports.includes(action.viewport)) throw new OmpError("Choose a viewport.");
    const viewport = browserViewports[action.viewport];
    if (action.automatic && (state.viewport !== "fit" || action.viewport !== "fit")) return;
    const fit = action.viewport === "fit";
    const width = fit ? limit(Math.round(number(action.width, viewport.width)), 2560, 240) : viewport.width;
    const height = fit ? limit(Math.round(number(action.height, viewport.height)), 1800, 160) : viewport.height;
    if (state.width === width && state.height === height && state.viewport === action.viewport) return;
    Object.assign(state, { viewport: action.viewport, width, height, pointer: undefined });
    for (const id of session.pages.values()) await applyViewport(session, id);
    changed(session, action.automatic ? undefined : `Viewport · ${viewport.label}`);
    return;
  }
  if (action.action === "new" || !state.active && action.action === "navigate") {
    const url = address(action.url);
    const { targetId } = await cdp.call<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    state.active = targetId;
    const id = await page(session);
    if (url !== "about:blank") await navigate(session, url, id);
    await tabs(session);
    changed(session, url === "about:blank" ? "Opened a tab" : "Opened a page");
    return;
  }
  if (action.action === "select" || action.action === "close") {
    const list = await tabs(session);
    if (!list.some(tab => tab.id === action.tabId)) throw new OmpError("That tab is closed.");
    if (action.action === "close") await cdp.call("Target.closeTarget", { targetId: action.tabId });
    else { await cdp.call("Target.activateTarget", { targetId: action.tabId }); state.active = action.tabId; }
    await tabs(session);
    state.pointer = undefined;
    changed(session, action.action === "close" ? "Closed a tab" : "Switched tabs");
    return;
  }
  const id = await page(session);
  switch (action.action) {
    case "navigate": {
      await navigate(session, address(action.url), id);
      state.pointer = undefined;
      changed(session, "Opened a page");
      break;
    }
    case "back":
    case "forward": {
      const history = await cdp.call<{ currentIndex: number; entries: { id: number }[] }>("Page.getNavigationHistory", {}, id);
      const entry = history.entries[history.currentIndex + (action.action === "back" ? -1 : 1)];
      if (entry) await cdp.call("Page.navigateToHistoryEntry", { entryId: entry.id }, id);
      changed(session, action.action === "back" ? "Went back" : "Went forward");
      break;
    }
    case "reload":
      await cdp.call("Page.reload", {}, id);
      changed(session, "Reloaded the page");
      break;
    case "click": {
      const x = limit(number(action.x), state.width - 1), y = limit(number(action.y), state.height - 1);
      await cdp.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, id);
      await cdp.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, id);
      await cdp.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, id);
      state.pointer = { x, y, at: Date.now(), by };
      changed(session, "Clicked on the page");
      break;
    }
    case "scroll": {
      const x = limit(number(action.x), state.width - 1), y = limit(number(action.y), state.height - 1);
      await cdp.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y,
        deltaX: limit(number(action.deltaX), 2400, -2400), deltaY: limit(number(action.deltaY), 2400, -2400) }, id);
      changed(session, "Scrolled the page");
      break;
    }
    case "type":
      if (typeof action.text !== "string" || action.text.length > 12000) throw new OmpError("Enter up to 12,000 characters.");
      await cdp.call("Input.insertText", { text: action.text }, id);
      changed(session, "Entered text");
      break;
    case "key": {
      const key = action.text === "Shift+Tab" ? "Tab" : action.text === "Space" ? " " : action.text;
      if (typeof key !== "string" || !Object.hasOwn(namedKeys, key)) throw new OmpError("Use Enter, Tab, Shift+Tab, Space, Escape, Backspace, Delete, or a navigation key.");
      const params = { key, windowsVirtualKeyCode: namedKeys[key], modifiers: action.text === "Shift+Tab" ? 8 : 0 };
      const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
      await cdp.call("Input.dispatchKeyEvent", { ...params, type: "keyDown", text }, id);
      await cdp.call("Input.dispatchKeyEvent", { ...params, type: "keyUp" }, id);
      changed(session, `Pressed ${key === " " ? "Space" : action.text}`);
      break;
    }
    default: throw new OmpError("Choose a browser action.");
  }
}

export async function visualBrowserRequest(request: VisualBrowserRequest, preferences: VisualBrowserPreferences) {
  if (!/^(omp|bot)-[a-z0-9:-]{1,90}$/i.test(request.scope)) throw new OmpError("Open a conversation to use the visual browser.");
  if (request.op === "visual-browser-action" && request.action === "release" && !preferences.agent) throw new OmpError(accessOff);
  const existing = sessions.get(request.scope);
  if ((request.op === "visual-browser-state" || request.op === "visual-browser-inspect") && !existing) return {};
  if (!existing && request.op === "visual-browser-action" && (request.action === "stop" || request.action === "viewport" || request.action === "pause")) return {};
  const session = await (existing ?? sessionFor(request.scope, preferences));
  return serialize(session, async () => {
    if (request.op === "visual-browser-inspect") {
      if (request.tabId !== session.state.active) return {};
      const browserElement = await inspectBrowserElement(session.cdp, await page(session), request.x, request.y);
      const annotationFrame = browserElement && request.capture ? await screenshot(session) : undefined;
      return { browserElement, annotationFrame };
    }
    if (request.op === "visual-browser-action" && request.action === "pause") return await pauseMedia(session);
    if (request.op === "visual-browser-action") {
      await act(session, request, "user");
      if (request.action === "stop") return {};
      if (request.action !== "release" && request.action !== "viewport") session.state.control = "user";
    }
    await tabs(session);
    // Return the first frame at the new size together with its coordinates.
    const withFrame = request.op === "visual-browser-state" ? request.frame : request.action === "viewport";
    const frame = withFrame && session.state.active ? await screenshot(session) : undefined;
    const visualBrowser = { ...session.state, frame };
    return { visualBrowser };
  });
}

export function watchVisualBrowser(scope: string, send: (reply: { visualBrowser?: VisualBrowserState; error?: string }) => void) {
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let prior: VisualBrowserState | undefined;
  let errors = 0;
  async function update() {
    try {
      const session = await sessions.get(scope);
      const frame = session ? await serialize(session, async () => {
        await tabs(session);
        return { ...session.state, frame: session.state.active ? await screenshot(session) : undefined };
      }) : undefined;
      if (!closed && (errors || !frame || !prior || frame.frame !== prior.frame || frame.revision !== prior.revision ||
        JSON.stringify(frame.tabs) !== JSON.stringify(prior.tabs))) send({ visualBrowser: frame });
      prior = frame;
      errors = 0;
    } catch (error) {
      errors++;
      if (errors >= 3 && !closed && sessions.has(scope)) send({ error: error instanceof OmpError ? error.message : "The live browser frame is unavailable." });
    }
    if (!closed) timer = setTimeout(() => void update(), prior ? 105 : 350);
  }
  void update();
  return () => { closed = true; clearTimeout(timer); };
}

export function visualBrowserTool(scope: () => string, preferences: () => VisualBrowserPreferences): HostTool {
  return {
    name: "ryoni_browser", label: "Visual browser", loadMode: "essential",
    description: "Open a Chromium tab the user can watch and take over in Ryoni. Use it only when the user asks to watch or take over the browser, when a page needs the user to sign in, or when the user agrees to open a site that blocked automated reading. Reading or working through a page yourself stays in the chat: use web_read or web_browse, never this tool. Take a screenshot to receive the actual frame, or snapshot to read accessible labels.",
    parameters: { type: "object", required: ["action"], additionalProperties: false, properties: {
      action: { type: "string", enum: agentActions }, url: { type: "string" }, tabId: { type: "string" },
      selector: { type: "string" }, text: { type: "string" }, x: { type: "number" }, y: { type: "number" },
      deltaX: { type: "number" }, deltaY: { type: "number" },
    } },
    async run(input, signal) {
      if (!preferences().agent) throw new OmpError(accessOff);
      const { action, url, text, tabId, selector } = input;
      if (typeof action !== "string" || !agentActions.includes(action)) throw new OmpError("Choose a browser action.");
      const session = await sessionFor(scope(), preferences());
      return serialize(session, async () => {
        signal.throwIfAborted();
        if (!preferences().agent) throw new OmpError(accessOff);
        if (session.state.control === "user") throw new OmpError("The user has browser control. Wait until they return it before using this tab.");
        if (action === "tabs") return JSON.stringify(await tabs(session));
        if (action === "snapshot") {
          changed(session, "Read the page");
          return (await snapshot(session)) || "No named accessibility nodes on this page.";
        }
        if (action === "screenshot") {
          changed(session, "Captured a browser screenshot");
          return { content: [{ type: "text", text: `Browser screenshot · ${session.state.width} × ${session.state.height}` },
            { type: "image", mimeType: "image/jpeg", data: await screenshot(session) }] };
        }
        if (action === "open" || action === "new") await act(session, { action: action === "open" ? "navigate" : action, url: typeof url === "string" ? url : "about:blank" }, "agent");
        else if (action === "select" || action === "close") await act(session, { action, tabId: typeof tabId === "string" ? tabId : "" }, "agent");
        else if (action === "click") {
          const point = typeof selector === "string" ? await selectorPoint(session, selector)
            : { x: number(input.x, -1), y: number(input.y, -1) };
          if (point.x < 0 || point.y < 0 || point.x >= session.state.width || point.y >= session.state.height) throw new OmpError("Choose an element or coordinates inside the viewport.");
          signal.throwIfAborted();
          await act(session, { action, ...point }, "agent");
        } else if (action === "scroll") await act(session, { action, x: number(input.x, session.state.width / 2),
          y: number(input.y, session.state.height / 2), deltaX: number(input.deltaX), deltaY: number(input.deltaY, 450) }, "agent");
        else if (action === "type" || action === "key") await act(session, { action, text: typeof text === "string" ? text : "" }, "agent");
        else if (action === "reload" || action === "back" || action === "forward") await act(session, { action }, "agent");
        const tab = (await tabs(session)).find(tab => tab.id === session.state.active);
        return `${session.state.action ?? "Browser ready"}${tab ? ` · ${tab.title || tab.id} · ${tab.url}` : ""}`;
      });
    },
  };
}

export async function closeVisualBrowsers() {
  await Promise.allSettled([...sessions.values()].map(async opening => (await opening).cdp.close()));
}
