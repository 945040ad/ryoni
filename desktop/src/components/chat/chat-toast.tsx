import { useEffect } from "react";
import { Button } from "../../ui/button";

export interface ChatNotice { text: string; action?: string; run?: () => void }

/** One short line about what just happened to a chat, with the way back when there is one. */
export function ChatToast({ notice, close }: { notice?: ChatNotice; close: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(close, 8000);
    return () => window.clearTimeout(timer);
  }, [notice, close]);
  return <aside className="omp-chat-notice" role="status" aria-atomic="true">{notice && <div className="omp-chat-toast">
    <span>{notice.text}</span>
    {notice.action && <Button size="compact" variant="ghost-muted" onClick={() => { close(); notice.run?.(); }}>{notice.action}</Button>}
  </div>}</aside>;
}
