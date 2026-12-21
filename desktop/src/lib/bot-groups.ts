import type { UserTimer } from "../bot-automation-api";
import { controllerBotId, routineLabel, type Task, type Workspace } from "../model";
import type { WorkerTeam } from "../team-api";

export type BotTimers = Record<string, UserTimer | undefined>;
export interface BotSchedule {
  id: string;
  botId: string;
  /** Only a routine is work the scheduler starts. A system timer is something else the bot watches. */
  kind: "routine" | "timer";
  title: string;
  label: string;
  paused: boolean;
  nextAt?: number;
  task?: Task;
}

export function botSchedules(ws: Workspace, timers: BotTimers = {}) {
  const workers = new Set(ws.bots.filter(bot => bot.id !== controllerBotId).map(bot => bot.id));
  const tasks = new Map(ws.tasks.filter(t => !t.assignment && t.status !== "canceled").map(t => [t.id, t]));
  const schedules: BotSchedule[] = [];
  for (const routine of ws.routines) {
    const task = tasks.get(routine.taskId);
    if (routine.completed || routine.goalId || !task || !workers.has(routine.botId) || task.botId !== routine.botId) continue;
    schedules.push({ id: routine.id, botId: routine.botId, kind: "routine", task, title: task.title, label: routine.expression || routineLabel(routine),
      paused: routine.paused, nextAt: routine.nextAt });
  }
  for (const botId of workers) {
    const timer = timers[botId];
    if (timer) schedules.push({ id: timer.unit, botId, kind: "timer", title: timer.title,
      label: timer.rule || "System timer", paused: !timer.active, nextAt: timer.nextAt });
  }
  return schedules.sort((a, b) => Number(a.paused) - Number(b.paused) || (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity));
}

export interface BotTeam { id: string; title: string; team?: WorkerTeam; botIds: string[] }

/** The saved teams, then everyone who is in none. */
export function botTeams(ws: Workspace): BotTeam[] {
  const teams = (ws.teams ?? []).map((team): BotTeam => ({ id: team.id, title: team.name, team, botIds: team.members.map(member => member.botId) }));
  const placed = new Set(teams.flatMap(team => team.botIds));
  const free = ws.bots.filter(bot => bot.id !== controllerBotId && !placed.has(bot.id)).map(bot => bot.id);
  return free.length ? [...teams, { id: "free", title: teams.length ? "On their own" : "Bots", botIds: free }] : teams;
}
