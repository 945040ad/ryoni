import { PlusIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { dayKey, routineDateLabel } from "../lib/calendar";
import { Button } from "../ui/button";
import { orderOn, type ScheduleEntry } from "./routine-entries";

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const periods = [
  { label: "Overnight", from: 0, until: 360, start: "00:00" },
  { label: "Morning", from: 360, until: 720, start: "09:00" },
  { label: "Afternoon", from: 720, until: 1080, start: "12:00" },
  { label: "Evening", from: 1080, until: 1440, start: "18:00" },
] as const;

export function RoutineWeek({ days, today, selected, chooseDay, add, renderEvent }: {
  days: { date: Date; planned: ScheduleEntry[] }[];
  today: Date;
  selected: Date;
  chooseDay: (date: Date) => void;
  add: (date: Date, time?: string) => void;
  renderEvent: (entry: ScheduleEntry, date: Date) => ReactNode;
}) {
  const recurring = days.some(({ date, planned }) => planned.some(entry => !Number.isFinite(orderOn(entry, date))));
  return <section className="calendar-week" aria-label="Weekly time grid">
    <div className="calendar-week-row calendar-week-heading">
      <span aria-hidden="true" />
      {days.map(({ date, planned }) => <button key={dayKey(date)} type="button" className="calendar-week-date"
        aria-current={dayKey(date) === dayKey(today) ? "date" : undefined} aria-pressed={dayKey(date) === dayKey(selected)}
        aria-label={`${routineDateLabel(date)}, ${planned.length} ${planned.length === 1 ? "automation" : "automations"}`}
        onClick={() => chooseDay(date)}>
        <span>{weekday.format(date)}</span><strong>{date.getDate()}</strong>
      </button>)}
    </div>
    {recurring && <div className="calendar-week-row calendar-week-recurring">
      <span className="calendar-period">Recurring</span>
      {days.map(({ date, planned }) => <div key={dayKey(date)} className="calendar-week-slot"
        data-selected={dayKey(date) === dayKey(selected) || undefined}>
        {planned.filter(entry => !Number.isFinite(orderOn(entry, date))).map(entry => renderEvent(entry, date))}
      </div>)}
    </div>}
    {periods.map(({ label, from, until, start }) => <div className="calendar-week-row calendar-week-period" key={label}>
      <span className="calendar-period">{label}</span>
      {days.map(({ date, planned }) => <div key={dayKey(date)} className="calendar-week-slot"
        data-selected={dayKey(date) === dayKey(selected) || undefined}>
        <Button size="icon-xs" type="button" variant="ghost-muted" className="calendar-week-slot-add"
          aria-label={`Schedule on ${routineDateLabel(date)}, ${label.toLowerCase()}`}
          title="Schedule in this time range" onClick={() => add(date, start)}><PlusIcon /></Button>
        {planned.filter(entry => {
          const time = orderOn(entry, date);
          return time >= from && time < until;
        }).map(entry => renderEvent(entry, date))}
      </div>)}
    </div>)}
  </section>;
}
