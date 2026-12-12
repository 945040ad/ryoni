import { CronExpressionParser } from "cron-parser";
import { rrulestr } from "rrule";
import { weekdays, type Routine } from "../model";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const localDate = (stamp: string) => new Date(`${stamp}T00:00:00`);
const toWallTime = (date: Date) => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()));
const fromWallTime = (date: Date) => new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()).getTime();

function expressionDate(routine: Routine, after: number, start: Date) {
  const expression = routine.expression?.trim() ?? "";
  if (!expression || expression.length > 240 || /[\r\n]/.test(expression)) throw new Error("Enter one schedule expression.");
  if (routine.cadence === "Cron") {
    if (expression.split(/\s+/).length !== 5) throw new Error("Use a five-field cron expression.");
    return CronExpressionParser.parse(expression, { currentDate: new Date(after), hashSeed: routine.id,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone }).next().getTime();
  }
  const rule = expression.toUpperCase().replace(/^RRULE:/, "");
  if (!routine.startsOn || !/^FREQ=(MINUTELY|HOURLY|DAILY|WEEKLY|MONTHLY|YEARLY)(?:;|$)/.test(rule) || /BYSECOND|COUNT=(?:0|[0-9]{6,})(?:;|$)/.test(rule)) {
    throw new Error("Enter an RRULE starting with FREQ, using minutes or a longer interval.");
  }
  const next = rrulestr(`RRULE:${rule}`, { dtstart: toWallTime(start) }).after(toWallTime(new Date(after)));
  return next ? fromWallTime(next) : undefined;
}

export function nextRoutineOccurrence(routine: Routine, after: number): number | undefined {
  if (routine.paused || routine.completed) return;
  const start = routine.startsOn && datePattern.test(routine.startsOn) ? localDate(routine.startsOn) : new Date(0);
  if (!Number.isFinite(+start)) return;
  const threshold = Math.max(+start - 1, after);
  if (routine.cadence === "Cron" || routine.cadence === "RRULE") return expressionDate(routine, threshold, start);
  const date = new Date(Math.max(+start, after));
  if (routine.cadence === "Hourly") {
    date.setMinutes(0, 0, 0);
    if (+date <= after) date.setHours(date.getHours() + 1);
    return +date;
  }
  if (!timePattern.test(routine.time)) return;
  const [hour, minute] = routine.time.split(":").map(Number);
  if (routine.cadence === "Once") {
    if (!routine.startsOn) return;
    start.setHours(hour, minute, 0, 0);
    return +start > after ? +start : undefined;
  }
  date.setHours(hour, minute, 0, 0);
  for (let offset = 0; offset <= 7; offset++) {
    const day = (date.getDay() + 6) % 7;
    const matches = routine.cadence === "Daily" || (routine.cadence === "Weekdays" && day < 5)
      || (routine.cadence === "Weekly" && weekdays[day] === routine.day);
    if (matches && +date > after) return +date;
    date.setDate(date.getDate() + 1);
    date.setHours(hour, minute, 0, 0);
  }
}

export function scheduleError(routine: Routine) {
  try {
    const next = nextRoutineOccurrence({ ...routine, paused: false, completed: false }, Date.now());
    if (!next) return "Choose a schedule with a future run.";
  } catch {
    return routine.cadence === "Cron" ? "Enter a valid five-field cron expression." : "Enter a valid RRULE with a future occurrence.";
  }
  return "";
}
