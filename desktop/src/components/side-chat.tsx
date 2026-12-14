import { ArrowUpIcon, CaretRightIcon, ChatsCircleIcon, SquareIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { readRecovery, writeRecovery } from "../chat-recovery";
import type { OmpQuestion, OmpQuestionTurn } from "../chat/chat-api";
import { Button } from "../ui/button";
import { withQuote } from "./chat-reading";
import { OmpAnswerBody } from "./chat/transcript";
import { PromptText } from "./prompt-actions";

const statuses: Partial<Record<OmpQuestionTurn["status"], string>> = {
  error: "OMP could not answer this question.", cancelled: "Stopped", interrupted: "Interrupted",
};

export const latestTurn = (question: OmpQuestion) => question.followUps?.at(-1) ?? question;

/** A question beside the chat. Closing its tab puts it away; it stays under “Earlier side chats”. */
export function SideChat({ chatId, question, questions, connected, active, pending, seed, seeded, ask, stop, open }: {
  chatId: string; question?: OmpQuestion; questions: OmpQuestion[]; connected: boolean; active: boolean; pending?: string; seed?: string; seeded: () => void;
  ask: (text: string, follow?: string) => Promise<boolean>; stop: (id: string) => void; open: (question: OmpQuestion) => void;
}) {
  const key = `side.omp-${chatId}:q`;
  const id = question?.id ?? "new";
  const [text, setText] = useState(() => {
    try { const saved = JSON.parse(readRecovery(key) ?? "null"); return saved?.id === id ? String(saved.text) : ""; } catch { return ""; }
  });
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const turns = question ? [question, ...(question.followUps ?? [])] : [];
  const running = !!question && latestTurn(question).status === "running";
  const elsewhere = !running && questions.some(item => latestTurn(item).status === "running");
  useLayoutEffect(() => { if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight; });
  useEffect(() => { if (active) input.current?.focus(); }, [active, id]);
  function edit(value: string) {
    setText(value);
    writeRecovery(key, value ? JSON.stringify({ id, text: value }) : null);
  }
  const plant = useEffectEvent((quote: string) => { edit(withQuote(text, quote)); seeded(); input.current?.focus(); });
  useEffect(() => { if (seed) plant(seed); }, [seed]);
  async function send() {
    const value = text.trim();
    if (!value || pending || running || elsewhere || !connected) return;
    follow.current = true;
    edit("");
    if (!await ask(value, question?.id)) edit(value);
  }
  return <section className="side-chat" aria-label="Side chat">
    <div className="side-log" ref={log} onScroll={event => {
      const node = event.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
    }}>
      {!turns.length && !pending && <div className="side-intro">
        <ChatsCircleIcon size={22} />
        <h3>Ask on the side</h3>
        <p>OMP reads this chat and answers here. The main conversation keeps going and never sees it.</p>
        {!!questions.length && <div className="side-earlier"><h4>Earlier side chats</h4>
          {questions.map(item => <button type="button" key={item.id} onClick={() => open(item)}><span>{item.question}</span><CaretRightIcon size={12} /></button>)}
        </div>}
      </div>}
      {turns.map((turn, index) => <div className="side-turn" key={index}>
        <div className="user-bubble"><PromptText text={turn.question} /></div>
        {turn.answer && <OmpAnswerBody text={turn.answer} />}
        {turn.status === "running" && !turn.answer && <p className="side-status" data-live role="status">Thinking</p>}
        {statuses[turn.status] && <p className="side-status">{statuses[turn.status]}</p>}
      </div>)}
      {pending && <div className="side-turn"><div className="user-bubble"><PromptText text={pending} /></div><p className="side-status" data-live role="status">Thinking</p></div>}
    </div>
    <form className="side-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      <textarea ref={input} rows={1} value={text} maxLength={12000} aria-label="Side question" placeholder={turns.length ? "Ask a follow-up" : "Ask about this chat"}
        onChange={event => edit(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
        }} />
      {running ? <Button type="button" size="icon-sm-pill" variant="outline" aria-label="Stop this answer" title="Stop" onClick={() => stop(question!.id)}><SquareIcon weight="fill" /></Button>
        : <Button type="submit" size="icon-sm-pill" aria-label="Send side question" title={elsewhere ? "Another side chat is still answering" : "Send"}
          disabled={!text.trim() || !!pending || elsewhere || !connected}><ArrowUpIcon /></Button>}
    </form>
  </section>;
}
