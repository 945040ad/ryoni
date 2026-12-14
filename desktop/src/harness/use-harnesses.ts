import { useCallback, useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import type { HarnessId, HarnessRequest, HarnessStatus } from "./harness-api";

interface Found { harnesses: HarnessStatus[]; defaultHarness: HarnessId }
// Kept between openings, so a menu shows what it knew last and then corrects itself.
let last: Found | undefined;

export function useHarnesses(call: EngineCall, active = true) {
  const [found, setFound] = useState(last);
  const request = useCallback(async (action: HarnessRequest) => {
    const reply = await call(action);
    if (!reply?.harnesses) return false;
    setFound(last = { harnesses: reply.harnesses, defaultHarness: reply.defaultHarness ?? "omp" });
    return true;
  }, [call]);
  useEffect(() => { if (active) void request({ op: "harnesses" }); }, [active, request]);
  return { harnesses: found?.harnesses ?? [], defaultHarness: found?.defaultHarness ?? "omp", request };
}
