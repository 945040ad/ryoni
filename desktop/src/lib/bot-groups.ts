import type { UserTimer } from "../bot-automation-api";
import { controllerBotId, routineLabel, type Bot, type Task, type Workspace } from "../model";
import { activeGoal, goalStage, goalTasks } from "../team-api";

export type BotGrouping = "workers" | "teams" | "tasks";
export type BotTimers = Record<string, UserTimer | undefined>;
export interface BotSchedule {
  id: string;
  botId: string;
  title: string;
  label: string;
  paused: boolean;
  nextAt?: number;
  task?: Task;
}

export interface BotGroup {
  id: string;
  title: string;
  kind: "team" | "independent" | "goal" | "direct" | "automation";
  teamId?: string;
  goalId?: string;
  stage?: string;
  participants?: Bot[];
  rows: { botId: string; research?: boolean; task?: Task; schedule?: BotSchedule }[];
}

export function botSchedules(ws: Workspace, timers: BotTimers = {}) {
  const workers = new Set(ws.bots.filter(bot => bot.id !== controllerBotId).map(bot => bot.id));
  const tasks = new Map(ws.tasks.filter(t => !t.assignment && t.status !== "canceled").map(t => [t.id, t]));
  const schedules: BotSchedule[] = [];
  for (const routine of ws.routines) {
    const task = tasks.get(routine.taskId);
    if (routine.completed || routine.goalId || !task || !workers.has(routine.botId) || task.botId !== routine.botId) continue;
    schedules.push({ id: routine.id, botId: routine.botId, task, title: task.title, label: routine.expression || routineLabel(routine),
      paused: routine.paused, nextAt: routine.nextAt });
  }
  for (const botId of workers) {
    const timer = timers[botId];
    if (timer) schedules.push({ id: timer.unit, botId, title: timer.title,
      label: timer.rule || "System timer", paused: !timer.active, nextAt: timer.nextAt });
  }
  return schedules.sort((a, b) => Number(a.paused) - Number(b.paused) || (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity));
}

export function botGroups(ws: Workspace, grouping: BotGrouping, schedules = botSchedules(ws)): BotGroup[] {
  if (grouping === "workers") return [];
  const groups: BotGroup[] = [];
  const scheduled = new Set(schedules.map(s => s.task?.id));
  const direct = ws.tasks.filter(t => !t.assignment && !scheduled.has(t.id) && t.status !== "done" && t.status !== "canceled");
  const goals = ws.goals?.filter(activeGoal) ?? [];
  const automation: BotGroup = { kind: "automation", id: "automation", title: "Automations", rows: [] };
  if (grouping === "teams") {
    const assigned = new Set<string>();
    for (const team of ws.teams ?? []) {
      for (const member of team.members) assigned.add(member.botId);
      groups.push({ kind: "team", id: "team/" + team.id, title: team.name, teamId: team.id, rows: team.members });
    }
    const otherWork = new Set([...direct.map(t => t.botId), ...goals.flatMap(g => g.members.map(m => m.botId))]);
    // A bot can own many timers. Only its next schedule determines its position in this view.
    for (const schedule of schedules) {
      const { botId } = schedule;
      if (assigned.has(botId) || otherWork.has(botId)) continue;
      automation.rows.push({ botId, schedule });
      assigned.add(botId);
    }
    const rows = ws.bots.filter(b => b.id !== controllerBotId && !assigned.has(b.id)).map(b => ({ botId: b.id }));
    if (rows.length) groups.push({ kind: "independent", id: "independent", title: "Individual workers", rows });
  } else {
    // Goals keep the workers they started with even when a saved team's membership changes.
    for (const goal of goals) {
      const tasks = goalTasks(ws, goal.id);
      const participants = ws.bots.filter(bot => goal.members.some(member => member.botId === bot.id));
      const rows = tasks.map(task => ({ botId: task.botId, research: task.assignment?.research, task }));
      groups.push({ kind: "goal", id: "goal/" + goal.id, goalId: goal.id, title: goal.title,
        teamId: goal.teamId, stage: goalStage(goal, tasks), rows, participants });
    }
    if (direct.length) groups.push({ kind: "direct", id: "direct", title: "Direct tasks", rows: direct.map(task => ({ task, botId: task.botId })) });
    automation.rows = schedules.map(schedule => ({ botId: schedule.botId, task: schedule.task, schedule }));
  }
  if (automation.rows.length) groups.push(automation);
  return groups;
}
