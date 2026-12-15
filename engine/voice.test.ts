import { strict as assert } from "node:assert";
import test from "node:test";
import { initialWorkspace } from "../desktop/src/fixtures";
import { controllerBotId, doctorBotId } from "../desktop/src/model";
import { voiceReply, voiceThread, voiceTitle } from "./src/voice";

test("voice goes to the bot the owner last chose, never Doctor or a paused bot", () => {
  const workspace = initialWorkspace();
  const ordinary = workspace.bots.find(bot => bot.id !== controllerBotId && bot.id !== doctorBotId);
  if (ordinary) {
    const chosen = voiceThread({ ...workspace, selectedBot: ordinary.id });
    assert.equal(chosen.botId, ordinary.id);
    assert.equal(chosen.title, voiceTitle);
    const paused = { ...workspace, selectedBot: ordinary.id, bots: workspace.bots.map(bot => bot.id === ordinary.id ? { ...bot, paused: true } : bot) };
    assert.notEqual(voiceThread(paused).botId, ordinary.id);
  }
  assert.notEqual(voiceThread({ ...workspace, selectedBot: doctorBotId }).botId, doctorBotId);
  assert.throws(() => voiceThread({ ...workspace, bots: [] }), /Add a bot/);
});

test("voice keeps one thread and reports the reply when the turn ends", () => {
  const workspace = initialWorkspace();
  const first = voiceThread(workspace);
  const saved = { ...workspace, threads: [...workspace.threads, { ...first, messages: [{ id: "m1", role: "bot" as const, text: "Done.", at: 1 }] }] };
  assert.equal(voiceThread(saved).id, first.id);
  assert.deepEqual(voiceReply(saved, false, first.id, "m1"), { done: true, text: "Done.", failed: false });
  assert.deepEqual(voiceReply(saved, true, first.id, "m2"), { done: false });
  assert.equal(voiceReply(saved, false, first.id, "m2").failed, true);
});
