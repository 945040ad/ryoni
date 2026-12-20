import assert from "node:assert/strict";
import { test } from "node:test";
import { canReadAloud, speechWave } from "./electron/read-aloud.mts";
import { speechPassages } from "./src/lib/read-aloud.ts";

test("local playback reads prose, skips code and link targets and bounds each passage", () => {
  const answer = "## Heading\n- Use **Tab**.\n~~~sh\nrm dummy\n~~~\nSee [notes](https://example.org/notes?ref=123)\n```js\nunfinished";
  assert.deepEqual(speechPassages(answer), ["Heading\nUse Tab.\nCode in chat.\nSee notes\nCode in chat."]);
  const long = speechPassages("Keep going. ".repeat(1300));
  assert.ok(long.length > 10);
  assert.ok(long.every(text => text.trim() && text.length <= 620));
  assert.match(long.at(-1)!, /rest of the reply/);
  assert.deepEqual(speechPassages("https://example.org/path"), []);
});

test("speech rejects invalid input and respects cancellation before launching a process", async () => {
  const signal = new AbortController().signal;
  await assert.rejects(speechWave("hello", "../bad", 165, signal), /Invalid/);
  await assert.rejects(speechWave("hello", "en-us+arbitrary", 165, signal), /Invalid/);
  await assert.rejects(speechWave("hello", "en-us", 0, signal), /Invalid/);
  await assert.rejects(speechWave("x".repeat(701), "en-us", 165, signal), /Invalid/);
  await assert.rejects(speechWave("hello", "en-us", 165, AbortSignal.abort()), { name: "AbortError" });
});

test("local synthesis produces bounded WAV audio with a valid length and no playback", { skip: !canReadAloud() }, async () => {
  const audio = await speechWave("The menu has four choices.", "en-us+f3", 165, new AbortController().signal);
  const bytes = Buffer.from(audio);
  assert.ok(bytes.length > 1024);
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
  assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
});
