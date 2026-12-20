import { controllerBotId, newThread, type Workspace } from "../../desktop/src/model";
import { isFlow, partsOf, stageLabels, type FlowTask, type TaskFlowRequest, type WorkspacePulse } from "../../desktop/src/task-flow-api";
import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import { agentReply } from "./agent";
import { openBotHome } from "./bot-home";
import { botLiveStep, cancelBotLive, onBotLive, startBotLive } from "./bot-live";
import { approveConversationAction, onApprovalChange, pendingConversationApprovals } from "./conversation-approvals";
import { OmpError } from "./harness/omp/client";
import type { HostTool } from "./chat/host-tools";
import type { openStore } from "./store";
import * as flow from "./task-flow";

type Store = Awaited<ReturnType<typeof openStore>>;
/** Controller's own turns about a task, separate from the bot's conversation. */
const controllerTurn = (taskId: string) => `flow-${taskId}`;

export function openTaskFlow(store: Store, active: Set<string>, work: (task: FlowTask, prompt: string) => Promise<boolean>) {
  const going = new Set<string>();
  const receipts = new Map<string, string>();
  const read = () => store.read().workspace;
  const save = (change: (ws: Workspace) => Workspace | undefined) => store.write(({ workspace }) => {
    const next = change(workspace);
    return { workspace: next === workspace ? undefined : next, result: undefined };
  });

  async function decide({ kind, taskId }: flow.FlowStep) {
    const ws = read(), task = flow.flowTask(ws, taskId);
    const manager = ws.bots.find(bot => bot.id === controllerBotId);
    if (!manager) throw new OmpError("Controller is missing from this workspace.");
    const id = controllerTurn(taskId);
    const live = startBotLive(id);
    active.add(id);
    try {
      const prompt = kind === "assign" ? flow.assignPrompt(ws, task) : kind === "sum" ? flow.sumPrompt(ws, task)
        : flow.checkPrompt(task, receipts.get(taskId) ?? "");
      const { text } = await agentReply(manager, ws.preferences.sharedModel, { ...newThread(manager.id), id }, prompt, false, undefined, undefined, live,
        false, false, undefined, { context: "This is one decision about one task. Answer only with what is asked for.", interactiveHost: false, desktop: false });
      live.signal.throwIfAborted();
      if (kind === "check") await save(next => flow.applyCheck(next, taskId, text));
      else if (kind === "sum") await save(next => flow.applySum(next, taskId, text));
      else {
        const hired = await store.write(({ workspace }) => {
          // The owner may have stopped it or chosen a bot by hand while Controller was thinking.
          if (flow.flowTask(workspace, taskId).flow.stage !== "assign") return { result: [] };
          return flow.applyAssign(workspace, taskId, text);
        });
        for (const botId of hired) await openBotHome(botId);
      }
    } catch (cause) {
      const reason = cause instanceof OmpError ? cause.message : "Controller could not finish this step. Check its model, then try again.";
      await save(next => flow.failStep(next, taskId, reason, live.signal.aborted));
    } finally {
      active.delete(id);
      live.finish();
    }
  }

  function tick() {
    for (const step of flow.dueSteps(read(), going)) {
      going.add(step.taskId);
      const run = step.kind === "work"
        ? work(flow.flowTask(read(), step.taskId), flow.workPrompt(read(), flow.flowTask(read(), step.taskId))).then(started => { if (!started) going.delete(step.taskId); })
        : decide(step).finally(() => { going.delete(step.taskId); queueMicrotask(tick); });
      void run.catch(() => { going.delete(step.taskId); console.error("A task step could not start."); });
    }
  }

  return {
    tick,
    recover: () => save(ws => {
      const adopted = flow.adoptTasks(ws) ?? ws;
      return flow.recoverFlows(adopted) ?? adopted;
    }),
    /** The bot's turn ended. Returns the workspace with the result filed. */
    report(ws: Workspace, taskId: string, outcome: Parameters<typeof flow.applyReport>[2], receipt: string) {
      receipts.set(taskId, receipt);
      return flow.applyReport(ws, taskId, outcome);
    },
    ended(taskId: string) { going.delete(taskId); tick(); },
    async handle(request: TaskFlowRequest) {
      let taskId = "taskId" in request ? request.taskId : undefined;
      const stopping: string[] = [];
      switch (request.op) {
        case "task-create": taskId = await store.write(({ workspace }) => flow.createFlow(workspace, request)); break;
        case "task-answer": await save(ws => flow.answerFlow(ws, request.taskId, request.text)); break;
        case "task-resume": await save(ws => flow.resumeFlow(ws, request.taskId)); break;
        case "task-done": await save(ws => flow.closeFlow(ws, request.taskId)); break;
        case "task-assign": await save(ws => flow.assignFlow(ws, request.taskId, request.botId)); break;
        case "task-seen": await save(ws => {
          const task = ws.tasks.find(row => row.id === request.taskId);
          if (!task?.flow) return;
          const hide = request.hideFromChat && task.flow.sourceChat && task.flow.stage === "done";
          if (!task.flow.fresh && !hide) return;
          const updated = { ...task, flow: { ...task.flow, fresh: undefined, ...(hide && { hiddenFromChat: true }) } };
          return { ...ws, tasks: ws.tasks.map(row => row === task ? updated : row) };
        }); break;
        case "task-stop": case "task-delete": {
          for (const task of read().tasks) if (task.id === request.taskId || task.flow?.parentId === request.taskId) {
            stopping.push(controllerTurn(task.id), ...task.running ? [task.running.threadId] : []);
          }
          await save(ws => request.op === "task-stop" ? flow.stopFlow(ws, request.taskId) : flow.deleteFlow(ws, request.taskId));
          stopping.forEach(cancelBotLive);
        }
      }
      tick();
      return taskId;
    },
    pulse(): WorkspacePulse {
      const { revision, workspace } = store.read();
      const live: WorkspacePulse["live"] = {};
      for (const task of workspace.tasks.filter(isFlow)) {
        const own = task.running && botLiveStep(task.running.threadId);
        const step = own ?? botLiveStep(controllerTurn(task.id));
        if (step) live[task.id] = { ...step, botId: own ? task.botId : controllerBotId };
      }
      return { revision, active: [...active], approvals: pendingConversationApprovals().length, live };
    },
    onPulse(send: () => void) { store.onChange(send); onBotLive(send); onApprovalChange(send); },
  };
}

/** Lets a chat hand work to the bots and read how it went. */
export function taskTool(store: Store, flows: ReturnType<typeof openTaskFlow>, origin: () => ConversationApproval["origin"]): HostTool {
  const word = (description: string, maxLength: number) => ({ type: "string", description, maxLength });
  return {
    name: "ryoni_tasks", label: "Hand work to the bots", loadMode: "essential",
    description: "Hand a task to Ryoni's bots and follow it. Use create for work that can run on its own beside this chat. Leave botId out and Controller picks the best bot or hires one. It keeps running after this reply ends, so do not wait or poll. Read a task for its result or its question.",
    parameters: { type: "object", additionalProperties: false, required: ["action"], properties: {
      action: { type: "string", enum: ["create", "list", "read", "answer", "stop"] }, taskId: word("Exact task ID", 90),
      text: word("With create, the whole task in plain words. The bot has not read this chat, so include paths and what a good result is. With answer, the reply to its question or the change you want.", 24_000),
      botId: word("Exact bot ID, only when the owner named a bot", 90), project: word("Absolute folder the work is in", 4096),
    } },
    run: async (input, signal) => {
      const ws = store.read().workspace;
      const name = (id: string) => ws.bots.find(bot => bot.id === id)?.name ?? "Former bot";
      const row = (task: FlowTask) => ({ taskId: task.id, title: task.title, bot: task.botId === controllerBotId ? undefined : name(task.botId), stage: stageLabels[task.flow.stage], question: task.flow.question });
      if (input.action === "list") return JSON.stringify(ws.tasks.filter(isFlow).filter(task => !task.flow.parentId).slice(-40).map(row));
      const approve = (target: string, detail: string) => approveConversationAction({ action: "assign", target, detail, origin: origin() }, signal);
      if (input.action === "create") {
        const request = { text: input.text, botId: input.botId || undefined, project: input.project || undefined };
        // Checked once before asking, so the owner never allows a task that cannot be made.
        flow.createFlow(ws, request);
        await approve(request.botId ? name(String(request.botId)) : "Controller", `${String(input.text).trim()}${request.project ? `\n\nIn ${String(request.project)}` : ""}`);
        const taskId = await flows.handle({ op: "task-create", ...request } as TaskFlowRequest);
        return JSON.stringify({ taskId, status: "handed over", next: "It runs on its own. Tell the owner they can follow it in Tasks." });
      }
      const task = flow.flowTask(ws, String(input.taskId));
      if (input.action === "read") return JSON.stringify({ ...row(task), request: task.flow.request, report: task.flow.report?.slice(0, 24_000), feedback: task.flow.feedback, parts: partsOf(ws, task.id).map(row) });
      if (input.action === "answer") {
        await approve(task.title, String(input.text ?? ""));
        await flows.handle({ op: "task-answer", taskId: task.id, text: String(input.text ?? "") });
      } else if (input.action === "stop") {
        await approve(task.title, "Stop this task.");
        await flows.handle({ op: "task-stop", taskId: task.id });
      } else throw new OmpError("Choose a task action.");
      return JSON.stringify(row(flow.flowTask(store.read().workspace, task.id)));
    },
  };
}
