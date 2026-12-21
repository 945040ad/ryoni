import type { Message } from "../model";
import type { ChatImageRef } from "../chat-images-api";
import type { ShownMedia } from "../shown-media-api";

export type OmpActivityState = "running" | "complete" | "error" | "cancelled";

export interface OmpSource {
  url: string;
  title: string;
  snippet?: string;
  /** og:site_name, when the page gave one. */
  site?: string;
  /** Cached in the engine, so a result page is never hotlinked from the chat. */
  image?: ChatImageRef;
  favicon?: ChatImageRef;
  price?: number;
  currency?: string;
  rating?: number;
  /** When the engine last read this page, ISO 8601. */
  readAt?: string;
  /** The page a price was read off, when it is not the address the search returned. */
  priceUrl?: string;
}

/** One card of the answer itself, not a source behind it. */
export interface OmpPick {
  name: string;
  /** Why this one made the list. A card without a reason is not a recommendation. */
  why: string;
  /** Missing when the page is not one the chat may open. The card still shows. */
  url?: string;
  price?: number;
  /** How the price on the card is known: "model" when only the model gave one, else the page's host. */
  priceSource?: string;
  /** When the engine read that price, ISO 8601. The same provenance a page card carries. */
  readAt?: string;
  currency?: string;
  rating?: number;
  badge?: string;
  /** Cached in the engine, so a shop page is never hotlinked from the chat. */
  image?: ChatImageRef;
  /** The site's own mark, shown on a short card that has no picture of its product. */
  favicon?: ChatImageRef;
}

/** One page an agent read, shown in the chat as a card. */
export interface OmpPage {
  url: string;
  title: string;
  site?: string;
  description?: string;
  price?: number;
  currency?: string;
  /** Cached in the engine, so the page is never hotlinked from the chat. */
  image?: ChatImageRef;
  favicon?: ChatImageRef;
  /** When the engine read this page, ISO 8601. */
  readAt?: string;
  /** The site refused automated reading, so the card offers to open it in the browser. */
  blocked?: boolean;
}

export interface ProwlReference {
  path: string;
  start?: number;
  end?: number;
}

export interface ProwlActivity {
  operation?: string;
  references?: ProwlReference[];
  more?: boolean;
  empty?: boolean;
  error?: string;
}

export interface OmpActivity {
  id: string;
  kind: "tool" | "subagent" | "reasoning";
  name: string;
  state: OmpActivityState;
  summary?: string;
  /** One line of the tool's own failure text, kept so a red row says why. */
  error?: string;
  provider?: string;
  startedAt?: number;
  endedAt?: number;
  mode?: "help" | "execute";
  sources?: OmpSource[];
  picks?: OmpPick[];
  page?: OmpPage;
  prowl?: ProwlActivity;
  visual?: "browser" | "computer" | "machine";
  images?: ChatImageRef[];
  shown?: ShownMedia;
  children?: OmpActivity[];
}

export type OmpOutputPart =
  | { id: string; kind: "text" | "thinking"; text: string }
  | { id: string; kind: "activity"; activity: OmpActivity }
  | { id: string; kind: "prompt"; message: OmpTranscriptMessage };

export interface OmpTranscriptMessage extends Message {
  activity?: OmpActivity[];
  sequence?: ({ kind: "text"; text: string } | { kind: "activity"; id: string })[];
  promptId?: string;
  /** When OMP finished writing the message. `at` is when it started. */
  endedAt?: number;
}

// The token shapes count only at the start of a path or query part, so a product slug such as
// /standing-desk-electric-height-adjustable stays a link. A `password=` pair is refused wherever it sits.
const secretPath = /(?:secret|password|token|api[_ -]?key|authorization)["']?\s*[:=]\s*\S+|\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w_]{12,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]+)|-----BEGIN/i;

/**
 * One path segment at a time. A part of 32 or more characters is never a word, and a long one that
 * mixes digits with both cases reads like base64 or hex. Words joined by hyphens or underscores are a
 * slug however long the segment gets, and a whole segment of 65+ still has to look like words.
 */
function tokenRun(pathname: string) {
  for (const segment of pathname.split("/")) {
    for (const part of segment.split(/[-_]+/u)) {
      if (part.length >= 32 || part.length >= 20 && /\d/u.test(part) && /[a-z]/u.test(part) && /[A-Z]/u.test(part)) return true;
    }
  }
  for (const { 0: run } of pathname.matchAll(/[A-Za-z0-9_%=-]{65,}/gu)) {
    const parts = run.split(/[-_]+/u).filter(Boolean);
    const words = parts.filter(part => /^[a-z]{2,}$/iu.test(part)).length;
    const letters = run.replace(/[^A-Za-z]/gu, "").length, upper = run.replace(/[^A-Z]/gu, "").length;
    if (words < 3 || words < parts.length * 0.6 || letters < run.length * 0.5 || upper > letters * 0.6) return true;
  }
  return false;
}

/**
 * A link that carries a credential, so the transcript hides it and the engine never fetches it. The whole
 * address is read for a `password=` pair or a key shape; the random-run test looks at the path alone, so a
 * long tracking parameter cannot hide behind it. An ordinary product slug is neither.
 */
export function credentialInLink(href: string | URL, path = typeof href === "string" ? href : href.pathname) {
  const address = typeof href === "string" ? href : href.href;
  return secretPath.test(address) || tokenRun(path);
}

function browserLink(value: unknown, preview: boolean) {
  if (typeof value !== "string" || value.length > 2500) return undefined;
  try {
    const url = new URL(value);
    const local = preview && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((!local && url.protocol !== "https:") || url.username || url.password || credentialInLink(url.pathname)) return undefined;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return undefined; }
}

export const ompSourceUrl = (value: unknown) => browserLink(value, false);
/** Loopback development servers open only when a reader clicks a chat link. */
export const chatBrowserUrl = (value: unknown) => browserLink(value, true);

/** Only the project file viewer opens these. The engine also checks the resolved path on disk. */
export function projectCitation(value?: string, cwd?: string) {
  if (!value || value.length > 4096) return;
  let path: string;
  try { path = decodeURIComponent(value); } catch { return; }
  if (cwd && path.startsWith(cwd + "/")) path = path.slice(cwd.length + 1);
  path = path.replace(/^\.\//, "");
  const anchor = /(?::|#L)([1-9]\d{0,7})(?:-L?\d+)?$/.exec(path);
  if (anchor) path = path.slice(0, anchor.index);
  if (!path || /[:?#\\\x00-\x1f]/.test(path) || path.split("/").some(part => !part || part === "." || part === "..")) return;
  return { path, line: anchor ? Number(anchor[1]) : undefined };
}
