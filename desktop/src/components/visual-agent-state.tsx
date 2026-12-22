import { BrowserIcon, WarningIcon } from "@phosphor-icons/react";
import type { OmpActivity } from "../chat/transcript-api";
import { actionHost, actionPhrase } from "../lib/tool-phrase";
import { isBrowserOpening } from "../lib/visual-open";
import { Button } from "../ui/button";
import { AgentReading } from "./agent-reading";
import type { VisualBrowserReply, VisualBrowserState } from "../visual-browser-api";

type Work = { label: string; host?: string };

function site(address?: string) {
  const url = address && URL.canParse(address) ? new URL(address) : undefined;
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.hostname : undefined;
}

export function browserPageAddress(state?: VisualBrowserState) {
  const url = state?.tabs.find(tab => tab.id === state.active)?.url;
  return url === "about:blank" ? "" : url ?? "";
}

export function agentBrowserWork(agent: OmpActivity | undefined, pending: VisualBrowserReply["pending"], framed: boolean): Work | undefined {
  const summary = agent?.state === "running" ? agent.summary : undefined;
  const action = pending?.action ?? summary?.split(" · ", 1)[0];
  const host = site(pending?.url) ?? actionHost(summary);
  if (!framed && !(host && isBrowserOpening(action))) return;
  const phrase = pending ? actionPhrase([action, host].filter(Boolean).join(" · "), true) : actionPhrase(summary, true);
  if (phrase) return { label: `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}…`, host };
  if (agent?.state === "running") return { label: "Agent using the browser…" };
}

export function AgentBrowserProgress({ work }: { work?: Work }) {
  return work && <div className="visual-agent-progress" role="progressbar" aria-label={work.label}><i /><i /><i /></div>;
}

export function AgentBrowserState({ agent, work, problem, userOpened, framed, blank, starting, waitingForFrame, locked, reads, busy, retry, takeControl, close }: {
  agent?: OmpActivity; reads?: readonly OmpActivity[]; busy?: boolean; work?: Work; problem?: VisualBrowserReply["problem"]; userOpened?: boolean; framed?: boolean;
  blank?: boolean; starting?: boolean; waitingForFrame?: boolean; locked?: boolean;
  retry: (url: string) => void; takeControl: () => void; close: () => void;
}) {
  if (work) return <div className={framed ? "visual-agent-state" : "visual-idle visual-agent-state"} data-placement={framed ? "chip" : undefined} role="status">
    {!framed && <BrowserIcon size={27} weight="duotone" aria-hidden="true" />}<strong>{work.label}</strong>
  </div>;
  if (problem) {
    const { kind, reason, url } = problem;
    const blocked = kind === "blocked";
    const message = blocked ? `${site(url) ?? "This site"} blocked the agent. Take control to continue, or close.`
      : kind === "closed" ? "The browser closed. Open it again to continue." : reason;
    return <div className="visual-idle visual-agent-state" data-placement={framed ? "banner" : undefined} data-problem={kind ?? "failed"}>
      <WarningIcon size={framed ? 16 : 24} aria-hidden="true" />
      <strong role="alert">{message}</strong>
      <div className="visual-agent-actions">
        {blocked ? <Button size="compact" variant="outline" onClick={takeControl}>Take control</Button>
          : kind !== "missing" && url && site(url) && <Button size="compact" variant="outline" onClick={() => retry(url)}>
            {kind === "closed" ? "Start again" : "Try again"}
          </Button>}
        <Button size="compact" variant="ghost-muted" onClick={close}>Close</Button>
      </div>
    </div>;
  }
  if (framed) return null;
  if (reads?.length && !blank && !starting && !waitingForFrame) return <AgentReading reads={reads} />;
  const invite = userOpened && !agent && !blank && !starting && !waitingForFrame && !busy;
  const label = starting ? "Opening browser…" : blank ? "New tab. Enter an address above."
    : waitingForFrame || agent?.state === "complete" ? "Waiting for the page…" : busy && !agent ? "The agent is working" : invite && !locked ? "Browse with your agent" : "Open a page";
  return <div className="visual-idle" role="status"><BrowserIcon size={27} weight="duotone" aria-hidden="true" /><strong>{label}</strong>
    {busy && !agent && !blank && !starting && !waitingForFrame && <span>Pages it reads show here.</span>}
    {invite && <span>{locked ? "Enter an address to browse, annotate an element or add a screenshot to your draft."
      : "Open a page here or ask in chat. Take control to interact, annotate an element or add a screenshot to your draft."}</span>}
  </div>;
}
