// Chats get ryoni_prowl when the Code search switch is on and prowl is on PATH, whatever
// the seeded knowledge flag says. The tool then runs prowl itself, with no init step first.
import { strict as assert } from "node:assert";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { after } from "node:test";
import { defaultPreferences } from "../desktop/src/model";
import { prowlOffered, prowlTool } from "./src/prowl";

const root = await mkdtemp(join(tmpdir(), "ryoni-prowl-"));
after(() => rm(root, { recursive: true, force: true }));
const log = join(root, "calls.log");
await writeFile(join(root, "prowl"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\necho cited context\n`);
await chmod(join(root, "prowl"), 0o755);
const path = process.env.PATH;
after(() => { process.env.PATH = path; });

test("a stub prowl on PATH offers the tool with the seeded preferences, and no prowl does not", async () => {
  assert.equal(defaultPreferences.knowledge.prowl, false, "the seed leaves the bot-form flag off");
  process.env.PATH = [root, path].join(delimiter);
  assert.equal(await prowlOffered(defaultPreferences), true);
  assert.equal(await prowlOffered({ ...defaultPreferences, prowlEnabled: false }), false, "the Code search switch wins");
  process.env.PATH = join(root, "empty");
  assert.equal(await prowlOffered(defaultPreferences), false, "a changed PATH is noticed at once");
});

test("the tool searches without a manual prowl init", async () => {
  process.env.PATH = [root, path].join(delimiter);
  const tool = prowlTool(() => root, () => true);
  assert.match(String(await tool.run({ action: "context", query: "where is main" }, new AbortController().signal)), /cited context/);
  const calls = (await readFile(log, "utf8")).trim().split("\n");
  assert.equal(calls.length, 1);
  assert.match(calls[0], /context search/);
  assert.doesNotMatch(calls.join("\n"), /\binit\b/);
});
