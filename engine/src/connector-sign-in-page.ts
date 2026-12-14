import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { connectorMark, ryoniMark } from "./connector-sign-in-marks";

type Outcome = "received" | "canceled" | "invalid";

const copy = {
  received: { title: "Sign-in received", detail: "You can close this tab and check the connection in Ryoni.", service: "Signed in", next: "Check connection" },
  canceled: { title: "Sign-in canceled", detail: "You can try connecting again from Ryoni.", service: "Canceled", next: "Try again" },
  invalid: { title: "Sign-in couldn’t be verified", detail: "Start a new sign-in from Ryoni to continue.", service: "Couldn’t verify", next: "Start again" },
} satisfies Record<Outcome, { title: string; detail: string; service: string; next: string }>;

const styles = `
  :root {
    color-scheme: light;
    --paper: #fcfcfd; --surface: #ffffff; --rail: #f7f7f8; --ink: #18181b; --muted: #5d5d66; --line: #e4e4e8;
    --edge: #d4d4d9; --action: #2b50dd; --on-action: #ffffff; --warning: #9a5b08;
    --ryoni-mark: url("${ryoniMark}");
    font: 14px/1.45 "IBM Plex Sans", system-ui, sans-serif; color: var(--ink); background: var(--paper);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      color-scheme: dark;
      --paper: #050506; --surface: #131315; --rail: #101012; --ink: #f4f4f5; --muted: #a4a4ad; --line: #ffffff14;
      --edge: #ffffff24; --action: #3f66ee; --on-action: #ffffff; --warning: #f3b54a;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; }
  main { min-height: 100svh; display: grid; place-items: center; padding: 24px 16px; }
  .handoff { width: min(100%, 636px); border: 1px solid var(--edge); border-radius: 10px; background: var(--surface); overflow: hidden; }
  .workspace-bar { display: flex; align-items: center; gap: 8px; min-height: 45px; padding: 6px 14px; border-bottom: 1px solid var(--line); }
  .workspace-bar strong { font-weight: 660; }
  .workspace-bar span:last-child { margin-left: 2px; padding-left: 10px; border-left: 1px solid var(--line); color: var(--muted); font-size: 12px; }
  .handoff-body { display: grid; grid-template: "path result" 1fr / minmax(0, 215px) minmax(0, 1fr); }
  .result { grid-area: result; min-width: 0; align-self: center; padding: 24px 28px; }
  h1 { margin: 0 0 7px; font-size: clamp(22px, 4vw, 29px); line-height: 1.18; letter-spacing: -.03em; font-weight: 660; }
  p { margin: 0; max-width: 37ch; color: var(--muted); }
  .button {
    display: inline-flex; align-items: center; min-height: 37px; padding: 6px 13px; margin-top: 17px; border-radius: 5px;
    background: var(--action); color: var(--on-action); font-size: 13px; font-weight: 650; text-decoration: none;
  }
  .button:hover { background: color-mix(in srgb, var(--action) 88%, var(--on-action)); }
  .button:focus-visible { outline: 2px solid var(--action); outline-offset: 3px; }
  .connection-path {
    grid-area: path; display: grid; align-content: center; gap: 19px; margin: 0; padding: 20px 13px; list-style: none;
    border-right: 1px solid var(--line); background: var(--rail);
  }
  .connection-step { position: relative; display: grid; align-items: start; grid-template-columns: 34px minmax(0, 1fr); gap: 9px; }
  .connection-step + .connection-step::before { content: ''; position: absolute; left: 16px; top: -19px; width: 1px; height: 19px; background: var(--edge); }
  .step-copy { display: grid; align-self: center; gap: 1px; min-width: 0; }
  .step-copy strong { font-weight: 640; overflow-wrap: anywhere; }
  .step-copy small { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); }
  .step-mark, .header-mark { display: inline-grid; place-items: center; border-radius: 6px; }
  .step-mark { width: 34px; height: 34px; border: 1px solid var(--edge); background: var(--surface); color: var(--muted); }
  .step-mark[data-tone=light] { background: #fff; }
  .step-mark[data-tone=dark] { background: #252329; }
  .step-mark img { width: 20px; height: 20px; object-fit: contain; }
  .ryoni-mark { background: var(--action); color: var(--on-action); border-color: transparent; }
  .ryoni-mark::after { content: ''; width: 23px; height: 23px; mask: var(--ryoni-mark) center / contain no-repeat; background: currentColor; }
  .header-mark { width: 23px; height: 23px; }
  .header-mark::after { width: 16px; height: 16px; }
  .generic-mark { width: 14px; height: 14px; border: 1.5px solid currentColor; border-radius: 3px; position: relative; }
  .generic-mark::before, .generic-mark::after { content: ''; position: absolute; background: currentColor; width: 4px; height: 1.5px; left: 3.5px; }
  .generic-mark::before { top: 3px; }
  .generic-mark::after { top: 7px; }
  .status-mark::before { content: ''; display: block; width: 8px; border-top: 1.5px solid currentColor; }
  [data-outcome=received] .service-state { color: var(--action); }
  [data-outcome=received] .status-mark::before { height: 5px; border: solid currentColor; border-width: 0 0 1.5px 1.5px; transform: translateY(-1px) rotate(-45deg); }
  [data-outcome=invalid] .service-state { color: var(--warning); }
  @media (max-width: 550px) {
    .handoff-body { grid-template: "result" auto "path" auto / minmax(0, 1fr); }
    .result { padding: 20px 16px; }
    .connection-path { border-right: 0; border-top: 1px solid var(--line); padding: 14px 16px; }
  }
  @media (prefers-reduced-motion: no-preference) {
    [data-outcome=received] .connection-step + .connection-step::before { transform-origin: top; animation: handoff 260ms ease-out both; }
    @keyframes handoff { from { transform: scaleY(0); background: var(--action); } to { transform: scaleY(1); background: var(--edge); } }
  }
`;

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function sendConnectorSignInPage(response: ServerResponse, outcome: Outcome, name?: string, app?: string) {
  const nonce = randomBytes(18).toString("base64");
  const { title, detail, service, next } = copy[outcome];
  const mark = outcome !== "invalid" ? connectorMark(app) : undefined;
  const connector = outcome !== "invalid" && name ? escapeHtml(name) : "Connector";
  response.writeHead(outcome === "invalid" ? 400 : 200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  }).end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Ryoni</title><style nonce="${nonce}">${styles}</style></head>
<body><main><article class="handoff" data-outcome="${outcome}" aria-labelledby="result-heading">
<header class="workspace-bar"><span class="header-mark ryoni-mark" aria-hidden="true"></span><strong>Ryoni</strong><span>Connectors</span></header>
<div class="handoff-body">
<div class="result"><h1 id="result-heading">${title}</h1><p>${detail}</p><a class="button" href="ryoni://open">Open Ryoni</a></div>
<ol class="connection-path" aria-label="Sign-in progress">
<li class="connection-step">${mark ? `<span class="step-mark" data-tone="${mark.tone}" aria-hidden="true"><img src="${mark.url}" alt=""></span>` : '<span class="step-mark" aria-hidden="true"><i class="generic-mark"></i></span>'}
<div class="step-copy"><strong>${connector}</strong><small class="service-state"><i class="status-mark" aria-hidden="true"></i>${service}</small></div></li>
<li class="connection-step"><span class="step-mark ryoni-mark" aria-hidden="true"></span><div class="step-copy"><strong>Ryoni desktop</strong><small>${next}</small></div></li>
</ol></div>
</article></main></body></html>`);
}
