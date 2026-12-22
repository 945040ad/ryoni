import { useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import { displayOmpTitle } from "../chat/chat-api";

export type WaitingChat = { id: string; title: string };

/** Project chats stopped on a shell approval or a question, which only the chat itself knows about. */
export function useWaitingChats(call: EngineCall) {
  const [waiting, setWaiting] = useState<WaitingChat[]>([]);
  useEffect(() => {
    let live = true, polling = false, last = "";
    async function read() {
      if (polling || document.hidden) return;
      polling = true;
      try {
        const activity = (await call({ op: "omp-chat-activity" }))?.ompChatActivity;
        if (!live || !activity) return;
        const ids = Object.keys(activity).filter(id => activity[id].attention).sort();
        const titles = ids.length ? (await call({ op: "omp-chats" }))?.ompChats : [];
        const next = ids.map(id => ({ id, title: displayOmpTitle(titles?.find(chat => chat.id === id)?.title ?? "") || "A chat" }));
        const key = JSON.stringify(next);
        if (live && key !== last) { last = key; setWaiting(next); }
      } finally { polling = false; }
    }
    void read();
    const timer = window.setInterval(() => void read(), 2000);
    return () => { live = false; window.clearInterval(timer); };
  }, [call]);
  return waiting;
}
