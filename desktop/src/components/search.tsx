import { ChatTeardropTextIcon as MessageSquare, MagnifyingGlassIcon as Search } from "@phosphor-icons/react";
import { useState } from "react";
import type { Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Overlay } from "../ui/overlay";

export function SearchWorkspace({ workspace, close, selectBot, selectThread }: {
  workspace: Workspace; close: () => void; selectBot: (id: string) => void; selectThread: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const bots = workspace.bots.filter(bot => (`${bot.name} ${bot.purpose}`).toLowerCase().includes(needle));
  const threads = workspace.threads.filter(thread => thread.title.toLowerCase().includes(needle));
  return (
    <Overlay title="Search workspace" open close={close}>
      <form className="search-field" onSubmit={event => {
        event.preventDefault();
        if (bots[0]) selectBot(bots[0].id);
        else if (threads[0]) selectThread(threads[0].id);
      }}>
        <Search size={16} /><input autoFocus value={query} aria-label="Search bots and conversations"
          placeholder="Find a bot or conversation…" onChange={event => setQuery(event.target.value)} />
      </form>
      <div className="search-results">
        {bots.map(bot => <button key={bot.id} className="nav-item" onClick={() => selectBot(bot.id)}>
          <BotPortrait character={characterOf(bot)} /><span>{bot.name}</span>
        </button>)}
        {threads.map(thread => <button key={thread.id} className="nav-item" onClick={() => selectThread(thread.id)}>
          <MessageSquare size={16} /><span>{thread.title}</span>
          <small>{workspace.bots.find(bot => bot.id === thread.botId)?.name}</small>
        </button>)}
        {!bots.length && !threads.length && <p>No matches.</p>}
      </div>
    </Overlay>
  );
}
