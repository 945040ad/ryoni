import type { BrowserElement } from "../../desktop/src/visual-browser-api";
import type { openChromium } from "./chromium-pipe";
import { OmpError } from "./harness/omp/client";

// Runs in an isolated Chromium world. Never collect form values, text content or raw attributes.
function inspectPoint(x: number, y: number): BrowserElement | undefined {
  const el = document.elementFromPoint(x, y);
  if (!el) return;
  const tag = el.localName;
  const tokens = Array.from(el.classList).filter(name => /^[a-z_-][\w-]{0,48}$/i.test(name)).slice(0, 4);
  const path: string[] = [];
  for (let node: Element | null = el; node && path.length < 14; node = node.parentElement) {
    if (node.id && node.id.length <= 80 && document.querySelectorAll("#" + CSS.escape(node.id)).length === 1) {
      path.unshift("#" + CSS.escape(node.id));
      break;
    }
    const parent: Element | null = node.parentElement;
    const siblings = parent ? Array.from(parent.children).filter(child => child.localName === node!.localName) : [];
    path.unshift(CSS.escape(node.localName) + (siblings.length > 1 ? ":nth-of-type(" + (siblings.indexOf(node) + 1) + ")" : ""));
    if (document.querySelectorAll(path.join(" > ")).length === 1) break;
  }
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const styles = Object.fromEntries(["display", "position", "width", "height", "margin", "padding", "gap", "align-items", "justify-content",
    "font-family", "font-size", "font-weight", "line-height", "color", "background-color", "border-radius", "overflow"]
    .map(key => [key, style.getPropertyValue(key).slice(0, 160)]));
  const id = /^[a-z_-][\w.-]{0,72}$/i.test(el.id) ? el.id : "";
  const label = tag + (id ? "#" + id : "") + tokens.map(name => "." + name).join("");
  const html = "<" + tag + (id ? ' id="' + id + '"' : "") + (tokens.length ? ' class="' + tokens.join(" ") + '"' : "") +
    "> (" + el.childElementCount + " children) </" + tag + ">";
  return { tag, url: (location.origin + location.pathname).slice(0, 1600), title: document.title.slice(0, 200),
    selector: path.join(" > ").slice(0, 1400), label, html, styles,
    bounds: { x: box.left, y: box.top, width: box.width, height: box.height } };
}

export async function inspectBrowserElement(cdp: Awaited<ReturnType<typeof openChromium>>, session: string, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new OmpError("Choose an element inside the page.");
  const { frameTree } = await cdp.call<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree", {}, session);
  const { executionContextId } = await cdp.call<{ executionContextId: number }>("Page.createIsolatedWorld", {
    frameId: frameTree.frame.id, worldName: "ryoni-inspect",
  }, session);
  const { result } = await cdp.call<{ result: { value?: BrowserElement } }>("Runtime.evaluate", {
    contextId: executionContextId, expression: "(" + inspectPoint.toString() + ")(" + x + "," + y + ")", returnByValue: true,
  }, session);
  return result.value;
}
