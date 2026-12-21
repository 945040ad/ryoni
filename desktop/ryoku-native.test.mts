import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRyokuPreferences, followsDesktop, nativePollMs, ryokuSettingsLink } from "./src/ryoku-native-api.ts";

test("launch links pick views or saved conversations, never message text", async () => {
  const { parseLaunchLink } = await import("./electron/chat-links-api.mts");
  assert.deepEqual(parseLaunchLink("ryoni://view/ryoku-settings"), { kind: "view", view: "ryoku-settings" });
  assert.deepEqual(parseLaunchLink("ryoni://view/new-chat"), { kind: "view", view: "new-chat" });
  for (const suffix of ["?text=hello", "#text=hello", "/hello", "?message=hello", "#prompt=hello%20world"]) {
    for (const link of ["ryoni://view/new-chat", "ryoni://view/ryoku-settings", "ryoni://bot/doctor/thread"]) {
      assert.equal(parseLaunchLink(link + suffix), undefined);
    }
  }
  assert.deepEqual(parseLaunchLink("ryoni://bot/doctor/thread#prompt=message-id"), { kind: "bot", botId: "doctor", id: "thread", prompt: "message-id" });
});

test("Ryoni follows the desktop's style unless the person turned it off", () => {
  assert.equal(followsDesktop(undefined), true);
  assert.equal(followsDesktop({}), true);
  assert.equal(followsDesktop({ machines: true }), true);
  assert.equal(followsDesktop(defaultRyokuPreferences), true);
  assert.equal(followsDesktop({ native: false }), false);
  // Settings saves the whole group, so a stored off survives the defaults laid under it
  assert.equal(followsDesktop({ ...defaultRyokuPreferences, ...{ native: false, machines: true } }), false);
});

test("a Ryoku desktop has its companion switched on before anyone touches Settings", () => {
  assert.deepEqual(defaultRyokuPreferences, { native: true, machines: true, agentDesktop: true });
});

test("chat settings buttons only accept exact page IDs", () => {
  assert.equal(ryokuSettingsLink("ryoku-settings:displays"), "displays");
  assert.equal(ryokuSettingsLink("ryoku-settings:ryostore"), "ryostore");
  for (const url of ["ryoku-settings:toString", "ryoku-settings:%73tyle", "ryoku-settings:style?text=x", "ryoni://view/style"]) {
    assert.equal(ryokuSettingsLink(url), undefined);
  }
});

test("only a machine following the Ryoku look is polled often", () => {
  assert.equal(nativePollMs({ shell: true, follow: true }), 1_500);
  const machinesOn = { shell: true, follow: false, machines: true };
  assert.equal(nativePollMs(machinesOn), 18_000);
  assert.equal(nativePollMs({ shell: false, follow: true }), 18_000);
  assert.equal(nativePollMs({ shell: false, follow: false }), 18_000);
});
