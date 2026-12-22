// When no app takes a chat's file, the row says so and keeps the path to copy.
import "./sidebar-dom-stub";
import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FileResultActions, OpenFailedNote } from "./src/components/chat/file-result-actions";

test("a file that would not open shows a note, the path and a copy button", () => {
  const html = renderToStaticMarkup(createElement(OpenFailedNote, { path: "/home/a/report.md" }));
  assert.match(html, /Could not open it here/u);
  assert.match(html, /<code>\/home\/a\/report\.md<\/code>/u);
  assert.match(html, /Copy path/u);
});

test("before any failure the row shows no note", () => {
  assert.doesNotMatch(renderToStaticMarkup(createElement(FileResultActions, { path: "/home/a/report.md" })), /Could not open/u);
});
