import {
  ArrowRightIcon, CaretRightIcon as ChevronRight, HouseIcon as House, UsersThreeIcon,
  MagnifyingGlassIcon as Search, ChatTeardropTextIcon, NotePencilIcon as SquarePen,
} from "@phosphor-icons/react";
import { useState, type ReactElement } from "react";
import { ContextMenu } from "radix-ui";
import type { ComposerMentionOption } from "../composer-mentions-api";
import { addContext, startContextDrag } from "../lib/context-drag";
import { botSections } from "../lib/bot-rows";
import { desktopOn, runWords } from "../lib/bot-runs";
import type { ConversationApproval } from "../conversation-tools-api";
import { controllerBotId, type Thread, type Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";

export interface BotSidebarActions {
  workspace: Workspace;
  working: string[];
  live?: Record<string, import("../task-flow-api").TaskLive>;
  approvals: ConversationApproval[];
  openMap: () => void;
  openTask: (task: Workspace["tasks"][number]) => void;
  thread?: Thread;
  openBot: (bot: Workspace["bots"][number]) => void;
  openThread: (id: string) => void;
  openTeam: (id: string, goalId?: string) => void;
  newChat: (bot: Workspace["bots"][number]) => void;
  discuss: (reply: string, sourceChat: string, project?: string) => void;
  newGoal: () => void;
  openWork: () => void;
  openTeams: () => void;
  createBot: () => void;
  search: () => void;
}

function AddToChat({ item, children }: { item: ComposerMentionOption; children: ReactElement }) {
  return <ContextMenu.Root modal={false}>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content className="omp-thread-menu" collisionPadding={8}>
      <ContextMenu.Item onSelect={() => addContext(item)}><ChatTeardropTextIcon /> Add to this chat</ContextMenu.Item>
    </ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>;
}

export function BotSidebarGroup({ workspace, working, approvals, thread, openTask, openBot, openThread, openTeam, newChat, search }: BotSidebarActions) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const sections = botSections(workspace, { working, approvals });
  const desktop = desktopOn(workspace);
  return <section className="bot-sidebar-group" aria-label="Bots">
    {!!sections.teams.length && <>
      <header className="sidebar-section-heading"><h2>Team chats</h2><span>{sections.teams.length}</span></header>
      <div className="bot-sidebar-rows">
        {sections.teams.map(team => <button className="bot-sidebar-row" type="button" key={team.id} onClick={() => openTeam(team.id)}>
          <UsersThreeIcon size={16} />
          <span className="bot-sidebar-copy"><strong>{team.name}</strong>
            <small><span>{team.line}</span>{team.ago && <time>{team.ago}</time>}</small></span>
        </button>)}
      </div>
    </>}
    <header className="sidebar-section-heading">
      <h2>Bots</h2>
      <div>
        <Button size="icon-xs" variant="ghost-muted" title="Search bots and chats" aria-label="Search bots and chats" onClick={search}><Search /></Button>
      </div>
    </header>
    <div className="bot-sidebar-rows">
      {sections.bots.map(({ bot, chats, current, line, ago, needsYou, run, task, working: busy }) => {
        const active = thread?.botId === bot.id;
        const all = expanded.includes(bot.id);
        const reference: ComposerMentionOption = { kind: "bot", id: bot.id, label: bot.name, detail: bot.purpose };
        const home = chats.find(chat => chat.home);
        return <div className="bot-sidebar-item" key={bot.id}>
          <div className="bot-sidebar-card" data-active={active || undefined} data-manager={bot.id === controllerBotId || undefined}>
            <AddToChat item={reference}><button type="button" className="bot-sidebar-open" aria-label={`Open ${bot.name}`}
              title={`${bot.name} · ${runWords(bot, run, desktop)}`}
              onPointerDown={event => startContextDrag(event, reference)} onClick={() => current ? openThread(current.id) : openBot(bot)}>
              <BotPortrait character={characterOf(bot)} working={busy || !!task?.running} />
              <span className="bot-sidebar-copy">
                <span><strong>{bot.name}</strong>{needsYou && <><i className="bot-sidebar-amber" /><b>needs you</b></>}</span>
                <small title={line}><span>{line}</span>{ago && <time>{ago}</time>}</small>
              </span>
            </button></AddToChat>
            <span className="bot-sidebar-actions">
              {needsYou && task && <Button size="icon-xs" variant="ghost-muted" className="bot-sidebar-ask" title={`Open ${task.title}`}
                aria-label={`Open ${task.title}`} onClick={() => openTask(task)}><ArrowRightIcon /></Button>}
              <Button className="bot-sidebar-new" size="icon-xs" variant="ghost-muted" title="New bot conversation"
                aria-label={`New chat with ${bot.name}`} onClick={() => newChat(bot)}><SquarePen /></Button>
              {chats.length > 1 && <Button className="bot-sidebar-fold" size="icon-xs" variant="ghost-muted" aria-expanded={all}
                aria-controls={`bot-chats-${bot.id}`} aria-label={`${all ? "Hide" : "Show"} chats with ${bot.name}`}
                title={`${all ? "Hide" : "Show"} the ${chats.length} chats with ${bot.name}`}
                onClick={() => setExpanded(items => all ? items.filter(id => id !== bot.id) : [...items, bot.id])}><ChevronRight /></Button>}
            </span>
          </div>
          {/* The list node stays for aria-controls; the rows mount on open so they still reveal. */}
          {chats.length > 1 && <div className="bot-sidebar-threads" id={`bot-chats-${bot.id}`} hidden={!all}>
            {all && chats.map(item => {
              const chat: ComposerMentionOption = { kind: "chat", id: item.id, botId: bot.id,
                label: item.title === "Home Chat" ? `${bot.name} Home Chat` : item.title, detail: bot.name };
              const row = <button className="bot-sidebar-thread" type="button" key={item.id}
                aria-current={item.id === thread?.id || undefined} onPointerDown={event => startContextDrag(event, chat)} onClick={() => openThread(item.id)}>
                {item.id === home?.id && <House size={13} />}
                <span>{item.draft ? <b>Draft</b> : null}{item.title}</span>
                <time>{item.ago}</time>
              </button>;
              return item.id === thread?.id ? row : <AddToChat key={item.id} item={chat}>{row}</AddToChat>;
            })}
          </div>}
        </div>;
      })}
      {!workspace.bots.length && <p className="sidebar-empty">No bots yet. Make one and it gets its own chat, memory and routines.</p>}
    </div>
  </section>;
}
