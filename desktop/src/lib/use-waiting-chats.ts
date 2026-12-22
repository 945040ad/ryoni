import { useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import { displayOmpTitle } from "../chat/chat-api";

export type WaitingChat = { id: string; title: string };

/** Project chats stopped on a shell approval or a question, which only the chat itself knows about. */
/** One poll. The chat list is fetched only when the set of waiting chats changes, since titles rarely do. */
export async function readWaiting(call: EngineCall, seen: { ids: string; list: WaitingChat[] }) {
  const activity = (await call({ op: "omp-chat-activity" }))?.ompChatActivity;
  if (!activity) return undefined;
  const ids = Object.keys(activity).filter(id => activity[id].attention).sort();
  const key = ids.join();
  if (key === seen.ids) return seen.list;
  const titles = ids.length ? (await call({ op: "omp-chats" }))?.ompChats : [];
  seen.ids = key;
  seen.list = ids.map(id => ({ id, title: displayOmpTitle(titles?.find(chat => chat.id === id)?.title ?? "") || "A chat" }));
  return seen.list;
}

export function useWaitingChats(call: EngineCall) {
  const [waiting, setWaiting] = useState<WaitingChat[]>([]);
  useEffect(() => {
    let live = true, polling = false, last = "";
    const seen = { ids: "", list: [] as WaitingChat[] };
    async function read() {
      if (polling || document.hidden) return;
      polling = true;
      try {
        const next = await readWaiting(call, seen);
        if (!live || !next) return;
        const key = JSON.stringify(next);
        if (key !== last) { last = key; setWaiting(next); }
      } finally { polling = false; }
    }
    void read();
    const timer = window.setInterval(() => void read(), 2000);
    return () => { live = false; window.clearInterval(timer); };
  }, [call]);
  return waiting;
}
