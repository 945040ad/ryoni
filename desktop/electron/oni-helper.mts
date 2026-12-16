import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type OniSelection = { harness: "ryoni" | "pi" | "omp"; provider: string; model: string };
export type OniPreferences = OniSelection & { enabled: boolean; browser: boolean; configured: boolean };
export type OniChange = { enabled: boolean } | { browser: boolean } | OniSelection;
export type OniReply = { preferences?: OniPreferences; error?: string };

const oniHarness = (value: unknown) => value === "ryoni" || value === "pi" || value === "omp";

function validChange(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const patch = value as Record<string, unknown>;
  if (keys.length === 1) return typeof patch.enabled === "boolean" || typeof patch.browser === "boolean";
  return keys.length === 3 && oniHarness(patch.harness) &&
    typeof patch.provider === "string" && /^\w[\w.-]{0,127}$/.test(patch.provider) &&
    typeof patch.model === "string" && /^\w[\w.\-:@/+\[\]]{0,255}$/.test(patch.model);
}

export async function oniHelper(action: unknown, patch?: unknown): Promise<OniReply> {
  if (typeof action !== "string" || !["preferences", "configure", "summon"].includes(action) ||
      (action === "configure" ? !validChange(patch) : patch !== undefined)) {
    throw new Error("Invalid Oni Helper request.");
  }
  const installed = join(homedir(), ".local/bin/oni-helper");
  return new Promise(resolve => {
    const child = execFile(existsSync(installed) ? installed : "oni-helper", [action], { timeout: 14_000, maxBuffer: 65_536 }, (error, stdout, stderr) => {
      if (error) {
        resolve({ error: error.code === "ENOENT" ? "Install Oni Helper on this computer, then try again."
          : /usage: oni-helper/i.test(stderr) ? "Update Oni Helper on this computer, then try again."
          : /start oni-helper\.service/i.test(stderr) ? "Start the Oni Helper service on this computer, then try again."
          : stderr.trim().replace(/^oni-helper: /, "").slice(0, 300) || "Oni Helper didn’t respond. Try again." });
        return;
      }
      if (action === "summon") { resolve({}); return; }
      try {
        const { enabled, browser, configured, harness, provider, model } = JSON.parse(stdout);
        if ([enabled, browser, configured].every(value => typeof value === "boolean") && oniHarness(harness) &&
            typeof provider === "string" && typeof model === "string" && (!configured || validChange({ harness, provider, model }))) {
          resolve({ preferences: { enabled, browser, configured, harness, provider, model } });
          return;
        }
      } catch { /* Old versions don't return JSON. */ }
      resolve({ error: "Update Oni Helper on this computer, then try again." });
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(action === "configure" ? JSON.stringify(patch) : undefined);
  });
}
