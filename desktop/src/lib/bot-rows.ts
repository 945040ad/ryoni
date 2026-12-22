import { draftForPreview } from "../chat-recovery";
import type { ConversationApproval } from "../conversation-tools-api";
import { controllerBotId, type Bot, type Task, type Thread, type Workspace } from "../model";
import { plain, taskAt, taskGroup, taskLine } from "./task-view";

export type RunKind = "chat" | "routine";

export interface BotChat { id: string; title: string; home: boolean; ago: string; draft: boolean }
export interface BotRow {
  bot: Bot;
  /** The bot's own conversations. They belong under this row, never beside it. */
  chats: BotChat[];
  /** The chat this row opens. */
  current?: BotChat;
  /** One muted line: what it is doing now or the last thing it did. */
  line: string;
  run: RunKind;
  /** The bot is answering somewhere of its own, not only in a task run. */
  working: boolean;
  ago: string;
  needsYou: boolean;
  task?: Task;
}
export interface TeamRow { id: string; name: string; line: string; ago: string }
export interface BotSections { teams: TeamRow[]; bots: BotRow[] }

/** Short relative time, the way a list row reads it. */
export function ago(at: number | undefined, now = Date.now()) {
  if (!at) return "";
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 2) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1_440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1_440)}d`;
}

const lastAt = (thread?: Thread) => thread?.messages.at(-1)?.at ?? 0;
const snippet = (text: string) => plain(text.replace(/!?\[([^\]]*)\]\(https?:\/\/[^)]*(?:\)|$)/g, "$1").split(/^(?:`{3,}|~{3,})/m)[0].slice(0, 300));

/** The chat's own name first, as the header and the chat list show it, then the latest reply. */
const named = (title: string | undefined, reply: string) =>
  !title || title === "New conversation" || title === "Home Chat" ? reply : `${title} · ${reply}`;

/** A task that a routine owns is a routine run: it gets a smaller tool set than a chat. */
const isRoutine = (ws: Workspace, task?: Task) => !!task && ws.routines.some(routine => routine.taskId === task.id);

function botRow(ws: Workspace, bot: Bot, working: string[], approvals: ConversationApproval[], now: number): BotRow {
  const threads = ws.threads.filter(thread => thread.botId === bot.id);
  const approval = approvals.find(item => item.origin.kind === "bot" && threads.some(thread => thread.id === item.origin.id));
  const groups = ws.tasks.filter(task => task.botId === bot.id && task.status !== "canceled")
    .map(task => ({ task, group: taskGroup(ws, task, approvals) }));
  const asking = groups.find(row => row.group === "ask")?.task;
  const running = groups.find(row => row.group === "work" && (!row.task.flow || row.task.running))?.task;
  const job = approval ? ws.tasks.find(task => task.running?.threadId === approval.origin.id) : asking ?? running;
  const open = threads.find(thread => thread.id === approval?.origin.id)
    ?? threads.find(thread => working.includes(thread.id))
    ?? threads.find(thread => thread.id === ws.selectedThreads[bot.id]) ?? threads[0];
  const chats = threads.slice().sort((a, b) => Number(b.id === open?.id) - Number(a.id === open?.id) || lastAt(b) - lastAt(a))
    .map(item => ({ id: item.id, title: item.title, home: item.title === "Home Chat",
      ago: ago(lastAt(item), now), draft: !!draftForPreview("bot-" + item.id, item.draft) }));
  const recent = open && [...open.messages].reverse().find(message => message.role !== "event" && !message.source && !message.preview);
  const draft = open && draftForPreview("bot-" + open.id, open.draft);
  const next = groups.find(row => row.group === "next")?.task;
  // A plain chat the bot is answering is work too: the engine marks the thread working for it.
  const busy = threads.some(item => working.includes(item.id));
  const run: RunKind = isRoutine(ws, job) ? "routine" : "chat";
  const lead = run === "routine" ? "Routine: " : "";
  const needsYou = !!approval || !!asking;
  const pauseLine = "Paused, it takes no work until you resume it";
  // The time has to belong to what the line says: an approval thread's last message, the task's own
  // moment when the line is a task, and the chat only when the line is the chat.
  const at = job && !approval ? taskAt(job) || (job.running?.at ?? 0) : recent?.at ?? lastAt(open);
  // The row itself carries the "needs you" words, so this line stays the thing it is waiting on.
  const said = needsYou
    ? approval?.action === "remember" ? "a note to review"
      : approval?.target && approval.target !== bot.name ? approval.target : job?.title || "an answer"
    : job ? lead + (taskLine(ws, job, undefined, approvals) || job.title)
      : busy ? `Working: ${snippet(recent?.text ?? "") || "on your message"}`
        : bot.paused ? pauseLine
          : draft ? `Draft: ${snippet(draft) || "code"}`
            : recent ? named(open?.title, snippet(recent.text) || `Last: ${bot.name} replied`)
              : next ? `Next: ${next.title}`
                : bot.id === controllerBotId ? "Hands out the work and checks it"
                  : bot.jobTitle && bot.jobTitle !== bot.name ? bot.jobTitle : bot.purpose || "New bot";
  return {
    bot, chats, current: chats.find(chat => chat.id === open?.id), run, working: busy, needsYou, task: job,
    line: bot.paused && said !== pauseLine ? `${said} · Paused` : said,
    ago: ago(at, now),
  };
}

/**
 * Team chats first as their own group, then one row per bot. The row kinds stay apart so a
 * conversation never reads as a bot or a team does.
 */
export function botSections(ws: Workspace,
  { working = [], approvals = [], now = Date.now() }: { working?: string[]; approvals?: ConversationApproval[]; now?: number } = {}): BotSections {
  const teams = (ws.teams ?? []).map(team => {
    const last = team.posts.at(-1);
    return { id: team.id, name: team.name,
      line: team.current ? "Working" : last ? snippet(last.text) || "A team chat" : `${team.members.length} workers`,
      ago: ago(last?.at, now) };
  });
  const bots = ws.bots.map(bot => botRow(ws, bot, working, approvals, now));
  const rank = (row: BotRow) => Number(row.needsYou) * 4 + Number(row.run === "routine" && !!row.task?.running) * 2
    + Number(row.working || row.chats.some(chat => chat.ago === "now")) - Number(row.bot.id === controllerBotId);
  return { teams, bots: bots.sort((a, b) => rank(b) - rank(a) || (a.bot.id === controllerBotId ? 1 : 0) - (b.bot.id === controllerBotId ? 1 : 0)) };
}
