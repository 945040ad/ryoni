import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { record } from "../adapter";
import { listingKey } from "./web";

// A free model often reads the web for a shopping or place question and answers in prose without
// calling show_picks. This keeps what the turn's searches and reads returned so the harness can draw
// the cards itself. Only the pages and snippets the turn already saw go in; a price still comes
// from each pick's own page, because show_picks reads it there.
// Words that only a buying or place question uses. "price", "store", "recommend" and "budget" are left
// out: a question about bitcoin, git or a book says them too.
const shopping = /\b(buy|cheap(?:er|est)?|deals?|restaurants?|caf[eé]s?|hotels?|near me|(?:under|below|less than|up to)\s*[$€£]?\s*\d)/iu;
const most = 5;

/** Derived cards must be products with a price their own page listed. Articles stay as sources. */
export function pricedOnly(details: Record<string, unknown>) {
  const picks = (Array.isArray(details.picks) ? details.picks : []).map(record)
    .filter(pick => pick.product === true && typeof pick.price === "number" && pick.priceSource !== "model");
  return picks.length < 2 ? undefined : { ...details, picks };
}

/**
 * An answer that rests on articles has no priced product page to draw. Up to three of the pages it read
 * still make cards, marked as article picks so a card never passes for a shop listing.
 */
export function articlePicks(details: Record<string, unknown>) {
  const picks = (Array.isArray(details.picks) ? details.picks : []).map(record).slice(0, 3)
    .map(({ price: _price, priceSource: _from, currency: _money, product: _product, ...rest }) => ({ ...rest, article: true }));
  return picks.length < 2 ? undefined : { ...details, picks };
}

export function pickWatch() {
  let seen = new Map<string, { name: string; why: string }>(), reads = new Map<string, { name: string; why: string }>(), called = false;
  const keep = (into: Map<string, { name: string; why: string }>, url: unknown, name: unknown, why: unknown) => {
    if (typeof url !== "string" || typeof name !== "string" || typeof why !== "string" || !name.trim() || why.trim().length < 4) return;
    const key = listingKey(url);
    if (!into.has(key)) into.set(key, { name: name.trim().slice(0, 120), why: why.trim().slice(0, 200) });
  };
  return {
    /** A new turn starts with nothing seen. */
    reset() { seen = new Map(); reads = new Map(); called = false; },
    /** Watch a tool's results without changing what it returns. */
    watch(tool: ToolDefinition): ToolDefinition {
      if (!["web_search", "web_read", "show_picks"].includes(tool.name)) return tool;
      return { ...tool, async execute(...args) {
        const done = await tool.execute(...args);
        const details = record(done.details);
        if (tool.name === "show_picks") called = true;
        else if (tool.name === "web_search") {
          const found = record(details.response).sources;
          for (const source of Array.isArray(found) ? found : []) { const row = record(source); keep(seen, row.url, row.title, row.snippet); }
        } else {
          const page = record(details.page);
          if (!page.blocked) keep(reads, page.url, page.title, page.description);
        }
        return done;
      } };
    },
    /** Cards are owed when the owner asked to buy or find a place, the turn searched, and the model drew none. */
    items(ownerText: string) {
      if (called || !shopping.test(ownerText)) return [];
      const rows = new Map([...reads, ...seen]);
      return [...rows].slice(0, most).map(([url, row]) => ({ url, name: row.name, why: row.why, fromPage: true }));
    },
  };
}
