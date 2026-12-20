import { setTimeout as delay } from "node:timers/promises";

type SourceKind = "screen" | "window";

export async function captureSources<T>(list: (types: SourceKind[]) => Promise<T[]>, x11: boolean) {
  // On Wayland an empty list can mean the user dismissed the system picker.
  let sources = await list(["screen", "window"]);
  if (!sources.length && x11) {
    await delay(200);
    sources = await list(["screen", "window"]);
    if (!sources.length) sources = await list(["screen"]);
  }
  return sources;
}
