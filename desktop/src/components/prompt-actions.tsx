import { CheckIcon, CopyIcon, LinkSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";
import { parseRyoniChatLink, ryoniChatLink, type RyoniChatLink } from "../chat-links-api";
import { formatTime } from "../model";
import { Button } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import "./chat-reading.css";

const promptUris = /(ryoni:\/\/(?:chat\/[a-z0-9-]{6,90}|bot\/[a-z0-9:-]{1,90}\/[a-z0-9:-]{1,90})#prompt=[a-z0-9-]{1,128})/gi;

export function PromptText({ text }: { text: string }) {
  if (!/^> ?/m.test(text)) return <PromptLines text={text} />;
  const parts = text.split(/((?:^>.*(?:\n|$))+)/m).filter(part => part.trim());
  return <div className="prompt-lines">{parts.map((part, index) => part.startsWith(">")
    ? <blockquote key={index} className="prompt-quote">{part.trimEnd().replace(/^> ?/gm, "")}</blockquote> : <PromptLines key={index} text={part.trim()} />)}</div>;
}

function PromptLines({ text }: { text: string }) {
  return <p>{text.split(promptUris).map((part, index) => {
    if (index % 2 === 0) return part;
    const target = parseRyoniChatLink(part);
    return target ? <button key={index} type="button" className="prompt-reference"
      onClick={() => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: target }))}>{part}</button> : part;
  })}</p>;
}

export function PromptActions({ at, text, reference, children }: { at: number; text: string; reference?: RyoniChatLink; children?: ReactNode }) {
  const [feedback, setFeedback] = useState<{ action: string; ok: boolean }>();
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 1800);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function control(action: string, value: string, Icon: typeof CopyIcon) {
    const copied = feedback?.action === action && feedback.ok;
    const label = feedback?.action === action ? (copied ? "Copied" : "Could not copy") : action;
    return <Tooltip label={label} target={<Button type="button" size="icon-micro" variant="ghost-muted" aria-label={action}
      onClick={async () => {
        try { setFeedback({ action, ok: !!await window.ryoni?.copyText(value) }); }
        catch { setFeedback({ action, ok: false }); }
      }}>{copied ? <CheckIcon /> : <Icon />}</Button>} />;
  }

  return <div className="user-meta">
    {at > 0 && <time dateTime={new Date(at).toISOString()}>{formatTime(at)}</time>}
    {text && control("Copy prompt", text, CopyIcon)}
    {reference && control("Copy prompt link", ryoniChatLink(reference), LinkSimpleIcon)}
    {children}
    {feedback && <span className="sr-only" role="status">{feedback.ok ? "Copied to clipboard" : "Could not copy to clipboard"}</span>}
  </div>;
}
