import { useState, type RefObject } from "react";
import { environmentStorageKey } from "../ssh-environment-api";

const defaultShare = 46;
const key = () => environmentStorageKey("ryoni.visual.split");
function readShare() {
  try {
    const value = Number(localStorage.getItem(key()));
    if (value >= 15 && value <= 85) return value;
  } catch { /* Keep the divider usable without local storage. */ }
  return defaultShare;
}

export function useVisualSplit(panel: RefObject<HTMLElement | null>) {
  const [share, setShare] = useState(readShare);
  const [dragging, setDragging] = useState(false);

  function change(percent: number, persist = true) {
    const width = panel.current?.parentElement?.clientWidth;
    if (!width) return;
    const minimum = Math.max(15, 100 * 320 / width);
    const maximum = Math.min(85, 100 * (1 - 360 / width));
    const value = Math.max(minimum, Math.min(maximum, percent));
    setShare(value);
    if (persist) {
      try { localStorage.setItem(key(), String(value)); } catch { /* Session only. */ }
    }
  }

  const divider = <div className="visual-split" role="separator" aria-orientation="vertical"
    aria-label="Resize visual workspace" tabIndex={0} aria-valuenow={Math.round(share)}
    aria-valuemin={15} aria-valuemax={85} title="Drag to resize · Double-click to reset"
    onDoubleClick={() => change(defaultShare)}
    onKeyDown={event => {
      const step = event.shiftKey ? 10 : 2;
      if (event.key === "ArrowLeft") change(share + step);
      else if (event.key === "ArrowRight") change(share - step);
      else if (event.key === "Home") change(15);
      else if (event.key === "End") change(85);
      else if (event.key === "Enter") change(defaultShare);
      else return;
      event.preventDefault();
    }}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const bounds = panel.current?.parentElement?.getBoundingClientRect();
      if (bounds?.width) change(100 * (bounds.right - event.clientX) / bounds.width, false);
    }}
    onLostPointerCapture={() => { setDragging(false); change(share); }} />;
  return { divider, dragging, basis: `clamp(320px, ${share}%, 100% - 360px)` };
}
