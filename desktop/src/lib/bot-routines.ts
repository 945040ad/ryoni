import { formatTime, routineLabel, type Routine, type Run, type Task } from "../model";

/** A routine's task is the routine's own words, so it is listed once, as the routine. */
export function workTasks(tasks: Task[], routines: Routine[]) {
  return tasks.filter(task => !routines.some(routine => routine.taskId === task.id));
}

export function routineRowWords(routine: Routine, runs: Run[]) {
  const last = runs.filter(run => run.routineId === routine.id).reduce<Run | undefined>((a, b) => !a || b.at > a.at ? b : a, undefined);
  return [routineLabel(routine), last && `${last.failed ? "last run failed" : "last run"} ${formatTime(last.at)}`].filter(Boolean).join(" · ");
}
