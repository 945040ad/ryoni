import { CircleNotchIcon, ChatCircleDotsIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { ComposerMentionOption } from "../composer-mentions-api";
import { startContextDrag } from "../lib/context-drag";
import { controllerBotId } from "../model";
import { taskAt, taskGroup, taskLine } from "../lib/task-view";
import { flowFailed, flowStatus, isFlow } from "../task-flow-api";
import type { BotSidebarActions } from "./bot-sidebar-group";
import { BotPortrait, characterOf } from "../ui/bot-portrait";

export function ActiveBotSidebar({ actions }: { actions: BotSidebarActions }) {
  const { workspace, working, approvals, live, openThread, openTeam, openTask } = actions;
  const flows = workspace.tasks.filter(isFlow);
  const threads = new Set(flows.map(row => row.running?.threadId));
  const jobs = flows.filter(row => !row.flow.parentId && !row.flow.hiddenFromChat && row.status !== "canceled" &&
    row.flow.stage !== "held" && row.flow.stage !== "done").map(task => {
    const bot = workspace.bots.find(bot => bot.id === task.botId);
    const waiting = taskGroup(workspace, task, approvals) === "ask";
    const stage = task.flow.stage;
    const title = waiting && stage !== "ask" ? "Needs you" : stage === "check" ? "Reviewing" : stage === "parts" ? "Coordinating"
      : stage === "ready" && bot?.paused ? "Paused" : flowStatus(task.flow);
    return { task, bot, waiting, title, detail: taskLine(workspace, task, live?.[task.id], approvals) };
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || taskAt(b.task) - taskAt(a.task));
  const running = working.flatMap(id => {
    if (threads.has(id)) return [];
    const thread = workspace.threads.find(item => item.id === id);
    const team = workspace.teams?.find(t => t.current?.id === id);
    const turn = team?.current;
    const bot = workspace.bots.find(item => item.id === (thread?.botId ?? turn?.botId));
    if (!bot) return [];
    const title = thread?.title ?? workspace.goals?.find(g => g.id === turn?.goalId)?.title ?? team?.name;
    const reference: ComposerMentionOption = thread ? { kind: "chat", id: thread.id, botId: bot.id, label: thread.title === "Home Chat" ? `${bot.name} Home Chat` : thread.title, detail: bot.name }
      : { kind: "bot", id: bot.id, label: bot.name, detail: bot.purpose };
    return [{ id, title, bot, reference, select: () => team ? openTeam(team.id, turn?.goalId) : openThread(id) }];
  });
  if (!running.length && !jobs.length) return null;
  return <section className="omp-active-bots" aria-label="Bot work">
    <h2>Bot work <span>{jobs.length + running.length}</span></h2>
    {jobs.map(({ task, bot, waiting, title, detail }) =>
      <button type="button" key={task.id} onClick={() => openTask(task)} data-waiting={waiting || undefined} title={detail}>
        {bot && <BotPortrait character={characterOf(bot)} working={!waiting && task.flow.stage !== "ready"} />}
        <span><strong>{bot && bot.id !== controllerBotId ? bot.name + " · " : ""}{title}</strong><small>{task.title}</small></span>
        {flowFailed(task.flow) ? <WarningCircleIcon weight="fill" /> : waiting ? <ChatCircleDotsIcon weight="fill" /> : task.flow.stage !== "ready" && <CircleNotchIcon className="omp-bot-spinner" aria-label="Working" />}
      </button>)}
    {running.map(({ id, title, bot, reference, select }) => <button type="button" key={id} onPointerDown={event => startContextDrag(event, reference)} onClick={select}>
      <BotPortrait character={characterOf(bot)} working />
      <span><strong>{bot.name}</strong><small>{title}</small></span>
      <CircleNotchIcon className="omp-bot-spinner" aria-label="Working" />
    </button>)}
  </section>;
}
