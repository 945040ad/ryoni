const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function ago(at: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return minutes < 10_080 ? `${Math.floor(minutes / 1440)}d` : day.format(at);
}

export function clock(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}

/** When the engine read a page. A price and a fact go stale, so a card says how old it is. */
export function readWhen(at?: string) {
  const when = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(when)) return "";
  const since = ago(when);
  return since === "Now" ? "Just read" : `Read ${since} ago`;
}
