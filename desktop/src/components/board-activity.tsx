import { ArrowRightIcon, ClockCounterClockwiseIcon, FlagIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { controllerBotId, type Task, type Workspace } from "../model";
import type { UserTimer } from "../bot-automation-api";
import { goalStage, teamBot, type TeamGoal, type TeamPost } from "../team-api";
import { TeamFace } from "./team-members";
import { progressLabels } from "./team-chat";
import { dateTime } from "./goal-form";

const activity: Record<TeamPost["kind"], string> = {
  owner: "Briefed the team", chat: "Replied", notice: "Needs attention", work: "Submitted work",
  plan: "Published a plan", report: "Submitted research", revision: "Requested changes", accepted: "Accepted work",
};

export function BoardActivity({ workspace: ws, selected, tasks, openGoal, detail, active, timers, schedule }: {
  timers: Record<string, UserTimer | undefined>; schedule: () => void;
  workspace: Workspace; selected?: TeamGoal; tasks: Task[]; openGoal: (id?: string) => void; detail: (id: string) => void; active: string[];
}) {
  const current = (ws.teams ?? []).flatMap(team => team.current && (!selected || team.current.goalId === selected.id) ? [team.current] : []);
  const crew = ws.bots.filter(b => b.id !== controllerBotId && (!selected || selected.members.some(m => m.botId === b.id))).map(bot => {
    const turn = current.find(t => t.botId === bot.id);
    const busy = !selected && ws.threads.some(t => t.botId === bot.id && active.includes(t.id));
    const owned = tasks.filter(t => t.botId === bot.id);
    const workload = owned.filter(t => t.status !== "done" && t.status !== "canceled");
    const job = workload.find(t => t.id === turn?.taskId) ?? workload[0];
    const state = turn ? progressLabels[turn.kind] : busy ? "In chat" : job?.status === "review" ? "In review" : job ? "Assigned" : "Available";
    return { bot, job, state, working: !!turn || busy, count: workload.length };
  }).sort((a,b) => Number(b.working) - Number(a.working) || b.count - a.count);
  const recent = (ws.teams ?? []).flatMap(team => team.posts.filter(post => post.goalId && (!selected || post.goalId === selected.id))
    .map(p => ({ id: p.id, at: p.at, botId: p.botId, title: activity[p.kind], text: p.text, goalId: p.goalId, taskId: p.taskId, kind: p.kind })));
  if (!selected) {
    for (const run of ws.runs.slice(0,10)) {
      const task = tasks.find(t => t.id === run.taskId);
      if (task && !task.assignment) recent.push({ id: run.id, at: run.at, botId: run.botId, title: run.failed ? "Run failed" : "Finished a run",
        text: task.title, goalId: undefined, taskId: task.id, kind: run.failed ? "notice" : "work" });
    }
  }
  const focus = selected ?? ws.goals?.find(g => g.status === "active") ?? ws.goals?.[0];
  const scheduled = [
    ...ws.routines.flatMap(r => !r.paused && r.nextAt && (!selected || r.goalId === selected.id)
      ? [{ id: r.id, title: tasks.find(t => t.id === r.taskId)?.title ?? "Automation", at: r.nextAt, open: () => detail(r.taskId) }] : []),
    ...Object.values(timers).flatMap(t => !selected && t?.active && t.nextAt
      ? [{ id: t.unit, title: t.title, at: t.nextAt, open: schedule }] : []),
  ].sort((a,b) => a.at - b.at);
  return <div className="board-activity">
    <section>
      <h3><UsersThreeIcon /> Workers <small>{crew.filter(m => m.working).length} working</small></h3>
      <ul>{crew.map(({ bot, job, state, working }) =>
        <li key={bot.id}><button type="button" className="board-worker" disabled={!job} onClick={() => job && detail(job.id)}>
          <TeamFace bot={bot} working={working} />
          <span><b>{bot.name}</b><small>{job?.title ?? (bot.jobTitle && bot.jobTitle !== bot.name ? bot.jobTitle : bot.purpose)}</small></span>
          <span data-active={working || undefined}>{state}</span>
        </button></li>)}</ul>
    </section>
    <section>
      <h3><ClockCounterClockwiseIcon /> Handoffs</h3>
      <ul>{recent.sort((a,b) => b.at - a.at).slice(0,6).map(event => <li key={event.id}>
        <button className="board-handoff" data-kind={event.kind} onClick={() => event.taskId ? detail(event.taskId) : openGoal(event.goalId)}>
          <span><b>{teamBot(ws.bots, event.botId)?.name ?? (event.kind === "owner" ? "You" : "Ryoni")}</b> · {event.title}<time>{dateTime(event.at)}</time></span>
          <small>{event.text.replace(/[*#`]/g,"")}</small>
        </button>
      </li>)}</ul>
      {!recent.length && <p>Research reports, submissions and review decisions will appear here.</p>}
    </section>
    <section>
      <h3><FlagIcon /> {focus ? "Goal progress" : "First goal"}</h3>
      {focus ? <button className="board-focus" onClick={() => openGoal(focus.id)}>
        <strong>{focus.title}<ArrowRightIcon /></strong>
        <small>{goalStage(focus, tasks.filter(t => t.assignment?.goalId === focus.id))} · Due {dateTime(focus.dueAt)}</small>
        <div className="board-turns" aria-label="Turn budget">{Array.from({ length: Math.min(40,focus.turns) }, (_,i) =>
          <i key={i} data-used={i / Math.min(40,focus.turns) < focus.usage.turns / focus.turns || undefined} />)}</div>
        <span>{focus.usage.turns} / {focus.turns} turns · {focus.usage.tokens.toLocaleString()} tokens</span>
        {(focus.reason || focus.plan) && <p>{focus.reason || focus.plan}</p>}
      </button> : <button className="board-focus" onClick={() => openGoal()}>
        <strong>Give your team a goal <ArrowRightIcon /></strong>
        <p>Set a deadline and budget. Controller turns research into assignments and sends missed checks back to the worker.</p>
      </button>}
      {scheduled.length > 0 && <div className="board-upcoming"><h3>Up next</h3>
        {scheduled.slice(0,3).map(r => <button key={r.id} onClick={r.open}>
          <span>{r.title}</span><time>{dateTime(r.at)}</time>
        </button>)}</div>}
    </section>
  </div>;
}
