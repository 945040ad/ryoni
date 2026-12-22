import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../ui/button";

export interface ChatNotice { text: string; action?: string; run?: () => void }

/** Keep the live region mounted, and pause its clock while it is in use. */
export function ChatToast({ notice, close, returnFocus }: { notice?: ChatNotice; close: () => void; returnFocus: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const clock = useRef<{ remaining: number }>(undefined);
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
    if (!notice) return;
    clock.current = { remaining: 5000 };
    return () => { clock.current = undefined; };
  }, [notice]);

  useEffect(() => {
    const time = clock.current;
    if (!time || paused || leaving) return;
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
  </div>}</aside>;
}
