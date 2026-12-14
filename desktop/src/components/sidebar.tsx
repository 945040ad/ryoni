import {
  FlagIcon, TrayIcon, RobotIcon as Bot, CalendarDotsIcon as CalendarClock, ClipboardTextIcon as ClipboardList,
  SidebarSimpleIcon as PanelLeftClose, HardDrivesIcon, GearSixIcon as Settings, NotePencilIcon as SquarePen,
} from "@phosphor-icons/react";
import { OmpMark } from "../ui/omp-mark";
import { Tooltip } from "../ui/tooltip";
import { Button } from "../ui/button";
import { contextDragging } from "../lib/context-drag";
import { SidebarResizer } from "../lib/sidebar-frame";
import { RailUpdate } from "./desktop-updates";
import { BotSidebarGroup, type BotSidebarActions } from "./bot-sidebar-group";

export type Activity = "dashboard" | "inbox" | "chats" | "bots" | "goals" | "tasks" | "routines" | "omp";

const sections = [
  { id: "omp", label: "OMP Chats", caption: "Chats" },
  { id: "inbox", label: "Inbox", caption: "Inbox", icon: TrayIcon },
  { id: "bots", label: "Bots", caption: "Bots", icon: Bot },
  { id: "goals", label: "Goals", caption: "Goals", icon: FlagIcon },
  { id: "tasks", label: "Tasks", caption: "Tasks", icon: ClipboardList },
  { id: "routines", label: "Schedule", caption: "Schedule", icon: CalendarClock },
] as const;

export function ActivityRail({ activity, waiting, onSelect, onSettings, environment, openEnvironments }: {
  activity: Activity;
  waiting: number;
  onSelect: (activity: Activity) => void;
  onSettings: () => void;
  environment?: string;
  openEnvironments?: () => void;
}) {
  return (
    <nav className="activity-rail" aria-label="Workspace views">
      <Tooltip label="Dashboard" side="right" target={<button type="button" className="rail-mark" aria-label="Dashboard"
        aria-current={activity === "dashboard" ? "page" : undefined} onClick={() => onSelect("dashboard")} />} />
      <div className="activity-sections">
        {sections.map(({ id, label, caption, ...section }) => {
          const Icon = "icon" in section ? section.icon : undefined;
          return <div className="rail-item" data-section-gap={id === "inbox" || undefined} key={id}>
            <Button className="rail-action" variant="ghost-muted" size="icon" title={label} tooltipSide="right"
              aria-label={id === "inbox" && waiting ? `Inbox, ${waiting} waiting` : label} aria-current={activity === id || (id === "bots" && activity === "chats") ? "page" : undefined}
              data-drag-open={id === "omp" || id === "bots" || undefined} onClick={() => onSelect(id === "bots" && contextDragging() ? "chats" : id)}>
              {Icon ? <Icon weight="fill" /> : <OmpMark />}
              <span>{caption}</span>
            </Button>
            {id === "inbox" && waiting > 0 && <b className="rail-badge" aria-hidden="true">{waiting > 99 ? "99+" : waiting}</b>}
          </div>;
        })}
      </div>
      <div className="rail-end rail-item">
        {environment && <Button className="rail-action rail-ssh" variant="ghost-muted" size="icon" aria-label={`SSH environment ${environment}`}
          title={`SSH environment ${environment}`} tooltipSide="right" onClick={openEnvironments}>
          <HardDrivesIcon weight="duotone" /><span>SSH</span>
        </Button>}
        <RailUpdate />
        <Button className="rail-action" variant="ghost-muted" size="icon" aria-label="Settings" title="Settings" tooltipSide="right"
          onClick={onSettings}><Settings weight="fill" /><span>Settings</span></Button>
      </div>
    </nav>
  );
}

export function Sidebar({ actions, expanded, onClose, onNewThread }: {
  actions: BotSidebarActions; expanded: boolean; onClose: () => void; onNewThread: () => void;
}) {
  return <>
    {expanded && <button className="nav-scrim" aria-label="Dismiss sidebar" onClick={onClose} />}
    <aside className="sidebar" data-expanded={expanded || undefined} aria-label="Bot conversations">
      <div className="sidebar-heading">
        <h2>Bot conversations</h2>
        <div>
          <Button variant="ghost-muted" size="icon-sm" aria-label="New conversation" title="Choose a bot for a new chat"
            onClick={onNewThread}><SquarePen /></Button>
          <Button className="close-nav" variant="ghost-muted" size="icon-sm" aria-label="Close sidebar" title="Close sidebar" aria-keyshortcuts="Control+B" onClick={onClose}><PanelLeftClose /></Button>
        </div>
      </div>
      <div className="sidebar-scroll omp-navigation-scroll"><BotSidebarGroup {...actions} /></div>
      <SidebarResizer />
    </aside>
  </>;
}
