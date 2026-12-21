import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { rateLimitMessage } from "./desktop-release.mjs";

export type HubStage = "package" | "applying" | "verifying";

// ryoku-host writes one event per line. Never send package output to the renderer.
// Its plan follows authorization. Only the install command produces log events.
export function followHubUpdate(output: Readable, report: (stage: HubStage) => void) {
  const lines = createInterface({ input: output });
  let stage: HubStage | undefined;
  lines.on("line", line => {
    let data;
    try { data = JSON.parse(line); } catch { return; }
    if (!stage && (data?.event === "plan" || (data?.event === "step" && data.index === 0 && data.phase === "start"))) {
      stage = "package";
    } else if (stage === "package" && data?.event === "log" && data.index === 0) {
      stage = "applying";
    } else if (stage !== "verifying" && data?.event === "step" && data.index === 0 && data.phase === "done" && data.exit === 0) {
      stage = "verifying";
    } else return;
    report(stage);
  });
  return lines;
}

export function hubUpdateError(error: unknown, until: number) {
  const { code, stdout = "", stderr = "" } = error as { code?: number; stdout?: string; stderr?: string };
  if (code === 126) return "Authorization cancelled.";
  const output = stderr + "\n" + stdout;
  const limited = output.match(/GitHub is limiting requests from this network\. Try again in (?:a minute|\d+ minutes)\./);
  if (limited) return until > Date.now() ? rateLimitMessage(until) : limited[0];
  if (output.includes("root staging dir: context deadline exceeded")) {
    return "Ryoku timed out checking the package. Update Ryoku before trying again.";
  }
  return "Couldn’t apply the update. Retry or open Installed apps in Ryoku Settings.";
}
