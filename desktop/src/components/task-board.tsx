import { FlagIcon, XIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ConversationApproval } from "../conversation-tools-api";
import type { EngineCall } from "../engine-api";
import { ago } from "../lib/relative-time";
import { taskAt, taskGroup, taskHolder, taskLine, taskList, type TaskGroup } from "../lib/task-view";
import type { Task, Workspace } from "../model";
import { partsOf, type FlowTask, type TaskLive } from "../task-flow-api";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { TaskComposer } from "./task-composer";
import { Elapsed, TaskRoom } from "./task-room";

const shown = 12;

/** Moves each row from where it was, so a task that goes to another group is seen going there. */
function useGlide(list: React.RefObject<HTMLElement | null>, order: string) {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const still = document.documentElement.dataset.ryokuReducedMotion !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    list.current?.querySelectorAll<HTMLElement>("[data-task]").forEach(row => {
      const id = row.dataset.task!, top = row.offsetTop, last = places.current.get(id);
      next.set(id, top);
      if (!still && last !== undefined && last !== top) row.animate([{ transform: `translateY(${last - top}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,0,0,1)" });
    });
    places.current = next;
  }, [list, order]);
}

export function TaskBoard({ workspace: ws, live, approvals, call, selected, select, scope, setScope, openTask, openThread, openGoal, approved, remove }: {
  workspace: Workspace; live: Record<string, TaskLive>; approvals: ConversationApproval[]; call: EngineCall;
  selected: string; select: (id: string) => void; scope: string; setScope: (id: string) => void;
  /** For scheduled and connector work, which keeps its own page. */
  openTask: (task: Task) => void; openThread: (id: string) => void; openGoal: (id: string) => void;
  approved: (approval: ConversationApproval) => void; remove: (task: FlowTask) => void;
}) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLElement>(null);
  const goal = ws.goals?.find(row => row.id === scope);
  const groups = taskList(ws, approvals, scope).filter(group => group.rows.length);
  const opened = ws.tasks.find(task => task.id === selected);
  useGlide(list, groups.map(group => group.id + group.rows.map(task => task.id).join()).join());

  function walk(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".task-row")];
    const next = rows[rows.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) { event.preventDefault(); next.focus(); }
  }

  function row(task: Task, group: TaskGroup, part = false) {
    const holder = ws.bots.find(bot => bot.id === taskHolder(task, live[task.id]));
    const working = group === "work" && task.flow?.stage !== "parts";
    const since = live[task.id]?.startedAt ?? task.running?.at;
    return <button type="button" className="task-row" data-group={group} data-part={part || undefined} aria-current={selected === task.id || undefined}
      onClick={() => task.flow || task.assignment ? select(task.id) : openTask(task)}>
      {holder && <BotPortrait character={characterOf(holder)} working={working && !!since} />}
      <span><strong>{task.title}</strong><small>{taskLine(ws, task, live[task.id], approvals)}</small></span>
      {working && since ? <Elapsed since={since} /> : task.flow?.fresh ? <em>New</em> : taskAt(task) ? <time>{ago(taskAt(task))}</time> : null}
    </button>;
  }

  return <div className="tasks-page" data-open={!!opened || undefined}>
    <nav className="task-list" aria-label="Tasks" ref={list} onKeyDown={walk}>
      {goal && <div className="task-scope"><FlagIcon /><button type="button" className="text-link" onClick={() => openGoal(goal.id)}>{goal.title}</button>
        <Button size="icon-micro" variant="ghost-muted" aria-label="Show every task" title="Show every task" onClick={() => setScope("")}><XIcon /></Button></div>}
      {groups.map(group => {
        const rows = group.id === "done" && !all ? group.rows.slice(0, shown) : group.rows;
        return <section key={group.id} aria-labelledby={`tasks-${group.id}`}>
          <h2 id={`tasks-${group.id}`}>{group.label} <span>{group.rows.length}</span></h2>
          <ul>{rows.map(task => <li key={task.id} data-task={task.id}>
            {row(task, group.id)}
            {group.id !== "done" && partsOf(ws, task.id).map(part => <div key={part.id}>{row(part, taskGroup(ws, part, approvals) ?? "next", true)}</div>)}
          </li>)}</ul>
          {rows.length < group.rows.length && <Button size="compact" variant="ghost-muted" onClick={() => setAll(true)}>Show {group.rows.length - rows.length} more</Button>}
        </section>;
      })}
      {!groups.length && <p className="task-none">No tasks yet.</p>}
    </nav>
    {opened ? <TaskRoom key={opened.id} workspace={ws} task={opened} live={live} approvals={approvals} call={call} close={() => select("")} select={select}
      openThread={openThread} openGoal={openGoal} approved={approved} remove={remove} />
      : <section className="task-start" aria-label="New task"><div>
        <h2>What needs doing?</h2>
        <TaskComposer workspace={ws} call={call} made={select} focus />
        <p>Controller gives it to the bot that fits, or hires one, and checks the result before you see it.</p>
      </div></section>}
  </div>;
}
