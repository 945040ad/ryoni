import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

interface View { x: number; y: number; k: number }
interface Box { x: number; y: number; width: number; height: number }
export type Level = "near" | "middle" | "far";
const least = .2, most = 1.5;
const clamp = (k: number) => Math.max(least, Math.min(most, k));
// Each step back in needs a little more than the step out, so a zoom that rests on the edge does not flicker.
const levelFor = (k: number, now: Level): Level => k < (now === "far" ? .38 : .34) ? "far" : k < (now === "near" ? .66 : .72) ? "middle" : "near";
/** Room kept for the bar on top. The composer below is measured, because it grows with what is typed. */
const inset = { top: 84, side: 28, bottom: 18 };

/** Pan and zoom, written straight to the page so a gesture never redraws the bots. */
export function useCamera(viewport: RefObject<HTMLElement | null>, world: RefObject<HTMLElement | null>, content: Box) {
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const own = useRef(false);
  const rest = useRef(0);
  const [level, setLevel] = useState<Level>("near");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [percent, setPercent] = useState(100);

  const apply = useCallback((next: View, glide = 0) => {
    view.current = next;
    const layer = world.current, pane = viewport.current;
    if (!layer || !pane) return;
    layer.style.transition = glide ? `transform ${glide}ms cubic-bezier(.2,0,0,1)` : "";
    // Kept only while it moves. A layer that stays promoted keeps its old pixels and its text goes soft.
    layer.style.willChange = "transform";
    layer.style.transform = `translate(${Math.round(next.x)}px,${Math.round(next.y)}px) scale(${next.k})`;
    let step = 24 * next.k;
    while (step < 16) step *= 2;
    pane.style.backgroundSize = `${step}px ${step}px`;
    pane.style.backgroundPosition = `${next.x}px ${next.y}px`;
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => { layer.style.willChange = ""; layer.style.setProperty("--k", String(view.current.k)); setPercent(Math.round(view.current.k * 100)); }, 150 + glide);
    setLevel(now => { const to = levelFor(next.k, now); if (to !== now) layer.style.setProperty("--k", String(next.k)); return to; });
  }, [viewport, world]);

  /** Brings a box into the free part of the window, never larger than life. */
  const show = useCallback((box: Box, glide = 240) => {
    const pane = viewport.current;
    if (!pane) return;
    const dock = pane.querySelector<HTMLElement>(".canvas-dock");
    const width = pane.clientWidth - inset.side * 2, height = (dock?.offsetTop ?? pane.clientHeight) - inset.top - inset.bottom;
    const still = document.documentElement.dataset.ryokuReducedMotion !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const k = Math.max(least, Math.min(1, width / box.width, height / box.height));
    apply({ k, x: inset.side + (width - box.width * k) / 2 - box.x * k, y: inset.top + Math.max(0, (height - box.height * k) / 2) - box.y * k }, still ? 0 : glide);
  }, [apply, viewport]);

  const zoom = useCallback((factor: number, at?: { x: number; y: number }) => {
    const pane = viewport.current;
    if (!pane) return;
    const { x, y, k } = view.current, next = clamp(k * factor);
    const point = at ?? { x: pane.clientWidth / 2, y: pane.clientHeight / 2 };
    own.current = true;
    apply({ k: next, x: point.x - (point.x - x) * next / k, y: point.y - (point.y - y) * next / k }, at ? 0 : 120);
  }, [apply, viewport]);

  const fit = useCallback((glide?: number) => { own.current = false; show(content, glide); }, [content, show]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, [viewport]);
  // Until the owner moves it, the view keeps everything in sight.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!size.width || own.current) return;
    show(content, placed.current ? 240 : 0);
    placed.current = true;
  }, [content, show, size]);

  useEffect(() => {
    const pane = viewport.current!;
    let drag: { id: number; x: number; y: number; from: View; moved: boolean } | undefined, space = false;
    const typing = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=true]");
    const wheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest(".canvas-fixed")) return;
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 16 : 1, dx = event.deltaX * lines, dy = event.deltaY * lines;
      if (event.ctrlKey || event.metaKey) {
        const box = pane.getBoundingClientRect();
        zoom(Math.exp(-Math.max(-100, Math.min(100, dy)) / 150), { x: event.clientX - box.left, y: event.clientY - box.top });
        return;
      }
      own.current = true;
      const { x, y, k } = view.current, sideways = event.shiftKey && !dx;
      apply({ k, x: x - (sideways ? dy : dx), y: y - (sideways ? 0 : dy) });
    };
    const down = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (event.button !== 1 && event.button !== 0 || target.closest(".canvas-fixed")) return;
      if (event.button === 0 && !space && target.closest("button, a, .canvas-desk, .canvas-controller, [data-handle]")) return;
      event.preventDefault();
      pane.focus({ preventScroll: true });
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: view.current, moved: false };
    };
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) { drag.moved = true; own.current = true; pane.setPointerCapture(drag.id); pane.dataset.panning = ""; }
      apply({ k: drag.from.k, x: drag.from.x + dx, y: drag.from.y + dy });
    };
    const up = () => { drag = undefined; delete pane.dataset.panning; };
    const keys = (event: KeyboardEvent) => {
      if (event.code !== "Space" || typing(event.target) || (event.target as HTMLElement)?.closest?.("button")) return;
      space = event.type === "keydown";
      if (space) { event.preventDefault(); pane.dataset.hand = ""; } else delete pane.dataset.hand;
    };
    pane.addEventListener("wheel", wheel, { passive: false });
    pane.addEventListener("pointerdown", down);
    pane.addEventListener("pointermove", move);
    pane.addEventListener("pointerup", up);
    pane.addEventListener("pointercancel", up);
    window.addEventListener("keydown", keys);
    window.addEventListener("keyup", keys);
    return () => {
      pane.removeEventListener("wheel", wheel);
      pane.removeEventListener("pointerdown", down);
      pane.removeEventListener("pointermove", move);
      pane.removeEventListener("pointerup", up);
      pane.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("keyup", keys);
      window.clearTimeout(rest.current);
    };
  }, [apply, viewport, zoom]);

  const go = useCallback((box: Box) => { own.current = true; show(box); }, [show]);
  return { level, size, percent, fit, zoom, go, scale: () => view.current.k };
}
