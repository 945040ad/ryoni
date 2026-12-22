// A lone "~" is a tilde in prose ("~30 h", "~EUR180"), never strikethrough.
import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OmpAnswerBody } from "./src/components/chat/transcript";

const html = (text: string) => renderToStaticMarkup(createElement(OmpAnswerBody, { text }));

test("single tildes in an answer do not strike text through", () => {
  for (const text of ["About ~30 h of battery (~EUR180).", "Lasts ~30 h~ on a charge."]) {
    const out = html(text);
    assert.doesNotMatch(out, /<del>/u, text);
  }
  assert.match(html("Lasts ~30 h~ on a charge."), /~30 h~/u);
});

test("double tildes still strike text through", () => {
  assert.match(html("This is ~~gone~~ now."), /<del>gone<\/del>/u);
});
