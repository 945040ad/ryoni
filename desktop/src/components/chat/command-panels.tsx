import { CopyIcon as Copy, ArrowSquareOutIcon as ExternalLink } from "@phosphor-icons/react";
import { useState } from "react";
import type { Message } from "../../model";

export function copyableMessages(messages: Message[], kind?: string) {
  return messages.filter(message => message.role === "bot").slice(-30).reverse().flatMap(message => {
    if (kind === "code" || kind === "cmd") {
      const matches = [...message.text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```/gm)];
      return matches.filter(match => kind === "code" || /^(bash|sh|shell|zsh|fish)$/i.test(match[1].trim())).reverse()
        .map((match, index) => ({ id: `${message.id}/${index}`, text: match[2].trim() }));
    }
    if (kind === "link") {
      const urls = message.text.match(/https?:\/\/[^\s<>")\]]+/g) ?? [];
      return urls.reverse().map((text, index) => ({ id: `${message.id}/${index}`, text }));
    }
    return [{ id: message.id, text: message.text }];
  });
}

export function OmpCopyPanel({ messages, copy }: { messages: Message[]; copy: (text: string) => Promise<void> }) {
  const [kind, setKind] = useState("reply");
  const entries = copyableMessages(messages, kind);
  return <div className="omp-copy-panel">
    <div className="omp-popup-filters" aria-label="Choose what to copy">
      {[["reply", "Replies"], ["code", "Code"], ["cmd", "Shell snippets"], ["link", "Links"]].map(([id, label]) =>
        <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}
    </div>
    {!entries.length && <p>No matching content in this chat.</p>}
    {entries.map(entry => <button className="omp-copy-row" key={entry.id} type="button" onClick={() => void copy(entry.text)}>
      {kind === "link" ? <ExternalLink size={14} /> : <Copy size={14} />}<span>{entry.text}</span>
    </button>)}
  </div>;
}
