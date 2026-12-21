import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { ChatImageRef } from "../../../../desktop/src/chat-images-api";
import { credentialInLink } from "../../../../desktop/src/chat/transcript-api";
import { maskSecrets, secretLike } from "../../secret-mask";
import { list, record, text } from "../adapter";
import {
  amount, currencyCode, enrichTimeout, listingImage, listingKey, pageFacts, pageKey, publicUrl, readPage,
  rememberListing, requestPage, type ListingImages, type ListingKeys, type PageRequest, type SiteIcons,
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
 * The address show_picks may read for a pick: only a page this session's web_search named, and then
 * without its query or fragment. The link itself was already refused if it held a credential.
 */
function readable(url: string, listed: ListingKeys) {
  const target = pageKey(url);
  return listed.has(target) ? target : undefined;
}

const score = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 5 ? Math.round(value * 10) / 10 : undefined;

export function showPicksTool(request: PageRequest = requestPage, seen: ListingImages = new Map(),
  listed: ListingKeys = new Set(), icons: SiteIcons = new Map()): ToolDefinition {
  return {
    name: "show_picks", label: "Show picks",
    description: "Show the products or places you recommend as cards above your answer, with price, rating, reason and picture. Read-only. The user reads the cards, so your answer should compare them in two or three sentences instead of listing them again.",
    parameters: { type: "object", required: ["title", "items"], properties: {
      title: { type: "string", minLength: 3, maxLength: 90, description: "Short heading for the cards, e.g. “Mechanical keyboards under $100”." },
      items: { type: "array", minItems: 2, maxItems: 8, description: "The picks, best first.", items: {
        type: "object", required: ["name", "url", "why"], properties: {
          name: { type: "string", minLength: 1, maxLength: 120, description: "Product or place name." },
          url: { type: "string", minLength: 8, maxLength: 2000, description: "The page for this pick, exactly as web_search returned it. Ryoni only reads a picture or a price for a link the search named." },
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
        if (!name || !why || !link || maskSecrets(link.href) !== link.href || credentialInLink(link)) return [];
        return [{ name, url: link.href, why,
          ...(badge && { badge }),
          ...(cost !== undefined && { price: cost, priceSource: "model", ...(currencyCode(row.currency) && { currency: currencyCode(row.currency) }) }),
          ...(rating !== undefined && { rating }) }];
      });
      if (found.length < fewestPicks) throw new Error("Give 2 to 8 picks, each with a name, a public http or https link and one reason.");
      await Promise.all(found.map(async pick => {
        const icon = icons.get(new URL(pick.url).hostname);
        if (icon) pick.favicon = icon;
        const cached = seen.get(listingKey(pick.url));
        if (cached) { pick.image = cached; return; }
        const read = readable(pick.url, listed);
        if (!read) return;
        // One budget per pick, so a stalled shop page cannot hold up the rest of the cards.
        const per = AbortSignal.any([stop, AbortSignal.timeout(enrichTimeout)]);
        try {
          const page = await readPage(request, read, per);
          if (!page) return;
          const facts = pageFacts(page.html);
          // A price read off the page is the one to show. The model's is a memory of one.
          const cost = amount(facts.price);
          if (cost !== undefined) {
            pick.price = cost;
            pick.priceSource = page.url.hostname;
            const currency = currencyCode(facts.currency);
            if (currency) pick.currency = currency; else delete pick.currency;
          }
          const image = await listingImage(request, facts.image, page.url, `Pick image for ${page.url.hostname}`, per).catch(() => undefined);
          if (image) { pick.image = image; rememberListing(seen, pick.url, image); }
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
