// Render the pick cards once, offline, to see what a card looks like before its picture arrives.
import { strict as assert } from "node:assert";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PickCards } from "./src/components/chat/picks";
import { ShownContext } from "./src/components/shown-media";
import type { OmpActivity, OmpPick } from "./src/chat/transcript-api";

const picture = { id: "a".repeat(64), mimeType: "image/png" as const, name: "Pick image" };
const icon = { id: "b".repeat(64), mimeType: "image/png" as const, name: "Site icon" };
const cards = (picks: OmpPick[]) => {
  const row: OmpActivity = { id: "picks", name: "show_picks", kind: "tool", state: "complete", summary: "Boards", picks };
  return renderToStaticMarkup(createElement(ShownContext.Provider, { value: { browse() {}, async call() { return undefined; } } },
    createElement(PickCards, { row }))).split(/(?=<li class="omp-pick[" ])/u).slice(1);
};

test("a pick with a picture is a well from the first paint", () => {
  const [well, short] = cards([
    { name: "Keychron C2 Pro", why: "Hot swappable.", url: "https://93.184.216.34/board", image: picture, price: 74.5, priceSource: "93.184.216.34" },
    { name: "Royal Kludge RK84", why: "Cheap and hot swappable.", url: "https://93.184.216.35/board", favicon: icon, price: 39, priceSource: "model" },
  ]);
  assert.doesNotMatch(well, /omp-pick-compact/u, "a pick with a picture is not the short row");

  assert.match(well, /class="omp-pick-shot"/u, "the well is drawn while the cached picture is still loading");
  assert.match(well, /aria-hidden="true"/u, "and holds a placeholder until it arrives");
  assert.doesNotMatch(well, /omp-source-mark/u, "so a card with a picture never loads the site icon");
  assert.match(well, />Listed on 93\.184\.216\.34/u, "a page price names its host without a mouse hover");
  assert.match(short, /omp-pick-compact/u, "a pick with no picture is the short row");
  assert.match(short, /class="omp-pick-top"/u);
  assert.match(short, /class="omp-source-mark"/u, "and only that row shows the site mark");
  assert.match(short, /about 39\.00/u, "and it says so");
  assert.match(short, /not checked/u);
});

test("pick buttons describe the price, provenance and unchecked warning", () => {
  const [checked, unchecked] = cards([
    { name: "Checked", url: "https://example.org/checked", why: "Reason one", price: 10, priceSource: "example.org" },
    { name: "Estimate", url: "https://example.org/estimate", why: "Reason two", price: 20, priceSource: "model" },
  ]);
  function facts(html: string) {
    const ids = /aria-describedby="([^"]+)"/u.exec(html)?.[1].split(" ");
    assert.ok(ids?.length, "the pick button describes its facts");
    return ids.map(id => html.split(`id="${id}"`)[1]?.split(/<\/(?:span|small)>/u)[0]).join(" ");
  }
  assert.match(facts(checked), /10\.00.*Listed on example.org/u);
  assert.match(facts(unchecked), /about 20\.00.*not checked/u);
});

test("a pick without a price says it was not listed", () => {
  const [card] = cards([{ name: "A board from a round-up", why: "The article covers several boards." }]);
  assert.match(card, /price not listed/iu, "an absent price is visible rather than borrowed");
});

test("pick names and reasons wrap without moving the site mark", () => {
  const pickStyles = readFileSync("src/components/chat/picks.css", "utf8");
  assert.match(pickStyles, /\.omp-pick-top small\s*\{[^}]*margin-inline-start:\s*0/u);
  for (const part of ["name", "why"]) assert.match(pickStyles, new RegExp(`\\.omp-pick\\b[^{}]*\\.omp-pick-${part}\\s*\\{[^}]*white-space:\\s*normal`));
});
