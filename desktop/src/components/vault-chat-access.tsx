import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import type { OmpChat } from "../chat/chat-api";
import { Switch } from "../ui/switch";

export function VaultChatAccess({ granted, call, pending, change, directory }: {
  directory?: string;
  granted: string[]; call: EngineCall; pending: boolean; change: (id: string, enabled: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [chats, setChats] = useState<OmpChat[]>();
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!expanded) return;
    let current = true;
    void call({ op: "omp-chats" }).then(reply => { if (current) setChats(reply?.ompChats ?? []); });
    return () => { current = false; };
  }, [call, expanded]);
  const active = new Set(granted);
  const matches = (chats ?? []).filter(chat => !active.has(chat.id) && (!directory || directory === chat.cwd) &&
    (chat.title + " " + chat.cwd).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 12);
  const rows = [...granted.map(id => chats?.find(item => item.id === id) ?? { id, title: id, cwd: "" }), ...matches];
  return <div className="vault-chat-access">
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      Choose individual chats {granted.length > 0 && " · " + granted.length}<CaretDownIcon size={13} /></button>
    {expanded && <>
      <label className="connector-search"><MagnifyingGlassIcon size={14} />
        <input type="search" aria-label="Search project chats" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find by title or project" /></label>
      {!rows.length && <small>{chats ? "No matching project chats." : "Loading chats…"}</small>}
      {rows.map(chat => <label key={chat.id}><span>{chat.title}<small>{chat.cwd}</small></span>
        <Switch aria-label={"Allow " + chat.title} disabled={pending} checked={active.has(chat.id)} onCheckedChange={enabled => change(chat.id, enabled)} /></label>)}
    </>}
  </div>;
}
