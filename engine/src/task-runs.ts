import type { EngineRequest } from "../../desktop/src/engine-api";
import { controllerBotId, replaceById, type Task, type Workspace } from "../../desktop/src/model";
import { OmpError } from "./harness/omp/client";
import { closeFlow, createFlow, stopFlow } from "./task-flow";

export function beginRun(task: Task, threadId: string): Task {
  return { ...task, status: "working", running: { at: Date.now(), threadId } };
}

/** Where a task lands after a run. A status changed by hand during the run stays as it is. */
export function settleRun(workspace: Workspace, task: Task, { failed, stopped, inbound }: { failed?: boolean; stopped?: boolean; inbound?: boolean }): Task {
  const { running, ...rest } = task;
  if (task.status !== "working" || !running && !inbound) return rest;
  if (stopped) return { ...rest, status: "planned" };
  if (inbound) return { ...rest, status: failed ? "review" : "done" };
  const repeats = workspace.routines.some(row => row.taskId === task.id && !row.paused && !row.completed && row.nextAt);
  return { ...rest, status: repeats ? "planned" : "review" };
}

/** A run cannot outlive the engine, so one that was cut off goes back to Planned. */
export function releaseRuns(workspace: Workspace): Workspace | undefined {
  const cut = workspace.tasks.filter(task => task.running);
  if (!cut.length) return;
  return { ...workspace, tasks: cut.reduce((tasks, task) => replaceById(tasks, settleRun(workspace, task, { stopped: true })), workspace.tasks) };
}

/** Edits from Ryoku Kit. It shows bot work but never sends a whole workspace back. */
export function changeBotWork(workspace: Workspace, request: Extract<EngineRequest, { op: "bot-work" }>): { workspace?: Workspace; result: string | undefined } {
  if (request.action === "seen") {
    return { result: undefined, workspace: { ...workspace, runs: workspace.runs.map(run => run.id === request.runId ? { ...run, seen: true } : run) } };
  }
  if (request.action === "status") {
    const task = workspace.tasks.find(item => item.id === request.taskId);
    if (!task || task.assignment || task.running) throw new OmpError("This task cannot be changed right now.");
    if (request.status !== "planned" && request.status !== "done") throw new OmpError("Choose a task status.");
    if (task.flow) return { result: task.id, workspace: request.status === "done" ? closeFlow(workspace, task.id) : stopFlow(workspace, task.id) };
    return { result: task.id, workspace: { ...workspace, tasks: replaceById(workspace.tasks, { ...task, status: request.status }) } };
  }
  if (request.action === "add") {
    const title = typeof request.title === "string" ? request.title.trim().slice(0, 240) : "";
    const detail = typeof request.detail === "string" ? request.detail.trim() : "";
    if (!title) throw new OmpError("Give the task a title.");
    const made = createFlow(workspace, { text: `${title}\n\n${detail}`, botId: request.botId });
    return request.start === false ? { ...made, workspace: stopFlow(made.workspace, made.result) } : made;
  }
  const bot = workspace.bots.find(item => item.id === request.botId);
  if (!bot || bot.id === controllerBotId) throw new OmpError("Choose a worker.");
  if (request.action === "pause") {
    return { result: undefined, workspace: { ...workspace, bots: replaceById(workspace.bots, { ...bot, paused: request.paused === true || undefined }) } };
  }
  throw new OmpError("Choose a bot action.");
}
