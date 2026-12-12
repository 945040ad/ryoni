import { botAccess, controllerBotId, permissionLabels, providerName } from "../model";
import {
  CalendarDotsIcon as CalendarClock, CaretRightIcon as ChevronRight, ClockIcon as Clock3,
  FolderOpenIcon as FolderOpen, HouseIcon, PlugIcon, ChatTeardropTextIcon, SlidersHorizontalIcon as SlidersHorizontal,
  PlusIcon, WarningCircleIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { formatTime, routineLabel, type Approval, type Bot, type Routine, type Run, type Task } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { BotItemStatusIcon } from "../ui/bot-item-icon";
import { BotPanelSection } from "../ui/bot-panel-section";
import { Button } from "../ui/button";
import type { Activity } from "./sidebar";
import type { UserTimer } from "../bot-automation-api";
import type { EngineCall } from "../engine-api";
import { BotConnectors } from "./bot-connectors";
import { BotFileBrowser } from "./bot-file-browser";
import { BotTimerRow } from "./bot-timer";
import "./bot-home.css";

interface HomeProps {
  bot: Bot;
  call: EngineCall;
  openThread: (id: string) => void;
  openChats: () => void;
  view: Activity;
  approvals: Approval[];
  tasks: Task[];
  routines: Routine[];
  runs: Run[];
  timer?: UserTimer;
  timerPending: boolean;
  changeTimer: (active: boolean) => void;
  addAutomation: () => void;
  configure: () => void;
  workspaceConnectors: () => void;
  openFolder: () => void;
  openFile: (path: string) => void;
  currentFile?: string;
  openTask: (task: Task) => void;
  openRoutine: (routine: Routine) => void;
  openRun: (run: Run) => void;
  decide: (approval: Approval, status: Approval["status"]) => void;
}

type Section = "approval" | "work" | "routines" | "runs";

export function BotHome({ bot, call, openThread, openChats, view, approvals, tasks, routines, runs, timer, timerPending, changeTimer, addAutomation, configure, workspaceConnectors, openFolder, openFile, currentFile, openTask, openRoutine, openRun, decide }: HomeProps) {
  const [closed, setClosed] = useState<Section[]>([]);
  const fold = (name: Section) => ({
    open: !closed.includes(name),
    onOpenChange: (open: boolean) => setClosed(value => open ? value.filter(item => item !== name) : [...value, name]),
  });
  const [panel, setPanel] = useState<"home" | "connectors" | "files">("home");
  const manager = bot.id === controllerBotId;
  const pending = approvals.filter(approval => approval.status === "pending").length;

  return <>
    <nav className="bot-home-tabs" aria-label="Bot workspace">
      <Button variant="ghost-muted" size="xs" type="button" aria-current={panel === "home" ? "page" : undefined} onClick={() => setPanel("home")}><HouseIcon /> Home</Button>
      <Button variant="ghost-muted" size="xs" type="button" aria-current={panel === "connectors" ? "page" : undefined} onClick={() => setPanel("connectors")}><PlugIcon /> Connectors</Button>
      <Button variant="ghost-muted" size="xs" type="button" aria-current={panel === "files" ? "page" : undefined} onClick={() => setPanel("files")}><FolderOpen /> Files</Button>
    </nav>
    {panel === "files" ? <BotFileBrowser botId={bot.id} call={call} current={currentFile} open={openFile} reveal={openFolder} /> :
      panel === "connectors" ? <BotConnectors botId={bot.id} call={call} openThread={openThread} workspaceConnectors={workspaceConnectors} /> : <div className="home-content">
      <section className="home-identity" data-manager={manager || undefined}>
        <div className="home-title"><BotPortrait character={characterOf(bot)} icon={bot.icon} animate />
          <div><strong>{bot.name}</strong><span>{manager ? "Manager" : bot.jobTitle || "Worker"}</span></div>
        </div>
        {bot.purpose && <p>{bot.purpose}</p>}
        <div className="home-profile"><span title={bot.model}>{bot.model || (bot.provider === "auto" ? "Default for bots" : providerName(bot.provider))}</span><span>{permissionLabels[botAccess(bot)]}</span></div>
        <div className="home-quick-actions">
          <Button size="xs" type="button" onClick={openChats}><ChatTeardropTextIcon /> Open chat</Button>
          <Button variant="outline" size="xs" aria-label="Bot settings" onClick={configure}><SlidersHorizontal /> Settings</Button>
        </div>
      </section>
      {approvals.length > 0 && (
        <BotPanelSection title={pending ? "Needs you" : "Approvals"} summary={pending || undefined} fold={fold("approval")} className="home-section">
          {approvals.map(approval => (
            <div className="home-approval" key={approval.id}>
              <strong>{approval.title}</strong><p>{approval.detail}</p>
              {approval.status === "pending"
                ? <div className="home-decisions">
                  <Button variant="outline" size="compact" onClick={() => decide(approval, "denied")}>Deny</Button>
                  <Button variant="secondary" size="compact" onClick={() => decide(approval, "allowed")}>Allow in preview</Button>
                </div>
                : <small>{approval.status === "allowed" ? "Allowed in preview" : "Denied"}</small>}
            </div>
          ))}
        </BotPanelSection>
      )}
      {view !== "tasks" && tasks.length > 0 && (
        <BotPanelSection title="Tasks" summary={tasks.length} fold={fold("work")} className="home-section">
          {tasks.map(task => <button key={task.id} className="home-row" onClick={() => openTask(task)}>
            <BotItemStatusIcon status={task.status === "review" ? "needs_you" : task.status} />
            <span>{task.title}</span><ChevronRight size={12} />
          </button>)}
        </BotPanelSection>
      )}
      {view !== "routines" && (
        <BotPanelSection title="Automations" summary={routines.length + (timer ? 1 : 0) || undefined} fold={fold("routines")} className="home-section"
          actionsShown actions={<Button size="icon-xs" variant="ghost-muted" aria-label="New automation" title="New automation" onClick={addAutomation}><PlusIcon /></Button>}>
          {timer && <BotTimerRow timer={timer} pending={timerPending} change={changeTimer} />}
          {routines.map(routine => {
            const task = tasks.find(item => item.id === routine.taskId);
            if (!task) return null;
            return <button key={routine.id} className="home-row" onClick={() => openRoutine(routine)}>
              <CalendarClock size={13} /><span>{task.title}</span><small>{routine.completed ? "Complete" : routine.paused ? "Paused" : routineLabel(routine)}</small>
            </button>;
          })}
          {!routines.length && !timer && <p className="home-empty">No automations scheduled.</p>}
        </BotPanelSection>
      )}
      {runs.length > 0 && (
        <BotPanelSection title="Recent runs" fold={fold("runs")} className="home-section">
          {runs.map(run => <button key={run.id} className="home-row" onClick={() => openRun(run)}>
            {run.failed ? <WarningCircleIcon className="home-run-failed" size={13} /> : <Clock3 size={13} />}
            <span>{tasks.find(task => task.id === run.taskId)?.title || "Task run"}</span><small>{run.failed ? "Failed" : formatTime(run.at)}</small>
          </button>)}
        </BotPanelSection>
      )}
    </div>}
  </>;
}
