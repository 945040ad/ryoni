import { useEffect, useState } from "react";

interface Exit { scope: string; mounted: boolean; still: boolean }

/** A new scope (another chat) drops the old panel at once and carries an open one over without its open move. */
export function switchScope(state: Exit, scope: string, open: boolean): Exit {
  if (scope !== state.scope) return { scope, mounted: open, still: open };
  return !open && state.still ? { ...state, still: false } : state;
}

/** Keeps a part mounted for the style's layout move after it is asked to close, so it can leave the way it came. */
export function useExit(open: boolean, scope = "") {
  const [state, setState] = useState<Exit>({ scope, mounted: open, still: false });
  const next = switchScope(state, scope, open);
  if (next !== state) setState(next);
  const mounted = next.mounted;
  useEffect(() => {
    if (open) { setState(s => s.mounted ? s : { ...s, mounted: true }); return; }
    const root = document.documentElement;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || "ryokuReducedMotion" in root.dataset;
    // The browser hands a custom time back normalised, so 180ms arrives as ".18s".
    const move = getComputedStyle(root).getPropertyValue("--layout-move").trim();
    const ms = (parseFloat(move) || 0) * (move.endsWith("ms") ? 1 : 1000);
    const timer = setTimeout(() => setState(s => ({ ...s, mounted: false })), still ? 0 : ms);
    return () => clearTimeout(timer);
  }, [open, scope]);
  return { mounted: open || mounted, leaving: !open && mounted, still: next.still && open };
}
