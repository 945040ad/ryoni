import { type ReactNode } from "react";
import { ago, readWhen } from "../../lib/relative-time";
import type { OmpSource } from "../../chat/transcript-api";
import "./source-facts.css";

const host = (url?: string) => {
  try { return url ? new URL(url).hostname.replace(/^www\./u, "") : undefined; } catch { return undefined; }
};

/** ago() counts up to a date, which needs no "ago" after it. */
const when = (at: number) => {
  const short = ago(at);
  return short === "Now" ? "just now" : /\d[smhd]$/.test(short) ? `${short} ago` : `on ${short}`;
};

/** Where a price was read off and when, so a listing can be checked instead of trusted. */
export function SourceSeen({ source }: { source: OmpSource }) {
  if (source.price !== undefined) {
    const seen = source.readAt ? Date.parse(source.readAt) : NaN, from = host(source.priceUrl ?? source.url);
    return Number.isFinite(seen) && from ? <small className="omp-source-seen">Price seen on {from} · {when(seen)}</small> : null;
  }
  // Only a page that sells something owes the owner a missing price. A release note gets its date.
  if (source.listing) return <small className="omp-source-seen">No price listed</small>;
  const seen = source.readAt ? readWhen(source.readAt) : "";
  return seen ? <small className="omp-source-seen">{seen}</small> : null;
}

// A search snippet is the site's own text, and sites write emphasis with asterisks. Left as it came,
// the card reads "we recommend the **Sony WH-CH720N**", which looks like a bug in our rendering.
const inline = /(\*\*|__)(?=\S)([\s\S]*?\S)\1|(?<![*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])|`([^`\n]+)`/g;

/** The inline markdown a result snippet carries: bold, italic and code, nothing else. */
export function SourceSnippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0, n = 0;
  for (const hit of text.matchAll(inline)) {
    if (hit.index === undefined) continue;
    const body = hit[2] ?? hit[3] ?? hit[4];
    if (!body) continue;
    parts.push(text.slice(last, hit.index));
    parts.push(hit[4] ? <code key={n}>{body}</code> : hit[1] ? <strong key={n}>{body}</strong> : <em key={n}>{body}</em>);
    last = hit.index + hit[0].length;
    n += 1;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
