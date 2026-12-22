import { ArrowElbowDownLeftIcon, ArrowsOutSimpleIcon, CheckIcon, CopyIcon, LinkSimpleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useHighlighter } from "../../lib/use-highlight";
import { Overlay } from "../../ui/overlay";
import { ReadingContext } from "../chat-reading";
import { foundPath } from "../../lib/found-path";
import { FileResultActions } from "./file-result-actions";

export function CopyControl({ value, children, className, label, link, describedBy }: { value: string; link?: boolean; children?: ReactNode;
  className: string; label: string; describedBy?: string }) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 1800);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    try {
      if (await window.ryoni?.copyText(value)) { setFeedback("Copied"); return; }
    } catch { /* The desktop clipboard may be unavailable. */ }
    setFeedback("Could not copy");
  }
  const Icon = !feedback ? (link ? LinkSimpleIcon : CopyIcon) : feedback === "Copied" ? CheckIcon : WarningCircleIcon;
  return <button type="button" className={className} onClick={() => void copy()} title={feedback || label} aria-label={label} aria-describedby={describedBy}>
    {children}<Icon size={14} aria-hidden="true" />
    {feedback && <span className="sr-only" role="status">{feedback}</span>}
  </button>;
}

export function MessageCode({ text, language }: { text: string; language?: string }) {
  const { wrapCode } = useContext(ReadingContext);
  const [wrap, setWrap] = useState<boolean>();
  const [open, setOpen] = useState(false);
  const wrapped = wrap ?? !!wrapCode;
  const highlighter = useHighlighter();
  const source = text.replace(/\n$/, "");
  const html = useMemo(() => {
    const known = language && highlighter?.languageOf(language);
    return known ? highlighter!.highlightLines(source, known).join("\n") : undefined;
  }, [highlighter, language, source]);
  const lines = useMemo(() => (source.match(/\n/g)?.length ?? 0) + 1, [source]);
  const large = lines > 8 || source.length > 180;
  const block = (expanded: boolean) => <div className="omp-code-block" data-wrap={wrapped || undefined} data-expanded={expanded || undefined}>
    <div className="omp-code-header">
      <span>{language || "Code"}{lines > 8 && <small> · {lines.toLocaleString()} lines</small>}</span>
      {large && !expanded && <button type="button" title="Expand code" aria-label="Expand code" onClick={() => setOpen(true)}>
        <ArrowsOutSimpleIcon size={15} />
      </button>}
      <button type="button" title="Wrap lines" aria-label="Wrap lines" aria-pressed={wrapped} onClick={() => setWrap(!wrapped)}>
        <ArrowElbowDownLeftIcon size={15} />
      </button>
      <CopyControl value={text} label="Copy code" className="omp-code-copy">Copy</CopyControl>
    </div>
    <pre tabIndex={large ? 0 : undefined}>{html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{source}</code>}</pre>
  </div>;
  const found = foundPath(source);
  return <>
    {block(false)}
    {found && <FileResultActions path={found} />}
    {open && <Overlay open title="Code viewer" close={() => setOpen(false)}>{block(true)}</Overlay>}
  </>;
}
