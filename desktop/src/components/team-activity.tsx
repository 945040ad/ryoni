import { CaretRightIcon, CheckCircleIcon, CircleHalfTiltIcon, ClockIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { controllerBotId, formatTime, type Run, type Task, type Workspace } from "../model";

export function TeamActivity({ workspace, openTask, openRun }: {
  workspace: Workspace; openTask: (task: Task) => void; openRun: (run: Run) => void;
}) {
  const names = new Map(workspace.bots.map(bot => [bot.id, bot.name]));
  const tasks = new Map(workspace.tasks.map(task => [task.id, task]));
  const reviews = workspace.tasks.filter(task => task.status === "review").slice(-4).reverse();
  const runs = [...workspace.runs].sort((a, b) => b.at - a.at).slice(0, 5);
  const assignments = workspace.tasks.filter(task => task.botId !== controllerBotId && task.status === "planned").slice(-4).reverse();
  return <aside className="team-activity" aria-labelledby="team-activity-title">
    <h2 id="team-activity-title">Team activity</h2>
    <section aria-label={reviews.length ? "Needs review" : "Planned work"}>
      <header><CircleHalfTiltIcon size={14} /><h3>{reviews.length ? "Needs review" : "Planned work"}</h3></header>
      {(reviews.length ? reviews : assignments).map(task => <button type="button" key={task.id} className="team-activity-row" onClick={() => openTask(task)}>
        <span><strong>{task.title}</strong><small>{names.get(task.botId)}</small></span><CaretRightIcon size={13} />
      </button>)}
      {!reviews.length && !assignments.length && <p className="team-empty-activity">No assignments yet.</p>}
    </section>
    <section aria-label="Recent runs">
      <header><ClockIcon size={14} /><h3>Recent runs</h3></header>
      {runs.map(run => {
        const Result = run.failed ? WarningCircleIcon : CheckCircleIcon;
        return <button type="button" key={run.id} className="team-activity-row" onClick={() => openRun(run)}>
          <Result size={15} data-outcome={run.failed ? "failed" : "done"} aria-label={run.failed ? "Failed" : "Completed"} />
          <span><strong>{tasks.get(run.taskId)?.title ?? "Task run"}</strong><small>{names.get(run.botId)}</small></span>
          <small className="team-activity-time">{formatTime(run.at)}</small>
        </button>;
      })}
      {!runs.length && <p className="team-empty-activity">No bot runs yet.</p>}
    </section>
  </aside>;
}
