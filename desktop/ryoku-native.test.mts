import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRyokuPreferences, followsDesktop } from "./src/ryoku-native-api.ts";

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
