import { Popover } from "@base-ui/react/popover";
import {
  CalendarDotsIcon, ChatTeardropTextIcon, ClockCounterClockwiseIcon, ListBulletsIcon, MagnifyingGlassIcon,
  KanbanIcon, PlusIcon, RobotIcon, SlidersHorizontalIcon, SparkleIcon, TreeStructureIcon, UserPlusIcon, UsersThreeIcon,
} from "@phosphor-icons/react";
import { useState, type CSSProperties } from "react";
import { botCharacters, characterOf } from "../bot-characters";
import type { EngineCall } from "../engine-api";
import { botGroups, botSchedules, type BotGrouping, type BotSchedule, type BotTimers } from "../lib/bot-groups";
import { controllerBotId, providerName, taskStatusLabels, type Bot, type Run, type Task, type Workspace } from "../model";
import { BotPortrait } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import { BotTree, type TreeItem } from "./bot-tree";
import { BotBranch } from "./bot-branch";
import { TeamActivity } from "./team-activity";
import { TeamManagement } from "./team-management";
import { useResolvedBotModel } from "./model-fields";

const statusLabel = { working: "Working", review: "Needs review", paused: "Paused", ready: "Ready" };
type Status = keyof typeof statusLabel;
interface Member {
  bot: Bot;
  status: Status;
  open: number;
  scheduled: number;
  next?: BotSchedule;
  model: string;
}

function members(workspace: Workspace, active: string[], schedules: BotSchedule[], defaultModel?: string) {
  const running = new Set(active);
  const byId = new Map<string, Member>(workspace.bots.map(bot => {
    const model = bot.provider === "auto" ? defaultModel || "Default for bots" : bot.model || providerName(bot.provider);
    return [bot.id, { bot, status: bot.paused ? "paused" : "ready", open: 0, scheduled: 0, model }];
  }));
  const scheduled = new Set(schedules.map(schedule => schedule.task?.id));
  for (const task of workspace.tasks) {
    const member = byId.get(task.botId);
    if (!member || task.status === "done" || task.status === "canceled") continue;
    if (!scheduled.has(task.id)) member.open++;
    if (member.bot.paused && !task.running) continue;
    if (task.status === "working") member.status = "working";
    else if (task.status === "review" && member.status !== "working") member.status = "review";
  }
  for (const schedule of schedules) {
    const member = byId.get(schedule.botId);
    if (member) {
      member.scheduled++;
      member.next ??= schedule;
    }
  }
  for (const thread of workspace.threads) {
    const member = byId.get(thread.botId);
    if (member && running.has(thread.id)) member.status = "working";
  }
  for (const team of workspace.teams ?? []) {
    const member = team.current && byId.get(team.current.botId);
    if (member) member.status = "working";
  }
  const manager = byId.get(controllerBotId);
  byId.delete(controllerBotId);
  return { manager, workers: [...byId.values()] };
}

interface Actions {
  selected?: string;
  inspect: (id: string) => void;
  configure: (bot: Bot) => void;
  automate: (bot: Bot) => void;
  chat: (bot: Bot) => void;
  askController: (compose?: boolean) => void;
}

const nextRun = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function scheduleTime(schedule: BotSchedule) {
  return schedule.paused ? "Paused" : schedule.nextAt ? nextRun.format(schedule.nextAt) : schedule.label;
}

function MemberNode({ member: { bot, status, open, scheduled, next, model }, actions, reports, research, task, openTask, schedule }: {
  member: Member; actions: Actions; reports?: number; research?: boolean; task?: Task; openTask?: (task: Task) => void; schedule?: BotSchedule;
}) {
  const [hover, setHover] = useState(false);
  const manager = reports !== undefined;
  const character = characterOf(bot);
  const automation = !!schedule && !!openTask;
  const title = automation ? schedule.title : task?.title ?? bot.name;
  const role = manager ? `Team manager · ${reports} ${reports === 1 ? "worker" : "workers"}`
    : automation ? bot.name : schedule ? schedule.title
    : task ? [bot.name, task.assignment?.phase].filter(Boolean).join(" · ")
    : research ? "Research only" : bot.jobTitle && bot.jobTitle !== bot.name ? bot.jobTitle : bot.purpose || "Worker";
  const selection = bot.id === actions.selected;
  const timing = schedule ?? (!task && next);
  const detail = timing ? [...new Set([timing.label, scheduleTime(timing)])].join(" · ") : model;
  const label = status !== "ready" ? statusLabel[status] : schedule ? (schedule.paused ? "Paused" : "Scheduled")
    : task ? taskStatusLabels[task.status] : statusLabel[status];
  const description = schedule ? schedule.label : task?.detail || bot.purpose || model;
  return <article className="team-member" data-bot={bot.id} data-manager={manager || undefined}
    data-status={schedule && status === "ready" ? schedule.paused ? "paused" : "scheduled" : task?.status ?? status} data-selected={selection || undefined}
    style={{ "--character": botCharacters[character][1] } as CSSProperties}
    onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
    <div className="member-meta">
      <span className="member-status"><i />{label}</span>
      {open > 0 && !manager && !task && <span>{open} {open === 1 ? "task" : "tasks"}</span>}
    </div>
    <Tooltip label={[...new Set([title, role, description, detail, model])].filter(Boolean).join("\n")} className="member-tip" target={
      <button className="member-identity" type="button" onClick={() => automation ? actions.automate(bot) : task ? openTask?.(task) : actions.inspect(bot.id)}
        aria-label={automation ? `Open automation ${title}` : task ? `Open task ${task.title}` : `Details for ${bot.name}`} aria-pressed={task || automation ? undefined : selection}>
        <span className="member-figure">
          <BotPortrait character={character} animate={hover} working={status === "working"} />
          {manager && <><SparkleIcon weight="fill" /><SparkleIcon weight="fill" /></>}
        </span>
        <span className="member-caption"><strong>{title}</strong><span data-description={role === description || undefined}>{role}</span>
          {!manager && <small>{timing ? <><CalendarDotsIcon size={12} />{schedule?.paused ? schedule.label : scheduleTime(timing)}</> : model}</small>}
        </span>
      </button>
    } />
    <p className="member-purpose">{description}</p>
    <div className="member-actions">
      <Button size="compact" variant={manager ? "default" : "ghost"} onClick={() => manager ? actions.askController() : actions.chat(bot)}
        aria-label={`Chat with ${bot.name}`}><ChatTeardropTextIcon />Chat</Button>
      {manager ? <Button size="compact" variant="outline" onClick={() => actions.askController(true)}
        title="Ask the manager to create a worker"><UserPlusIcon />Add worker</Button>
        : <Button variant="ghost-muted" size="icon-sm" aria-label={`Automations for ${bot.name}`}
          onClick={() => actions.automate(bot)} title={scheduled ? `${scheduled} ${scheduled === 1 ? "automation" : "automations"} · ${detail}` : "Automations"}>
          <CalendarDotsIcon />{scheduled > 0 && <span className="member-schedules">{scheduled}</span>}
        </Button>}
      <Button variant="ghost-muted" size="icon-sm" aria-label={`Settings for ${bot.name}`} title="Bot settings"
        onClick={() => actions.configure(bot)}><SlidersHorizontalIcon /></Button>
    </div>
  </article>;
}

export function BotDirectory({ workspace, active, createWorker, openTask, openRun, openTeam, openBoard, openSchedule, call, timers, ...actions }: Actions & {
  workspace: Workspace; active: string[]; createWorker: () => void;
  openSchedule: () => void; call: EngineCall; timers: BotTimers;
  openTeam: (id: string, goalId?: string) => void; openBoard: (goalId?: string) => void;
  openTask: (task: Task) => void; openRun: (run: Run) => void;
}) {
  const [view, setView] = useState<"tree" | "list">("tree");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "working" | "review">("all");
  const [activity, setActivity] = useState(false);
  const [mode, setMode] = useState<BotGrouping>();
  const [folded, setFolded] = useState<string[]>([]);
  const schedules = botSchedules(workspace, timers);
  const grouping = mode ?? (workspace.teams?.length || schedules.length ? "teams" : "workers");
  const shared = workspace.preferences.sharedModel;
  const { model } = useResolvedBotModel(call, shared, undefined, undefined, workspace.bots.some(b => b.provider === "auto"));
  const { manager, workers } = members(workspace, active, schedules, model?.name || model?.id || shared.model);
  const search = query.trim().toLocaleLowerCase();
  const matches = ({ bot, status, model }: Member, fields: (string | undefined)[] = []) => {
    return (filter === "all" || status === filter) && (!search ||
      [bot.name, bot.jobTitle, bot.purpose, providerName(bot.provider), bot.model, model, ...fields].some(value => value?.toLocaleLowerCase().includes(search)));
  };
  const byId = new Map(workers.map(member => [member.bot.id, member]));
  const groups = botGroups(workspace, grouping, schedules);
  const candidates = grouping === "tasks" ? groups.flatMap(group => group.rows.map(row => ({ status: row.task?.status ?? "ready" }))) : workers;
  const filters = [
    ["all", "All", candidates.length],
    ["working", "Working", candidates.filter(worker => worker.status === "working").length],
    ["review", "Needs review", candidates.filter(worker => worker.status === "review").length],
  ] as const;
  const reset = () => { setFilter("all"); setQuery(""); };
  const lead = manager && <MemberNode member={manager} actions={actions} reports={workers.length} />;
  const entries: TreeItem[] = grouping === "workers" ? workers.filter(member => matches(member, [member.next?.title, member.next?.label])).map(member => ({
    id: member.bot.id, color: botCharacters[characterOf(member.bot)][1], working: member.status === "working",
    content: <MemberNode member={member} actions={actions} />,
  })) : [];
  for (const group of groups) {
    const rows = group.rows.flatMap(row => {
      const member = byId.get(row.botId);
      if (!member) return [];
      const status = row.task?.status;
      const display: Member = grouping !== "tasks" ? member : { ...member, status: status === "working" || status === "review" ? status : "ready" };
      return matches(display, [group.title, row.task?.title, row.task?.assignment?.phase, row.schedule?.title, row.schedule?.label]) ? [{ ...row, member: display }] : [];
    });
    if (!rows.length) continue;
    const foldId = grouping + "/" + group.id;
    const collapsed = folded.includes(foldId);
    entries.push({
      id: group.id, memberIds: collapsed ? [] : rows.map(row => row.botId),
      working: rows.some(row => row.member.status === "working"),
      content: <BotBranch group={{ ...group, rows }} openTeam={openTeam} openBoard={openBoard} openSchedule={openSchedule}
        workspace={workspace} call={call} collapsed={collapsed}
        toggle={() => setFolded(was => collapsed ? was.filter(id => id !== foldId) : [...was, foldId])}>
        {rows.map(row => <li key={row.schedule?.id ?? row.task?.id ?? row.botId}>
          <MemberNode member={row.member} actions={actions} research={row.research} task={row.task} schedule={row.schedule}
            openTask={grouping === "tasks" ? openTask : undefined} />
        </li>)}
      </BotBranch>,
    });
  }
  const manual = () => { reset(); if (grouping === "tasks") setMode(undefined); createWorker(); };
  const empty = !entries.length && <div className="team-empty">
      <span>{search ? grouping === "tasks" ? "No matching tasks" : "No matching workers" : filter === "working" ? "Nothing running" :
        filter === "review" ? "No reviews pending" : grouping === "tasks" ? "No open tasks" : "Start your team"}</span>
      {search || filter !== "all" ? <Button variant="outline" size="compact" onClick={reset}>Show all {grouping === "tasks" ? "tasks" : "workers"}</Button>
        : grouping === "tasks" ? <Button size="compact" onClick={() => openBoard()}>Open task board</Button>
        : <Button size="compact" onClick={manual}><PlusIcon />Create a worker</Button>}
    </div>;
  return <section className="bot-directory" aria-label="Bot team" data-view={view}>
    <header className="team-toolbar">
      <div className="team-float team-grouping" role="group" aria-label="Group workers">
        {([["workers", "Workers", RobotIcon], ["teams", "Teams", UsersThreeIcon], ["tasks", "Tasks", KanbanIcon]] as const)
          .map(([key, label, Icon]) => <Button key={key} size="compact" variant="ghost-muted"
            aria-pressed={grouping === key} onClick={() => { setMode(key); reset(); }}><Icon />{label}</Button>)}
      </div>
      <div className="team-float team-filters" role="group" aria-label="Filter workers">
        {filters.map(([key, label, count]) => <Button key={key} size="compact" variant="ghost-muted"
          aria-pressed={filter === key} onClick={() => { setFolded([]); setFilter(key); }}>{label}<small>{count}</small></Button>)}
      </div>
      <div className="team-tools">
        <label className="team-float team-search"><MagnifyingGlassIcon size={15} /><input type="search" aria-label="Find a worker"
          placeholder={grouping === "workers" ? "Find a worker" : grouping === "teams" ? "Find a team or worker" : "Find a task or worker"}
          value={query} onChange={event => { setFolded([]); setQuery(event.target.value); }} /></label>
        <div className="team-float team-view" role="group" aria-label="Workers view">
          <Button size="icon-sm" variant="ghost-muted" aria-label="Tree view" aria-pressed={view === "tree"} title="Tree view"
            onClick={() => setView("tree")}><TreeStructureIcon className="rotate-90" /></Button>
          <Button size="icon-sm" variant="ghost-muted" aria-label="List view" aria-pressed={view === "list"} title="List view"
            onClick={() => setView("list")}><ListBulletsIcon /></Button>
        </div>
        <TeamManagement workspace={workspace} call={call} onCreate={() => { reset(); setMode("teams"); }} />
        <Button size="sm" aria-label="Create worker manually" onClick={manual}><PlusIcon />New bot</Button>
      </div>
    </header>
    {view === "tree" ? <BotTree manager={lead} workers={entries} roster={workers.map(member => member.bot.id)} empty={empty} selected={actions.selected} /> :
      <div className="team-list-scroll"><div className="team-list">{lead}
        <ul aria-label="Workers">{empty && <li>{empty}</li>}{entries.map(item => <li key={item.id}>{item.content}</li>)}</ul>
      </div></div>}
    <Popover.Root open={activity} onOpenChange={setActivity}>
      <Popover.Trigger render={<Button className="team-float team-activity-button" size="sm" variant="outline" />}>
        <ClockCounterClockwiseIcon />Team activity
      </Popover.Trigger>
      <Popover.Portal><Popover.Positioner className="team-activity-position" side="top" align="end" sideOffset={7} collisionPadding={12}>
        <Popover.Popup aria-label="Team activity">
          <TeamActivity workspace={workspace} openTask={task => { setActivity(false); openTask(task); }}
            openRun={run => { setActivity(false); openRun(run); }} />
        </Popover.Popup>
      </Popover.Positioner></Popover.Portal>
    </Popover.Root>
  </section>;
}
