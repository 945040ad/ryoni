import { botAccess, type Bot } from "../model";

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

export const runWords = (bot: Bot, run: "chat" | "routine") =>
  (run === "routine" ? routineWords : chatWords)(botAccess(bot));
