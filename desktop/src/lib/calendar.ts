import { weekdays, type Routine } from "../model";
import { nextRoutineOccurrence } from "./automation-timing";

export type CalendarView = "Week" | "Month" | "Day";

export function calendarDay(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
}

export function dayKey(date: Date) {
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return parts.map(value => String(value).padStart(2, "0")).join("-");
}

const weekdayIndex = (date: Date) => (date.getDay() + 6) % 7;
export const weekday = (date: Date) => weekdays[weekdayIndex(date)];

export function calendarDays(anchor: Date, view: CalendarView) {
  if (view === "Day") return [anchor];
  const first = view === "Month" ? new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12) : anchor;
  const start = calendarDay(first, -weekdayIndex(first));
  const size = view === "Week" ? 7 : Math.ceil((weekdayIndex(first) + new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate()) / 7) * 7;
  return Array.from({ length: size }, (_, index) => calendarDay(start, index));
}

export function stepCalendar(anchor: Date, view: CalendarView, direction: number) {
  if (view === "Month") return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1, 12);
  return calendarDay(anchor, direction * (view === "Week" ? 7 : 1));
}

export function occursOn(routine: Routine, date: Date) {
  if (routine.startsOn && dayKey(date) < routine.startsOn) return false;
  if (routine.cadence === "Once") return routine.startsOn === dayKey(date);
  if (routine.cadence === "Cron" || routine.cadence === "RRULE") {
    try {
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const next = nextRoutineOccurrence({ ...routine, paused: false, completed: false }, +midnight - 1);
      return next !== undefined && dayKey(new Date(next)) === dayKey(date);
    } catch { return false; }
  }
  if (routine.cadence === "Weekly") return weekday(date) === routine.day;
  if (routine.cadence === "Weekdays") return weekdayIndex(date) < 5;
  return true;
}

const dateRange = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const month = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const longDate = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function calendarTitle(anchor: Date, view: CalendarView, days: Date[]) {
  if (view === "Month") return month.format(anchor);
  if (view === "Day") return longDate.format(anchor);
  return dateRange.formatRange(days[0], days.at(-1)!);
}

export const routineDateLabel = (date: Date) => longDate.format(date);

export function routineTime(routine: Routine) {
  if (routine.cadence === "Cron" || routine.cadence === "RRULE") return routine.cadence;
  if (routine.cadence === "Hourly") return "Every hour";
  const clock = new Date(`2000-01-01T${routine.time}`);
  return Number.isFinite(+clock) ? time.format(clock) : "Time unset";
}

/** Which `day|entry` pairs repeat a run already shown earlier in the range, so a weekly routine reads once and then as a time. */
export function repeatedRuns(days: { date: Date; planned: { key: string }[] }[]) {
  const seen = new Set<string>();
  const repeats = new Set<string>();
  for (const { date, planned } of days) for (const { key } of planned) {
    if (seen.has(key)) repeats.add(`${dayKey(date)}|${key}`);
    seen.add(key);
  }
  return repeats;
}
