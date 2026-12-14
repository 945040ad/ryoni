import { useEffect, useEffectEvent, useRef } from "react";
import { approvalTitle } from "./components/conversation-approval";
import type { ConversationApproval } from "./conversation-tools-api";
import type { EngineCall } from "./engine-api";
import { displayOmpTitle } from "./omp-chat-api";
import type { OmpThreadActivity } from "./omp-thread-state";
import type { Workspace } from "./model";

const key = "ryoni.notifications";
export function notificationsOn() { try { return localStorage.getItem(key) !== "off"; } catch { return true; } }
export function setNotifications(on: boolean) { try { localStorage.setItem(key, on ? "on" : "off"); } catch { /* Session only. */ } }

function notify(title: string, body: string, open: () => void) {
  if (!notificationsOn() || document.hasFocus()) return;
  const note = new Notification(title, { body: body.slice(0, 180) });
  note.onclick = () => { window.focus(); open(); };
}

/** Tells the owner about finished work and questions while another window is in front. */
export function useNotifications({ workspace, approvals, call, openInbox, openThread }: {
  workspace: Workspace; approvals: ConversationApproval[]; call: EngineCall; openInbox: () => void; openThread: (id: string, message: string) => void;
}) {
  const since = useRef(Date.now());
  const asked = useRef(new Set<string>());
  const chats = useRef<Record<string, OmpThreadActivity>>(undefined);
  const openRun = useEffectEvent(openThread);
  const inbox = useEffectEvent(openInbox);
  useEffect(() => {
    for (const approval of approvals) if (!asked.current.has(approval.id)) {
      asked.current.add(approval.id);
      notify(approvalTitle(approval), `${approval.target}\nAsked by ${approval.origin.title}`, () => inbox());
    }
  }, [approvals]);
  useEffect(() => {
    const fresh = workspace.runs.filter(run => run.at > since.current);
    if (!fresh.length) return;
    since.current = Math.max(...fresh.map(run => run.at));
    for (const run of fresh.slice(0, 3)) {
      const bot = workspace.bots.find(row => row.id === run.botId);
      notify(`${bot?.name ?? "A bot"} ${run.failed ? "could not finish" : "finished"}`, workspace.tasks.find(task => task.id === run.taskId)?.title ?? "Task run", () => openRun(run.threadId, run.id));
    }
  }, [workspace.runs, workspace.bots, workspace.tasks]);
  useEffect(() => {
    const check = async () => {
      // The chat view follows its own chats. This only fills in while the app is in the background.
      if (document.hasFocus() || !notificationsOn()) { chats.current = undefined; return; }
      const activity = (await call({ op: "omp-chat-activity" }))?.ompChatActivity;
      const before = chats.current;
      chats.current = activity;
      if (!activity || !before) return;
      const changed = Object.keys({ ...before, ...activity }).filter(id => activity[id]?.attention && !before[id]?.attention || before[id]?.working && !activity[id]?.working && !activity[id]?.attention);
      if (!changed.length) return;
      const list = (await call({ op: "omp-chats" }))?.ompChats;
      for (const id of changed.slice(0, 3)) {
        const chat = list?.find(item => item.id === id);
        if (chat) notify(activity[id]?.attention ? "A chat needs your answer" : "Reply finished", displayOmpTitle(chat.title),
          () => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: { kind: "omp", id } })));
      }
    };
    const timer = window.setInterval(() => void check(), 3000);
    return () => window.clearInterval(timer);
  }, [call]);
}
