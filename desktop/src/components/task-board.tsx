import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRightIcon, ArrowUUpLeftIcon, CalendarDotsIcon, ChatTeardropTextIcon, CheckCircleIcon, ClockIcon, FlagIcon, KanbanIcon, PlusIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { controllerBotId, taskStatusLabels, type Task, type TaskStatus, type Workspace } from "../model";
import type { UserTimer } from "../bot-automation-api";
import { goalStage, goalTasks, teamBot, type TeamTurn } from "../team-api";
import { Button } from "../ui/button";
import { BotItemStatusIcon } from "../ui/bot-item-icon";
import { Overlay } from "../ui/overlay";
import { BoardActivity } from "./board-activity";
import { TeamFace } from "./team-members";
import { dateTime } from "./goal-form";
import { teamStatus, useTeamStream } from "./team-chat";
import { OmpAnswerBody } from "./omp-transcript";

const lanes: { id: TaskStatus; label: string; statuses: TaskStatus[]; empty: string }[] = [
  { id: "planned", label: "Planned", statuses: ["planned", "waiting"], empty: "Upcoming assignments" },
  { id: "working", label: "In progress", statuses: ["working"], empty: "No workers running" },
  { id: "review", label: "In review", statuses: ["review"], empty: "Nothing awaiting review" },
  { id: "done", label: "Done", statuses: ["done", "canceled"], empty: "No completed work yet" },
];

const taskType = "application/x-ryoni-task";

function LiveWorker({ turn }: { turn: TeamTurn }) {
  const live = useTeamStream(turn.id);
  return <span className="board-live" role="status"><i /><i /><i />{teamStatus(live, turn)}</span>;
}

function TaskCard({ task, ws, show, active }: { task: Task; ws: Workspace; show: () => void; active: boolean }) {
  const movable = !task.assignment && !task.running;
  const failed = task.status === "review" && ws.runs.find(run => run.taskId === task.id)?.failed;
  const a = task.assignment;
  const goal = ws.goals?.find(g => g.id === a?.goalId);
  const worker = teamBot(ws.bots, task.botId);
  const turn = ws.teams?.find(team => team.current?.taskId === task.id)?.current;
  const at = a?.startsAt && !a.attempts ? a.startsAt : ws.routines.find(r => r.taskId === task.id && !r.completed)?.nextAt;
  const returned = a?.feedback && task.status !== "done" && task.status !== "review" && task.status !== "canceled";
  return <li data-task={task.id} draggable={movable} onDragStart={event => { event.dataTransfer.setData(taskType, task.id); event.dataTransfer.effectAllowed = "move"; }}>
    <button className="board-card" data-busy={!!turn || active || undefined} onClick={show}>
      <span className="board-card-top"><span>{a?.phase ?? (at ? "Automation" : "Bot task")}</span>
        {goal && <small>{goal.title}</small>}{goal?.status === "paused" && <b>Paused</b>}</span>
      <strong>{task.title}</strong>
      <span className="board-card-detail">{returned ? a.feedback : task.status === "done" ? a?.feedback ?? task.detail : task.detail}</span>
      {returned && <span className="board-revise"><ArrowUUpLeftIcon /> Revision {a.attempts}</span>}
      {at && <span className="board-time"><ClockIcon /> {dateTime(at)}</span>}
      <span className="board-person">
        <TeamFace bot={worker} working={turn?.botId === worker?.id && !!turn || active} />
        <b>{worker?.name ?? "Former worker"}</b>
        {turn?.kind === "review" && <TeamFace bot={teamBot(ws.bots, controllerBotId)} working />}
        {turn ? <LiveWorker turn={turn} /> : active ? <span className="work-wave">Working</span>
          : failed ? <span className="board-failed"><WarningCircleIcon /> Failed</span> : task.status === "done" ? <CheckCircleIcon weight="fill" /> : task.status === "waiting" || task.status === "canceled" ? taskStatusLabels[task.status] : null}
      </span>
    </button>
  </li>;
}

export function TaskBoard({ openTask, add, move, workspace: ws, active, scope, setScope, goal, openSource, ask, timers, schedule }: {
  openTask: (task: Task) => void; add: (status?: TaskStatus) => void; move: (task: Task, status: TaskStatus) => void;
  timers: Record<string, UserTimer | undefined>; schedule: () => void;
  workspace: Workspace; active: string[]; scope: string; setScope: (id: string) => void;
  goal: (id?: string) => void; openSource: (task: Task) => void; ask: () => void;
}) {
  const [detail, setDetail] = useState<string>();
  const [expanded, setExpanded] = useState<string[]>([]);
  const manager = teamBot(ws.bots, controllerBotId);
  const selected = ws.goals?.find(g => g.id === scope);
  const tasks = selected ? goalTasks(ws, selected.id) : ws.tasks;
  const opened = ws.tasks.find(t => t.id === detail);
  const [over, setOver] = useState<TaskStatus>();
  const show = (id: string) => {
    const task = ws.tasks.find(t => t.id === id);
    if (task && !task.assignment) openTask(task); else setDetail(id);
  };
  const running = (ws.teams ?? []).flatMap(team => team.current ? [team.current] : []);
  const controller = running.find(t => t.botId === controllerBotId);
  const board = useRef<HTMLDivElement>(null);
  const layout = useRef(new Map<string, DOMRect>());
  const movement = tasks.map(t => t.id + t.status).join("/");
  useLayoutEffect(() => {
    const next = new Map<string, DOMRect>();
    board.current?.querySelectorAll<HTMLElement>("[data-task]").forEach(card => {
      const key = card.dataset.task!;
      const box = card.getBoundingClientRect(), last = layout.current.get(key);
      next.set(key, box);
      if (last && !document.documentElement.dataset.ryokuReducedMotion && !matchMedia("(prefers-reduced-motion: reduce)").matches && (last.x !== box.x || last.y !== box.y)) {
        card.animate([{ transform: `translate(${last.x - box.x}px,${last.y - box.y}px)`, zIndex: 1 }, { transform: "none", zIndex: 1 }],
          { duration: 320, easing: "cubic-bezier(.22,.85,.3,1)" });
      }
    });
    layout.current = next;
  }, [movement]);
  const count = tasks.filter(t => t.status === "done").length;
  const planned = tasks.filter(t => t.status !== "canceled").length;
  return <section className="controller-board" aria-label="Controller board">
    <header className="board-owner">
      <TeamFace bot={manager} working={!!controller} />
      <div><h2>{manager?.name} <span>Team board</span></h2>
        {controller ? <LiveWorker turn={controller} /> : <p>{selected ? goalStage(selected, tasks) : "Plans the work and reviews every goal assignment."}</p>}
      </div>
      <div className="board-meter"><span>{count} of {planned} complete</span>
        <div>{tasks.slice(0, 100).map(t => <i key={t.id} data-state={t.status} />)}</div>
      </div>
      <Button size="compact" variant="outline" onClick={ask}><ChatTeardropTextIcon /> Ask Controller</Button>
    </header>
    {!!ws.goals?.length && <div className="board-goals">
      <button aria-pressed={!selected} onClick={() => setScope("")}><KanbanIcon /> All tasks</button>
      {ws.goals.map(g => <button key={g.id} aria-pressed={scope === g.id} onClick={() => setScope(g.id)}><FlagIcon />{g.title}</button>)}
      {selected && <Button size="xs" variant="ghost-muted" onClick={() => goal(scope)}>View goal <ArrowRightIcon /></Button>}
    </div>}
    <div ref={board} className="task-board" aria-label="Task Kanban board">
      {lanes.map(lane => {
        const cards = tasks.filter(task => lane.statuses.includes(task.status));
        if (lane.id === "done") cards.sort((a,b) => (b.assignment?.reviewedAt ?? 0) - (a.assignment?.reviewedAt ?? 0));
        const key = scope + "/" + lane.id;
        const showAll = expanded.includes(key);
        const limit = lane.id === "done" ? 4 : lane.id === "planned" ? 3 : cards.length;
        return <section className="board-lane" aria-labelledby={"lane-" + lane.id} data-lane={lane.id} data-over={over === lane.id || undefined} key={lane.id}
          onDragOver={event => { if (event.dataTransfer.types.includes(taskType)) { event.preventDefault(); setOver(lane.id); } }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(undefined); }}
          onDrop={event => {
            setOver(undefined);
            const task = ws.tasks.find(t => t.id === event.dataTransfer.getData(taskType));
            if (!task) return;
            event.preventDefault();
            if (!lane.statuses.includes(task.status)) move(task, lane.id);
          }}>
          <header><BotItemStatusIcon status={lane.id === "review" ? "needs_you" : lane.id} /><h3 id={"lane-" + lane.id}>{lane.label}</h3><span>{cards.length}</span>
            {lane.id === "planned" && !selected && <Button size="icon-micro" variant="ghost-muted" className="ml-auto" aria-label="New task" title="New task" onClick={() => add()}><PlusIcon /></Button>}</header>
          <ul>{(showAll ? cards : cards.slice(0, limit)).map(task => <TaskCard task={task} key={task.id} ws={ws} show={() => show(task.id)}
            active={!!task.running || task.status === "working" && !!task.threadId && active.includes(task.threadId)} />)}</ul>
          {cards.length > limit && <Button size="xs" variant="ghost-muted" aria-expanded={showAll}
            onClick={() => setExpanded(old => showAll ? old.filter(k => k !== key) : [...old, key])}>
            {showAll ? "Show fewer" : "Show " + (cards.length - limit) + " more"}
          </Button>}
          {!cards.length && <div className="board-empty">{lane.empty}</div>}
        </section>;
      })}
    </div>
    <BoardActivity workspace={ws} tasks={tasks} selected={selected} active={active} detail={show} openGoal={goal} timers={timers} schedule={schedule} />
    {opened && <Overlay open close={() => setDetail(undefined)} title={opened.title}
      description={[teamBot(ws.bots, opened.botId)?.name, opened.assignment?.phase, taskStatusLabels[opened.status]].filter(Boolean).join(" · ")}
      footer={<><Button variant="outline" onClick={() => setDetail(undefined)}>Back</Button>
        {opened.assignment ? <Button onClick={() => goal(opened.assignment!.goalId)}>Open goal <ArrowRightIcon /></Button>
          : opened.threadId && <Button onClick={() => openSource(opened)}>Open conversation</Button>}</>}>
      <div className="board-details"><p>{opened.detail}</p>
        {opened.assignment?.startsAt && <span><CalendarDotsIcon /> {dateTime(opened.assignment.startsAt)}</span>}
        {opened.assignment && <><b>Acceptance criteria</b><p>{opened.assignment.criteria}</p></>}
        {opened.assignment?.report && <><b>Worker report</b><OmpAnswerBody text={opened.assignment.report} /></>}
        {opened.assignment?.activity && <small>{opened.assignment.activity}</small>}
        {opened.assignment?.feedback && <><b>Controller review</b><OmpAnswerBody text={opened.assignment.feedback} /></>}
      </div>
    </Overlay>}
  </section>;
}
