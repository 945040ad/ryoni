import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const home = await mkdtemp(join(tmpdir(), "ryoni-ryoport-"));
const old = { ...process.env };
function setEnv(values: NodeJS.ProcessEnv) {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, values);
}
setEnv({ HOME: home, PATH: home, RYONI_ENGINE_HOME: home, RYOPORT_ALIAS: "secret", RYOPORT_ASKPASS: "1", SSH_ASKPASS_REQUIRE: "force" });
after(async () => { setEnv(old); await rm(home, { recursive: true, force: true }); });

const host = { alias: "atlas", group: "Web", pinned: true, port: 2222, tags: ["demo"], hostName: "secret.example",
  identityFile: "/secret/identity", notes: "secret", user: "secret", proxyJump: "secret", pve: { token: "secret" } };
const box = { id: "123", name: "web-db", state: "running", health: "healthy", restartCount: 3, image: "db:latest",
  compose: { project: "web", workingDir: "/secret" }, ports: [{ hostIp: "secret", hostPort: 8080, containerPort: 80, protocol: "tcp" }],
  command: ["secret"], mounts: [{ source: "/secret" }], networks: [{ ip: "secret" }] };
const save = (name: string, data: unknown) => writeFile(join(home, name), JSON.stringify(data));
const log = () => readFile(join(home, "calls"), "utf8");
await save("servers", [host, { alias: "-invalid" }]);
await save("containers", [box]);
for (const name of ["ryoku-shell", "ryovm", "ryoport", "ryossh"]) {
  await writeFile(join(home, name), `#!/bin/sh
echo "${name} $*" >> "$HOME/calls"
case "${name} $*" in
  'ryoport version') echo 1.0.1 ;;
  'ryoport --help')
    if test -e "$HOME/legacy"; then echo 'usage: ryoport [--page home|servers|containers|activity] | version | <machine>' >&2
    else echo 'usage: ryoport [--page home|servers|containers] | version | containers | <machine>' >&2
    fi
    exit 2 ;;
  'ryoport containers') /bin/cat "$HOME/containers" ;;
  'ryossh list')
    if test -n "$RYOPORT_ASKPASS$RYOPORT_ALIAS$SSH_ASKPASS_REQUIRE"; then echo 'secret'; exit 1; fi
    /bin/cat "$HOME/servers" ;;
  'ryossh ping atlas') echo '{"alias":"atlas","up":true,"sshUp":true,"rttMs":34}' ;;
  'ryossh connect atlas') echo '{"alias":"atlas","launched":true}' ;;
  'ryoport --select '*|'ryoport --page '*) exit 0 ;;
  *) echo 'secret error' >&2; exit 1 ;;
esac
`, { mode: 0o700 });
}
const { ryoportRequest, ryoportTool } = await import("./src/integrations/ryoku/ryoport");
const { pendingConversationApprovals, answerConversationApproval } = await import("./src/conversation-approvals");

test("Ryoport inventory stays local, respects the integration switch and shares only display fields", async () => {
  await assert.rejects(ryoportRequest({ op: "ryoport-inventory" }, false), /Enable Ryoport/);
  const { ryoportInventory: rows } = await ryoportRequest({ op: "ryoport-inventory" }, true);
  assert.ok(rows);
  assert.deepEqual(rows.servers, [{ alias: "atlas", pinned: true, port: 2222, group: "Web", tags: ["demo"] }]);
  assert.deepEqual(rows.containers, [{ name: "web-db", image: "db:latest", health: "healthy", state: "running", project: "web",
    ports: ["8080 → 80/tcp"], restarts: 3 }]);
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
  assert.doesNotMatch(await log(), /ping|connect|--select|--page/);
});

test("legacy Ryoport cannot treat the containers verb as a VM name, and section errors stay separate", async () => {
  const before = await log();
  await save("legacy", true);
  const { ryoportInventory: legacy } = await ryoportRequest({ op: "ryoport-inventory" }, true);
  await rm(join(home, "legacy"));
  assert.ok(legacy?.containerError);
  assert.equal(legacy.servers.length, 1);
  assert.doesNotMatch((await log()).slice(before.length), /ryoport containers/);
  await save("servers", "secret error");
  const { ryoportInventory: partial } = await ryoportRequest({ op: "ryoport-inventory" }, true);
  await save("servers", [host]);
  assert.ok(partial?.serverError);
  assert.equal(partial.containers.length, 1);
  assert.doesNotMatch(JSON.stringify(partial), /secret/);
});

test("an exact one-use preview binds the target to the approved command and detects a changed alias", async () => {
  const preview = { op: "ryoport-preview", action: "ping", name: "atlas" } as const;
  for (const name of ["--help", "unknown", "atlas; ls", "atlas\nconnect", ""]) {
    await assert.rejects(ryoportRequest({ ...preview, name }, true));
  }
  await assert.rejects(ryoportRequest({ ...preview, action: "remove" as "ping" }, true));
  const { ryoportPreview: ping } = await ryoportRequest(preview, true);
  assert.equal(ping?.command, "ryossh ping atlas");
  assert.doesNotMatch(await log(), /ping|connect/);
  const confirm = { op: "ryoport-confirm", id: ping.id } as const;
  const { ryoportResult: result } = await ryoportRequest(confirm, true);
  assert.equal(result?.rttMs, 34);
  assert.equal(result?.sshUp, true);
  await assert.rejects(ryoportRequest(confirm, true), /expired/);
  const { ryoportPreview: connect } = await ryoportRequest({ ...preview, action: "connect" }, true);
  assert.equal(connect?.command, "ryossh connect atlas");
  await save("servers", [{ ...host, hostName: "changed.example" }]);
  await assert.rejects(ryoportRequest({ ...confirm, id: connect.id }, true), /changed/);
  await save("servers", [host]);
  assert.doesNotMatch(await log(), /ryossh connect/);
});

test("expiry and a replaced container invalidate an outstanding preview", async t => {
  const preview = { op: "ryoport-preview", action: "container", name: "web-db" } as const;
  const { ryoportPreview: original } = await ryoportRequest(preview, true);
  assert.ok(original);
  await save("containers", [{ ...box, id: "replacement" }]);
  await assert.rejects(ryoportRequest({ op: "ryoport-confirm", id: original.id }, true), /changed/);
  await save("containers", [box]);
  const { ryoportPreview: stale } = await ryoportRequest(preview, true);
  assert.ok(stale);
  const future = Date.now() + 121_000;
  t.mock.method(Date, "now", () => future);
  await assert.rejects(ryoportRequest({ op: "ryoport-confirm", id: stale.id }, true), /expired/);
  assert.doesNotMatch(await log(), /--select/);
});

test("Ryoport desktop routes use only known resources and explicit page names", async () => {
  for (const [action, name, command] of [
    ["server", "atlas", "--select server:atlas"], ["container", "web-db", "--select container:web-db"],
    ["servers", undefined, "--page servers"], ["containers", undefined, "--page containers"],
  ] as const) {
    const { ryoportPreview: preview } = await ryoportRequest({ op: "ryoport-preview", action, name }, true);
    assert.equal(preview?.command, "ryoport " + command);
    assert.ok((await ryoportRequest({ op: "ryoport-confirm", id: preview.id }, true)).ryoportResult?.message);
    for (let i = 0; i < 40 && !(await log()).includes(preview.command); i++) await delay(10);
    assert.ok((await log()).includes(preview.command));
  }
});

test("agent requests show the command and need owner approval even on full-access turns", async () => {
  const tool = ryoportTool(() => ({ kind: "bot", id: "a", title: "Chat", fullAccess: true, cwd: home }), () => true, () => undefined);
  const signal = AbortSignal.timeout(5000);
  const inventory = await tool.run({ action: "inventory" }, signal);
  assert.match(String(inventory), /atlas/);
  assert.doesNotMatch(String(inventory), /secret/);
  // This is the read the consent has to name: it shares saved server names and ports with no card.
  assert.match(String(inventory), /"alias":"atlas","port":2222/);
  assert.equal(pendingConversationApprovals().length, 0, "an inventory read asks for nothing");
  const { ryoportConsent } = await import("../desktop/src/integrations/ryoku/ryoku-native-api");
  assert.equal(ryoportConsent, "Chats can read your saved SSH servers (names and ports), virtual machines and containers when they need them.");
  for (const allow of [false, true]) {
    const pending = tool.run({ action: "connect", name: "atlas" }, signal);
    for (let i = 0; i < 100 && !pendingConversationApprovals().length; i++) await delay(10);
    const [request] = pendingConversationApprovals();
    assert.equal(request.ryoportCommand, "ryossh connect atlas");
    assert.doesNotMatch(await log(), /ryossh connect/);
    answerConversationApproval(request.id, allow);
    if (allow) assert.match(String(await pending), /atlas/);
    else await assert.rejects(pending, /not approve/);
  }
  assert.equal((await log()).match(/ryossh connect atlas/g)?.length, 1);
});
