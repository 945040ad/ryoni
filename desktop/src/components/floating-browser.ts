import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

type Position = { top: number; left: number; width: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function useFloatingBrowser() {
  const panel = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<Position>();
  const drag = useRef<{ x: number; y: number; start: Position } | undefined>(undefined);
  const active = !!position;
  const placed = useRef(false);
  function fit(next: Position) {
    const element = panel.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const width = clamp(next.width, Math.min(275, parent.clientWidth - 16), Math.min(800, parent.clientWidth - 16));
    const height = element.offsetHeight;
    const composer = parent.querySelector(".composer-footer")?.getBoundingClientRect();
    const bounds = parent.getBoundingClientRect();
    const top = placed.current ? next.top : (composer?.top ?? bounds.bottom) - bounds.top - height - 14;
    const fitted = { width, top: clamp(top, 8, parent.clientHeight - height - 8), left: clamp(next.left, 8, parent.clientWidth - width - 8) };
    setPosition(old => old && old.width === width && old.top === fitted.top && old.left === fitted.left ? old : fitted);
  }
  useLayoutEffect(() => {
    const element = panel.current;
    const parent = element?.parentElement;
    if (!active || !element || !parent) return;
    // A narrow page can be taller than it is wide. Follow its actual frame until the user places it.
    const align = () => fit({ width: element.offsetWidth, left: element.offsetLeft, top: element.offsetTop });
    const observer = new ResizeObserver(align);
    observer.observe(parent);
    observer.observe(element);
    const composer = parent.querySelector(".composer-footer");
    if (composer) observer.observe(composer);
    align();
    return () => observer.disconnect();
  }, [active]);

  function pointer(resize: boolean) {
    return {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0 || !position) return;
        placed.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, start: position };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !drag.current) return;
        const { x, y, start } = drag.current;
        const dx = event.clientX - x, dy = event.clientY - y;
        fit(resize ? { ...start, width: start.width + dx } : { ...start, left: start.left + dx, top: start.top + dy });
      },
      onLostPointerCapture() { drag.current = undefined; },
    };
  }
  return { panel, active, style: position, handle: pointer(false), resize: pointer(true),
    toggle() {
      const parent = panel.current?.parentElement;
      if (!parent || active) { setPosition(undefined); return; }
      const width = clamp((parent.clientWidth - 760) / 2 - 24, 300, 430);
      placed.current = false;
      setPosition({ width, top: 8, left: parent.clientWidth - width - 16 });
    } };
}
