import { useEffect, useState } from "react";

/** Keeps a part mounted for the style's layout move after it is asked to close, so it can leave the way it came. */
export function useExit(open: boolean) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    const root = document.documentElement;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || "ryokuReducedMotion" in root.dataset;
    // The browser hands a custom time back normalised, so 180ms arrives as ".18s".
    const move = getComputedStyle(root).getPropertyValue("--layout-move").trim();
    const ms = (parseFloat(move) || 0) * (move.endsWith("ms") ? 1 : 1000);
    const timer = setTimeout(() => setMounted(false), still ? 0 : ms);
    return () => clearTimeout(timer);
  }, [open]);
  return { mounted: open || mounted, leaving: !open && mounted };
}
