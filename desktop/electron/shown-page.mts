// The theme bridge, height reporting and base sheet follow T3 Code's html_render, MIT. See licenses/t3code-MIT.txt.
const baseStyle = "html{box-sizing:border-box;padding:8px;color:var(--foreground);font:14px/1.5 var(--font-sans);-webkit-font-smoothing:antialiased}"
  + "body{margin:0}code,kbd,pre,samp{font-family:var(--font-mono)}:where(a){color:var(--accent)}:where(:focus-visible){outline:2px solid var(--accent);outline-offset:-2px}";

/** Runs inside the page, before anything the agent wrote. The app checks every message it sends. */
function bridge(base: string) {
  const sheet = document.getElementById("ryoni-theme")!, app = window.parent;
  const paint = (theme: { dark?: unknown; variables?: Record<string, unknown> }) => {
    const rules = Object.entries(theme.variables ?? {}).filter(([name]) => /^--[a-z0-9-]+$/.test(name));
    sheet.textContent = `:root{color-scheme:${theme.dark ? "dark" : "light"};${rules.map(([name, value]) => `${name}:${String(value).replace(/[;{}<>]/g, "")};`).join("")}}${base}`;
  };
  try { paint(JSON.parse(decodeURIComponent(location.hash.slice(1)))); } catch { /* The app sends the theme again once the page has loaded. */ }
  try { history.replaceState(null, "", location.pathname); } catch { /* Only tidies the address. */ }
  const send = (message: object) => app.postMessage({ ryoniShow: message }, "*");
  addEventListener("message", event => { if (event.source === app && event.data?.ryoniTheme) paint(event.data.ryoniTheme); });
  addEventListener("click", event => {
    const link = event.composedPath().find(node => node instanceof Element && node.matches("a[href]"));
    if (!link || (link as Element).getAttribute("href")!.startsWith("#")) return;
    event.preventDefault();
    if (event.isTrusted) send({ link: (link as HTMLAnchorElement).href });
  }, true);
  addEventListener("keydown", event => { if (event.isTrusted && event.key === "Escape" && !event.defaultPrevented) send({ escape: true }); });
  let last = 0;
  const measure = () => {
    const page = document.documentElement;
    const height = Math.ceil(page.scrollHeight > page.clientHeight ? page.scrollHeight : page.getBoundingClientRect().height);
    if (height !== last) send({ height: last = height });
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(document.documentElement);
  addEventListener("DOMContentLoaded", () => { sizes.observe(document.body); measure(); });
  addEventListener("load", () => { send({ ready: true }); measure(); });
}

export function shownPage(html: string) {
  const body = html.replace(/^﻿?\s*<!doctype[^>]*>/i, "");
  return `<!doctype html><meta charset="utf-8"><style id="ryoni-theme"></style><script>(${bridge})(${JSON.stringify(baseStyle)})</script>${body}`;
}

export const missingPage = "<!doctype html><script>parent.postMessage({ryoniShow:{missing:true}},'*')</script>";
