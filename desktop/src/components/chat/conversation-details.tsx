import {
  GitForkIcon, GlobeIcon, ClockCountdownIcon, ChatCircleIcon, CheckIcon as Check, CaretDownIcon as ChevronDown,
  CaretRightIcon as ChevronRight, CircleIcon as Circle, CircleHalfTiltIcon as CircleDot,
  MinusCircleIcon as CircleMinus, ListChecksIcon as ListTodo,
  UsersIcon as UsersRound,
} from "@phosphor-icons/react";
import { useContext, useEffect, useState, type Ref } from "react";
import type { EngineCall } from "../../engine-api";
import type { OmpWorkspacePort, OmpWorkspaceStatus } from "../../projects/workspace-api";
import { providerName } from "../../model";
import type { OmpChat, OmpChatDetail, OmpSubagent, OmpTodoPhase, OmpTodoStatus } from "../../chat/chat-api";
import { AgentContext, agentLabel, runningAgent } from "./agent-context";
import { Button } from "../../ui/button";
import { ProviderMark } from "../../ui/provider-mark";
import { OmpGoalBar } from "./goal";

import { DetailsLayout } from "./details-layout";
import { MachineLoad, ProjectDetails, ProviderLimits, UsageDetails } from "../projects/project-details";
import "./conversation-details.css";

const statuses: Record<OmpTodoStatus, { icon: typeof Circle; label: string }> = {
  pending: { icon: Circle, label: "Pending" },
  in_progress: { icon: CircleDot, label: "In progress" },
  completed: { icon: Check, label: "Completed" },
  abandoned: { icon: CircleMinus, label: "Abandoned" },
};

function TodoList({ phases }: { phases: OmpTodoPhase[] }) {

  const all = phases.flatMap(phase => phase.tasks);
  const done = all.filter(task => task.status === "completed").length;
  const current = all.find(task => task.status === "in_progress") ?? all.find(task => task.status === "pending");
  const [expanded, setExpanded] = useState(!!current);
  const signature = all.map(task => task.content).join("\n");
  const open = !!current;
  useEffect(() => { setExpanded(open); }, [open, signature]);
  if (!all.length) return null;
  const row = (task: OmpTodoPhase["tasks"][number], index: number) => {
    const { icon: Icon, label } = statuses[task.status];
    return <li className="omp-detail-todo" data-status={task.status} key={index} title={task.details || undefined}>
      <Icon size={13} aria-hidden="true" /><span><span className="sr-only">{label}. </span>{task.content}</span>
    </li>;
  };
  return <section className="omp-detail-section" aria-label="Session tasks">
    <header className="omp-detail-heading"><ListTodo size={14} aria-hidden="true" /><h3>Tasks</h3>
      {!!all.length && <><progress max={all.length} value={done} aria-label="Task progress" /><small aria-label={`${done} of ${all.length} completed`}>{done}/{all.length}</small>
        <Button size="icon-xs" variant="ghost-muted" aria-expanded={expanded} aria-label={expanded ? "Collapse tasks" : "Expand tasks"}
          title={expanded ? "Collapse tasks" : "Expand tasks"} onClick={() => setExpanded(value => !value)}>{expanded ? <ChevronDown /> : <ChevronRight />}</Button></>}
    </header>
    {expanded && all.length > 0 ? <div className="omp-detail-task-list">
      {phases.map((phase, index) => <div key={index}>
        {phase.name && !(phases.length === 1 && phase.name.toLowerCase() === "tasks") && <h4>{phase.name}</h4>}
        <ul>{phase.tasks.map(row)}</ul>
      </div>)}
    </div> : current ? <ul className="omp-detail-next">{row(current, 0)}</ul>
      : null}
  </section>;
}

export function AgentRow({ agent }: { agent: OmpSubagent }) {
  const context = useContext(AgentContext)!;
  const live = runningAgent(agent.status);
  const model = agent.model && providerName(agent.model.provider) + " · " + agent.model.id;
  const summary = agent.activity || agent.assignment || model;
  return <button type="button" className="omp-detail-agent-row" data-active={live || undefined}
    title={[agent.assignment, model].filter(Boolean).join("\n")} aria-label={"Open " + agent.id + " subagent transcript"} onClick={() => context.open(agent.id)}>
    <span className="omp-agent-mark"><ProviderMark provider={agent.model?.provider ?? context.provider} size={15} /></span>
    <span className="omp-detail-agent-name"><strong>{agentLabel(agent.name)}</strong>
      {summary && <small>{summary}</small>}</span>
    {agent.status === "failed" && <small data-tone="error">Failed</small>}
    {!!agent.toolCount && <small>{agent.toolCount} {agent.toolCount === 1 ? "tool" : "tools"}</small>}
    <ChevronRight size={13} />
  </button>;
}

export function OmpConversationDetails({ call, detail, busy, close, setGoal, newGoal, goalAnchor, agentsAnchor,
  status, browse, parent, forks, show, follow, draft, pulls, schedule, routines }: {
  call: EngineCall; draft: (text: string) => void; pulls: () => void; schedule: () => void; routines: number; follow: (id: string) => void;
  detail?: OmpChatDetail; busy: boolean; close: () => void; status?: OmpWorkspaceStatus;
  browse: (port: OmpWorkspacePort) => void; parent?: OmpChat; forks: OmpChat[]; show: (chat: OmpChat) => void;
  setGoal: (action: "pause" | "resume" | "drop" | "work") => void; newGoal?: () => void;
  goalAnchor: Ref<HTMLElement>; agentsAnchor: Ref<HTMLElement>;
}) {
  const context = useContext(AgentContext)!;
  const current = context.agents.filter(agent => runningAgent(agent.status));
  const previous = context.agents.filter(agent => !runningAgent(agent.status)).sort((a,b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  const usage = detail?.usage;
  const servers = status?.ports.filter(port => port.agent) ?? [];
  const phases = detail?.todoPhases ?? [];
  return <DetailsLayout close={close} newGoal={!detail?.goal && detail?.connected && !busy ? newGoal : undefined} blocks={{
    goal: detail?.goal && <OmpGoalBar goal={detail.goal} action={setGoal} busy={busy || !detail.connected} anchor={goalAnchor} />,
    tasks: phases.some(phase => phase.tasks.length) && <TodoList phases={phases} />,
    agents: !!current.length && <section className="omp-detail-section" aria-label="Subagents" ref={agentsAnchor} tabIndex={-1}>
        <header className="omp-detail-heading"><UsersRound size={15} /><h3>Subagents</h3>
          <small data-tone="running">{current.length} running</small>
        </header>
        <div className="omp-detail-agent-list">{current.map(agent => <AgentRow key={agent.id} agent={agent} />)}</div>
    </section>,
    servers: !!servers.length && <section className="omp-detail-section" aria-label="Servers">
        <header className="omp-detail-heading"><GlobeIcon size={15} /><h3>Servers</h3><small>{servers.length}</small></header>
        <div className="omp-detail-agent-list">{servers.map(port => <button key={port.port} type="button" className="omp-detail-agent-row" onClick={() => browse(port)}>
          <GlobeIcon size={16} /><span className="omp-detail-agent-name"><strong>localhost:{port.port}</strong>
          <small>{["Agent", port.name].filter(Boolean).join(" · ")}</small></span><ChevronRight size={13} />
        </button>)}</div>
    </section>,
    lineage: !!(parent || forks.length || previous.length) && <section className="omp-detail-section" aria-label="Lineage">
        <header className="omp-detail-heading"><GitForkIcon size={15} /><h3>Lineage</h3></header>
        {parent && <button className="omp-detail-link" onClick={() => show(parent)}><span>Forked from {parent.title}</span><ChevronRight size={12} /></button>}
        {forks.map(chat => <button key={chat.id} className="omp-detail-link" onClick={() => show(chat)}><span>{chat.title}</span><ChevronRight size={12} /></button>)}
        {!!previous.length && <details className="omp-lineage"><summary><span>Previous agents</span><small>{previous.length}</small><ChevronDown size={12} /></summary>
          <div className="omp-detail-agent-list">{previous.map(agent => <div key={agent.id}>
            {agent.parentId && <small>From {agentLabel(agent.parentId)}</small>}<AgentRow agent={agent} /></div>)}</div>
        </details>}
      </section>,
    questions: !!detail?.questions?.length && <section className="omp-detail-section">
      <header className="omp-detail-heading"><ChatCircleIcon size={15} /><h3>Side chats</h3><small>{detail.questions.length}</small></header>
      <div className="omp-detail-agent-list">{detail.questions.map(question => <button key={question.id} className="omp-detail-link"
        title={question.question} onClick={() => follow(question.id)}>
        <span>{question.question}</span><ChevronRight size={12} /></button>)}</div>
    </section>,
    project: status && <ProjectDetails status={status} draft={draft} pulls={pulls} />,
    usage: !!usage?.totals.tokens && <UsageDetails usage={usage} />,
    limits: detail?.model?.provider && <ProviderLimits call={call} provider={detail?.model?.provider} />,
    schedule: routines > 0 && <section className="omp-detail-section" aria-label="Automations"><button type="button" className="omp-detail-link" onClick={schedule}>
      <ClockCountdownIcon size={14} /><span>Automations</span><small>{routines}</small><ChevronRight size={12} />
    </button></section>,
    load: status?.load && <MachineLoad load={status.load} />,
  }} />;
}
