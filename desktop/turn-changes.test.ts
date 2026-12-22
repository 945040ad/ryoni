// The change count after a turn names that turn's files, not whatever else sits uncommitted.
import { strict as assert } from "node:assert";
import test from "node:test";
import { changesBy } from "./src/lib/turn-changes";

const cwd = "/work/atlas";
const project = { count: 3, added: 29, removed: 0, files: [
  { path: "README.md", added: 3, removed: 0 }, { path: "scripts/digest-check.sh", added: 12, removed: 0 }, { path: "tests/digest-check.test.sh", added: 14, removed: 0 },
] };
const wrote = (path: string) => ({ role: "bot", activity: [{ name: "write", resultFile: path }] });

test("a turn that wrote two files counts two, not the README left uncommitted", () => {
  const messages = [{ role: "user" }, wrote(`${cwd}/scripts/digest-check.sh`), wrote("tests/digest-check.test.sh")];
  const own = changesBy(project, messages, cwd, "last");
  assert.deepEqual([own?.count, own?.added, own?.removed], [2, 26, 0]);
});

test("only the last turn counts for the card, every turn for the header", () => {
  const messages = [{ role: "user" }, wrote("README.md"), { role: "user" }, wrote("./scripts/digest-check.sh")];
  assert.equal(changesBy(project, messages, cwd, "last")?.count, 1);
  assert.equal(changesBy(project, messages, cwd, "all")?.count, 2);
});

test("a turn that wrote nothing claims nothing", () => {
  assert.equal(changesBy(project, [{ role: "user" }, { role: "bot", activity: [{ name: "bash" }] }], cwd, "last"), undefined);
});

test("a path only claims the file it names, not one that ends the same way deeper in the tree", () => {
  const deep = { count: 2, added: 2, removed: 0, files: [{ path: "src/b/a/index.ts", added: 1, removed: 0 }, { path: "a/index.ts", added: 1, removed: 0 }] };
  assert.deepEqual(changesBy(deep, [{ role: "user" }, wrote("a/index.ts")], cwd, "all")?.files.map(file => file.path), ["a/index.ts"]);
  assert.deepEqual(changesBy(deep, [{ role: "user" }, wrote(`${cwd}/src/b/a/index.ts`)], cwd, "all")?.files.map(file => file.path), ["src/b/a/index.ts"]);
});

test("a chat that wrote nothing through write or edit claims none of the project's diff", () => {
  assert.equal(changesBy(project, [{ role: "user" }, { role: "bot", activity: [{ name: "bash" }] }], cwd, "all"), undefined);
});
