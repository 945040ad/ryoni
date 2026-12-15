import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { sourceControl } from "./src/source-control";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "ryoni-forge-"));
  const previous = process.env.PATH;
  t.after(async () => {
    process.env.PATH = previous;
    await rm(root, { force: true, recursive: true });
  });
  const log = join(root, "queries");
  await writeFile(join(root, "gh"), `#!${process.execPath}
const fs = require("node:fs");
const target = process.argv.at(-1);
if (target === "graphql") {
  const ids = JSON.parse(fs.readFileSync(0, "utf8")).variables.ids;
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ ids }) + "\\n");
  console.log(JSON.stringify({ data: { nodes: ids.map(id => ({ id, isDraft: true, reviewDecision: "APPROVED" })) } }));
  process.exit(0);
}
if (!target.startsWith("search/issues?")) {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ target }) + "\\n");
  console.log(JSON.stringify({ number: 1, title: "Fixture" }));
  process.exit(0);
}
const params = new URL("https://api.github.com/" + target).searchParams;
const q = params.get("q"), page = Number(params.get("page")), size = Number(params.get("per_page"));
const names = q.split(" ").filter(word => word.startsWith("repo:")).map(word => word.slice(5));
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ names, q, page, size }) + "\\n");
if (q.includes("unauthorized")) { console.error("HTTP 401 authentication required"); process.exit(1); }
if (q.includes("ratelimited")) { console.error("HTTP 403 rate limit exceeded"); process.exit(1); }
if (names.includes("org/deleted")) { console.error("HTTP 422 Validation Failed"); process.exit(1); }
const rows = names.flatMap(name => {
  const n = Number(name.split("/r")[1]);
  return Array.from({ length: q.includes("huge") ? (n === 1 ? 450 : 1100) : 7 }, (_, i) => ({
    node_id: name + ":" + i, number: i + 1, title: name + "/" + i, state: "open",
    updated_at: new Date((100 * i + n) * 1000).toISOString(),
    repository_url: "https://api.github.com/repos/" + name.toUpperCase()
  }));
}).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
if (q.includes("mismatch")) {
  rows.unshift({ ...rows[0], repository_url: "https://api.github.com/repos/outside/other" });
  rows.push({ ...rows[0], repository_url: undefined });
}
console.log(JSON.stringify({ total_count: rows.length, incomplete_results: q.includes("incomplete"),
  items: rows.slice((page - 1) * size, page * size) }));
`, { mode: 0o700 });
  process.env.PATH = root + ":" + previous;

  const checkout = (name: string, origin: string) => {
    const cwd = join(root, name);
    execFileSync("git", ["init", "--quiet", "--template=", "-b", "unstable-dev", "--", cwd]);
    execFileSync("git", ["-C", cwd, "remote", "add", "origin", origin]);
    return cwd;
  };
  const queries = async () => (await readFile(log, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  return { checkout, queries };
}

test("stale nested checkout selections cannot target a replacement or its parent repository", async t => {
  const { checkout, queries } = await fixture(t);
  const root = checkout("workspace", "https://github.com/org/r0.git");
  const cwd = checkout("workspace/backend", "git@github.com:org/r1.git");
  const expectedRepository = "https://github.com/org/r1";
  const target = { cwd, expectedRepository, number: 1, kind: "issues" } as const;
  const subfolder = join(cwd, "src");
  await mkdir(subfolder);
  assert.ok((await sourceControl({ ...target, cwd: subfolder, op: "forge-detail" })).forgeDetail);
  execFileSync("git", ["-C", cwd, "remote", "set-url", "origin", "https://github.com/org/r2"]);
  for (const removed of [false, true]) {
    if (removed) await rm(join(cwd, ".git"), { recursive: true });
    const change = await sourceControl({ ...target, op: "forge-change", change: { action: "state", state: "closed" } });
    assert.match(change.forgeError ?? "", /refresh/i);
    for (const op of ["forge-content", "forge-options", "forge-worktree", "forge-detail"] as const) {
      const reply = await sourceControl({ ...target, op, tab: "conversation" });
      assert.match(reply.forgeError ?? "", /refresh/i);
    }
    const result = await sourceControl({ op: "forge-list", cwd, projects: [cwd, root],
      expectedRepositories: { [cwd]: expectedRepository, [root]: "https://github.com/org/r0" },
      kind: "issues", page: 1, query: "checked", state: "open" });
    assert.match(result.forgePage?.warnings?.join(" ") ?? "", /refresh/i);
    assert.equal(result.forgePage?.items.length, 7);
    assert.ok(result.forgePage?.items.every(item => item.project === root));
  }
  const calls = await queries();
  assert.deepEqual(calls.filter(row => row.target), [{ target: "repos/org/r1/issues/1" }]);
  assert.deepEqual(calls.filter(row => row.names).map(row => row.names), [["org/r0"]]);
});

test("GitHub search aggregates every checkout, deduplicates worktrees and merges pages in update order", async t => {
  const { checkout, queries } = await fixture(t);
  const paths = Array.from({ length: 46 }, (_, n) => checkout("local " + n, "git@github.com:org/r" + n + ".git"));
  const copy = checkout("copy", "https://github.com/ORG/R0.git");
  const request = { op: "forge-list", cwd: paths[0], projects: [...paths, copy] as string[], kind: "pulls", state: "open",
    author: "dev", assignee: "reviewer", reviewedBy: "peer", label: "ready to test", query: "all repositories" } as const;
  const all = Array.from({ length: 7 }, (_, i) => paths.map((_, n) => "org/r" + n + "/" + i)).flat().reverse();
  for (const page of [1, 2, 10, 11]) {
    const { forgePage: data, forgeError } = await sourceControl({ ...request, page });
    assert.ok(data, forgeError);
    assert.equal(data.total, all.length);
    assert.equal(data.more, page !== 11);
    assert.deepEqual(data.items.map(item => item.title), all.slice(30 * (page - 1), 30 * page));
    for (const item of data.items) {
      const n = Number(item.repository!.name.slice(1));
      assert.equal(item.project, paths[n]);
      assert.equal(item.url, "https://github.com/org/r" + n + "/pull/" + item.number);
      assert.ok(item.draft && item.reviewDecision === "APPROVED");
    }
  }
  const more = [46, 47, 48].map(n => checkout("extra " + n, "git@github.com:org/r" + n + ".git"));
  for (const query of ["unauthorized", "ratelimited"]) {
    const result = await sourceControl({ ...request, page: 1, query, projects: [...paths, ...more] });
    assert.match(result.forgeError ?? "", /Sign in|rate limit/);
    assert.ok((await queries()).filter(row => row.q?.includes(query)).length <= 3, "queued groups should stop");
  }
  const calls = (await queries()).filter(row => !/unauthorized|ratelimited/.test(row.q ?? ""));
  assert.ok(calls.some(row => row.page > 1));
  for (const { q, ids, names } of calls) {
    if (ids) { assert.ok(ids.length <= 30); continue; }
    assert.ok(names.length > 0 && names.length <= 16);
    for (const term of ["is:pr", "is:open", "author:dev", "assignee:reviewer", "review-requested:peer", 'label:"ready to test"', '"all repositories"'])
      assert.ok(q.includes(term));
    assert.doesNotMatch(q, /local |ORG\/R0/);
  }
});

test("GitHub search isolates rejected repositories, retains good items and warns on incomplete results", async t => {
  const { checkout, queries } = await fixture(t);
  const good = checkout("good", "https://example:credential@github.com/org/r0.git");
  const deleted = checkout("gone", "https://github.com/org/deleted.git");
  const other = checkout("other", "https://github.com.other.invalid/org/outside.git");
  const request = { op: "forge-list", cwd: good, projects: [deleted, other, good] as string[], page: 1, kind: "issues", state: "open", query: "incomplete" } as const;
  const { forgePage, forgeError } = await sourceControl(request);
  assert.ok(forgePage, forgeError);
  assert.equal(forgePage.items.length, 7);
  assert.equal(forgePage.project, good);
  assert.match(forgePage.warnings?.join(" ") ?? "", /deleted/);
  assert.match(forgePage.warnings?.join(" ") ?? "", /incomplete/i);
  assert.doesNotMatch(JSON.stringify([forgePage, await queries()]), /credential|outside/);
  const result = await sourceControl({ ...request, query: "ratelimited" });
  assert.match(result.forgeError ?? "", /rate limit/);
  assert.equal((await queries()).filter(row => row.q.includes("ratelimited")).length, 1);
});

test("out-of-scope or ambiguous rows never inherit a different checkout", async t => {
  const { checkout } = await fixture(t);
  const a = checkout("a", "https://github.com/org/r1");
  const b = checkout("b", "https://github.com/org/r2");
  const { forgePage: data, forgeError } = await sourceControl({ op: "forge-list", cwd: a,
    projects: [a, b], kind: "issues", state: "open", query: "mismatch", page: 1 });
  assert.ok(data, forgeError);
  assert.match(data.warnings?.join(" ") ?? "", /did not match/);
  assert.equal(data.items.length, 14);
  assert.ok(data.items.every(item => item.project === (item.repository?.name === "r1" ? a : b)));
});

test("single-repository searches keep direct pagination and make GitHub's result limit visible", async t => {
  const { checkout, queries } = await fixture(t);
  const cwd = checkout("alone", "git@github.com:org/r3");
  const { forgePage: data, forgeError } = await sourceControl({ op: "forge-list", cwd,
    kind: "issues", state: "all", query: "huge", page: 34 });
  assert.ok(data, forgeError);
  assert.equal(data.total, 1100);
  assert.equal(data.more, false);
  assert.equal(data.items.length, 10);
  assert.match(data.warnings?.join(" ") ?? "", /1,000/);
  assert.deepEqual((await queries()).map(row => row.page), [34]);
  const request = { op: "forge-list", cwd, kind: "issues", state: "all", query: "huge", page: 34 } as const;
  await sourceControl(request);
  await sourceControl({ ...request, refresh: true });
  assert.deepEqual((await queries()).map(row => row.page), [34, 34]);
});

test("aggregate pages cross 1,000 results and stop at the GitHub limit of each checkout", async t => {
  const { checkout, queries } = await fixture(t);
  const a = checkout("a", "git@github.com:org/r0");
  const b = checkout("b", "git@github.com:org/r1");
  const request = { op: "forge-list", cwd: a, projects: [a, b] as string[], kind: "issues", state: "open", query: "huge" } as const;
  const { forgePage: late, forgeError } = await sourceControl({ ...request, page: 35 });
  assert.ok(late, forgeError);
  assert.equal(late.total, 1550);
  assert.equal(late.accessibleTotal, 1450);
  assert.equal(late.more, true);
  assert.equal(late.items.length, 30);
  assert.ok(late.items.some(item => item.project === a) && late.items.some(item => item.project === b));
  const { forgePage: last } = await sourceControl({ ...request, page: 49 });
  assert.equal(last?.more, false);
  assert.deepEqual(last?.items.map(item => item.title), Array.from({ length: 10 }, (_, i) => "org/r1/" + (9 - i)));
  const calls = await queries();
  assert.ok(calls.every(row => row.page * row.size <= 1000));
  assert.equal(calls.length, 16);
});
