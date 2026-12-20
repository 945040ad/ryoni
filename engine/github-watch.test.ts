import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { githubWatchFor } from "../desktop/src/bot-connectors-api";

const purpose = "Check acme/widgets GitHub repo for issues and PRs every 10 mins, summarize and skip ones I've seen.";

test("only offer a watch for one explicit GitHub repository, supported items and a clear interval", () => {
  const watch = githubWatchFor(purpose)!;
  assert.equal(watch.target, "acme/widgets");
  assert.equal(watch.watchMinutes, 10);
  assert.deepEqual(watch.events, ["IssuesEvent", "PullRequestEvent"]);
  assert.deepEqual(githubWatchFor("Check https://github.com/acme/widget-kit for pull requests every 15 minutes")?.events, ["PullRequestEvent"]);
  for (const other of ["Watch issues every 10 minutes", "Check acme/widgets issues every 10 min", "Watch GitHub acme/widgets issues",
    "Watch GitHub acme/widgets and acme/docs issues every 5 minutes", "GitHub acme/.. PRs every 10m", "GitHub acme/widgets pushes every 3m",
    "GitHub acme/widgets PRs every 0 min", "Check https://example.com/acme/widgets GitHub PRs every 10 minutes"]) {
    assert.equal(githubWatchFor(other), undefined, other);
  }
});

test("a reviewed GitHub watch groups new items, skips old and repeated items, and never delivers while paused", async t => {
  const dir = await mkdtemp(join(tmpdir(), "ryoni-watch-"));
  const previous = { ...process.env };
  process.env.RYONI_ENGINE_HOME = dir;
  process.env.PATH = dir + ":" + process.env.PATH;
  t.after(async () => {
    process.env.PATH = previous.PATH;
    if (previous.RYONI_ENGINE_HOME) process.env.RYONI_ENGINE_HOME = previous.RYONI_ENGINE_HOME;
    else delete process.env.RYONI_ENGINE_HOME;
    await rm(dir, { recursive: true, force: true });
  });
  const { openBotConnectors } = await import("./src/bot-connectors");
  const { githubOpenTool, withGitHubAttachments } = await import("./src/bot-connector-sources");
  const { engineHome } = await import("./src/paths");
  assert.equal(engineHome, dir);
  await writeFile(join(dir, "gh"), `#!${process.execPath}
const endpoint = process.argv.at(-1);
if (process.argv[process.argv.indexOf("--method")+1] !== "GET") process.exit(2);
if (endpoint === "user") console.log('{"login":"tester"}');
else if (endpoint === "repos/acme/widgets") console.log('{"full_name":"acme/widgets"}');
else if (endpoint.startsWith("repos/acme/widgets/issues?state=open&")) console.log(require("node:fs").readFileSync(__dirname + "/items", "utf8"));
else process.exit(3);`, { mode: 0o700 });
  const deliveries: string[] = [];
  let botPaused = false;
  const connector = await openBotConnectors(() => true, async (_, event) => {
    deliveries.push(JSON.stringify(event.body));
    return "thread";
  }, () => false, async () => "", () => !botPaused);
  t.after(() => connector.close());
  const botId = "scout", config = githubWatchFor(purpose)!;
  let evidence: Record<string, unknown> | undefined;
  const snapshot = githubOpenTool(config, data => { evidence = data; });
  const read = async () => JSON.parse(String(await snapshot.run({ target: "other/repo" }, new AbortController().signal)));
  await writeFile(join(dir, "items"), "[]");
  assert.deepEqual((await read()).counts, { issues: 0, pullRequests: 0 });
  await writeFile(join(dir, "items"), "{}");
  await assert.rejects(read, /incomplete list/);
  await assert.rejects(snapshot.run({}, AbortSignal.abort()), { name: "AbortError" });
  const connect = (watchMinutes: number) => connector.handle({ op: "bot-connector-connect", botId, config: { ...config, watchMinutes } });
  for (const minutes of [0, -1, 1.5, 1441]) assert.ok((await connect(minutes)).connectorError);
  const result = await connect(10);
  assert.equal(result.botConnectors?.[0]?.watchMinutes, 10);
  const connectorId = result.botConnectorId!;
  assert.ok((await connect(10)).connectorError, "no duplicate watch");
  const edit = { op: "bot-connector-update" as const, botId, connectorId, prompt: "Send short summaries", events: config.events };
  assert.equal((await connector.handle(edit)).botConnectors?.[0]?.watchMinutes, 10);
  assert.ok((await connector.handle({ ...edit, events: ["PushEvent"] })).connectorError);
  assert.equal((await connector.handle({ ...edit, watchMinutes: 15 })).botConnectors?.[0]?.watchMinutes, 15);
  const check = () => connector.handle({ op: "bot-connector-check", botId, connectorId });
  const issue = (number: number, time: number) => ({ number, title: "Item " + number, created_at: new Date(time).toISOString(), body: "Untrusted text" });
  const now = Date.now() + 100;
  const image = "https://github.com/user-attachments/assets/da7f4b34-da9c-4b14-9805-b807a34684af";
  await writeFile(join(dir, "items"), JSON.stringify([
    { ...issue(3, now), pull_request: {}, body: "Change the menu. " + "a".repeat(3500) + " ![menu](" + image + ")" },
    issue(2, now), issue(1, now - 86400000),
  ]));
  const report = await read();
  assert.equal(report.repository, config.target, "the model cannot change the repository");
  assert.deepEqual(report.counts, { issues: 2, pullRequests: 1 });
  assert.deepEqual(report.items[0].attachments, [image]);
  const linked = withGitHubAttachments("Menu issue", evidence);
  assert.match(linked, /#3.+Screenshot 1/);
  assert.ok(linked.includes(image), "preserve a screenshot even if the model left it out");
  assert.equal(withGitHubAttachments(linked, evidence), linked);
  assert.equal(withGitHubAttachments("No files", { number: 3, attachments: ["https://example.org/not-github", image + ") [other](bad"] }), "No files");
  assert.equal(withGitHubAttachments("QUESTION: Which issue?", evidence), "QUESTION: Which issue?");
  assert.equal(deliveries.length, 0, "a one-time report does not start a delivery");
  assert.equal((await check()).botConnectors?.[0].error, undefined);
  assert.equal(deliveries.length, 1);
  assert.match(deliveries[0], /https:\/\/github.com\/acme\/widgets\/pull\/3/);
  assert.match(deliveries[0], /https:\/\/github.com\/acme\/widgets\/issues\/2/);
  assert.ok(deliveries[0].includes(image));
  assert.ok(withGitHubAttachments("Digest", JSON.parse(deliveries[0])).includes(image));
  assert.doesNotMatch(deliveries[0], /Item 1/);
  await check();
  assert.equal(deliveries.length, 1);
  botPaused = true;
  await writeFile(join(dir, "items"), JSON.stringify([issue(4, now + 1000)]));
  await check();
  assert.equal(deliveries.length, 1, "pausing the bot also pauses its watch");
  botPaused = false;
  await connector.handle({ op: "bot-connector-pause", botId, connectorId, paused: true });
  await check();
  assert.equal(deliveries.length, 1);
});
