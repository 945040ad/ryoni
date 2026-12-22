import assert from "node:assert/strict";
import { test } from "node:test";
import { webTestHome } from "./web-test-home";

webTestHome();
const { parseCalls } = await import("./src/harness/ryoni/calls");
const { showPicksTool } = await import("./src/harness/ryoni/picks");
const { applyTranscriptEvent } = await import("./src/chat/transcript");
import type { OmpActivity, OmpPick } from "../desktop/src/chat/transcript-api";
import type { OmpFrame } from "./src/harness/omp/client";

const offered = ["web_search", "web_images", "web_read", "show_picks", "bash"];
const tag = "\u003c" + "parameter";

// The answer body from the t-lena report (B1): a free model wrote its whole show_picks call as
// prose, and about 1,100 characters of it rendered in the middle of the answer with no cards.
const lena = "I compared three German price sites. Here are four pairs I would actually buy in Germany.\n\n\u003cshow_picks\u003e\n\u003cparameter=title\u003eBest noise-cancelling headphones under EUR200 in Germany\u003c/parameter\u003e\n\u003cparameter=items\u003e[{\"name\": \"Sennheiser Momentum 4 Wireless (Over-Ear)\", \"url\": \"https://www.idealo.de/preisvergleich/OffersOfProduct/202456789_momentum-4.html\", \"price\": 169.9, \"currency\": \"EUR\", \"why\": \"Best overall: 60 h battery and the strongest ANC under 200.\"}, {\"name\": \"Sony WH-CH720N\", \"url\": \"https://www.billiger.de/baseproducts/80037-sony\", \"price\": 118.0, \"currency\": \"EUR\", \"why\": \"Cheapest good ANC from Sony, light at 192 g.\"}, {\"name\": \"Bose QuietComfort 45\", \"url\": \"https://www.ekomi.de/bewertungen-bose/\", \"price\": 189.0, \"currency\": \"EUR\", \"why\": \"Most comfortable clamp for glasses wearers.\"}, {\"name\": \"Anker Soundcore Space Q45\", \"url\": \"https://www.amazon.de/dp/B0BSX12345\", \"price\": 119.99, \"currency\": \"EUR\", \"why\": \"Longest battery and an LDAC codec for the money.\"}]\u003c/parameter\u003e\n\u003c/show_picks\u003e\n\nThe Momentum 4 is my pick; the Soundcore Q45 is the one to buy under 120.";
const hermes = "One second, let me pull the release notes.\n\n\u003ctool_call\u003e\n\u003cname\u003eweb_search\u003c/name\u003e\n\u003cparameter=query\u003efirefox 145 release notes\u003c/parameter\u003e\n\u003c/tool_call\u003e\n\nThat is the page I checked.";
const functionShape = "\u003cfunction=web_search\u003e\u003cparameter=query\u003ebest keyboards under 100\u003c/parameter\u003e\u003c/function\u003e";
const quoted = "Here is how such a call is written:\n\n```text\n\u003cshow_picks\u003e\n\u003cparameter=title\u003eSome list\u003c/parameter\u003e\n\u003c/show_picks\u003e\n```\n\nThat is all it takes.";
const broken = "\u003cshow_picks\u003e\n\u003c/show_picks\u003e";
const unclosed = "\u003cparameter=title\u003ea title with no tool name in front of it\u003c/parameter\u003e\n\u003cparameter=items\u003e[]\u003c/parameter\u003e";

test("a call the model wrote as text becomes the real call, not answer text", async () => {
  const parsed = parseCalls(lena, offered);
  assert.equal(parsed.calls.length, 1, "one show_picks call");
  assert.equal(parsed.calls[0].name, "show_picks");
  const items = parsed.calls[0].args.items;
  assert.ok(Array.isArray(items) && items.length === 4, `four picks, got ${JSON.stringify(items)?.slice(0, 160)}`);
  assert.equal((items[0] as { name: string }).name, "Sennheiser Momentum 4 Wireless (Over-Ear)");
  assert.equal((items[0] as { price: number }).price, 169.9);
  assert.equal(parsed.calls[0].args.title, "Best noise-cancelling headphones under EUR200 in Germany");
  assert.ok(!parsed.text.includes(tag), "the answer body carries no call markup");
  assert.ok(!parsed.text.includes("show_picks"), "and no tool name either");
  assert.match(parsed.text, /four pairs I would actually buy/u, "the prose it wrote before the call stays");
  assert.match(parsed.text, /Momentum 4 is my pick/u, "and so does the sentence after it");
  assert.deepEqual(parsed.broken, [], "nothing had to be thrown away");
});

test("the name and function shapes parse to the same call", async () => {
  const cases: [string, string][] = [[hermes, "firefox 145 release notes"], [functionShape, "best keyboards under 100"]];
  for (const [text, query] of cases) {
    const parsed = parseCalls(text, offered);
    assert.equal(parsed.calls.length, 1, text.slice(0, 24));
    assert.equal(parsed.calls[0].name, "web_search");
    assert.deepEqual(parsed.calls[0].args, { query }, "the parameter lands as the tool argument");
    assert.ok(!parsed.text.includes(tag) && !parsed.text.includes("tool_call") && !parsed.text.includes("function"),
      "nothing of the call is left on screen");
  }
  assert.match(parseCalls(hermes, offered).text, /the page I checked/u, "prose around a Hermes call stays");
});

test("markup a reply only quotes about markup stays put", async () => {
  const parsed = parseCalls(quoted, offered);
  assert.deepEqual(parsed.calls, [], "a code block is not a call");
  assert.equal(parsed.text, quoted.trim(), "and the answer is untouched");
  assert.deepEqual(parsed.broken, [], "nothing was dropped");
});

test("a call-shaped block Ryoni cannot read is dropped and reported, never shown", async () => {
  const cases: [string, RegExp][] = [[broken, /show_picks/u], [unclosed, /title/u]];
  for (const [text, clue] of cases) {
    const parsed = parseCalls(text, offered);
    assert.deepEqual(parsed.calls, [], `no call to run in ${text.slice(0, 20)}`);
    assert.ok(!parsed.text.includes(tag), "the owner never reads it");
    assert.equal(parsed.broken.length, 1, "and Ryoni knows it threw one away");
    assert.match(parsed.broken[0], clue, "the log line says what was dropped");
  }
});

test("a call the model stopped short of closing is still run, and two calls both run", async () => {
  const cut = parseCalls("I compared three German price sites. Here are four pairs I would actually buy in Germany.\n\n\u003cshow_picks\u003e\n\u003cparameter=title\u003eBest noise-cancelling headphones under EUR200 in Germany\u003c/parameter\u003e\n\u003cparameter=items\u003e[{\"name\": \"Sennheiser Momentum 4 Wireless (Over-Ear)\", \"url\": \"https://www.idealo.de/preisvergleich/OffersOfProduct/202456789_momentum-4.html\", \"price\": 169.9, \"currency\": \"EUR\", \"why\": \"Best overall: 60 h battery and the strongest ANC under 200.\"}, {\"name\": \"Sony WH-CH720N\", \"url\": \"https://www.billiger.de/baseproducts/80037-sony\", \"price\": 118.0, \"currency\": \"EUR\", \"why\": \"Cheapest good ANC from Sony, light at 192 g.\"}, {\"name\": \"Bose QuietComfort 45\", \"url\": \"https://www.ekomi.de/bewertungen-bose/\", \"price\": 189.0, \"currency\": \"EUR\", \"why\": \"Most comfortable clamp for glasses wearers.\"}, {\"name\": \"Anker Soundcore Space Q45\", \"url\": \"https://www.amazon.de/dp/B0BSX12345\", \"price\": 119.99, \"currency\": \"EUR\", \"why\": \"Longest battery and an LDAC codec for the money.\"}]\u003c/parameter\u003e\n\n\nThe Momentum 4 is my pick; the Soundcore Q45 is the one to buy under 120.", offered);
  assert.equal(cut.calls.length, 1, "the unclosed show_picks is the call it wrote");
  assert.equal((cut.calls[0].args.items as unknown[])?.length, 4);
  assert.match(cut.text, /Momentum 4 is my pick/u, "the sentence after it stays");

  const twice = parseCalls("Two notes first.\n\n\u003cshow_picks\u003e\n\u003cparameter=title\u003eBest boards under 100\u003c/parameter\u003e\n\u003cparameter=items\u003e[{\"name\": \"Keychron C2 Pro\", \"url\": \"https://example.com/c2\", \"price\": 74.5}, {\"name\": \"Redgili K668\", \"url\": \"https://example.com/k668\", \"price\": 39.9}]\u003c/parameter\u003e\nSome words after, then the call again.\n\u003cshow_picks\u003e\n\u003cparameter=title\u003eSecond list\u003c/parameter\u003e\n\u003cparameter=items\u003e[{\"name\": \"Drop CTL\", \"url\": \"https://example.com/ctl\", \"price\": 99}, {\"name\": \"NuPhy Air75\", \"url\": \"https://example.com/air75\", \"price\": 89}]\u003c/parameter\u003e\n\u003c/show_picks\u003e\n\nThat is the shortlist.", offered);
  assert.equal(twice.calls.length, 2, "both lists are calls");
  assert.equal(twice.calls[1].args.title, "Second list");
  assert.match(twice.text, /Two notes first\./u, "the prose around them stays");
  assert.match(twice.text, /Some words after/u, "including the words between the two");
});

test("a tool the chat was never given is not run from text", async () => {
  const text = "\u003c" + "bash" + "\u003e" + "\u003c" + "parameter=command" + "\u003erm -rf /" + "\u003c/parameter\u003e";
  const parsed = parseCalls(text, ["show_picks"]);
  assert.deepEqual(parsed.calls, [], "bash was not offered, so nothing runs");
});

test("the call Lena wrote gives the transcript its pick cards", async () => {
  const parsed = parseCalls(lena, offered);
  const listing = JSON.stringify({ "@type": "Product", name: "Sennheiser Momentum 4 Wireless",
    offers: { "@type": "Offer", price: "169.90", priceCurrency: "EUR" } });
  const page = "<html><head><script type=\"application/ld+json\">" + listing + "</script></head><body></body></html>";
  const request = async () => new Response(page, { status: 200, headers: { "content-type": "text/html" } });
  const tool = showPicksTool(request as never, new Map() as never);
  const detail: { streamActivity?: OmpActivity[] } = { streamActivity: [] };
  const execute = tool.execute as unknown as (id: string, args: unknown, signal: AbortSignal) => Promise<unknown>;
  const result = await execute("text-1", parsed.calls[0].args, new AbortController().signal);
  const frame = { type: "tool_execution_end", toolCallId: "text-1", toolName: "show_picks", result } as unknown as OmpFrame;
  applyTranscriptEvent(detail, frame);
  const row = (detail.streamActivity as OmpActivity[])[0];
  assert.equal(row.name, "show_picks");
  assert.equal(row.picks?.length, 4, `four cards, got ${JSON.stringify(row.picks)?.slice(0, 200)}`);
  assert.equal((row.picks as OmpPick[])[0].name, "Sennheiser Momentum 4 Wireless (Over-Ear)");
});

test("prose that mentions a bare tag outside code keeps the tag", async () => {
  const prose = "Use the \u003cname\u003e field and the \u003cfunction\u003e keyword in your config.";
  assert.equal(parseCalls(prose, offered).text, prose);
  const html = "In HTML, a \u003cparameter\u003e is not a thing. Also \u003cweb_search\u003e is a tool.";
  const parsed = parseCalls(html, offered);
  assert.equal(parsed.text, html);
  assert.deepEqual(parsed.broken, [], "nothing was a call");
});

test("a tool_call wrapper holding one JSON object runs and shows no JSON", async () => {
  const json = "Looking.\n\u003ctool_call\u003e\n{\"name\":\"web_search\",\"arguments\":{\"query\":\"x\"}}\n\u003c/tool_call\u003e\nDone.";
  const parsed = parseCalls(json, offered);
  assert.deepEqual(parsed.calls, [{ name: "web_search", args: { query: "x" } }]);
  assert.equal(parsed.text, "Looking.\n\nDone.");
});

test("a tool_call wrapper that names the tool as plain text runs", async () => {
  const parsed = parseCalls("\u003ctool_call\u003eweb_search\u003cparameter=query\u003ex\u003c/parameter\u003e\u003c/tool_call\u003e", offered);
  assert.deepEqual(parsed.calls, [{ name: "web_search", args: { query: "x" } }]);
  assert.equal(parsed.text, "");
  assert.deepEqual(parsed.broken, []);
});
