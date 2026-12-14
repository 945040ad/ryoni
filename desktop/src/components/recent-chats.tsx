import { ChatTeardropTextIcon, RobotIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useState } from "react";
import { environmentStorageKey } from "../ssh-environment-api";
import "./recent-chats.css";

type RecentChat = { kind: "omp" | "bot"; id: string; botId?: string; title: string; detail?: string };
const storeKey = "ryoni.recent-chats";

function recentChats(): RecentChat[] {
  try {
    const rows = JSON.parse(localStorage.getItem(environmentStorageKey(storeKey)) ?? "[]");
    return Array.isArray(rows) ? rows.filter(row => typeof row?.id === "string" && typeof row.title === "string").slice(0, 8) : [];
  } catch { return []; }
}

/** Puts the chat on screen first in the Ctrl+Tab list. */
export function useRecentChat(kind: RecentChat["kind"], id: string | undefined, title = "", detail?: string, botId?: string) {
  useEffect(() => {
    if (!id) return;
    const rows = [{ kind, id, botId, title, detail }, ...recentChats().filter(row => row.id !== id)].slice(0, 8);
    try { localStorage.setItem(environmentStorageKey(storeKey), JSON.stringify(rows)); } catch { /* The list is a convenience. */ }
  }, [kind, id, title, detail, botId]);
}

/** Hold Ctrl and press Tab to step through recent chats. Letting go of Ctrl opens the marked one. */
export function RecentChats() {
  const [choice, setChoice] = useState<{ rows: RecentChat[]; at: number }>();
  function open(chat?: RecentChat) {
    setChoice(undefined);
    if (chat) window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: chat.kind === "bot" ? { kind: "bot", id: chat.id, botId: chat.botId } : { kind: "omp", id: chat.id } }));
  }
  const pressed = useEffectEvent((event: KeyboardEvent) => {
    if (choice && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setChoice(undefined); return; }
    if (event.key !== "Tab" || !event.ctrlKey || event.altKey || document.querySelector('[data-app-modal], [role="dialog"][aria-modal="true"]')) return;
    const rows = choice?.rows ?? recentChats();
    if (rows.length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    setChoice({ rows, at: ((choice?.at ?? 0) + (event.shiftKey ? -1 : 1) + rows.length) % rows.length });
  });
  const released = useEffectEvent((event: KeyboardEvent) => { if (event.key === "Control" && choice) open(choice.rows[choice.at]); });
  useEffect(() => {
    const down = (event: KeyboardEvent) => pressed(event), up = (event: KeyboardEvent) => released(event), leave = () => setChoice(undefined);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", leave);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", leave);
    };
  }, []);
  if (!choice) return null;
  return <div className="recent-chats">
    <ul>{choice.rows.map((row, index) => <li key={row.id}><button type="button" tabIndex={-1} data-current={index === choice.at || undefined} onClick={() => open(row)}>
      {row.kind === "bot" ? <RobotIcon size={15} /> : <ChatTeardropTextIcon size={15} />}<span>{row.title}</span>{row.detail && <small>{row.detail}</small>}
    </button></li>)}</ul>
    <span className="sr-only" role="status">{choice.rows[choice.at].title}</span>
  </div>;
}
