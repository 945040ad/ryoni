import { CalendarDotsIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import type { UserTimer } from "../bot-automation-api";
import { Button } from "../ui/button";

const date = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dailyRule = /^\*-\*-\* (\d\d:\d\d):\d\d$/;

export function timerSchedule(timer: UserTimer) {
  const daily = timer.rule?.match(dailyRule);
  if (daily) return `Daily at ${time.format(new Date(`2000-01-01T${daily[1]}`))}`;
  return timer.rule || "User system timer";
}

export function timerHappensOn(timer: UserTimer, day: Date) {
  const next = timer.nextAt && new Date(timer.nextAt);
  return !!next && (next.toDateString() === day.toDateString() ||
    !!timer.rule?.match(dailyRule) && day >= new Date(next.getFullYear(), next.getMonth(), next.getDate()));
}

export function timerCalendarTime(timer: UserTimer, day: Date) {
  const next = timer.nextAt && new Date(timer.nextAt);
  if (next && next.toDateString() === day.toDateString()) return time.format(next);
  const daily = timer.rule?.match(dailyRule);
  return daily ? time.format(new Date(`2000-01-01T${daily[1]}`)) : "Scheduled";
}

export function BotTimerRow({ timer, change, pending }: { timer: UserTimer; change: (active: boolean) => void; pending?: boolean }) {
  return <div className="bot-timer-row">
    <CalendarDotsIcon size={15} />
    <strong>{timer.title}</strong>
    <div>
      <small>{timerSchedule(timer)} · {timer.active ? "Enabled" : "Paused"}</small>
      {timer.nextAt && timer.active ? <small>Next run {date.format(timer.nextAt)}</small> : null}
      {timer.lastAt ? <small>Last run {date.format(timer.lastAt)}{timer.result ? ` (${timer.result === "success" ? "succeeded" : timer.result})` : ""}</small> : null}
      <small>{timer.unit}</small>
    </div>
    <Button size="compact" variant="outline" disabled={pending} onClick={() => change(!timer.active)}
      aria-label={timer.active ? `Pause ${timer.title}` : `Resume ${timer.title}`}>
      {timer.active ? <PauseIcon /> : <PlayIcon />}{timer.active ? "Pause" : "Resume"}
    </Button>
  </div>;
}
