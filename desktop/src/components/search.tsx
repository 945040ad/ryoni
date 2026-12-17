// The command palette follows T3 Code's, MIT. See licenses/t3code-MIT.txt.
import {
  CalendarDotsIcon, ChatTeardropTextIcon, ClipboardTextIcon, FlagIcon, GaugeIcon, GearSixIcon, MagnifyingGlassIcon, NotePencilIcon, RobotIcon, TrayIcon,
} from "@phosphor-icons/react";
import * as Dialog from "radix-ui/dialog";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EngineCall } from "../engine-api";
import { controllerBotId, type Workspace } from "../model";
import { displayOmpTitle, type OmpChat } from "../chat/chat-api";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { ProjectIcon, projectName } from "./projects/project-menu";
import type { Activity } from "./sidebar";
import "./search.css";

interface Choice { id: string; group: string; label: string; detail?: string; keys?: string; icon: ReactNode; words?: string; run: () => void }
const emptyLimit: Record<string, number> = { "Recent chats": 6, Bots: 5, "Bot conversations": 4 };

export function SearchWorkspace({ workspace, call, close, selectBot, selectThread, selectChat, newChat, newBotChat, newBot, newGoal, newTask, go, settings }: {
  workspace: Workspace; call: EngineCall; close: () => void; selectBot: (id: string) => void; selectThread: (id: string) => void;
  selectChat: (id: string) => void; newChat: () => void; newBotChat: () => void; newBot: () => void; newGoal: () => void; newTask: () => void;
  go: (activity: Activity) => void; settings: (section?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [chats, setChats] = useState<OmpChat[]>([]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { void call({ op: "omp-chats" }).then(reply => setChats(reply?.ompChats ?? [])); }, [call]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = useMemo(() => {
    const choices: Choice[] = [
      { id: "new-chat", group: "Actions", label: "New chat", keys: "Ctrl N", icon: <NotePencilIcon />, run: newChat },
      { id: "new-bot-chat", group: "Actions", label: "New bot conversation", icon: <ChatTeardropTextIcon />, run: newBotChat },
      { id: "new-task", group: "Actions", label: "New task", icon: <ClipboardTextIcon />, run: newTask },
      { id: "new-goal", group: "Actions", label: "New goal", icon: <FlagIcon />, run: newGoal },
      { id: "new-bot", group: "Actions", label: "New bot", icon: <RobotIcon />, run: newBot },
      ...[...chats].sort((a, b) => b.updated - a.updated).map(chat => ({ id: chat.id, group: "Recent chats", label: displayOmpTitle(chat.title),
        detail: chat.local ? "No project" : projectName(chat.cwd), icon: <ProjectIcon path={chat.local ? null : chat.cwd} />, run: () => selectChat(chat.id) })),
      ...workspace.bots.map(bot => ({ id: bot.id, group: "Bots", label: bot.name, detail: bot.id === controllerBotId ? "Team manager" : bot.purpose,
        icon: <BotPortrait character={characterOf(bot)} />, run: () => selectBot(bot.id) })),
      ...workspace.threads.filter(thread => thread.messages.length).map(thread => ({ id: thread.id, group: "Bot conversations", label: thread.title,
        detail: workspace.bots.find(bot => bot.id === thread.botId)?.name, icon: <ChatTeardropTextIcon />, run: () => selectThread(thread.id) })),
      { id: "omp", group: "Go to", label: "Chats", icon: <ChatTeardropTextIcon />, run: () => go("omp") },
      { id: "inbox", group: "Go to", label: "Inbox", words: "review approvals questions waiting", icon: <TrayIcon />, run: () => go("inbox") },
      { id: "bots", group: "Go to", label: "Bots", icon: <RobotIcon />, run: () => go("bots") },
      { id: "tasks", group: "Go to", label: "Tasks", icon: <ClipboardTextIcon />, run: () => go("tasks") },
      { id: "goals", group: "Go to", label: "Goals", icon: <FlagIcon />, run: () => go("goals") },
      { id: "routines", group: "Go to", label: "Schedule", words: "automations calendar routines", icon: <CalendarDotsIcon />, run: () => go("routines") },
      { id: "dashboard", group: "Go to", label: "Dashboard", words: "usage cost tokens", icon: <GaugeIcon />, run: () => go("dashboard") },
      { id: "settings", group: "Go to", label: "Settings", icon: <GearSixIcon />, run: () => settings() },
      { id: "oni-helper", group: "Go to", label: "Oni Helper", words: "settings system assistant selection browser shortcut pi omp model", icon: <ChatTeardropTextIcon />, run: () => settings("oni-helper") },
      { id: "providers", group: "Go to", label: "Providers", words: "settings ryoni providers ember api key subscription sign in local server free models pool", icon: <GearSixIcon />, run: () => settings("providers") },
      { id: "harnesses", group: "Go to", label: "Harnesses", words: "settings codex claude code opencode pi little-coder omp acp agents", icon: <GearSixIcon />, run: () => settings("harnesses") },
      { id: "credentials", group: "Go to", label: "OMP accounts", words: "settings credentials keys providers", icon: <GearSixIcon />, run: () => settings("credentials") },
      { id: "connectors", group: "Go to", label: "Connectors", words: "settings apps mcp", icon: <GearSixIcon />, run: () => settings("connectors") },
    ];
    const needle = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown: Record<string, number> = {};
    return choices.filter(row => {
      const text = `${row.label} ${row.detail ?? ""} ${row.words ?? ""}`.toLowerCase();
      if (!needle.every(word => text.includes(word))) return false;
      shown[row.group] = (shown[row.group] ?? 0) + 1;
      return shown[row.group] <= (needle.length ? 20 : emptyLimit[row.group] ?? 20);
    });
    // The actions only close over the app's own setters, so the list follows the data and the query.
  }, [chats, query, workspace]); // eslint-disable-line react-hooks/exhaustive-deps
  const index = Math.min(cursor, rows.length - 1);
  useEffect(() => { list.current?.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest" }); }, [index, query]);
  const pick = (row?: Choice) => { if (row) { close(); row.run(); } };
  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="overlay-scrim" />
      <Dialog.Content data-app-modal="" className="command-palette" aria-describedby={undefined} onCloseAutoFocus={event => event.preventDefault()}>
        <Dialog.Title className="sr-only">Search Ryoni</Dialog.Title>
        <label><MagnifyingGlassIcon size={16} /><input autoFocus value={query} role="combobox" aria-expanded aria-controls="command-results" aria-activedescendant={rows[index] && `command-${index}`}
          aria-label="Search chats, bots and actions" placeholder="Search chats, bots and actions" onChange={event => { setQuery(event.target.value); setCursor(0); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step && rows.length) { event.preventDefault(); setCursor((index + step + rows.length) % rows.length); }
            else if (event.key === "Enter") { event.preventDefault(); pick(rows[index]); }
            else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); event.stopPropagation(); close(); }
          }} /></label>
        <div id="command-results" role="listbox" aria-label="Results" ref={list}>
          {rows.map((row, at) => <div key={`${row.group}-${row.id}`} role="presentation">
            {row.group !== rows[at - 1]?.group && <h3>{row.group}</h3>}
            <button type="button" role="option" id={`command-${at}`} tabIndex={-1} aria-selected={at === index} data-cursor={at === index || undefined}
              onPointerMove={() => setCursor(at)} onClick={() => pick(row)}>
              {row.icon}<span>{row.label}</span>{row.detail && <small>{row.detail}</small>}{row.keys && <kbd>{row.keys}</kbd>}
            </button>
          </div>)}
          {!rows.length && <p>Nothing matches “{words.join(" ")}”.</p>}
        </div>
        <footer><span><kbd>↑</kbd><kbd>↓</kbd> Move</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
