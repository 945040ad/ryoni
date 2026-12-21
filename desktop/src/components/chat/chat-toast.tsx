import { useEffect } from "react";
import { Button } from "../../ui/button";

export interface ChatNotice { text: string; action?: string; run?: () => void }

/** One short line about what just happened to a chat, with the way back when there is one. */
export function ChatToast({ notice, close }: { notice?: ChatNotice; close: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(close, notice.action ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice, close]);
  if (!notice) return null;
  return <aside className="omp-chat-toast" role="status">
    <span>{notice.text}</span>
    {notice.action && <Button size="compact" variant="ghost-muted" onClick={() => { notice.run?.(); close(); }}>{notice.action}</Button>}
  </aside>;
}
