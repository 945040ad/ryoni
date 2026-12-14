import { CircleNotchIcon } from "@phosphor-icons/react";
import type { ComposerMentionOption } from "../composer-mentions-api";
import { startContextDrag } from "../lib/context-drag";
import type { Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";

export function ActiveBotSidebar({ workspace, active, open, openTeam }: { workspace: Workspace; active: string[]; open(id: string): void; openTeam(id: string, goalId?: string): void }) {
  const running = active.flatMap(id => {
    const thread = workspace.threads.find(item => item.id === id);
    const team = workspace.teams?.find(t => t.current?.id === id);
    const turn = team?.current;
    const bot = workspace.bots.find(item => item.id === (thread?.botId ?? turn?.botId));
    if (!bot) return [];
    const title = thread?.title ?? workspace.goals?.find(g => g.id === turn?.goalId)?.title ?? team?.name;
    const reference: ComposerMentionOption = thread ? { kind: "chat", id: thread.id, botId: bot.id, label: thread.title === "Home Chat" ? `${bot.name} Home Chat` : thread.title, detail: bot.name }
      : { kind: "bot", id: bot.id, label: bot.name, detail: bot.purpose };
    return [{ id, title, bot, reference, select: () => team ? openTeam(team.id, turn?.goalId) : open(id) }];
  });
  if (!running.length) return null;
  return <section className="omp-active-bots" aria-label="Running bots">
    <h2>Running bots <span>{running.length}</span></h2>
    {running.map(({ id, title, bot, reference, select }) => <button type="button" key={id} onPointerDown={event => startContextDrag(event, reference)} onClick={select}>
      <BotPortrait character={characterOf(bot)} working />
      <span><strong>{bot.name}</strong><small>{title}</small></span>
      <CircleNotchIcon className="omp-bot-spinner" aria-label="Working" />
    </button>)}
  </section>;
}
