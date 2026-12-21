import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageGallery, ImageViewerContent, loadFullPicture } from "./src/components/chat/image-gallery";
import { OmpTranscriptActivity } from "./src/components/chat/transcript";
import { ShownContext } from "./src/components/shown-media";
import { stays } from "./src/lib/turn-fold";
import type { OmpActivity, OmpPicture } from "./src/chat/transcript-api";
import type { EngineRequest } from "./src/engine-api";

const thumb = { id: "a".repeat(64), mimeType: "image/png" as const, name: "Picture" };
const picture: OmpPicture = { title: "Greenpath", page: "https://example.org/greenpath", site: "example.org", width: 1920, height: 1080, thumb };
const row: OmpActivity = { id: "pictures", kind: "tool", name: "web_images", state: "complete", summary: "Hollow Knight",
  gallery: [picture, { title: "Dirtmouth", page: "https://example.net/dirtmouth", thumb: { ...thumb, id: "b".repeat(64) } }] };

test("image results render in the transcript with a named tile, host and size", () => {
  const html = renderToStaticMarkup(createElement(OmpTranscriptActivity, { items: [row] }));
  assert.match(html, /Pictures of Hollow Knight/u);
  assert.match(html, /2 pictures/u);
  assert.equal(html.match(/aria-haspopup="dialog"/gu)?.length, 2);
  assert.match(html, /aspect-ratio:1920 \/ 1080/u);
  assert.match(html, /aspect-ratio:4 \/ 3/u);
  assert.match(html, /aria-label="Open Greenpath"/u);
  assert.match(html, /aria-label="Open Dirtmouth"/u);
  assert.match(html, /example\.org.*1920 × 1080/u);
  assert.match(html, /example\.net/u);
  assert.doesNotMatch(html, /<img\b|src="http/u, "tiles wait for local bytes before mounting images");
});

test("a gallery only shows valid pictures and has no empty shell", () => {
  const invalid = [{ ...picture, page: "javascript:void(0)" }, { ...picture, thumb: { ...thumb, id: "not-cached" } }];
  for (const gallery of [undefined, [], invalid]) {
    assert.equal(renderToStaticMarkup(createElement(ImageGallery, { row: { ...row, gallery } })), "");
  }
});

test("an image result stays visible after the turn", () => {
  assert.equal(stays(row), true);
});

test("the viewer names the source page and keeps the thumbnail if full size is unavailable", () => {
  const thumbnail = "data:image/png;base64,AAAA";
  const html = renderToStaticMarkup(createElement(ShownContext.Provider, { value: { browse() {}, async call() { return undefined; } } },
    createElement(ImageViewerContent, { picture, source: thumbnail, unavailable: true })));
  assert.match(html, /src="data:image\/png;base64,AAAA" alt="Greenpath"/u);
  assert.match(html, /example\.org · 1920 × 1080/u);
  assert.match(html, /https:\/\/example\.org\/greenpath/u);
  assert.match(html, />Open page</u);
  assert.match(html, /Full size is not available\. Open the page to see it\./u);
});

test("full size asks the engine for a cached reference and uses the returned MIME type", async () => {
  const calls: EngineRequest[] = [];
  const source = await loadFullPicture(thumb, async request => {
    calls.push(request);
    return { image: { ...thumb, id: "c".repeat(64), mimeType: "image/webp" }, chatImage: "BBBB" };
  });
  assert.deepEqual(calls, [{ op: "web-image-full", image: thumb }]);
  assert.equal(source, "data:image/webp;base64,BBBB");
  const html = renderToStaticMarkup(createElement(ImageViewerContent, { picture, source, unavailable: false }));
  assert.match(html, /src="data:image\/webp;base64,BBBB" alt="Greenpath"/u);
  assert.doesNotMatch(html, /Full size is not available/u);
  assert.equal(await loadFullPicture(thumb, async () => ({ chatImage: "AAAA" })), undefined);
  assert.equal(await loadFullPicture(thumb, async () => { throw Error("Unavailable"); }), undefined);
});
