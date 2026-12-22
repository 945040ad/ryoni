import { useLayoutEffect, useRef } from "react";

/** Draw only the selection. Text and hit targets stay in their final positions. */
export function SelectionMotion({ selector }: { selector: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const motion = useRef<Animation | null>(null);
  const stop = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    const marker = mark.current;
    const parent = marker?.parentElement;
    if (!marker || !parent) return;
    // The active row can arrive after its id, when a shelf opens or the list loads.
    if (previous.current?.isConnected && previous.current.matches(selector)) return;
    const next = parent.querySelector<HTMLElement>(selector);
    const prior = previous.current;
    previous.current = next;
    if (next === prior) return;
    // When a second click interrupts the travel, pick up where it was painted.
    const inFlight = motion.current ? marker.getBoundingClientRect() : undefined;
    stop.current?.();
    parent.removeAttribute("data-travel");
    marker.hidden = true;
    const root = document.documentElement.dataset;
    if (!next || !prior?.isConnected || root.ryokuReducedMotion !== undefined ||
      root.contextDrag !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const style = root.ryokuLook;
    if (style === "adwaita") return; // Adwaita uses the local background fade.
    const bounds = parent.getBoundingClientRect();
    const from = inFlight ?? prior.getBoundingClientRect();
    const to = next.getBoundingClientRect();
    if (!from.height || !to.height || from.bottom < bounds.top || from.top > bounds.bottom ||
      to.bottom < bounds.top || to.top > bounds.bottom) return;

    const edge = style === "fluent";
    // Material's rail marks the chosen item with a 56 x 32 pill, so the travel carries one too.
    const pill = style === "material" && next.matches(".activity-rail .rail-action");
    const bar = (box: DOMRect) => edge ? Math.min(19, box.height) : pill ? Math.min(32, box.height) : box.height;
    const top = (box: DOMRect) => box.top + (box.height - bar(box)) / 2;
    const delta = top(from) - top(to);
    if (Math.abs(delta) < 1) return;
    const height = bar(to);
    const target = getComputedStyle(next);
    const fill = edge ? "var(--signal)" : next.matches(".rail-action, [data-slot=tabs-trigger]") ? "var(--chosen, var(--selection))" : "var(--selection)";
    Object.assign(marker.style, {
      left: `${to.left - bounds.left + parent.scrollLeft - parent.clientLeft + (edge ? 1 : pill ? (to.width - 56) / 2 : 0)}px`,
      top: `${top(to) - bounds.top + parent.scrollTop - parent.clientTop}px`,
      width: edge ? "3px" : pill ? "56px" : `${to.width}px`, height: `${height}px`,
      background: fill, borderRadius: edge ? "4px" : pill ? "16px" : target.borderRadius, clipPath: edge ? "none" : target.clipPath,
    });
    parent.dataset.travel = edge ? "bar" : "fill";
    marker.hidden = false;
    // A marker taller than its row reads as two selected rows and clips the label under it, and one
    // that slides clear of its row hides a word it was never marking. So the travel only squeezes,
    // and a jump over other rows settles in place instead of crossing them.
    const neighbour = Math.abs(delta) <= to.height + 6;
    const pull = Math.min(Math.abs(delta) * .22, edge ? 10 : 23);
    const start = Math.min(bar(from), height);
    const frame = (offset: number, y: number, h: number) => {
      const box = Math.min(h, height);
      return { offset, transform: `translateY(${y + (height - box) / 2}px) scaleY(${box / height})` };
    };
    const local = style === "material" || !neighbour;
    const keyframes = local ? [{ opacity: .4, transform: "scale(.9, .84)" }, { opacity: 1, transform: "none" }]
      : [frame(0, delta, start), frame(.52, delta * .48 - pull / 2, height * .84),
        frame(.86, delta < 0 ? -2 : 0, height), frame(1, 0, height)];
    marker.style.transformOrigin = local ? "center" : "top left";
    const animation = marker.animate(keyframes, { duration: local ? 190 : edge ? 185 : 225, easing: "cubic-bezier(.2,0,0,1)" });
    motion.current = animation;
    const end = () => {
      motion.current?.cancel();
      motion.current = null;
      marker.hidden = true;
      parent.removeAttribute("data-travel");
    };
    // A row that changes size or place while the marker is on screen (a resize, the rail's labels
    // arriving) leaves the painted box over the wrong row. End the travel; the row paints itself.
    let box = to;
    const moved = () => {
      const now = next.getBoundingClientRect();
      if (Math.abs(now.top - box.top) > 1 || Math.abs(now.height - box.height) > 1 || Math.abs(now.left - box.left) > 1) end();
      else box = now;
    };
    const watch = () => {
      if (motion.current !== animation) return;
      moved();
      if (motion.current === animation) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    stop.current = end;
    animation.onfinish = () => {
      if (motion.current !== animation) return;
      stop.current = undefined;
      end();
    };
  });
  useLayoutEffect(() => () => stop.current?.(), []);
  return <span className="selection-marker" hidden aria-hidden="true" ref={mark} />;
}
