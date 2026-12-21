import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { ChatImageRef } from "../../../../desktop/src/chat-images-api";
import { blockedPage } from "../../blocked-page";
import { isChatImageReference } from "../../chat-images";
import { maskSecrets } from "../../secret-mask";
import { record, text } from "../adapter";
import { htmlToText, readTarget } from "./read";
import {
  attribute, cachedImage, decodeEntities, enrichTimeout, factsFor, listingImage, PageRegistry, plainText, publicUrl,
  readPage, rememberRead, requestPage, searchBytes, searchTimeout, searchWords, tags, type PageRequest, type ReadFacts,
} from "./web";

const endpoint = "https://www.bing.com/images/async";
const mostResults = 35, mostPictures = 12, parallelThumbs = 6;
const mostOrigins = 500, fullBytes = 6 * 1024 * 1024;
const origins = new Map<string, { image: string; page: string }>();
const bingPage = (url: URL) => url.origin === "https://www.bing.com";
const bingThumb = (url: URL) => url.protocol === "https:" && /^(?:ts\d+\.mm\.bing\.net|tse\d+\.mm\.bing\.net|th\.bing\.com)$/u.test(url.hostname);

interface Picture {
  title: string;
  page: string;
  site: string;
  width?: number;
  height?: number;
}
interface BingPicture extends Picture { original: string; thumbnail: URL }

const dimension = (value?: string | null) => value && /^\d{1,5}$/u.test(value) && Number(value) >= 1 && Number(value) <= 20_000
  ? Number(value) : undefined;

function bingPicture(tag: string): BingPicture | undefined {
  if (!/^<a\s/iu.test(tag) || !attribute(tag, "class")?.split(/\s+/u).includes("iusc")) return;
  const meta = attribute(tag, "m");
  if (!meta) return;
  let data: Record<string, unknown>;
  try { data = record(JSON.parse(decodeEntities(meta))); } catch { return; }
  const title = typeof data.t === "string" ? plainText(data.t.replace(/[\ue000\ue001\p{Cf}\p{Cc}]/gu, ""), 160) : "";
  const page = readTarget(data.purl), original = readTarget(data.murl);
  const thumbnail = typeof data.turl === "string" ? publicUrl(data.turl) : undefined;
  if (!title || !page || !original || !thumbnail || !bingThumb(thumbnail) || page.href === original.href || page.href === thumbnail.href) return;
  const href = attribute(tag, "href");
  let dimensions: URLSearchParams | undefined;
  try { if (href) dimensions = new URL(decodeEntities(href), endpoint).searchParams; } catch { /* size is optional */ }
  const width = dimension(dimensions?.get("expw")), height = dimension(dimensions?.get("exph"));
  return { title: maskSecrets(title), page: page.href, site: page.hostname, original: original.href, thumbnail,
    ...(width && { width }), ...(height && { height }) };
}

export function parseBingImages(html: string, limit = mostResults): BingPicture[] {
  const cap = Number.isFinite(limit) ? Math.min(mostResults, Math.trunc(limit)) : mostResults;
  const results: BingPicture[] = [], seen = new Set<string>();
  for (const { tag } of tags(html, "a")) {
    if (results.length >= cap) break;
    const picture = bingPicture(tag);
    if (!picture || seen.has(picture.original)) continue;
    seen.add(picture.original);
    results.push(picture);
  }
  return results;
}

const unavailable = (reason: string) => new Error(`Image search is unavailable right now (${reason}). Say so in one sentence; do not open the browser.`);

const queryFiller = new Set("a an and for from me my of on some the to real find show image images picture pictures photo photos screenshot screenshots game wallpaper wallpapers".split(" "));
const terms = (value: string) => value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];

// Bing can return an ordinary results page for a different query. Check the named subject before
// downloading any picture, rather than filling the gallery with unrelated but valid images.
function forSubject(query: string, pictures: BingPicture[]) {
  const wanted = [...new Set(terms(query).filter(word => !queryFiller.has(word)))];
  const minimum = Math.min(wanted.length, 2);
  return pictures.filter(picture => {
    if (!minimum) return true;
    const clues = [picture.title, ...[picture.page, picture.original].map(href => {
      const { hostname, pathname } = new URL(href);
      return hostname + " " + decodeURIComponent(pathname);
    })];
    const found = new Set(terms(clues.join(" ")));
    return wanted.filter(word => found.has(word)).length >= minimum;
  });
}

async function searchBingImages(request: PageRequest, query: string, stop: AbortSignal) {
  const href = new URL(endpoint);
  href.search = new URLSearchParams({ q: query, first: "0", count: String(mostResults), mmasync: "1", adlt: "strict" }).toString();
  const page = await readPage(request, href.href, stop, searchBytes, bingPage).catch(() => undefined);
  stop.throwIfAborted();
  if (!page) throw unavailable("Bing did not return a page");
  if (!("html" in page)) throw unavailable(`Bing answered ${page.refused}`);
  const results = parseBingImages(page.html);
  const frames: string[] = [];
  for (const { tag } of tags(page.html, "iframe")) {
    const src = attribute(tag, "src");
    if (src) frames.push(decodeEntities(src));
    if (frames.length === 8) break;
  }
  // A query may itself contain the name of a challenge. Do not read it as page status.
  const address = new URL(page.url);
  address.searchParams.delete("q");
  const title = /<title\b[^>]{0,400}>([^<]{0,400})<\/title>/iu.exec(page.html)?.[1];
  if (blockedPage({ url: address.href, frames, ...(!results.length && { title, text: htmlToText(page.html, 1500) }) })) {
    throw unavailable("Bing answered 200 with a challenge");
  }
  return forSubject(query, results);
}

const bingThumbnail = (request: PageRequest, picture: BingPicture, signal: AbortSignal) =>
  listingImage(request, picture.thumbnail.href, picture.thumbnail, `Picture from ${picture.site}`, signal, bingThumb).catch(() => undefined);

const stockOrAd = /(?:^|\.)(?:shutterstock\.com|gettyimages\.com|istockphoto\.com|dreamstime\.com|alamy\.com|depositphotos\.com|stock\.adobe\.com|fotolia\.com|123rf\.com|bigstockphoto\.com|freepik\.com|pexels\.com|unsplash\.com|pixabay\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|bat\.bing\.com)$/iu;
const unwanted = (href: string) => {
  const { hostname, pathname } = new URL(href);
  const host = hostname.replace(/\.$/u, "");
  return stockOrAd.test(host) || (/(?:^|\.)bing\.com$/iu.test(host) && /^\/aclick(?:\/|$)/iu.test(pathname));
};

/** Each pick may choose its first usable result, but the set cannot use one picture twice. */
export async function findPickImage(request: PageRequest, name: string, signal: AbortSignal,
  used: { ids: Set<string>; originals: Set<string> }) {
  for (const picture of await searchBingImages(request, searchWords(name), signal)) {
    if (signal.aborted) return undefined;
    if (used.originals.has(picture.original) || unwanted(picture.page) || unwanted(picture.original)) continue;
    const thumb = await bingThumbnail(request, picture, signal);
    if (!thumb || signal.aborted || used.ids.has(thumb.id) || used.originals.has(picture.original)) continue;
    used.ids.add(thumb.id);
    used.originals.add(picture.original);
    return thumb;
  }
}

export function webImagesTool(request = requestPage, seen: ReadFacts = new Map(), pages = new PageRegistry()): ToolDefinition {
  return {
    name: "web_images", label: "Find pictures",
    description: "Find pictures, photos or screenshots on the web and show them in chat. Read-only. The user can see the gallery; you get only titles and source pages.",
    parameters: { type: "object", required: ["query"], properties: {
      query: { type: "string", minLength: 2, maxLength: 240, description: "What to find pictures of." },
      max: { type: "integer", minimum: 1, maximum: 12, description: "How many pictures to show. Defaults to 8." },
    } },
    async execute(_id, input, signal) {
      const { query: value, max } = record(input), query = searchWords(value);
      const stop = signal ?? new AbortController().signal;
      const limit = typeof max === "number" && Number.isFinite(max) ? Math.min(mostPictures, Math.max(1, Math.trunc(max))) : 8;
      const search = AbortSignal.any([stop, AbortSignal.timeout(searchTimeout)]);
      let found: BingPicture[];
      try {
        found = await searchBingImages(request, query, search);
        const subject = query.replace(/(?:\s+(?:game|images?|pictures?|photos?|screenshots?|wallpapers?))+$/iu, "");
        if (!found.length && subject !== query) found = await searchBingImages(request, subject, search);
      }
      catch (error) {
        stop.throwIfAborted();
        if (search.aborted) throw unavailable("Bing did not answer in time");
        throw error;
      }
      const images: (Picture & { thumb: ChatImageRef })[] = [], ids = new Set<string>();
      const budget = AbortSignal.any([stop, AbortSignal.timeout(enrichTimeout)]);
      for (let at = 0; at < found.length && images.length < limit && !budget.aborted; at += parallelThumbs) {
        const batch = found.slice(at, at + parallelThumbs);
        const thumbs = await Promise.all(batch.map(picture => bingThumbnail(request, picture, budget)));
        stop.throwIfAborted();
        for (const [index, thumb] of thumbs.entries()) {
          if (!thumb || images.length === limit || ids.has(thumb.id)) continue;
          const { original, thumbnail: _thumbnail, ...picture } = batch[index];
          const previous = origins.get(thumb.id);
          if (previous && previous.image !== original) continue;
          ids.add(thumb.id);
          images.push({ ...picture, thumb });
          if (!previous) origins.set(thumb.id, { image: original, page: picture.page });
          if (origins.size > mostOrigins) origins.delete(origins.keys().next().value!);
          const known = factsFor(seen, picture.page);
          rememberRead(seen, picture.page, { image: thumb, imageUrl: original,
            ...(known.price === undefined && { host: picture.site, readAt: new Date().toISOString() }) });
        }
      }
      stop.throwIfAborted();
      pages.listed(images.map(picture => picture.page));
      const details = { query, provider: "bing", images };
      if (!images.length) return { details, content: text(`No matching pictures could be loaded for “${query}”. Say so; do not open the browser.`) };
      const listing = images.map(({ title, page, site, width, height }, i) =>
        [`${i + 1}. ${title}`, site, width && height && `${width}×${height}`, page].filter(Boolean).join(" · ")).join("\n");
      return { details, content: text(`Found ${images.length} pictures for “${query}”. Ryoni shows them to the user as a gallery above your answer; you cannot see them.\n${listing}\nWrite one or two sentences on where they come from. Do not describe a picture beyond its title, list them again, open a browser or write image addresses.`) };
    },
  };
}

export async function fullImage(ref: ChatImageRef, request = requestPage, signal?: AbortSignal): Promise<ChatImageRef | undefined> {
  const origin = isChatImageReference(ref) && origins.get(ref.id);
  if (!origin) return undefined;
  const timeout = AbortSignal.timeout(searchTimeout);
  const budget = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return cachedImage(request, origin.image, fullBytes, `Picture from ${new URL(origin.page).hostname}`, budget,
    url => !!readTarget(url.href)).catch(() => undefined);
}
