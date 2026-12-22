import { execFile } from "node:child_process";
import { OmpError } from "./harness/omp/client";

/** This computer's Ember key. The desktop's Ryoku Account makes it, so nobody types or sees one. */
export function emberKey(): Promise<string> {
  return new Promise((resolve, reject) => execFile("ryoku-hub", ["account", "ember"], { timeout: 60_000 }, (error, stdout) => {
    let key: unknown;
    try { key = JSON.parse(stdout).key; } catch { /* refused below */ }
    if (!error && typeof key === "string" && key.startsWith("emb_")) resolve(key);
    else reject(new OmpError("Sign in to your Ryoku Account in Ryoku Settings first. Ember comes with Ryoku Ember."));
  }));
}
