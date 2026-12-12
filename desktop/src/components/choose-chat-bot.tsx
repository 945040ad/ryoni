import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react";
import { useState } from "react";
import type { Bot } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";

export function ChooseChatBot({ bots, close, choose, create }: {
  bots: Bot[];
  close: () => void;
  choose: (bot: Bot) => void;
  create: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const visible = bots.filter(bot => `${bot.name} ${bot.purpose}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const owner = visible.find(bot => bot.id === selected);
  return (
    <Overlay title="New conversation" description="Choose the bot you want to talk to." open close={close} footer={
      <>
        <Button variant="ghost-muted" onClick={close}>Cancel</Button>
        {bots.length ? <Button type="submit" form="choose-chat-bot" disabled={!owner}>Start conversation</Button>
          : <Button onClick={create}>New bot</Button>}
      </>
    }>
      <form id="choose-chat-bot" onSubmit={event => { event.preventDefault(); if (owner) choose(owner); }}>
        {bots.length ? <>
          <label className="search-field"><Search size={16} />
            <input autoFocus aria-label="Search bots" placeholder="Find a bot…" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <fieldset className="chat-bot-list">
            <legend className="sr-only">Bots</legend>
            {visible.map(bot => (
              <label className="chat-bot-choice" key={bot.id}>
                <input type="radio" name="chat-bot" checked={selected === bot.id} onChange={() => setSelected(bot.id)} />
                <BotPortrait character={characterOf(bot)} />
                <span><strong>{bot.name}</strong>{bot.purpose && <small>{bot.purpose}</small>}</span>
              </label>
            ))}
            {!visible.length && <p>No matching bots.</p>}
          </fieldset>
        </> : <p className="sidebar-empty">Create a bot to start a conversation.</p>}
      </form>
    </Overlay>
  );
}
