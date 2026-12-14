import {
  BracketsCurlyIcon as Braces, CheckIcon as Check, CaretRightIcon as ChevronRight,
  WarningCircleIcon as CircleAlert, StopCircleIcon as CircleStop, ClipboardIcon as Clipboard,
  FileCodeIcon as FileCode, BrowserIcon, MonitorIcon, HardDrivesIcon, DesktopTowerIcon,
  GlobeHemisphereWestIcon as Globe2, ListChecksIcon as ListChecks, SpinnerGapIcon as LoaderCircle,
  TerminalWindowIcon as Terminal, UsersIcon as Users, WrenchIcon as Wrench,
} from "@phosphor-icons/react";
import { AgentContext, agentLabel, runningAgent } from "./agent-context";
import { useContext, isValidElement, lazy, memo, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Components, Options } from "react-markdown";
import { parseRyoniChatLink } from "../../chat-links-api";
import { useHighlighter } from "../../lib/use-highlight";
import type { TimelineRow } from "../../lib/turn-fold";
import { providerName } from "../../model";
import type { OmpLiveState } from "../../chat/chat-api";
import { ompSourceUrl, type OmpActivity, type OmpActivityState, type OmpOutputPart, type OmpTranscriptMessage } from "../../chat/transcript-api";
import { elapsed } from "../live-turn-status";
import { PromptActions, PromptText } from "../prompt-actions";
import { ProviderMark } from "../../ui/provider-mark";
import { SentChatImages } from "../chat-images";
import { SentReferences } from "../composer-mentions";
import { AnswerMedia, ShownContext, ShownView } from "../shown-media";
import "./transcript.css";

const Markdown = lazy(async () => {
  const [{ default: RenderMarkdown }, { default: gfm }] = await Promise.all([import("react-markdown"), import("remark-gfm")]);
  return { default: (props: Options) => <RenderMarkdown {...props} remarkPlugins={[gfm]} /> };
});
const elements = ["a", "p", "strong", "em", "del", "ol", "ul", "li", "input", "pre", "code", "blockquote", "hr", "br",
  "h1", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tr", "th", "td"];
const toolNames = new Map([
  ["ryoni_prowl", "Prowl"],
  ["ryoni_bots", "Manage bots"], ["ryoni_automations", "Manage bot automations"], ["review_downloads_storage", "Review Downloads"], ["ryoni_connected_apps", "Connected apps"],
  ["web_search", "Web search"], ["bash", "Shell"], ["read", "Read file"], ["write", "Write file"], ["edit", "Edit file"],
  ["grep", "Search files"], ["find", "Find files"], ["task", "Subagents"], ["spawn_agent", "Subagents"], ["web_fetch", "Read web page"],
  ["ryoni_workspace", "List chats"], ["ryoni_inspect_conversation", "Read another chat"], ["ryoni_create_conversation", "Create a chat"], ["ryoni_manage_conversation", "Change another chat"],
  ["todo", "Update tasks"], ["ask", "Ask for input"],
  ["ryoni_doctor", "Ryoku doctor"], ["ryoni_show", "Show"], ["ryoni_secret", "Ask for a secret"],
]);
const statusLabels: Record<OmpActivityState, string> = { running: "Running", complete: "Complete", error: "Failed", cancelled: "Interrupted" };

function CopyControl({ value, children, className, label }: { value: string; children: ReactNode; className: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      if (await window.ryoni?.copyText(value)) { setFeedback("Copied"); return; }
    } catch { /* The desktop clipboard may be unavailable. */ }
    setFeedback("Could not copy");
  }
  return <button type="button" className={className} onClick={() => void copy()} title={feedback || label} aria-label={feedback ? `${label}. ${feedback}` : label}>
    {children}{feedback && <span className="omp-copy-feedback" role="status">{feedback}</span>}
  </button>;
}

function name(row: OmpActivity) {
  if (row.kind === "reasoning") return row.state === "running" ? "Thinking" : "Reasoning";
  if (row.kind === "subagent") return agentLabel(row.name);
  if (row.visual === "browser") return row.name === "ryoni_browser" ? "Visual browser" : "Browser";
  if (row.visual === "computer") return "Desktop";
  if (row.name === "ryoni_ryoport") return "Ryoport";
  if (row.name === "ryoni_ryoku") return "Ryoku";
  if (row.name === "web_search" && row.state === "running") return "Searching the web";
  if (row.name === "bash" && row.state === "running") return "Running command";
  if (row.name === "bash" && row.children?.length) return "Tool commands";
  return toolNames.get(row.name) ?? row.name.replaceAll("_", " ");
}

function ProwlMark() {
  return <span className="omp-prowl-mark" role="img" aria-label="Prowl" />;
}

function ProwlActivityRow({ row }: { row: OmpActivity }) {
  const references = row.prowl?.references ?? [];
  const count = references.length;
  const status = row.prowl?.empty ? "No matches" : statusLabels[row.state];
  const Status = row.state === "running" ? LoaderCircle : row.state === "error" ? CircleAlert : row.state === "cancelled" ? CircleStop : Check;
  const expandable = !!(count || row.prowl?.error || row.prowl?.more);
  const line = <>
    <ProwlMark />
    <span className="omp-prowl-description"><strong>{row.prowl?.operation ?? "Code lookup"}</strong>
      {row.summary && <span title={row.summary}>{row.summary}</span>}
    </span>
    <small className="omp-prowl-status" aria-label={status}>
      <Status size={13} aria-hidden="true" />
      {count ? `${count}${row.prowl?.more ? "+" : ""} ${count === 1 && !row.prowl?.more ? "reference" : "references"}` : status}
    </small>
    {expandable && <ChevronRight size={12} className="omp-activity-chevron" aria-hidden="true" />}
  </>;
  return <li className="omp-activity-item omp-prowl-row" data-state={row.state}>
    {expandable ? <details>
      <summary className="omp-prowl-line">{line}</summary>
      <div className="omp-prowl-result">
        {!!count && <ul aria-label="Prowl references">{references.map(({ path, start, end }) => {
          const citation = `${path}${start ? `:${start}${end ? `-${end}` : ""}` : ""}`;
          return <li key={citation}><CopyControl value={citation} label={`Copy ${citation}`} className="omp-prowl-reference">
            <FileCode size={13} aria-hidden="true" /><span title={path}>{path}</span>
            {start && <small>{start}{end ? `–${end}` : ""}</small>}
            <Clipboard size={12} aria-hidden="true" />
          </CopyControl></li>;
        })}</ul>}
        {row.prowl?.error && <p>{row.prowl.error}</p>}
        {row.prowl?.more && <p>Result preview</p>}
      </div>
    </details> : <div className="omp-prowl-line">{line}</div>}
  </li>;
}

function SubagentActivity({ row, chatId }: { row: OmpActivity; chatId?: string }) {
  const context = useContext(AgentContext);
  const id = row.id.split(":subagent:").at(-1) ?? row.name;
  const agent = context?.agents.find(item => item.id === id);
  const provider = agent?.model?.provider ?? row.provider ?? context?.provider;
  const latest = row.children?.at(-1);
  const description = agent?.activity || (latest ? [name(latest), latest.summary].filter(Boolean).join(" · ") : undefined)
    || agent?.assignment || row.summary || agent?.model?.id;
  const status = agent ? runningAgent(agent.status) ? "running" : agent.status === "failed" ? "error" :
    agent.status === "aborted" ? "cancelled" : "complete" : row.state === "running" && context && !context.busy ? "complete" : row.state;
  const start = agent?.startedAt ?? row.startedAt;
  const end = agent?.endedAt ?? row.endedAt;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (status !== "running" || !start) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start, status]);
  const seconds = start && (end || status === "running") ? Math.max(0, Math.floor(((end ?? now) - start) / 1000)) : undefined;
  const duration = seconds === undefined ? "" : seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  const line = <>
    <span className="omp-agent-mark"><ProviderMark provider={provider} size={16} /></span>
    <span className="omp-agent-description"><strong>{agentLabel(agent?.name ?? row.name)}</strong>
      {description && <small>{description}</small>}</span>
    <span className="omp-agent-state">{agent?.status === "archived" ? "Previous" : statusLabels[status]}</span>
    {duration && <span className="omp-agent-time">{duration}</span>}
    <ChevronRight size={12} className="omp-activity-chevron" />
  </>;
  return <li className="omp-activity-item omp-agent-activity" data-state={status}>
    {context ? <button className="omp-agent-line" type="button" aria-label={"Open " + id + " subagent transcript"}
      onClick={() => context.open(id)}>{line}</button> :
      <details><summary className="omp-agent-line">{line}</summary><div className="omp-activity-detail">
        {row.summary && <p>{row.summary}</p>}
        <OmpTranscriptActivity items={row.children} chatId={chatId} nested />
      </div></details>}
  </li>;
}

function ActivityRow({ row, chatId }: { row: OmpActivity; chatId?: string }) {
  const Icon = row.name === "ryoni_ryoport" ? HardDrivesIcon : row.name === "ryoni_ryoku" ? DesktopTowerIcon
    : row.visual === "browser" ? BrowserIcon : row.visual === "computer" ? MonitorIcon : row.name === "task" ? Users : row.name === "web_search" ? Globe2 : row.kind === "reasoning" ? Braces : row.name === "bash" ? Terminal : Wrench;
  const Status = row.state === "running" ? LoaderCircle : row.state === "error" ? CircleAlert : row.state === "cancelled" ? CircleStop : Check;
  const label = name(row), count = row.sources?.length ?? 0;
  const metadata = [row.provider ? providerName(row.provider) : "", count ? `${count} ${count === 1 ? "source" : "sources"}` : ""].filter(Boolean).join(" · ");
  const expanded = !!(count || row.children?.length || (row.summary && row.summary.length > 72));
  const needsStatusText = row.state === "error" || row.state === "cancelled";
  const line = <>
    <Icon size={13} className="omp-activity-icon" />
    <strong title={label}>{label}{row.mode === "help" ? " help" : ""}</strong>
    {row.summary && <span className="omp-activity-summary" title={row.summary}>{row.summary}</span>}
    {metadata && <small className="omp-activity-count">{metadata}</small>}
    {needsStatusText
      ? <small className="omp-activity-status omp-activity-status-text"><Status size={13} aria-hidden="true" />{statusLabels[row.state]}</small>
      : <Status size={13} className="omp-activity-status" aria-label={statusLabels[row.state]} role="img" />}
    {expanded && <ChevronRight size={12} className="omp-activity-chevron" />}
  </>;
  return <li className="omp-activity-item" data-state={row.state}>
    {expanded ? <details>
      <summary className="omp-activity-line">{line}</summary>
      <div className="omp-activity-detail">
        {row.summary && row.summary.length > 72 && <p className="omp-activity-expanded-summary">{row.summary}</p>}
        {!!row.sources?.length && <ul className="omp-activity-sources" aria-label={`${label} sources`}>{row.sources.map(source => {
          const url = ompSourceUrl(source.url);
          return url && <li key={url}><CopyControl value={url} label={`Copy source link for ${source.title}`} className="omp-source-button">
            <Globe2 size={12} /><span>{source.title}</span><small>{new URL(url).hostname}</small><Clipboard size={12} />
          </CopyControl></li>;
        })}</ul>}
        <OmpTranscriptActivity items={row.children} chatId={chatId} nested />
      </div>
    </details> : <div className="omp-activity-line">{line}</div>}
    {!!row.images?.length && <div className="omp-tool-screenshots"><SentChatImages images={row.images} chatId={chatId} label="Tool screenshots" /></div>}
  </li>;
}

export function OmpTranscriptActivity({ items, chatId, live = false, nested = false }: {
  items?: readonly OmpActivity[]; chatId?: string; live?: boolean; nested?: boolean;
}) {
  if (!items?.length) return null;
  return <ul className={`omp-activity-list${nested ? " omp-activity-nested" : ""}`} aria-label={nested ? "Subactivities" : live ? "Current response activity" : "Response activity"}>
    {items.map(row => {
      if (row.kind === "subagent") return <SubagentActivity row={row} chatId={chatId} key={row.id} />;
      if (row.name === "ryoni_prowl") return <ProwlActivityRow row={row} key={row.id} />;
      return <ActivityRow row={row} chatId={chatId} key={row.id} />;
    })}
  </ul>;
}

export function ompTimeline(messages: OmpTranscriptMessage[], forkIndex: number, hasFork: boolean): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let pending: { key: string; activity: OmpActivity[] } | undefined;
  function flush() {
    if (pending) rows.push(pending);
    pending = undefined;
  }
  messages.forEach((message, index) => {
    if (hasFork && index === forkIndex) { flush(); rows.push({ key: "fork-origin" }); }
    if (message.role === "bot" && !message.text && message.activity?.length) {
      pending ??= { key: message.id, activity: [] };
      pending.activity.push(...message.activity);
      return;
    }
    if (pending && message.role === "bot" && message.activity?.length && !message.sequence) {
      rows.push({ key: message.id, message: { ...message, activity: [...pending.activity, ...message.activity] } });
      pending = undefined;
    } else {
      flush();
      rows.push({ key: message.id, message });
    }
  });
  flush();
  if (hasFork && forkIndex < 0) rows.push({ key: "fork-origin" });
  return rows;
}

/** The steps of a finished turn, behind one row. */
export function WorkedFor({ ms, children }: { ms: number; children: ReactNode }) {
  return <details className="turn-fold"><summary><ChevronRight size={13} />Worked for {elapsed(Math.max(1, Math.round(ms / 1000)))}</summary>
    <div className="turn-fold-body">{children}</div></details>;
}

function labelsForActivity(items: readonly OmpActivity[]) {
  if (items.length === 1) {
    const item = items[0];
    if (item.name === "todo") return "Updated tasks";
    if (item.name === "web_search" && item.summary) return "Searched for " + item.summary;
  }
  const phrases = [
    ["bash", "Ran % command"], ["read", "Read % file"], ["edit write", "Changed % file"],
    ["web_search web_fetch", "Used % web tool"], ["find grep", "Ran % search"],
  ];
  const counts = phrases.map(([names, phrase]) => ({ phrase, count: items.filter(item => names.split(" ").includes(item.name)).length }));
  const visible = counts.filter(item => item.count).slice(0, 2);
  const other = items.length - visible.reduce((total, item) => total + item.count, 0);
  if (other) visible.push({ phrase: visible.length ? "% other action" : "% tool action", count: other });
  return visible.map(({ phrase, count }) => phrase.replace("%", String(count)) + (count === 1 ? "" : "s")).join(" · ");
}

function AgentBatch({ rows, chatId }: { rows: OmpActivity[]; chatId?: string }) {
  const context = useContext(AgentContext);
  const [all, setAll] = useState(false);
  const running = rows.filter(row => {
    const id = row.id.split(":subagent:").at(-1);
    const worker = context?.agents.find(agent => agent.id === id);
    return worker ? runningAgent(worker.status) : row.state === "running" && context?.busy;
  });
  const visible = all ? rows : [...running, ...rows.filter(row => !running.includes(row))].slice(0, 3);
  return <div className="omp-agent-batch">
    <button className="omp-agent-toggle" aria-expanded={all} onClick={() => setAll(!all)}>
      <Users size={14} /><strong>{rows.length} subagents</strong>
      {running.length !== rows.length && <span>{running.length ? running.length + " running" : "Finished"}</span>}
      <span>{all ? "Show less" : "Show all"}</span><ChevronRight size={12} />
    </button>
    <OmpTranscriptActivity items={visible} chatId={chatId} live={!!running.length} />
  </div>;
}

export function OmpActivityGroup({ items, chatId }: { items?: readonly OmpActivity[]; chatId?: string }) {
  if (!items?.length) return null;
  const at = items.findIndex(row => row.shown), shown = items[at]?.shown;
  if (shown) return <>
    <OmpActivityGroup items={items.slice(0, at)} chatId={chatId} />
    <ShownView media={shown} markdown={text => <OmpAnswerBody text={text} />} />
    <OmpActivityGroup items={items.slice(at + 1)} chatId={chatId} />
  </>;
  const unique = new Map<string, OmpActivity>();
  for (const item of items) {
    const agents = (item.name === "task" || item.name === "spawn_agent") && item.children?.filter(row => row.kind === "subagent");
    for (const row of agents && agents.length ? agents : [item]) unique.set(row.id, row);
  }
  items = [...unique.values()];
  const prowl = items.filter(row => row.name === "ryoni_prowl" && row.state === "complete");
  const foreground = items.filter(row => row.state !== "complete" || row.kind === "subagent" || row.images?.length || row.children?.some(child => child.state === "running"));
  const complete = items.filter(row => !foreground.includes(row) && !prowl.includes(row));
  const agents = foreground.filter(row => row.kind === "subagent");
  const grouped = agents.length > 4;
  const visible = grouped ? foreground.filter(row => row.kind !== "subagent") : foreground;
  return <>
    {!!complete.length && <details className="omp-activity-group">
      <summary><ChevronRight size={13} /><ListChecks size={13} /><span>{labelsForActivity(complete)}</span></summary>
      <div className="omp-activity-group-body"><OmpTranscriptActivity items={complete} chatId={chatId} nested /></div>
    </details>}
    {prowl.length > 1 ? <details className="omp-activity-group omp-prowl-group">
      <summary><ChevronRight size={13} /><ProwlMark /><span>{prowl.length} lookups</span></summary>
      <div className="omp-activity-group-body"><OmpTranscriptActivity items={prowl} nested /></div>
    </details> : <OmpTranscriptActivity items={prowl} />}
    {grouped && <AgentBatch rows={agents} chatId={chatId} />}
    {!!visible.length && <OmpTranscriptActivity items={visible} chatId={chatId} live={visible.some(row => row.state === "running")} />}
  </>;
}

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
  const thread = href && parseRyoniChatLink(href);
  if (thread) return <button type="button" className="omp-inline-source" onClick={() => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: thread }))}>{children}</button>;
  const url = ompSourceUrl(href);
  return url ? <CopyControl value={url} label={`Copy link ${new URL(url).hostname}`} className="omp-inline-source">{children}<Clipboard size={11} /></CopyControl> : <>{children}</>;
}

function CodeText({ text, language }: { text: string; language?: string }) {
  const highlighter = useHighlighter();
  const html = useMemo(() => {
    const known = language && highlighter?.languageOf(language);
    return known ? highlighter!.highlightLines(text.replace(/\n$/, ""), known).join("\n") : undefined;
  }, [highlighter, language, text]);
  return html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>;
}

const markdownComponents: Components = {
  input: ({ type, checked }) => type === "checkbox" ? <input type="checkbox" checked={checked === true} disabled aria-label="Task status" /> : null,
  table: ({ children }) => <div className="omp-markdown-table"><table>{children}</table></div>,
  a: MarkdownLink,
  pre: ({ children }) => {
    const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : undefined;
    const text = typeof code?.children === "string" ? code.children : "";
    const language = /^language-([a-z0-9_+#.-]{1,30})$/i.exec(code?.className ?? "")?.[1];
    return <div className="omp-code-block">
      <div className="omp-code-header"><span>{language || "Code"}</span>
        {text && <CopyControl value={text} label="Copy code" className="omp-code-copy"><Clipboard size={12} /> Copy</CopyControl>}
      </div>
      <pre>{text ? <CodeText text={text} language={language} /> : children}</pre>
    </div>;
  },
};

export const OmpAnswerBody = memo(function OmpAnswerBody({ text, image, documentLink }: { text: string; image?: Components["img"];
  documentLink?: { resolve: (url: string) => string | undefined; open: (path: string) => void } }) {
  const media = !image && !!useContext(ShownContext);
  if (media) image = AnswerMedia;
  if (!text.trim()) return null;
  const components: Components = { ...markdownComponents, ...(image && { img: image }), ...(documentLink && {
    a: (props: { href?: string; children?: ReactNode }) => {
      const destination = props.href && documentLink.resolve(props.href);
      return destination ? <button type="button" className="omp-inline-source" onClick={() => documentLink.open(destination)}>{props.children}</button>
        : <MarkdownLink {...props} />;
    },
  }) };
  return <div className="message-content omp-native-response">
    <Suspense fallback={<p>{text}</p>}><Markdown skipHtml allowedElements={image ? [...elements, "img"] : elements} unwrapDisallowed components={components}
      urlTransform={(url, key) => media && key === "src" && url.startsWith("/") || parseRyoniChatLink(url) || ompSourceUrl(url) || documentLink?.resolve(url) ? url : ""}>{text}</Markdown></Suspense>
  </div>;
});

function LiveReasoning({ text, thinking }: { text: string; thinking: boolean }) {
  const excerpt = text.replace(/(?:^|\n)#{1,6}\s+|[*_`]+/g, "").replace(/\s+/g, " ").trim();
  const preview = excerpt.length > 112 ? "…" + excerpt.slice(-112).replace(/^\S+\s+/, "") : excerpt;
  return <details className="omp-live-reasoning" data-thinking={thinking || undefined}>
    <summary><ChevronRight size={12} /><span className={thinking ? "text-live" : undefined}>{thinking ? "Thinking" : "Reasoning"}</span>{preview && <small>{preview}</small>}</summary>
    <div className="omp-live-thoughts">{text}</div>
  </details>;
}

function OrderedLiveResponse({ parts, thinking, writing, name, mark, chatId }: {
  parts: OmpOutputPart[]; thinking: boolean; writing: boolean; name: string; mark?: React.ReactNode; chatId?: string;
}) {
  const groups: ({ key: string; output: Exclude<OmpOutputPart, { kind: "prompt" }>[] }
    | { key: string; message: OmpTranscriptMessage })[] = [];
  for (const part of parts) {
    if (part.kind === "prompt") {
      if (chatId) groups.push({ key: part.id, message: part.message });
    } else {
      if (part.kind !== "activity" && !part.text) continue;
      const latest = groups.at(-1);
      if (latest && "output" in latest) latest.output.push(part);
      else groups.push({ key: part.id, output: [part] });
    }
  }
  return <>{groups.map(group => {
    if ("message" in group) {
      const { message } = group;
      return <div className="user-message" key={group.key}><div className="user-bubble" id={message.promptId ? `prompt-${message.promptId}` : undefined}>
        <SentReferences references={message.references} /><SentChatImages images={message.images} chatId={chatId} />{message.text && <PromptText text={message.text} />}
      </div><PromptActions at={message.at} text={message.text} reference={chatId && message.promptId
        ? { kind: "omp", id: chatId, prompt: message.promptId } : undefined} /></div>;
    }
    const ordered = group.output;
    return <article className="bot-message omp-live-response" data-writing={writing && group === groups.at(-1) || undefined} key={group.key} aria-label={`Live ${name} response`}>
      {mark}
      <div className="message-body">{mark && <div className="message-meta"><strong>{name}</strong></div>}
        <OrderedResponseBody ordered={ordered} thinking={thinking && group === groups.at(-1)} chatId={chatId} />
      </div>
    </article>;
  })}</>;
}

function OrderedResponseBody({ ordered, thinking = false, chatId }: {
  ordered: Exclude<OmpOutputPart, { kind: "prompt" }>[]; thinking?: boolean; chatId?: string;
}) {
  let previousReasoning: string | undefined;
  return <>{ordered.map((part, index) => {
    if (part.kind === "text") previousReasoning = undefined;
    if (part.kind === "thinking") {
      if (previousReasoning === part.text && !(thinking && index === ordered.length - 1)) return null;
      previousReasoning = part.text;
    }
    if (part.kind === "text") return <OmpAnswerBody key={part.id} text={part.text} />;
    if (part.kind === "thinking") return <LiveReasoning key={part.id} text={part.text}
      thinking={thinking && index === ordered.length - 1} />;
    if (part.kind !== "activity" || ordered[index - 1]?.kind === "activity") return null;
    const activity: OmpActivity[] = [];
    for (let i = index; i < ordered.length; i++) {
      const step = ordered[i];
      if (step.kind !== "activity") break;
      activity.push(step.activity);
    }
    return <OmpActivityGroup key={part.id} items={activity} chatId={chatId} />;
  })}</>;
}

export function OmpSavedResponse({ message, chatId }: { message: OmpTranscriptMessage; chatId: string }) {
  if (!message.sequence) return <><OmpActivityGroup items={message.activity} chatId={chatId} />
    {message.text && <OmpAnswerBody text={message.text} />}</>;
  const ordered = message.sequence.flatMap<Exclude<OmpOutputPart, { kind: "prompt" }>>((part, index) => {
    if (part.kind === "text") return [{ id: `${message.id}:text:${index}`, ...part }];
    const activity = message.activity?.find(row => row.id === part.id);
    return activity ? [{ ...part, activity }] : [];
  });
  return <OrderedResponseBody ordered={ordered} chatId={chatId} />;
}

export function OmpLiveResponse({ output, name = "OMP", mark, chatId }: {
  output: OmpLiveState; name?: string; mark?: React.ReactNode; chatId?: string;
}) {
  const rows = output.streamActivity ?? [];
  const thinking = rows.some(row => row.kind === "reasoning" && row.state === "running");
  if (output.streamParts?.length) return <OrderedLiveResponse parts={output.streamParts} thinking={thinking} writing={!!output.writing} name={name} mark={mark} chatId={chatId} />;
  const activity = rows.filter(row => row.kind !== "reasoning").flatMap(row => {
    const agents = row.children?.filter(child => child.kind === "subagent");
    return (row.name === "task" || row.name === "spawn_agent") && agents?.length ? agents : [row];
  });
  const trace = output.streamThinking?.trim();
  if (!trace && !activity.length && !output.stream) return null;
  return <article className="bot-message omp-live-response" data-writing={output.writing || undefined} aria-label={`Live ${name} response`}>
    {mark}
    <div className="message-body">
      {mark && <div className="message-meta"><strong>{name}</strong></div>}
      {trace && <LiveReasoning text={trace} thinking={thinking} />}
      <OmpActivityGroup items={activity} chatId={chatId} />
      {output.stream && <OmpAnswerBody text={output.stream} />}
    </div>
  </article>;
}
