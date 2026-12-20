import assert from "node:assert/strict";
import { test } from "node:test";
import { captureSources } from "./electron/capture-sources.mts";

test("a transient empty X11 picker recovers even when the combined list stays empty", async () => {
  const attempts: string[][] = [];
  const result = await captureSources(async types => {
    attempts.push(types);
    return types.length === 1 && types.includes("screen") ? ["Display 1"] : [];
  }, true);
  assert.deepEqual(result, ["Display 1"]);
  assert.deepEqual(attempts, [["screen", "window"], ["screen", "window"], ["screen"]]);
});

test("a dismissed system portal is never prompted a second time", async () => {
  let calls = 0;
  assert.deepEqual(await captureSources(async () => { calls++; return []; }, false), []);
  assert.equal(calls, 1);
});

test("a normal selection keeps every source and does not repeat enumeration", async () => {
  let calls = 0;
  const choices = ["Display 1", "Editor", "Browser"];
  assert.deepEqual(await captureSources(async () => { calls++; return choices; }, true), choices);
  assert.equal(calls, 1);
});
