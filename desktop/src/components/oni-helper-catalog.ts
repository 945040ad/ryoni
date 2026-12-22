import type { OniPreferences, OniReply, OniStray } from "../../electron/oni-helper.mjs";
import type { AgentProvider } from "../engine-api";
import type { HarnessStatus } from "../harness/harness-api";
import { emberStandsIn } from "../harness/harness-api.ts";

export type OniCatalog = { harnesses?: HarnessStatus[]; providers?: AgentProvider[] | null };

/** note: why the account server refuses Ember now, from Ryoni's own check. Oni Helper itself knows only some reasons. */
export function oniEmberRow(prefs: OniPreferences, note?: string) {
  if (prefs.harness !== "ryoni" || prefs.provider !== "ember" || prefs.model !== "ember") return;
  const state = prefs.ember;
  return {
    text: state?.ready ? "Ready to use" : prefs.enabled && note || state?.why || (prefs.enabled ? "Could not check Ryoku Ember. Try again." : "Oni Helper is off."),
    button: state?.action === "ember-plan" ? "See plans" : state?.action ? "Open Ryoku Account" : undefined,
    offerAuto: !state?.ready,
  };
}

export function oniChoice(catalog: OniCatalog | undefined, id: "ryoni" | "pi" | "omp") {
  const row = catalog?.harnesses?.find(item => item.id === id);
  const providers = catalog?.providers;
  if (!catalog) return { problem: "Checking…" };
  if (!row) return { problem: "Couldn’t check this harness. Try refreshing." };
  if (!row.installed) return { problem: "Not installed on this computer.", destination: "harnesses" };
  if (!row.enabled) return { problem: "Turned off in Other agents.", destination: "harnesses" };
  if (row.problem) return { problem: row.problem, destination: "harnesses" };
  if (id === "omp") {
    if (providers === undefined) return { problem: "Checking…" };
    if (!providers) return { problem: "Couldn’t check OMP accounts. Try refreshing." };
    if (!providers.some(item => item.connected)) return { problem: "Connect an OMP account to use it here.", destination: "credentials" };
    const connected = providers.filter(item => item.connected && item.modelCount > 0);
    if (!connected.length) return { problem: "No models available for your OMP accounts.", destination: "credentials" };
    return { accepts: (provider: string) => connected.some(item => item.id === provider) };
  }
  if (id === "ryoni") {
    // An explicit choice remains saved even while its account is unavailable.
    const ember = (provider: string, model: string) => provider === "ember" && model === "ember";
    const accepts = (provider: string, model: string) => ember(provider, model) || row.models.some(item => item.provider === provider && item.id === model);
    return { accepts, answers: (provider: string, model: string) => accepts(provider, model)
      || emberStandsIn(provider, model) && row.models.some(item => item.provider === "ember") };
  }
  if (row.signedIn === false) return { problem: "Sign in to Pi to see your models.", destination: "harnesses" };
  if (!row.models.length) return { problem: "Pi has no available models.", destination: "harnesses" };
  return { accepts: (provider: string, model: string) => row.models.some(item => item.provider === provider && item.id === model) };
}

// The leftover rows one page shows: system browsers Ryoku recorded a policy for, and
// the ones that hold an entry Ryoku never wrote (a line, no button).
export type OniLeft = { held: string[]; foreign: OniStray[] };

// A reply about one browser sets that browser and keeps the rest; a full read replaces
// the lists, because it read every browser.
export function oniKeepLeft(current: OniLeft, reply: Pick<OniReply, "left" | "foreign">, only?: string): OniLeft {
  const held = reply.left ?? [], foreign = reply.foreign ?? [];
  if (!only) return { held: [...new Set(held)], foreign };
  return { held: [...new Set(current.held.filter(id => id !== only).concat(held.filter(id => id === only)))],
    foreign: current.foreign.filter(f => f.id !== only).concat(foreign.filter(f => f.id === only)) };
}
