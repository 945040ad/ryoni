import { ago } from "../../lib/relative-time";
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
  return source.image ? <small className="omp-source-seen">No price listed</small> : null;
}
