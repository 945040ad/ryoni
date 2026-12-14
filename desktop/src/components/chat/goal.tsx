import { PauseIcon as Pause, PlayIcon as Play, CrosshairIcon as Target, XIcon as X } from "@phosphor-icons/react";
import { useState, type Ref } from "react";
import type { OmpGoal } from "../../chat/chat-api";
import { Button } from "../../ui/button";

export function OmpGoalBar({ goal, busy, action, anchor }: {
  goal: OmpGoal;
  busy: boolean;
  action: (action: "pause" | "resume" | "drop" | "work") => void;
  anchor: Ref<HTMLElement>;
}) {
  const [full, setFull] = useState(false);
  const active = goal.status === "active";
  const status = goal.status === "budget-limited" ? "Budget reached" : active ? "Active" : "Paused";
  return <section className="omp-detail-section" aria-label="Conversation goal" ref={anchor} tabIndex={-1}>
    <header className="omp-detail-heading">
      <Target size={14} aria-hidden="true" /><h3>Goal</h3>
      <small className="omp-detail-state" data-active={active || undefined}>{status}</small>
      <div className="omp-detail-actions">
        {active ? <Button size="icon-xs" variant="ghost-muted" aria-label="Pause goal" title="Pause goal" onClick={() => action("pause")}><Pause /></Button>
          : goal.status === "paused" && <Button size="icon-xs" variant="ghost-muted" aria-label="Resume goal" title="Resume goal" onClick={() => action("resume")}><Play /></Button>}
        <Button size="icon-xs" variant="ghost-muted" aria-label="Clear goal" title="Clear goal" onClick={() => action("drop")}><X /></Button>
      </div>
    </header>
    <button className="omp-detail-objective" type="button" aria-expanded={full} onClick={() => setFull(!full)}>{goal.objective}</button>
    {goal.tokenBudget !== undefined && <p className="omp-detail-budget">
      <progress aria-label="Goal token budget used" value={Math.min(goal.tokensUsed, goal.tokenBudget)} max={goal.tokenBudget} />
      <span>{goal.tokensUsed.toLocaleString()} / {goal.tokenBudget.toLocaleString()} tokens</span>
    </p>}
    {active && !busy && <Button size="xs" variant="ghost-muted" onClick={() => action("work")}><Play /> Continue goal</Button>}
  </section>;
}
