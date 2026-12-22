import { useEffect, useState } from "react";

/** Keeps a part mounted for the style's layout move after it is asked to close, so it can leave the way it came. */
export function useExit(open: boolean) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    const root = document.documentElement;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || "ryokuReducedMotion" in root.dataset;
    const timer = setTimeout(() => setMounted(false), still ? 0 : parseFloat(getComputedStyle(root).getPropertyValue("--layout-move")) || 0);
    return () => clearTimeout(timer);
  }, [open]);
  return { mounted: open || mounted, leaving: !open && mounted };
}
