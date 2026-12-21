import { botSchedules, type BotTimers } from "./bot-groups";
import { toolPhrase } from "./tool-phrase";
import { botAccess, controllerBotId, type Bot, type Permission, type Thread, type Workspace } from "../model";

export interface RunAccess { shell: boolean; web: boolean; screen: boolean }

/**
 * `engine/src/bot-kit.ts` hands each run its tools; the renderer cannot import it, so this restates
 * the same three switches in owner words. bot-tree.test.ts reads the real kit for every permission
 * and fails if a word here stops matching a grant, so the two cannot drift apart.
 */
export const chatAccess = (permission: Bot["permission"]): RunAccess => ({
  shell: permission !== "read-only", web: true, screen: true,
});

export const routineAccess = (permission: Bot["permission"]): RunAccess => ({
  shell: permission === "full", web: true, screen: false,
});

const verb = (access: RunAccess, live: boolean) => [
  access.shell ? (live ? "runs commands" : "Runs commands") : (live ? "reads files" : "Reads files"),
  access.web ? (live ? "searches the web" : "Searches the web") : "",
].filter(Boolean).join(" and ");

const when = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

/** What a chat with this bot can use, in one plain line. */
export function chatWords(permission: Bot["permission"]) {
  const access = chatAccess(permission);
  return `Chat: ${verb(access, true)}.${access.screen ? " Screen control asks first." : ""}`;
}

/** What a routine run can use. Nobody is there to answer it, so the screen is off. */
export function routineWords(permission: Bot["permission"]) {
  const access = routineAccess(permission);
  return `Routine: runs on its own. ${verb(access, false)}, never the screen.`;
}

/**
 * Controller's run is `controller` in bot-kit: no shell, no web, no screen. It plans and hands the
 * steps out through the team tools, so it cannot be described by what a chat is allowed to touch.
 */
export const controllerUse = "plans the steps and hands them to the team";
export const controllerWords = () => `Controller: ${controllerUse}.`;

/** The engine builds a direct chat's kit from the chat's own permission when it has one. */
export const chatPermission = (bot: Bot, chat?: Thread): Permission => chat?.permission ?? botAccess(bot);

export const runWords = (bot: Bot, run: "chat" | "routine") =>
  (bot.id === controllerBotId ? controllerWords : run === "routine" ? routineWords : chatWords)(botAccess(bot));

/**
 * The bot chat header in one compact line: what this chat can use, then how often the bot works on
 * its own. `title` carries the full sentence for both run types.
 */
export function runNote(ws: Workspace, bot: Bot, chat?: Thread, timers: BotTimers = {}) {
  const manager = bot.id === controllerBotId;
  const access = chatPermission(bot, chat);
  const open = ws.routines.filter(routine => routine.botId === bot.id && !routine.completed);
  const next = botSchedules(ws, timers).find(row => row.botId === bot.id && !row.paused && row.nextAt);
  const own = open.length ? `${open.length} ${open.length === 1 ? "routine" : "routines"}` : "";
  // The scheduler skips every routine of a paused bot, so a next time here would be a promise it
  // cannot keep. The count stays: the routines exist, they just wait for the owner.
  const state = bot.paused ? "paused" : next?.nextAt ? `next ${when.format(next.nextAt)}` : "";
  const note = [own, state].filter(Boolean).join(", ");
  // A routine is not this chat: it keeps the permission saved on the bot.
  const words = manager ? controllerWords() : `${chatWords(access)} ${routineWords(botAccess(bot))}`;
  return {
    use: manager ? controllerUse : verb(chatAccess(access), true),
    note,
    title: `${words}${note ? ` ${note}.` : ""}`,
  };
}

/**
 * What a routine came back with: the tools it really used, and the ones it was never given.
 * A run that reports no tool is not a failure, it answered from what it already knew.
 */
export function runResult(bot: Bot, activities: { kind?: string; name?: string; state?: string }[] = []) {
  const used = [...new Set(activities.filter(row => row.kind === "tool" && row.state === "complete" && row.name)
    .map(row => toolPhrase(row.name!, undefined, false)).map(word => word.charAt(0).toLowerCase() + word.slice(1)))];
  const access = routineAccess(botAccess(bot));
  const blocked = [!access.shell && "no commands, this bot reads only",
    !access.screen && "no screen control, nobody is there to answer"].filter(Boolean).join("; ");
  return [used.length ? `Used ${used.slice(0, 3).join(", ")}${used.length > 3 ? ", more" : ""}` : "", `Runs alone: ${blocked}.`].filter(Boolean).join(". ");
}
