import { strict as assert } from "node:assert";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { after } from "node:test";

const root = await mkdtemp(join(tmpdir(), "ryoni-doctor-"));
process.env.RYONI_ENGINE_HOME = join(root, "engine");
process.env.XDG_STATE_HOME = join(root, "state");
process.env.XDG_RUNTIME_DIR = join(root, "run");
process.env.PATH = join(root, "bin") + delimiter + process.env.PATH;
const { doctorAvailable, doctorRequest, doctorTool, runRepair, withDoctor } = await import("./src/doctor");
const { answerConversationApproval, pendingConversationApprovals } = await import("./src/conversation-approvals");
const { answerSecretRequest } = await import("./src/secret-requests");
const { initialWorkspace, normalizeWorkspace } = await import("../desktop/src/fixtures");
const { doctorBotId, ryoniAuto } = await import("../desktop/src/model");
const { followsDesktop, defaultRyokuPreferences } = await import("../desktop/src/ryoku-native-api");
after(() => rm(root, { recursive: true, force: true }));

// Stands in for `ryoku doctor`: one finding, whose repair wants the password "open sesame".
await Promise.all(["bin", "state/ryoku", "run"].map(name => mkdir(join(root, name), { recursive: true })));
const finding = { id: "boot-images", name: "boot images", status: "todo", detail: "one image is stale" };
await writeFile(join(root, "bin/ryoku"), `#!/usr/bin/env bash
case "$*" in
  *--json*) echo '[${JSON.stringify(finding)}]';;
  *--events*)
    echo '{"event":"password"}'; again=false
    while IFS= read -r p; do
      [ "$p" = "open sesame" ] && { echo '{"event":"line","text":"rebuilt"}'; echo '{"event":"finding","finding":${JSON.stringify({ ...finding, status: "fixed" })}}'; echo '{"event":"done","ok":true}'; exit; }
      [ -z "$p" ] && { echo '{"event":"finding","finding":${JSON.stringify({ ...finding, status: "warn" })}}'; echo '{"event":"done","ok":true}'; exit; }
      echo '{"event":"password","again":true}'
    done;;
esac
`, { mode: 0o755 });
const origin = { id: "t1", title: "Doctor", kind: "bot" as const };
const asked = async (action: string) => {
  for (let turn = 0; turn < 200; turn++) {
    const row = pendingConversationApprovals().find(item => item.action === action);
    if (row) return row;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`${action} was never asked`);
};

test("Doctor is added once, and stays away after the owner deletes it", async () => {
  assert.equal(await doctorAvailable(), true);
  const first = withDoctor(initialWorkspace())!;
  assert.equal(first.bots.filter(bot => bot.id === doctorBotId).length, 1);
  const doctor = first.bots.find(bot => bot.id === doctorBotId)!;
  assert.equal(doctor.provider, "auto");
  assert.match(doctor.systemPrompt, /report evidence action/);
  assert.doesNotMatch(doctor.systemPrompt, /ryoku doctor --report/);
  assert.equal(withDoctor(first), undefined);
  const gone = normalizeWorkspace({ ...first, bots: first.bots.filter(bot => bot.id !== doctorBotId) })!;
  assert.equal(withDoctor(gone), undefined);
  assert.ok(withDoctor(gone, true)!.bots.some(bot => bot.id === doctorBotId));
});

test("workspace defaults follow Ryoku for a new workspace and keep a saved choice", () => {
  const fresh = initialWorkspace();
  assert.equal(followsDesktop(fresh.preferences.ryoku), true);
  assert.deepEqual(fresh.preferences.sharedModel, ryoniAuto);
  // No saved choice at all: a new workspace follows the Ryoku desktop.
  const existing = normalizeWorkspace({ ...fresh, preferences: {} })!;
  assert.equal(existing.preferences.ryoku?.native, true);
  assert.deepEqual(existing.preferences.sharedModel, ryoniAuto);
  // Ryoni wrote `native: false` for every workspace it loaded until 92e2f69, so an
  // older file cannot be told apart from an owner who turned this off on purpose.
  // Existing users are left alone: a saved false stays false.
  const legacy = normalizeWorkspace({ ...fresh, preferences: {
    ryoku: { native: false, machines: false, agentDesktop: false },
  } })!;
  assert.equal(legacy.preferences.ryoku?.native, false);
  assert.equal(followsDesktop(legacy.preferences.ryoku), false);
  const chosen = { harness: "ryoni", provider: "pool", model: "free" };
  const saved = normalizeWorkspace({ ...fresh, preferences: {
    sharedModel: chosen, ryoku: { ...defaultRyokuPreferences, native: false, machines: true },
  } })!;
  assert.equal(followsDesktop(saved.preferences.ryoku), false);
  assert.equal(saved.preferences.ryoku?.machines, true);
  assert.equal(saved.preferences.sharedModel.model, "free");
  assert.equal(saved.preferences.sharedModel.provider, chosen.provider);
  assert.equal(saved.preferences.sharedModel.harness, chosen.harness);
});

test("a repair asks, takes the password in a private card, and never returns it", async () => {
  const tool = doctorTool(() => origin, () => false);
  const job = tool.run({ action: "repair", id: "boot-images" }, new AbortController().signal);
  const approval = await asked("doctor");
  assert.deepEqual([approval.target, approval.detail], ["boot images", "one image is stale"]);
  answerConversationApproval(approval.id, true);
  await answerSecretRequest((await asked("secret")).id, { value: "wrong one" });
  const second = await asked("secret");
  assert.match(second.detail ?? "", /not accepted/);
  await answerSecretRequest(second.id, { value: "open sesame" });
  const said = String(await job);
  assert.equal(JSON.parse(said).repaired, true);
  assert.doesNotMatch(said, /sesame/);
});

test("a declined password, a read-only chat and a bad id change nothing", async () => {
  const signal = new AbortController().signal;
  assert.equal(JSON.parse(await runRepair("boot-images", async () => undefined, signal)).repaired, false);
  await assert.rejects(doctorTool(() => origin, () => true).run({ action: "repair", id: "boot-images" }, signal), /read-only/);
  await assert.rejects(doctorTool(() => origin, () => false).run({ action: "repair", id: "--dismiss" }, signal), /id of a finding/);
  await assert.rejects(doctorTool(() => origin, () => false).run({ action: "evidence", source: "service", unit: "--all" }, signal), /unit name/);
});

test("Ask Doctor carries the open findings, or why the update failed", async () => {
  assert.match((await doctorRequest("checks")).text, /Check this computer/);
  await writeFile(join(root, "state/ryoku/doctor.json"), JSON.stringify({ at: 1, findings: [finding, { ...finding, id: "x", status: "ok" }] }));
  const { text } = await doctorRequest("checks");
  assert.match(text, /found a problem/);
  assert.match(text, /- boot images: one image is stale/);
  await writeFile(join(root, "run/ryoku-update.json"), JSON.stringify({ phase: "error", label: "Installing packages", error: "conflicting files" }));
  assert.match((await doctorRequest("update")).text, /Installing packages: conflicting files/);
});
