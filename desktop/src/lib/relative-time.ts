const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const week = 7 * 24 * 60 * 60_000;

export function ago(at: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return now - at < week ? `${Math.floor(minutes / 1440)}d` : day.format(at);
}

export function clock(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}

/** When the engine read a page. A price and a fact go stale, so a card says how old it is. */
export function readWhen(at?: string, now = Date.now()) {
  const when = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(when)) return "";
  const since = ago(when, now);
  return since === "Now" ? "Just read" : now - when < week ? `Read ${since} ago` : `Read ${since}`;
}

/** A date a page states for itself ("2024-12" or "2024-12-05") as "Dec 2024" or "Dec 5, 2024". */
export function pageDated(value?: string) {
  const hit = value && /^(\d{4})-(\d{2})(?:-(\d{2}))?$/u.exec(value);
  if (!hit) return "";
  const at = new Date(Date.UTC(+hit[1], +hit[2] - 1, +(hit[3] ?? 1)));
  return new Intl.DateTimeFormat("en", { timeZone: "UTC", year: "numeric", month: "short", ...(hit[3] && { day: "numeric" }) }).format(at);
}
