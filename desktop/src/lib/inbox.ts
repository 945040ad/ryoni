import type { ConversationApproval } from "../conversation-tools-api";
import type { Run, Task, Workspace } from "../model";
import type { TeamGoal } from "../team-api";

export type InboxItem =
  | { kind: "approval"; id: string; at: number; approval: ConversationApproval }
  | { kind: "failed"; id: string; at: number; task: Task; run: Run }
  | { kind: "review"; id: string; at: number; task: Task; run?: Run }
  | { kind: "goal"; id: string; at: number; goal: TeamGoal };

/** Everything that waits for the owner, most urgent first. Team assignments are reviewed by Controller, so they stay out. */
export function inboxItems(workspace: Workspace, approvals: ConversationApproval[]): InboxItem[] {
  const latest = new Map<string, Run>();
  for (const run of workspace.runs) if (run.at > (latest.get(run.taskId)?.at ?? -1)) latest.set(run.taskId, run);
  const work = workspace.tasks.flatMap((task): InboxItem[] => {
    if (task.assignment || task.status === "done" || task.status === "canceled" || task.status === "working") return [];
    const run = latest.get(task.id);
    if (run?.failed && !run.seen) return [{ kind: "failed", id: run.id, at: run.at, task, run }];
    return task.status === "review" ? [{ kind: "review", id: task.id, at: run?.at ?? 0, task, run }] : [];
  });
  const goals = (workspace.goals ?? []).flatMap((goal): InboxItem[] =>
    goal.status === "paused" && goal.reason && goal.reason !== "Paused by owner" ? [{ kind: "goal", id: goal.id, at: 0, goal }] : []);
  const newest = (items: InboxItem[]) => items.sort((a, b) => b.at - a.at);
  return [...approvals.map((approval): InboxItem => ({ kind: "approval", id: approval.id, at: Date.now(), approval })),
    ...newest(work.filter(item => item.kind === "failed")), ...goals, ...newest(work.filter(item => item.kind === "review"))];
}
