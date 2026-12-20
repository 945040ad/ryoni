import { useEffect, useEffectEvent, useRef } from "react";
import { approvalTitle } from "./components/conversation-approval";
import type { ConversationApproval } from "./conversation-tools-api";
import type { EngineCall } from "./engine-api";
import { playSound, type AlertSound } from "./lib/alert-sounds";
import { displayOmpTitle } from "./chat/chat-api";
import type { OmpThreadActivity } from "./chat/thread-state";
import { taskSource } from "./lib/task-view";
import { failureSummary, flowFailed, isFlow } from "./task-flow-api";
import type { Task, Workspace } from "./model";

export type AlertMode = "off" | "notifications" | "sound" | "both";
const key = "ryoni.notifications";
/** Before sounds, this key held "on" or "off". */
export function alertMode(): AlertMode {
  try {
    const saved = localStorage.getItem(key);
    return saved === "off" || saved === "sound" || saved === "both" ? saved : "notifications";
  } catch { return "notifications"; }
}
export function setAlertMode(mode: AlertMode) { try { localStorage.setItem(key, mode); } catch { /* Session only. */ } }

function announce(sound: AlertSound, title: string, body: string, open: () => void) {
  const mode = alertMode();
  if (mode === "sound" || mode === "both") playSound(sound);
  if (mode !== "notifications" && mode !== "both") return;
  const note = new Notification(title, { body: body.slice(0, 180), silent: mode === "both" });
  note.onclick = () => { window.focus(); open(); };
}

/** Tells the owner about finished work and questions in any chat except the one in front of them. */
export function useNotifications({ workspace, active, viewing, approvals, call, openInbox, openThread, openTask }: {
  workspace: Workspace; active: string[]; viewing?: string; approvals: ConversationApproval[]; call: EngineCall; openInbox: () => void; openThread: (id: string, message?: string) => void; openTask: (task: Task) => void;
}) {
  const since = useRef(Date.now());
  const asked = useRef(new Set<string>());
  const working = useRef<string[]>([]);
  const chats = useRef<Record<string, OmpThreadActivity>>(undefined);
  const openRun = useEffectEvent(openThread);
  const inbox = useEffectEvent(openInbox);
  const openOne = useEffectEvent(openTask);
  const alert = useEffectEvent((chat: string, ...rest: Parameters<typeof announce>) => {
    if (!document.hasFocus() || chat !== viewing) announce(...rest);
  });
  useEffect(() => {
    for (const approval of approvals) if (!asked.current.has(approval.id)) {
      asked.current.add(approval.id);
      alert(approval.origin.id, "attention", approvalTitle(approval), `${approval.target}\nAsked by ${approval.origin.title}`, () => inbox());
    }
  }, [approvals]);
  const stages = useRef<Map<string, string>>(undefined);
  useEffect(() => {
    const before = stages.current;
    stages.current = new Map(workspace.tasks.filter(isFlow).map(task => [task.id, task.flow.stage]));
    if (!before) return;
    for (const task of workspace.tasks.filter(isFlow)) {
      const { stage, question, fresh } = task.flow;
      if (before.get(task.id) === stage || !before.has(task.id)) continue;
      if (stage !== "ask" && !(stage === "done" && fresh)) continue;
      const source = taskSource(workspace.tasks, task);
      const chat = source?.id ?? task.threadId ?? task.id;
      const open = () => {
        if (source) window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: source }));
        else openOne(task);
      };
      if (flowFailed(task.flow)) alert(chat, "attention", `Run failed · ${task.title}`, failureSummary(question), open);
      else if (stage === "ask") alert(chat, "attention", `${task.title} needs you`, question ?? "", open);
      else alert(chat, "finished", "Task finished", task.title, open);
    }
  }, [workspace.tasks]);
  useEffect(() => {
    // A handed-over task is reported above, once Controller has checked it.
    const fresh = workspace.runs.filter(run => run.at > since.current && !workspace.tasks.find(task => task.id === run.taskId)?.flow);
    if (!fresh.length) return;
    since.current = Math.max(...fresh.map(run => run.at));
    for (const run of fresh.slice(0, 3)) {
      const bot = workspace.bots.find(row => row.id === run.botId);
      alert(run.threadId, "finished", `${bot?.name ?? "A bot"} ${run.failed ? "could not finish" : "finished"}`, workspace.tasks.find(task => task.id === run.taskId)?.title ?? "Task run", () => openRun(run.threadId, run.id));
    }
  }, [workspace.runs, workspace.bots, workspace.tasks]);
  const replied = useEffectEvent((id: string) => {
    const thread = workspace.threads.find(row => row.id === id), last = thread?.messages.at(-1);
    // A task run was announced above, with its task.
    if (!thread || !last || last.role === "user" || workspace.runs.some(run => run.id === last.id)) return;
    const bot = workspace.bots.find(row => row.id === thread.botId);
    alert(id, "finished", `${bot?.name ?? "A bot"} ${last.failed ? "could not reply" : "replied"}`, thread.title, () => openRun(id, last.id));
  });
  useEffect(() => {
    for (const id of working.current) if (!active.includes(id)) replied(id);
    working.current = active;
  }, [active]);
  const waiting = useEffectEvent((id: string) => approvals.some(approval => approval.origin.id === id));
  useEffect(() => {
    const check = async () => {
      if (alertMode() === "off") { chats.current = undefined; return; }
      const activity = (await call({ op: "omp-chat-activity" }))?.ompChatActivity;
      const before = chats.current;
      chats.current = activity;
      if (!activity || !before) return;
      // Approvals were announced above.
      const changed = Object.keys({ ...before, ...activity }).filter(id => activity[id]?.attention ? !before[id]?.attention && !waiting(id) : before[id]?.working && !activity[id]?.working);
      if (!changed.length) return;
      const list = (await call({ op: "omp-chats" }))?.ompChats;
      for (const id of changed.slice(0, 3)) {
        const chat = list?.find(item => item.id === id), attention = activity[id]?.attention;
        if (chat) alert(id, attention ? "attention" : "finished", attention ? "A chat needs your answer" : "Reply finished", displayOmpTitle(chat.title),
          () => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: { kind: "omp", id } })));
      }
    };
    const timer = window.setInterval(() => void check(), 3000);
    return () => window.clearInterval(timer);
  }, [call]);
}
