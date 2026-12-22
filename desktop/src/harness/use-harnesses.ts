import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { EngineCall } from "../engine-api";
import type { HarnessId, HarnessRequest, HarnessStatus } from "./harness-api";

interface Found { harnesses: HarnessStatus[]; defaultHarness: HarnessId }
// Settings can install or disable a harness while the draft is still mounted.
let last: Found | undefined;
let revision = 0;
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useHarnesses(call: EngineCall, active = true) {
  const found = useSyncExternalStore(subscribe, () => last, () => last);
  const request = useCallback(async (action: HarnessRequest) => {
    const started = revision;
    const reply = await call(action);
    if (!reply?.harnesses) return false;
    // A slow probe of another program can finish after a provider was added or removed.
    if (action.op === "harnesses" && started !== revision) return true;
    if (action.op !== "harnesses") revision++;
    last = { harnesses: reply.harnesses, defaultHarness: reply.defaultHarness ?? "ryoni" };
    for (const notify of listeners) notify();
    return true;
  }, [call]);
  useEffect(() => { if (active) void request({ op: "harnesses" }); }, [active, request]);
  return { harnesses: found?.harnesses ?? [], defaultHarness: found?.defaultHarness ?? "ryoni", request };
}
