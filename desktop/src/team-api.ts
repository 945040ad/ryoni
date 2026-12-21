import type { Bot, Task, Workspace } from "./model";

export interface TeamMember { botId: string; research: boolean }
export interface TeamPost {
  id: string;
  at: number;
  workerIds?: string[];
  botId?: string;
  kind: "owner" | "chat" | "report" | "plan" | "work" | "accepted" | "revision" | "notice";
  text: string;
  goalId?: string;
  taskId?: string;
}
export interface TeamTurn {
  id: string;
  botId: string;
  startedAt: number;
  kind: "chat" | "research" | "plan" | "work" | "review";
  goalId?: string;
  taskId?: string;
}
export interface WorkerTeam {
  id: string;
  name: string;
  members: TeamMember[];
  posts: TeamPost[];
  current?: TeamTurn;
  replies: string[];
  cleanupMinutes?: number;
  deleteAt?: number;
}
export interface TeamGoalLimits {
  dueAt: number;
  pace: "now" | "spread";
  turns: number;
  dollars?: number;
  tokens?: number;
  reserve: number;
}
export interface TeamBrief extends TeamGoalLimits {
  title: string;
  brief: string;
  teamId: string;
  researchTeamId?: string;
  web: boolean;
  cleanupMinutes?: number;
}
export interface TeamGoal extends TeamBrief {
  id: string;
  createdAt: number;
  status: "active" | "paused" | "done" | "canceled";
  completedAt?: number;
  reason?: string;
  members: TeamMember[];
  plan?: string;
  usage: { turns: number; tokens: number; dollars: number; missing?: boolean; unpriced?: boolean };
}
export interface Assignment {
  goalId: string;
  phase: string;
  research: boolean;
  criteria: string;
  attempts: number;
  effort?: number;
  feedback?: string;
  report?: string;
  activity?: string;
  startsAt?: number;
  reviewedAt?: number;
}
export type TeamRequest =
  | { op: "team-save"; id?: string; name: string; members: TeamMember[]; cleanupMinutes?: number }
  | { op: "team-delete" | "team-keep"; teamId: string }
  | { op: "team-send"; teamId: string; text: string; to?: string }
  | { op: "team-goal"; brief: TeamBrief }
  | { op: "team-control"; id: string; action: "pause" | "resume" | "cancel" | "limits"; limits?: TeamGoalLimits };

export const cleanupOptions = [0, 5, 15, 60, 1440];
export const defaultCleanupMinutes = 15;
export function cleanupLabel(minutes: number) {
  return minutes === 1440 ? "1 day" : minutes === 60 ? "1 hour" : minutes + " minutes";
}
export const teamInUse = (ws: Workspace, id: string) =>
  ws.goals?.some(g => activeGoal(g) && (g.teamId === id || g.researchTeamId === id)) ?? false;
export const teamRole = (member: TeamMember) => member.research ? "Research" : "Worker";
export const goalTasks = (workspace: Workspace, id: string) => workspace.tasks.filter(task => task.assignment?.goalId === id);
export const teamBot = (bots: Bot[], id?: string) => bots.find(bot => bot.id === id);
export const activeGoal = (goal: TeamGoal) => goal.status === "active" || goal.status === "paused";
/** "Paused, 1 of 4 steps done". A bare fraction on its own reads as a bug, not a status. */
export function goalAccepted(tasks: Task[]) {
  const done = tasks.filter(task => task.status === "done").length;
  return tasks.length ? `${done} of ${tasks.length} ${tasks.length === 1 ? "step" : "steps"} accepted` : "no steps yet";
}

export function goalProgress(goal: TeamGoal, tasks: Task[]) {
  const done = tasks.filter(task => task.status === "done").length;
  const steps = tasks.length ? `${done} of ${tasks.length} ${tasks.length === 1 ? "step" : "steps"} done` : "no steps yet";
  return `${goalStage(goal, tasks)}, ${steps}`;
}

export function goalStage(goal: TeamGoal, tasks: Task[]) {
  if (goal.status === "done") return "Completed";
  if (goal.status === "canceled") return "Canceled";
  if (goal.status === "paused") return "Paused";
  const task = tasks.find(task => task.status !== "done");
  if (task?.status === "review") return "In review";
  if (task?.assignment?.research) return "Research";
  if (!goal.plan) return "Planning";
  if (task?.assignment?.startsAt && task.assignment.startsAt > Date.now()) return "Scheduled";
  return task?.assignment?.phase || "Working";
}
