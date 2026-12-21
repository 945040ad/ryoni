import { ArrowUpIcon, SquareIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { OniPreferences } from "../../electron/oni-helper.mjs";
import { modelLabel } from "../harness/pool-api";
import { BotPortrait } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { CopyControl } from "./chat/message-code";
import { OmpAnswerBody } from "./chat/transcript";
import { ShownContext } from "./shown-media";
import "./oni-question.css";

const prompts = [
  ["Explain", "Explain this in plain language."],
  ["Shorten", "Make this shorter while keeping the meaning."],
  ["Translate", "Translate this into " + (new Intl.DisplayNames(["en"], { type: "language" }).of(navigator.language) || "English") + "."],
];

/** An explicit, one-off question. The surrounding chat never becomes part of the request. */
export default function OniQuestion({ text, close, settings, insert }: {
  text: string; close: () => void; settings: () => void; insert: (answer: string) => void;
}) {
  const [prefs, setPrefs] = useState<OniPreferences>();
  const [selection, setSelection] = useState(() => text.slice(0, 8000));
  const [question, setQuestion] = useState(prompts[0][1]);
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<(() => void) | undefined>(undefined);
  const ember = prefs?.harness === "ryoni" && prefs.provider === "ember";
  const ready = prefs?.configured && prefs.enabled && (!ember || prefs.ember?.ready === true);
  useEffect(() => {
    let mounted = true;
    void window.ryoni?.oniHelper("preferences").then(reply => {
      if (!mounted) return;
      if (reply.preferences) setPrefs(reply.preferences);
      else setProblem("Set up Oni Helper to ask about this selection.");
    }).catch(() => { if (mounted) setProblem("Oni Helper is unavailable."); });
    return () => { mounted = false; request.current?.(); request.current = undefined; };
  }, []);

  function stop() {
    request.current?.();
    request.current = undefined;
    setPending(false);
  }
  function send() {
    if (!ready || !selection.trim() || !question.trim() || !window.ryoni || request.current) return;
    setProblem("");
    setAnswer("");
    setPending(true);
    const cancel = window.ryoni.askOni({ harness: prefs.harness, provider: prefs.provider, model: prefs.model, selection, question }, frame => {
      if (request.current !== cancel) return;
      if (frame?.delta) setAnswer(value => value + frame.delta);
      if (!frame || frame.error || frame.done) {
        if (!frame || frame.error) setProblem(frame?.error || "Check that Oni Helper is enabled and still uses this model.");
        stop();
      }
    });
    request.current = cancel;
  }
  const review = !answer && !pending;
  return <Overlay open title="Ask Oni" close={close}
    description={ready ? "Only the excerpt and your question go to Oni’s model. Your chat stays here." : undefined}
    footer={<>
      {pending ? <Button variant="outline" size="sm" onClick={stop}><SquareIcon weight="fill" /> Stop</Button>
        : answer ? <>
          <Button size="sm" variant="ghost-muted" onClick={() => { setAnswer(""); setProblem(""); }}>Edit question</Button>
          <CopyControl className="message-copy" label="Copy Oni’s reply" value={answer} />
          <Button size="sm" onClick={() => { insert(answer); close(); }}>Add to draft</Button>
        </> : ready ? <Button size="sm" disabled={!question.trim() || !selection.trim()} onClick={send}>Ask Oni <ArrowUpIcon /></Button>
          : <Button size="sm" variant="outline" onClick={() => { close(); settings(); }}>Oni Helper settings</Button>}
    </>}>
    <div className="oni-question">
      <div className="oni-question-owner">
        <BotPortrait character="crown" /><strong>Oni Helper</strong>
        <span>{ready ? modelLabel(prefs.provider, prefs.model) : prefs ? prefs.enabled ? (ember ? prefs.ember?.why || "Ember is unavailable" : "Choose a model") : "Off" : problem ? "Unavailable" : "Checking…"}</span>
      </div>
      {review ? <>
        <label className="field">Selected text
          <textarea rows={4} aria-label="Selected text for Oni" value={selection} onChange={event => setSelection(event.target.value)} maxLength={8000} />
        </label>
        {text.length > 8000 && <small>Started with the first 8,000 characters. Review the excerpt before sending.</small>}
        {ready && <>
          <div className="oni-question-prompts">
            {prompts.map(([label, prompt]) => <Button key={label} size="xs" variant="outline" aria-pressed={question === prompt} onClick={() => setQuestion(prompt)}>{label}</Button>)}
          </div>
          <label className="field">Question
            <textarea rows={2} maxLength={1000} value={question} aria-label="Question for Oni" onChange={event => setQuestion(event.target.value)} />
          </label>
        </>}
      </> : <>
        <p className="oni-question-sent">{question}</p>
        <div className="oni-question-result" aria-busy={pending}>
          <ShownContext value={undefined}><OmpAnswerBody text={answer} /></ShownContext>
          {pending && <small role="status" className="text-live">{answer ? "Writing…" : "Asking Oni…"}</small>}
        </div>
      </>}
      {problem && <p role="alert">{problem}</p>}
    </div>
  </Overlay>;
}
