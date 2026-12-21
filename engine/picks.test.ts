import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { OmpPick } from "../desktop/src/chat/transcript-api";
import { applyTranscriptEvent } from "./src/chat/transcript";
import { showPicksTool, type ListedPick } from "./src/harness/ryoni/picks";
import { listingKey, webSearchTool, type ListingImages } from "./src/harness/ryoni/web";

// Offline fixtures use literal public addresses, so no page or picture read needs a DNS answer.
const png = new Uint8Array(Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(64, 1)]));
const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
const shopPage = `<html><head>
<meta property="og:image" content="/board.png">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Keychron C2 Pro",
 "offers":{"@type":"Offer","price":"74.50","priceCurrency":"USD"}}</script>
</head><body></body></html>`;
/** A page with a price and no picture at all. */
const plainPage = '<html><head><meta property="og:price:amount" content="1200">'
  + '<meta property="og:price:currency" content="jpy"></head><body></body></html>';
const searchResults = `<div class="result results_links results_links_deep web-result ">
  <h2 class="result__title"><a class="result__a" href="https://93.184.216.34/board">Keychron C2 Pro</a></h2>
</div>`;

const shop = async (url: URL) => url.pathname.endsWith(".png")
  ? new Response(png, { headers: { "content-type": "image/png" } })
  : url.pathname === "/plain" ? html(plainPage) : html(shopPage);

type Tool = ReturnType<typeof showPicksTool>;
type ToolRun = { content: { type: string; text?: string }[]; details?: Record<string, unknown> };
const run = (input: unknown, using: Tool, signal = new AbortController().signal) =>
  using.execute("call-1", input as never, signal, undefined, undefined as never) as Promise<ToolRun>;
const body = (value: ToolRun) => value.content.flatMap(part => part.text ?? []).join("\n");
const shown = (value: ToolRun) => JSON.parse(JSON.stringify(value.details ?? {})) as { title: string; picks: ListedPick[] };
const pick = (rest: Record<string, unknown> = {}) => ({ name: "Keychron C2 Pro",
  url: "https://93.184.216.34/board", why: "Hot swappable and wireless under the budget.", ...rest });

/** Replace fetch for one test. Nothing here reaches the network. */
function serve(t: TestContext, route: (url: string) => Response) {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (input: string | URL | Request) =>
    route(String(input instanceof Request ? input.url : input))) as unknown as typeof fetch;
}

test("a pick keeps its price, rating, badge and the picture its page gave", async () => {
  const result = await run({ title: "  Mechanical\nkeyboards under $100 ", items: [
    pick({ price: "74.504", currency: "usd", rating: 4.44, badge: "  Best value " }),
    pick({ name: "Royal Kludge RK84", url: "https://93.184.216.35/board", price: 0, currency: "USDD", rating: 6 }),
  ] }, showPicksTool(shop));
  assert.equal(shown(result).title, "Mechanical keyboards under $100");
  assert.equal(body(result), "Showing 2 picks for “Mechanical keyboards under $100”. "
    + "Write a short answer that compares them; do not repeat every price.");
  const [first, second] = shown(result).picks;
  const { image, ...facts } = first;
  assert.deepEqual(facts, { name: "Keychron C2 Pro", url: "https://93.184.216.34/board",
    why: "Hot swappable and wireless under the budget.", price: 74.5, currency: "USD", rating: 4.4, badge: "Best value" });
  assert.match(image!.id, /^[a-f0-9]{64}$/u);
  assert.equal(image!.mimeType, "image/png");
  assert.equal(image!.name, "Pick image for 93.184.216.34");
  assert.deepEqual({ ...second, image: undefined }, { name: "Royal Kludge RK84", url: "https://93.184.216.35/board",
    why: "Hot swappable and wireless under the budget.", price: 74.5, currency: "USD", image: undefined },
    "a price of zero, a four letter currency and a rating above five are dropped, and the page’s own price fills the gap");
});

test("a pick with no price takes the one its page lists", async () => {
  const result = await run({ title: "Ramen in Shinjuku", items: [
    pick({ name: "Fuunji", url: "https://93.184.216.36/plain" }), pick({ name: "Nagi", url: "https://93.184.216.37/plain" }),
  ] }, showPicksTool(shop));
  assert.deepEqual(shown(result).picks.map(row => [row.price, row.currency, row.image]),
    [[1200, "JPY", undefined], [1200, "JPY", undefined]], "no picture and still a card");
  const given = await run({ title: "Ramen in Shinjuku", items: [
    pick({ name: "Fuunji", url: "https://93.184.216.36/plain", price: 950, currency: "JPY" }),
    pick({ name: "Nagi", url: "https://93.184.216.37/plain" }),
  ] }, showPicksTool(shop));
  assert.equal(shown(given).picks[0].price, 950, "a price the model gave is not overwritten by the page");
});

test("every pick gets its own three second budget, and one slow page does not fail the rest", async t => {
  const budgets: number[] = [];
  const timeout = t.mock.method(AbortSignal, "timeout", (ms: number) => {
    budgets.push(ms);
    return AbortSignal.abort(new DOMException("Timed out", "TimeoutError"));
  });
  const result = await run({ title: "Boards", items: [pick(), pick({ url: "https://93.184.216.35/board" })] }, showPicksTool(shop));
  assert.deepEqual(budgets, [3_000, 3_000], "one budget per pick");
  assert.equal(timeout.mock.callCount(), 2);
  assert.deepEqual(shown(result).picks.map(row => [row.image, row.price]), [[undefined, undefined], [undefined, undefined]],
    "a page that runs out of time leaves its card standing");
  assert.equal(body(result), "Showing 2 picks for “Boards”. Write a short answer that compares them; do not repeat every price.");
});

test("the picks are read at the same time", async () => {
  let live = 0, peak = 0;
  const slow = async (url: URL) => {
    live += 1;
    peak = Math.max(peak, live);
    await new Promise(resolve => setTimeout(resolve, 40));
    live -= 1;
    return shop(url);
  };
  const result = await run({ title: "Three boards", items: [pick(),
    pick({ url: "https://93.184.216.35/board" }), pick({ url: "https://93.184.216.36/board" })] }, showPicksTool(slow));
  assert.equal(shown(result).picks.length, 3);
  assert.equal(peak, 3, "all three pages are open at once");
});

test("a pick only points at a public http or https page", async () => {
  for (const url of ["http://127.0.0.1/board", "http://10.0.0.5/", "http://169.254.169.254/latest", "http://nas.local/b",
    "http://printer.internal/", "file:///etc/passwd", "gopher://93.184.216.34/", "data:text/html,x",
    "https://user:pass@93.184.216.34/board", "93.184.216.34/board", "", "https://"]) {
    await assert.rejects(run({ title: "Boards", items: [pick({ url }), pick({ url })] }, showPicksTool(shop)),
      /public http or https link/u, url);
  }
  const mixed = await run({ title: "Boards", items: [pick(), pick({ url: "http://10.0.0.5/x" }),
    pick({ url: "http://93.184.216.35/board" })] }, showPicksTool(shop));
  assert.deepEqual(shown(mixed).picks.map(row => row.url), ["https://93.184.216.34/board", "http://93.184.216.35/board"],
    "a private address drops that pick, and a plain http page is still allowed");
});

test("the list needs a title and two complete picks, and stops at eight", async () => {
  await assert.rejects(run({ items: [pick(), pick()] }, showPicksTool(shop)), /short title/u);
  await assert.rejects(run({ title: "Boards", items: [pick()] }, showPicksTool(shop)), /2 to 8 picks/u);
  await assert.rejects(run({ title: "Boards", items: [pick(), { name: "No reason", url: "https://93.184.216.35/b" },
    pick({ why: "The password: hunter2 board" }), pick({ name: "   " })] }, showPicksTool(shop)),
    /2 to 8 picks/u, "a pick with no reason, one whose reason holds a credential and one with no name are all refused");
  const many = Array.from({ length: 12 }, (_, index) => pick({ name: `Board ${index}`, url: `https://93.184.216.3${index % 6}/b${index}` }));
  assert.equal(shown(await run({ title: "Boards", items: many }, showPicksTool(shop))).picks.length, 8, "the cap holds");
});

test("a pick reuses the picture an earlier search in this session already fetched", async t => {
  const seen: ListingImages = new Map();
  const reads: string[] = [];
  const request = async (url: URL) => { reads.push(url.href); return shop(url); };
  serve(t, address => address.startsWith("https://html.duckduckgo.com") ? html(searchResults) : new Response("no", { status: 404 }));
  await run({ query: "mechanical keyboards" }, webSearchTool(request, seen));
  assert.deepEqual([...seen.keys()], [listingKey("https://93.184.216.34/board")], "the search remembered the picture");
  assert.equal(listingKey("https://93.184.216.34/board#reviews"), listingKey("https://93.184.216.34/board/"),
    "a fragment or a trailing slash is the same page");
  reads.length = 0;
  const result = await run({ title: "Boards", items: [pick({ url: "https://93.184.216.34/board#reviews" }),
    pick({ url: "https://93.184.216.35/board" })] }, showPicksTool(request, seen));
  const [reused, fetched] = shown(result).picks;
  assert.deepEqual(reads.filter(url => url.includes("93.184.216.34")), [], "a page the search read is not read again");
  assert.equal(reused.image?.id, seen.get(listingKey("https://93.184.216.34/board"))?.id);
  assert.match(fetched.image!.id, /^[a-f0-9]{64}$/u);
  assert.deepEqual(reads.filter(url => url.includes("93.184.216.35")).length, 2, "a page nobody read yet is fetched once");
  assert.equal(seen.size, 2, "and remembered for the next pick list");
});

test("the transcript keeps what a pick card needs, up to eight picks", () => {
  const detail: Parameters<typeof applyTranscriptEvent>[0] = {};
  const many = Array.from({ length: 12 }, (_, index): Record<string, unknown> => ({
    name: `Board ${index}`, url: index === 1 ? "http://127.0.0.1/b" : `https://93.184.216.34/b${index}`,
    why: `Reason ${index}`, price: 10 + index, currency: "usd", rating: index === 2 ? 7 : 4.65, badge: "Best value",
    image: index === 0 ? { id: "a".repeat(64), mimeType: "image/png", name: "Pick image" } : { id: "not-a-ref", mimeType: "image/svg+xml", name: "bad" },
  }));
  applyTranscriptEvent(detail, { type: "tool_execution_end", toolCallId: "call_picks|fc_picks", toolName: "show_picks",
    result: { content: [], details: { title: "Mechanical keyboards under $100", picks: many } } });
  const activity = detail.streamActivity![0];
  assert.equal(activity.name, "show_picks");
  assert.equal(activity.summary, "Mechanical keyboards under $100");
  assert.equal(activity.picks!.length, 8, "the cap holds");
  const first: OmpPick = activity.picks![0];
  assert.deepEqual(first, { name: "Board 0", why: "Reason 0", url: "https://93.184.216.34/b0", price: 10, currency: "USD",
    rating: 4.7, badge: "Best value", image: { id: "a".repeat(64), mimeType: "image/png", name: "Pick image" } });
  assert.equal(activity.picks![1].url, undefined, "a loopback page is not one the chat may open, but its card stays");
  assert.equal(activity.picks![1].image, undefined, "a reference that is not a cached chat image is dropped");
  assert.equal(activity.picks![3].image, undefined, "every pick had the same unusable reference");
  assert.equal(activity.picks![2].rating, undefined, "a score above five is not one out of five");
  applyTranscriptEvent(detail, { type: "tool_execution_end", toolCallId: "call_thin|fc_thin", toolName: "show_picks",
    result: { content: [], details: { picks: [{ name: "No reason", url: "https://93.184.216.34/x" }, { name: "", why: "Something" }] } } });
  assert.equal(detail.streamActivity![1].picks, undefined, "a card needs a name and a reason");
  applyTranscriptEvent(detail, { type: "tool_execution_start", toolCallId: "call_live|fc_live", toolName: "show_picks",
    args: { title: "Ramen in Shinjuku", items: [] } });
  const live = detail.streamActivity!.find(row => row.id === "call_live|fc_live")!;
  assert.equal(live.summary, "Ramen in Shinjuku", "the title is known before the pictures are");
  assert.equal(live.picks, undefined, "the cards wait for the result");
});
