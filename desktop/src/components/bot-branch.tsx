import { ArrowUpRightIcon, CalendarDotsIcon, CaretDownIcon, ChatTeardropTextIcon, FlagIcon, KanbanIcon, RobotIcon, UsersThreeIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { EngineCall } from "../engine-api";
import type { BotGroup } from "../lib/bot-groups";
import type { Workspace } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import { TeamCountdown, TeamManagement } from "./team-management";
import "./bot-branch.css";

const branchIcons = {
  team: UsersThreeIcon, goal: FlagIcon, direct: KanbanIcon, independent: RobotIcon, automation: CalendarDotsIcon,
};

export function BotBranch({ group, children, openTeam, openBoard, openSchedule, workspace, call, collapsed, toggle }: {
  group: BotGroup; children: ReactNode; openTeam: (id: string, goalId?: string) => void; openBoard: (goalId?: string) => void;
  openSchedule: () => void; workspace: Workspace; call: EngineCall; collapsed: boolean; toggle: () => void;
}) {
  const team = group.kind === "team" ? workspace.teams?.find(team => team.id === group.teamId) : undefined;
  const Icon = branchIcons[group.kind];
  const people = group.participants;
  const label = (collapsed ? "Expand " : "Collapse ") + group.title;
  return <section className="bot-branch" aria-label={group.title} data-kind={group.kind} data-collapsed={collapsed || undefined}>
    <header className="branch-title" data-countdown={!!team?.deleteAt || undefined}>
      {people?.length ? <Tooltip label={people.map(bot => bot.name).join(", ")} target={
        <button className="branch-faces" aria-label={`Open goal ${group.title}`} onClick={() => openTeam(group.teamId!, group.goalId)}>
          {people.slice(0, 3).map(bot => <BotPortrait key={bot.id} character={characterOf(bot)} />)}
          {people.length > 3 && <span>+{people.length - 3}</span>}
        </button>
      } /> : <Icon weight="duotone" size={18} />}
      <h3><Tooltip label={label} target={
        <button className="branch-fold" aria-expanded={!collapsed} aria-label={label} onClick={toggle}>
          <span className="branch-caption">
            <strong>{group.title}</strong>
            {team?.deleteAt && <TeamCountdown team={team} />}
            {group.stage && <small>{group.stage} · {group.rows.length} {group.rows.length === 1 ? "task" : "tasks"}</small>}
          </span>
          {!group.stage && <span className="branch-count">{group.rows.length}</span>}
          <CaretDownIcon size={13} weight="bold" />
        </button>
      } /></h3>
      {team && <>
        <Button size="icon-sm" variant="ghost" aria-label={`Open ${group.title} chat`} title="Open team chat" onClick={() => openTeam(team.id)}>
          <ChatTeardropTextIcon /></Button>
        <TeamManagement workspace={workspace} call={call} team={team} />
      </>}
      {(group.kind === "goal" || group.kind === "direct") && <Button size="icon-sm" variant="ghost" title="Open task board"
        aria-label={`Open ${group.title} board`} onClick={() => openBoard(group.goalId)}><ArrowUpRightIcon /></Button>}
      {group.kind === "automation" && <Button size="icon-sm" variant="ghost" title="Open calendar" aria-label="Open calendar"
        onClick={openSchedule}><ArrowUpRightIcon /></Button>}
    </header>
    {!collapsed && <ul>{children}</ul>}
  </section>;
}
