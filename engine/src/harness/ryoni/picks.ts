import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { ChatImageRef } from "../../../../desktop/src/chat-images-api";
import { credentialInLink } from "../../../../desktop/src/chat/transcript-api";
import { maskSecrets, secretLike } from "../../secret-mask";
import { list, record, text } from "../adapter";
import { readTarget } from "./read";
import {
  amount, currencyCode, enrichTimeout, factsFor, listingImage, listingKey, pageFacts, publicUrl, readPage,
  rememberRead, requestPage, PageRegistry, type PageFact, type PageRequest, type ReadFacts,
} from "./web";

// Search answers are mostly articles, so the model names the actual products here and Ryoni draws
// them as cards over the answer. Only a page this session's web_search handed out is read for a
// picture or a price, so a line of text on some page cannot make the engine fetch where it is told.
// A pick that is not one of those pages still stands as a card, built from the model's own fields.
export interface ListedPick {
  name: string;
  url: string;
  why: string;
  price?: number;
  /** Where the price came from: "model" for one nobody checked, otherwise the page's host. */
  priceSource?: string;
  /** When that page was read, ISO 8601. A price goes stale, so the card says how old it is. */
  readAt?: string;
  currency?: string;
  rating?: number;
  badge?: string;
  image?: ChatImageRef;
  /** The site's own icon, when an earlier search in this session cached one for that host. */
  favicon?: ChatImageRef;
}

const fewestPicks = 2, mostPicks = 8;

/** Short card copy. Text that reads like a credential is refused instead of shipped half masked. */
function words(value: unknown, limit: number) {
  if (typeof value !== "string" || value.length > 2000) return "";
  const line = value.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!line || maskSecrets(line) !== line || secretLike.test(line)) return "";
  return line.length > limit ? `${line.slice(0, limit - 1).trimEnd()}…` : line;
}

/**
 * A page price belongs on a pick card when the page is plausibly that product's page: one pick cites
 * it, and it prices a single product or names this one. Search answers are mostly articles, and the
 * first offer in an article is not every pick's price.
 */
function pagePriceWins(pick: ListedPick, facts: { products?: number; product?: string }, citedAlone: boolean) {
  if (!citedAlone) return false;
  const named = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
  const mine = named(pick.name), theirs = facts.product ? named(facts.product) : "";
  return facts.products === 1 || (!!theirs && (!!mine && (theirs.includes(mine) || mine.includes(theirs))));
}

/** Move a price the page itself listed onto the card, and say which host listed it. */
function takePrice(pick: ListedPick, facts: PageFact) {
  if (facts.price === undefined) return;
  pick.price = facts.price;
  pick.priceSource = facts.host;
  if (facts.readAt) pick.readAt = facts.readAt;
  const currency = currencyCode(facts.currency);
  if (currency) pick.currency = currency; else delete pick.currency;
}

const score = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 5 ? Math.round(value * 10) / 10 : undefined;

export function showPicksTool(request: PageRequest = requestPage, seen: ReadFacts = new Map(),
  pages = new PageRegistry()): ToolDefinition {
  return {
    name: "show_picks", label: "Show picks",
    description: "Show the products or places you recommend as cards above your answer, with price, rating, reason and picture. Read-only. The user reads the cards, so your answer should compare them in two or three sentences instead of listing them again.",
    parameters: { type: "object", required: ["title", "items"], properties: {
      title: { type: "string", minLength: 3, maxLength: 90, description: "Short heading for the cards, e.g. “Mechanical keyboards under $100”." },
      items: { type: "array", minItems: 2, maxItems: 8, description: "The picks, best first.", items: {
        type: "object", required: ["name", "url", "why"], properties: {
          name: { type: "string", minLength: 1, maxLength: 120, description: "Product or place name." },
          url: { type: "string", minLength: 8, maxLength: 2000, description: "The page for this pick, exactly as web_search or web_read returned it. Ryoni only reads a picture or a price for a page the search named or this chat already read." },
          price: { type: "number", exclusiveMinimum: 0, maximum: 1000000000, description: "What it costs, when you know it." },
          currency: { type: "string", pattern: "^[A-Za-z]{3}$", description: "ISO 4217 code for the price, e.g. USD." },
          rating: { type: "number", minimum: 0, maximum: 5, description: "Out of five, when one is listed." },
          why: { type: "string", minLength: 4, maxLength: 220, description: "One short sentence on why this one made the list." },
          badge: { type: "string", maxLength: 28, description: "A short label, e.g. “Best value”." },
        } } },
    } },
    async execute(_id, input, signal) {
      const stop = signal ?? new AbortController().signal;
      stop.throwIfAborted();
      const { title, items } = record(input);
      const heading = words(title, 90);
      if (!heading) throw new Error("Give the picks a short title.");
      const found: ListedPick[] = list(items).slice(0, mostPicks).flatMap(item => {
        const row = record(item), name = words(row.name, 120), why = words(row.why, 220), badge = words(row.badge, 28);
        const link = typeof row.url === "string" ? publicUrl(row.url.trim()) : undefined;
        const cost = amount(row.price), rating = score(row.rating);
        if (!name || !why || !link || !readTarget(link.href) || credentialInLink(link)) return [];
        return [{ name, url: link.href, why,
          ...(badge && { badge }),
          ...(cost !== undefined && { price: cost, priceSource: "model", ...(currencyCode(row.currency) && { currency: currencyCode(row.currency) }) }),
          ...(rating !== undefined && { rating }) }];
      });
      if (found.length < fewestPicks) throw new Error("Give 2 to 8 picks, each with a name, a public http or https link and one reason.");
      // One address per pick: the search's own when it named the page, the model's otherwise. Two picks
      // that cite one article share a page, and that page has no single product price.
      const rows = found.map(pick => ({ pick, at: listingKey(pages.readable(pick.url) ?? pick.url) }));
      const cited = new Map<string, number>();
      for (const { at } of rows) cited.set(at, (cited.get(at) ?? 0) + 1);
      await Promise.all(rows.map(async ({ pick, at }) => {
        const shared = (cited.get(at) ?? 0) > 1;
        const known = factsFor(seen, at);
        if (known.image) pick.image = known.image;
        if (known.favicon) pick.favicon = known.favicon;
        if (known.price !== undefined && (pick.price === undefined || pagePriceWins(pick, known, !shared))) takePrice(pick, known);
        // A picture and a price are all a card reads a page for.
        const read = pages.readable(pick.url);
        if (!read || (pick.image && pick.price !== undefined)) return;
        // One budget per pick, so a stalled shop page cannot hold up the rest of the cards.
        const per = AbortSignal.any([stop, AbortSignal.timeout(enrichTimeout)]);
        try {
          const page = await readPage(request, read, per);
          if (!page || !("html" in page)) return;
          const facts = pageFacts(page.html);
          // A price read off the page is the one to show. The model's is a memory of one.
          const cost = amount(facts.price), known: PageFact = { host: page.url.hostname, readAt: new Date().toISOString(),
            ...(facts.products !== undefined && { products: facts.products }), ...(facts.product && { product: facts.product }) };
          if (cost !== undefined) { known.price = cost; const currency = currencyCode(facts.currency); if (currency) known.currency = currency; }
          const image = await listingImage(request, facts.image, page.url, `Pick image for ${page.url.hostname}`, per).catch(() => undefined);
          if (image) { pick.image = image; known.image = image; }
          if (cost !== undefined && (pick.price === undefined || pagePriceWins(pick, known, !shared))) takePrice(pick, known);
          rememberRead(seen, at, known);
        } catch { /* A page that will not answer leaves this card without a picture. */ }
      }));
      stop.throwIfAborted();
      return {
        content: text(`Showing ${found.length} picks for “${heading}”. Each card already shows its name, price and reason, so write two or three sentences that compare them. Do not list the picks again and do not repeat their prices.`),
        details: { title: heading, picks: found },
      };
    },
  };
}
