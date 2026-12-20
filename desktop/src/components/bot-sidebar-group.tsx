import {
  CaretDownIcon as ChevronDown, CaretRightIcon as ChevronRight, HouseIcon as House, PlusIcon as Plus,
  MagnifyingGlassIcon as Search, ChatTeardropTextIcon, RobotIcon, NotePencilIcon as SquarePen,
} from "@phosphor-icons/react";
import { useState, type ReactElement } from "react";
import { Popover } from "@base-ui/react/popover";
import { ContextMenu } from "radix-ui";
import type { ComposerMentionOption } from "../composer-mentions-api";
import { addContext, startContextDrag } from "../lib/context-drag";
import { draftForPreview } from "../chat-recovery";
import { plain, taskGroup } from "../lib/task-view";
import type { ConversationApproval } from "../conversation-tools-api";
import { controllerBotId, type Bot, type Thread, type Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";

export interface BotSidebarActions {
  workspace: Workspace;
  working: string[];
  approvals: ConversationApproval[];
  openMap: () => void;
  openTask: (task: Workspace["tasks"][number]) => void;
  thread?: Thread;
  openBot: (bot: Bot) => void;
  openThread: (id: string) => void;
  openTeam: (id: string, goalId?: string) => void;
  newChat: (bot: Bot) => void;
  discuss: (reply: string, sourceChat: string, project?: string) => void;
  newBot: () => void;
  createBot: () => void;
  search: () => void;
}

function recentMessage(thread?: Thread) {
  if (!thread) return;
  for (let i = thread.messages.length - 1; i >= 0; i--) {
    const message = thread.messages[i];
    if (message.role !== "event" && !message.preview) return message;
  }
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

export function BotSidebarGroup({ workspace, working, approvals, thread, openTask, openBot, openThread, openTeam, newChat, newBot, createBot, search }: BotSidebarActions) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const bots = workspace.bots.map(bot => {
    const threads = workspace.threads.filter(item => item.botId === bot.id)
      .sort((a, b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0));
    const approval = approvals.find(item => item.origin.kind === "bot" && threads.some(row => row.id === item.origin.id));
    const review = workspace.tasks.find(item => item.botId === bot.id && taskGroup(workspace, item, approvals) === "ask");
    const running = threads.find(item => working.includes(item.id));
    const current = threads.find(item => item.id === approval?.origin.id) ?? running
      ?? threads.find(item => item.id === workspace.selectedThreads[bot.id]) ?? threads[0];
    const recent = recentMessage(current);
    const draft = current && draftForPreview("bot-" + current.id, current.draft);
    const snippet = plain((draft || recent?.text || "").slice(0, 300).split(/^(?:`{3,}|~{3,})/m)[0]);
    const status = approval ? "Needs you" : running ? "Working" : bot.paused ? "Paused" : draft ? "Draft" : "";
    const preview = approval?.action === "remember" ? "Review a memory note" : approval?.target && approval.target !== bot.name ? approval.target : snippet || bot.jobTitle || (bot.id === controllerBotId ? "Team manager" : bot.purpose || "New bot");
    return { bot, threads, current, recent, status, preview, running, review: !approval && review };
  }).sort((a, b) => Number(b.bot.id === controllerBotId) - Number(a.bot.id === controllerBotId)
    || Number(!!b.review || b.status === "Needs you") - Number(!!a.review || a.status === "Needs you") || (b.recent?.at ?? 0) - (a.recent?.at ?? 0));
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
          <Popover.Trigger render={<Button size="icon-xs" variant="ghost-muted" title="New bot" aria-label="New bot" />}><Plus /></Popover.Trigger>
          <Popover.Portal><Popover.Positioner align="end" sideOffset={5} className="forge-popover-position">
            <Popover.Popup className="forge-popover forge-action-menu">
              <Popover.Close render={<Button size="sm" variant="ghost-muted" />} onClick={newBot}><ChatTeardropTextIcon /> Create with Controller</Popover.Close>
              <Popover.Close render={<Button size="sm" variant="ghost-muted" />} onClick={createBot}><RobotIcon /> Choose a role or start blank</Popover.Close>
            </Popover.Popup>
          </Popover.Positioner></Popover.Portal>
        </Popover.Root>
      </div>
    </header>
    <div className="bot-sidebar-rows">
      {bots.map(({ bot, threads, current, recent, status, preview, running, review }) => {
        const home = threads.find(thread => thread.title === "Home Chat");
        const active = thread?.botId === bot.id;
        const all = expanded.includes(bot.id);
        const reference: ComposerMentionOption = { kind: "bot", id: bot.id, label: bot.name, detail: bot.purpose };
        return <div className="bot-sidebar-item" key={bot.id}>
          <div className="bot-sidebar-card" data-active={active || undefined} data-manager={bot.id === controllerBotId || undefined}>
            <AddToChat item={reference}><button type="button" className="bot-sidebar-open" aria-label={`Open ${bot.name}`}
              onPointerDown={event => startContextDrag(event, reference)} onClick={() => current ? openThread(current.id) : openBot(bot)}>
              <BotPortrait character={characterOf(bot)} working={!!running} />
              <span className="bot-sidebar-copy"><span><strong>{bot.name}</strong><time>{recency(recent?.at)}</time></span>
                <small title={preview}>{status && <b data-state={status}>{status} · </b>}{preview}</small></span>
            </button></AddToChat>
            <Button className="bot-sidebar-new" size="icon-xs" variant="ghost-muted" title="New bot conversation"
              aria-label={`New chat with ${bot.name}`} onClick={() => newChat(bot)}><SquarePen /></Button>
          </div>
          {review && <button className="bot-sidebar-review" type="button" onClick={() => openTask(review)}>
            Needs you <span>{review.title}</span><ChevronRight size={12} />
          </button>}
          {threads.length > 1 && <div className="bot-sidebar-threads">
            <button className="bot-sidebar-more" type="button" aria-expanded={all}
              onClick={() => setExpanded(items => all ? items.filter(id => id !== bot.id) : [...items, bot.id])}>
              {all ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{threads.length} chats
            </button>
            {all && threads.map(item => {
              const chat: ComposerMentionOption = { kind: "chat", id: item.id, botId: bot.id, label: item.title === "Home Chat" ? `${bot.name} Home Chat` : item.title, detail: bot.name };
              const draft = draftForPreview("bot-" + item.id, item.draft);
              const row = <button className="bot-sidebar-thread" type="button" key={item.id}
                aria-current={item.id === thread?.id || undefined} onPointerDown={event => startContextDrag(event, chat)} onClick={() => openThread(item.id)}>
                {item.id === home?.id && <House size={13} />}
                {draft ? <span className="bot-sidebar-copy">
                  <span>{item.title}</span>
                  <small><b data-state="Draft">Draft · </b>{plain(draft.slice(0, 180)) || "Code snippet"}</small>
                </span> : <span>{item.title}</span>}
                <time>{recency(item.messages.at(-1)?.at)}</time>
              </button>;
              return item.id === thread?.id ? row : <AddToChat key={item.id} item={chat}>{row}</AddToChat>;
            })}
          </div>}
        </div>;
      })}
      {!workspace.bots.length && <p className="sidebar-empty">No bots yet.</p>}
    </div>
  </section>;
}
