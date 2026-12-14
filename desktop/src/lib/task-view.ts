import type { ConversationApproval } from "../conversation-tools-api";
import { controllerBotId, type Task, type Workspace } from "../model";
import { partsOf, stageLabels, type TaskLive } from "../task-flow-api";

export const taskGroups = [["ask", "Needs you"], ["work", "Working"], ["next", "Next"], ["done", "Done"]] as const;
export type TaskGroup = typeof taskGroups[number][0];

export const plain = (text = "") => text.replace(/```[\s\S]*?```/g, " ").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();

/** The command or question itself, without the lines around it. */
export const askedFor = (approval: ConversationApproval) => plain((approval.detail ?? "").replace(/^Allow tool:.*\n?/i, "").replace(/^(Command|Path):\s*/i, "")) || approval.target;

const waitingThread = (task: Task, approvals: ConversationApproval[]) => approvals.find(row => row.origin.kind === "bot" && row.origin.id === task.running?.threadId);

const pausedGoal = (ws: Workspace, task: Task) => !!task.assignment && ws.goals?.find(goal => goal.id === task.assignment!.goalId)?.status === "paused";

/** Where a task is listed. Nothing here is set by hand. */
export function taskGroup(ws: Workspace, task: Task, approvals: ConversationApproval[] = []): TaskGroup | undefined {
  if (task.running && waitingThread(task, approvals)) return "ask";
  if (task.flow) {
    const { stage } = task.flow;
    if (stage === "parts" && partsOf(ws, task.id).some(part => taskGroup(ws, part, approvals) === "ask")) return "ask";
    return stage === "ask" || stage === "done" ? stage : stage === "ready" || stage === "held" ? "next" : "work";
  }
  if (task.status === "done" || task.status === "canceled") return "done";
  if (pausedGoal(ws, task)) return "next";
  if (task.status === "working") return "work";
  if (task.status === "review") return task.assignment ? "work" : "ask";
  // Planned runs of an automation belong to the schedule.
  return ws.routines.some(row => row.taskId === task.id) ? undefined : "next";
}

/** One line about where a task is right now. */
export function taskLine(ws: Workspace, task: Task, live?: TaskLive, approvals: ConversationApproval[] = []): string {
  const name = (id?: string) => ws.bots.find(bot => bot.id === id)?.name ?? "A former bot";
  const asked = waitingThread(task, approvals);
  if (asked) return asked.secret ? `Needs ${asked.target}` : `Wants your OK: ${askedFor(asked)}`;
  const { flow, assignment } = task;
  if (!flow) {
    if (pausedGoal(ws, task) && task.status !== "done" && task.status !== "canceled") return "Its goal is paused";
    if (task.status === "working") return assignment?.activity ?? `${name(task.botId)} is working`;
    if (task.status === "review") return assignment ? "Controller is checking it" : "Ready for you to look at";
    if (assignment?.feedback) return plain(assignment.feedback);
    return plain(assignment?.report) || plain(task.detail);
  }
  if (flow.stage === "ask") return plain(flow.question) || "Needs your answer";
  if (flow.stage === "assign") return live?.step ?? "Controller is finding a bot";
  if (flow.stage === "check") return "Controller is checking the result";
  if (flow.stage === "parts") {
    const parts = partsOf(ws, task.id), done = parts.filter(part => part.flow.stage === "done").length;
    const waiting = parts.filter(part => taskGroup(ws, part, approvals) === "ask").length;
    if (waiting) return waiting === 1 ? "One part needs you" : `${waiting} parts need you`;
    return done === parts.length ? "Controller is writing it up" : `${done} of ${parts.length} parts done`;
  }
  if (flow.stage === "work") return live?.step ?? `${name(task.botId)} is starting`;
  if (flow.stage === "done") return plain(flow.report?.trim().split(/\n\s*\n|\n[-*] /)[0]).slice(0, 220) || stageLabels.done;
  if (flow.stage === "held") return "Stopped";
  const owner = ws.bots.find(bot => bot.id === task.botId);
  if (owner?.paused) return `${owner.name} is paused`;
  const first = ws.tasks.find(row => flow.after?.includes(row.id) && row.status !== "done");
  if (first) return `After ${first.title}`;
  const other = ws.tasks.find(row => row.id !== task.id && row.botId === task.botId && row.running);
  return other ? `${name(task.botId)} finishes ${other.title} first` : flow.feedback ? "Going back for a fix" : `Next for ${name(task.botId)}`;
}

/** Who has it. Controller has everything that is being sorted out, checked or split up. */
export const taskHolder = (task: Task, live?: TaskLive) => live?.botId ?? (task.flow?.stage === "assign" || task.flow?.stage === "check" ? controllerBotId : task.botId);
export const taskAt = (task: Task) => task.flow?.log.at(-1)?.at ?? task.assignment?.reviewedAt ?? 0;

/** The list, newest first, with parts under the task they belong to. */
export function taskList(ws: Workspace, approvals: ConversationApproval[], goalId = "") {
  const rows = ws.tasks.filter(task => !task.flow?.parentId && (!goalId || task.assignment?.goalId === goalId))
    .flatMap(task => { const group = taskGroup(ws, task, approvals); return group ? [{ task, group }] : []; });
  return taskGroups.map(([id, label]) => ({ id, label,
    rows: rows.filter(row => row.group === id).map(row => row.task).sort((a, b) => id === "next" ? 0 : taskAt(b) - taskAt(a)) }));
}
