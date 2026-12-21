import { XIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../ui/button";

export interface ChatNotice { text: string; action?: string; run?: () => void }

/** Keep the live region mounted, and pause both the clock and the drain while it is in use. */
export function ChatToast({ notice, close, returnFocus }: { notice?: ChatNotice; close: () => void; returnFocus: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const drain = useRef<HTMLSpanElement>(null);
  const clock = useRef<{ remaining: number; blade?: Animation }>(undefined);
  const [paused, setPaused] = useState(false);
  const [exiting, setExiting] = useState<ChatNotice>();
  const leaving = !!notice && exiting === notice;
  const dismiss = useEffectEvent(() => leave());

  function leave(run?: () => void) {
    if (host.current?.contains(document.activeElement)) returnFocus();
    setExiting(notice);
    run?.();
  }

  useEffect(() => {
    const element = host.current, root = document.documentElement;
    if (!notice || !element) return;
    const remaining = Number(getComputedStyle(element).getPropertyValue("--chat-toast-life")) || 5000;
    const reduced = root.hasAttribute("data-ryoku-reduced-motion") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const blade = root.dataset.ryokuLook === "lithic" && !reduced
      ? drain.current?.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: remaining, fill: "forwards" }) : undefined;
    clock.current = { remaining, blade };
    return () => { blade?.cancel(); clock.current = undefined; };
  }, [notice]);

  useEffect(() => {
    const time = clock.current;
    if (!time) return;
    if (paused || leaving) { time.blade?.pause(); return; }
    time.blade?.play();
    const start = performance.now();
    const timer = window.setTimeout(dismiss, time.remaining);
    return () => { window.clearTimeout(timer); time.remaining = Math.max(0, time.remaining - (performance.now() - start)); };
  }, [notice, paused, leaving]);

  const syncPause = () => setPaused(host.current?.matches(":hover, :focus-within") ?? false);
  return <aside className="omp-chat-notice" role="status" aria-atomic="true">{notice && <div ref={host} className="omp-chat-toast"
    data-action={!!notice.action || undefined} data-leaving={leaving || undefined} inert={leaving || undefined}
    onPointerEnter={syncPause} onPointerLeave={syncPause} onFocus={() => setPaused(true)} onBlur={() => queueMicrotask(syncPause)}
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); leave(); } }}
    onAnimationEnd={event => {
      if (leaving && event.target === event.currentTarget) { close(); setExiting(undefined); setPaused(false); }
    }}>
    <span className="omp-chat-toast-text">{notice.text}</span>
    {notice.action && <Button size="compact" variant="ghost-muted" onClick={() => leave(notice.run)}>{notice.action}</Button>}
    <Button className="omp-chat-toast-close" size="icon-sm" variant="ghost-muted" aria-label="Dismiss notice" onClick={() => leave()}><XIcon /></Button>
    <span ref={drain} className="omp-chat-toast-drain" aria-hidden="true" />
  </div>}</aside>;
}
