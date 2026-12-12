import { ArrowLeftIcon, ArrowUpIcon, CaretUpIcon, ChatCenteredTextIcon, StopIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { providerName } from "../model";
import type { OmpLiveState, OmpSubagent } from "../omp-chat-api";
import type { OmpTranscriptMessage } from "../omp-transcript-api";
import { Button } from "../ui/button";
import { ProviderMark } from "../ui/provider-mark";
import { agentLabel, runningAgent } from "./omp-agent-context";
import { OmpLiveResponse, OmpSavedResponse } from "./omp-transcript";
import { SentChatImages, TranscriptImageAgent } from "./chat-images";

export function AgentTranscript({ agent, chatId, call, back, close, review }: {
  agent: OmpSubagent; chatId: string; call: EngineCall; back: () => void; close: () => void; review: () => void;
}) {
  const [recent, setRecent] = useState<OmpTranscriptMessage[]>();
  const [older, setOlder] = useState<OmpTranscriptMessage[]>([]);
  const [more, setMore] = useState(false);
  const [stream, setStream] = useState<OmpLiveState>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const previousHeight = useRef(0);
  const running = runningAgent(agent.status);
  const agentId = agent.id;
  const request = { op: "omp-chat-subagents", chatId, agentId } as const;

  useEffect(() => {
    let live = true;
    let timer = 0;
    async function read() {
      if (!document.hidden) {
        const result = await call({ op: "omp-chat-subagents", chatId, agentId });
        if (!live) return;
        if (result?.ompSubagentMessages) {
          const page = result.ompSubagentMessages;
          // A running agent can add a turn while the reader is on an older page.
          setRecent(previous => !older.length || !previous ? page :
            [...new Map([...previous, ...page].map(message => [message.id, message])).values()]);
          if (!older.length) setMore(!!result.ompSubagentEarlier);
          setStream(result.ompSubagentLive);
        } else if (!result?.ompSubagentsPending && !running) setError("The saved conversation is unavailable.");
      }
      if (live && (running || document.hidden)) timer = window.setTimeout(read, 720);
    }
    void read();
    return () => { live = false; window.clearTimeout(timer); };
  }, [call, chatId, agentId, running, older.length]);

  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node) return;
    if (previousHeight.current) {
      node.scrollTop += node.scrollHeight - previousHeight.current;
      previousHeight.current = 0;
    } else if (follow.current) node.scrollTop = node.scrollHeight;
  }, [older, recent, stream]);

  async function earlier() {
    setWaiting(true);
    try {
      const result = await call({ ...request, before: (older[0] ?? recent?.[0])?.id });
      if (!result?.ompSubagentMessages) return setError("Could not load earlier messages.");
      previousHeight.current = scroll.current?.scrollHeight ?? 0;
      setOlder([...result.ompSubagentMessages, ...older]);
      setMore(!!result.ompSubagentEarlier);
    } finally { setWaiting(false); }
  }

  async function control(action: "steer" | "cancel") {
    if (waiting || !running) return;
    setWaiting(true);
    setError("");
    try {
      const result = await call({ ...request, action, text: draft.trim() });
      if (!result?.ompSubagents) return setError("The agent could not receive that request.");
      setConfirmStop(false);
      if (action === "steer") setDraft("");
    } finally { setWaiting(false); }
  }
  const messages = [...new Map([...older, ...(recent ?? [])].map(message => [message.id, message])).values()];
  const model = agent.model ?? [...messages].reverse().find(message => message.model)?.model;
  const title = agentLabel(agent.name);
  return <aside id="omp-conversation-details" className="omp-child-panel" aria-label="Subagent transcript"
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); back(); } }}>
    <header className="omp-child-title">
      <Button size="icon-xs" variant="ghost-muted" aria-label="Back to subagents" onClick={back}><ArrowLeftIcon /></Button>
      <ProviderMark provider={model?.provider} size={18} />
      <div><h2>{title}</h2><small>{model ? providerName(model.provider) + " · " + model.id : "OMP subagent"}</small></div>
      <span data-live={running}>{running ? "Running" : agentLabel(agent.status)}</span>
      <Button size="icon-xs" variant="ghost-muted" aria-label="Close subagent transcript" onClick={close}><XIcon /></Button>
    </header>
    <TranscriptImageAgent.Provider value={agentId}>
    <div className="omp-child-log" ref={scroll} onScroll={event => {
      const node = event.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 44;
    }}>
      {more && <Button variant="ghost-muted" size="xs" disabled={waiting} onClick={() => void earlier()}><CaretUpIcon /> Earlier messages</Button>}
      {!more && agent.assignment && !messages.some(item => item.role === "user") && <p className="omp-child-prompt">{agent.assignment}</p>}
      {messages.map(message => message.role === "user" ? <div className="omp-child-prompt" key={message.id}>
        <SentChatImages images={message.images} chatId={chatId} />{message.text.replace(/^Complete assignment thoroughly:\s*/, "")}
      </div> : <article key={message.id}><OmpSavedResponse message={message} chatId={chatId} /></article>)}
      {running && stream && <OmpLiveResponse output={stream} name={title} mark={<ProviderMark provider={model?.provider} size={14} />} />}
      {running && !stream?.writing && !stream?.streamThinking && <p role="status" className="omp-child-activity"><i />{agent.activity || "Working"}</p>}
      {!running && !messages.length && !error && <p>{recent ? "No messages recorded." : "Loading conversation…"}</p>}
    </div>
    </TranscriptImageAgent.Provider>
    {error && <p role="alert">{error}</p>}
    {running && <form className="omp-child-input" onSubmit={event => { event.preventDefault(); if (draft.trim()) void control("steer"); }}>
      {confirmStop ? <>
        <span>Stop this agent?</span>
        <Button type="button" size="xs" variant="ghost-muted" onClick={() => setConfirmStop(false)}>Keep running</Button>
        <Button type="button" size="xs" disabled={waiting} onClick={() => void control("cancel")}>Stop</Button>
      </> : <>
        <input value={draft} onChange={event => setDraft(event.target.value)} placeholder={"Message " + title} aria-label="Message subagent" maxLength={12000} />
        <Button type="button" size="icon-xs" variant="ghost-muted" title="Stop subagent" aria-label="Stop subagent" onClick={() => setConfirmStop(true)}><StopIcon /></Button>
        <Button type="submit" size="icon-sm" aria-label="Send to subagent" disabled={waiting || !draft.trim()}><ArrowUpIcon /></Button>
      </>}
    </form>}
    {!running && <footer>
      <span>{[agent.toolCount !== undefined && `${agent.toolCount} ${agent.toolCount === 1 ? "tool" : "tools"}`, !!agent.tokens && `${agent.tokens.toLocaleString()} tokens`].filter(Boolean).join(" · ")}</span>
      <Button size="xs" variant="secondary" onClick={review} title="Draft a review request in the main conversation">
        <ChatCenteredTextIcon /> Review in chat
      </Button>
    </footer>}
  </aside>;
}
