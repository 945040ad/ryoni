import assert from "node:assert/strict";
import test from "node:test";
import { version } from "./version.mjs";

test("one version per desktop push, including both inclusive rollover boundaries", () => {
  for (const [run, expected] of [[1, "0.1.0"], [2, "0.1.1"], [31, "0.1.30"], [32, "0.2.0"],
    [3100, "0.100.30"], [3101, "1.0.0"], [3132, "1.1.0"], [6232, "2.0.0"]]) assert.equal(version(run), expected);
  for (const invalid of [0, -1, 1.3, NaN]) assert.throws(() => version(invalid));
});
