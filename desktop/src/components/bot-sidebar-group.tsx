import {
  CaretDownIcon as ChevronDown, CaretRightIcon as ChevronRight, HouseIcon as House, PlusIcon as Plus,
  MagnifyingGlassIcon as Search, ChatTeardropTextIcon, RobotIcon, NotePencilIcon as SquarePen,
} from "@phosphor-icons/react";
import { useState, type ReactElement } from "react";
import { Popover } from "@base-ui/react/popover";
import { ContextMenu } from "radix-ui";
import type { ComposerMentionOption } from "../composer-mentions-api";
import { addContext, startContextDrag } from "../lib/context-drag";
import { controllerBotId, type Bot, type Thread, type Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";

export interface BotSidebarActions {
  workspace: Workspace;
  thread?: Thread;
  openBot: (bot: Bot) => void;
  openThread: (id: string) => void;
  openTeam: (id: string, goalId?: string) => void;
  newChat: (bot: Bot) => void;
  newBot: () => void;
  createBot: () => void;
  search: () => void;
}

function recency(timestamp?: number) {
  if (!timestamp) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 2) return "Now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

function AddToChat({ item, children }: { item: ComposerMentionOption; children: ReactElement }) {
  return <ContextMenu.Root modal={false}>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content className="omp-thread-menu" collisionPadding={8}>
      <ContextMenu.Item onSelect={() => addContext(item)}><ChatTeardropTextIcon /> Add to this chat</ContextMenu.Item>
    </ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>;
}

export function BotSidebarGroup({ workspace, thread, openBot, openThread, openTeam, newChat, newBot, createBot, search }: BotSidebarActions) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const manager = workspace.bots.find(bot => bot.id === controllerBotId);
  const bots = manager ? [manager, ...workspace.bots.filter(bot => bot.id !== controllerBotId)] : workspace.bots;
  return <section className="bot-sidebar-group" aria-label="Bots">
    {!!workspace.teams?.length && <>
      <header className="sidebar-section-heading"><h2>Team chats</h2></header>
      {workspace.teams.map(team => <button className="bot-sidebar-thread" type="button" key={team.id} onClick={() => openTeam(team.id)}>
        <ChatTeardropTextIcon size={14} /><span>{team.name}</span><time>{team.current ? "Working" : recency(team.posts.at(-1)?.at)}</time>
      </button>)}
    </>}
    <header className="sidebar-section-heading">
      <h2>Bots</h2>
      <div>
        <Button size="icon-xs" variant="ghost-muted" title="Search bots and chats" aria-label="Search bots and chats" onClick={search}><Search /></Button>
        <Popover.Root>
          <Popover.Trigger render={<Button size="icon-xs" variant="ghost-muted" title="New worker" aria-label="New worker" />}><Plus /></Popover.Trigger>
          <Popover.Portal><Popover.Positioner align="end" sideOffset={5} className="forge-popover-position">
            <Popover.Popup className="forge-popover forge-action-menu">
              <Popover.Close render={<Button size="sm" variant="ghost-muted" />} onClick={newBot}><ChatTeardropTextIcon /> Create with Controller</Popover.Close>
              <Popover.Close render={<Button size="sm" variant="ghost-muted" />} onClick={createBot}><RobotIcon /> Create manually</Popover.Close>
            </Popover.Popup>
          </Popover.Positioner></Popover.Portal>
        </Popover.Root>
      </div>
    </header>
    <div className="bot-sidebar-rows">
      {bots.map(bot => {
        const threads = workspace.threads.filter(item => item.botId === bot.id);
        const home = threads.find(thread => thread.title === "Home Chat") ?? threads[0];
        const recent = threads.flatMap(item => item.messages.filter(message => message.role !== "event").slice(-1))
          .sort((left, right) => right.at - left.at)[0];
        const active = thread?.botId === bot.id;
        const all = expanded.includes(bot.id);
        const nested = all ? threads : threads.filter(item => item.id === home?.id || item.id === thread?.id);
        const reference: ComposerMentionOption = { kind: "bot", id: bot.id, label: bot.name, detail: bot.purpose };
        return <div className="bot-sidebar-item" key={bot.id}>
          <div className="bot-sidebar-card" data-active={active || undefined} data-manager={bot.id === controllerBotId || undefined}>
            <AddToChat item={reference}><button type="button" className="bot-sidebar-open" aria-label={`Open ${bot.name}`}
              onPointerDown={event => startContextDrag(event, reference)} onClick={() => openBot(bot)}>
              <BotPortrait character={characterOf(bot)} />
              <span className="bot-sidebar-copy"><span><strong>{bot.name}</strong><time>{recency(recent?.at)}</time></span>
                <small>{bot.id === controllerBotId ? "Team manager" : recent?.text || bot.purpose || "New bot"}</small></span>
            </button></AddToChat>
            <Button className="bot-sidebar-new" size="icon-xs" variant="ghost-muted" title="New bot conversation"
              aria-label={`New chat with ${bot.name}`} onClick={() => newChat(bot)}><SquarePen /></Button>
          </div>
          <div className="bot-sidebar-threads">
            {home ? nested.map(item => {
              const chat: ComposerMentionOption = { kind: "chat", id: item.id, botId: bot.id, label: item.title === "Home Chat" ? `${bot.name} Home Chat` : item.title, detail: bot.name };
              const row = <button className="bot-sidebar-thread" type="button" key={item.id}
                aria-current={item.id === thread?.id || undefined} onPointerDown={event => startContextDrag(event, chat)} onClick={() => openThread(item.id)}>
                {item.id === home.id && <House size={13} />}<span>{item.id === home.id ? "Home Chat" : item.title}</span><time>{recency(item.messages.at(-1)?.at)}</time>
              </button>;
              return item.id === thread?.id ? row : <AddToChat key={item.id} item={chat}>{row}</AddToChat>;
            }) : <button className="bot-sidebar-thread" type="button" onClick={() => openBot(bot)}><House size={13} /><span>Home Chat</span></button>}
            {threads.length > threads.filter(item => item.id === home?.id || item.id === thread?.id).length &&
              <button className="bot-sidebar-more" type="button" aria-expanded={all}
                onClick={() => setExpanded(items => all ? items.filter(id => id !== bot.id) : [...items, bot.id])}>
                {all ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{all ? "Show fewer chats" : "More chats"}
              </button>}
          </div>
        </div>;
      })}
      {!workspace.bots.length && <p className="sidebar-empty">No bots yet.</p>}
    </div>
  </section>;
}
