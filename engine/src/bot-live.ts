import type { OmpChatDetail, OmpLiveState } from "../../desktop/src/omp-chat-api";
import { applyOmpEvent } from "./omp-chat-events";
import { OmpError, type OmpFrame } from "./omp";
import { settleTranscriptActivity } from "./omp-transcript";

const turns = new Map<string, { abort: AbortController; detail: OmpChatDetail }>();
const watchers = new Map<string, Set<() => void>>();

function notify(id: string) { for (const refresh of watchers.get(id) ?? []) refresh(); }

export function startBotLive(id: string) {
  const abort = new AbortController();
  const detail: OmpChatDetail = { busy: true, connected: true, messages: [], status: "Opening bot workspace", startedAt: Date.now() };
  turns.set(id, { detail, abort });
  notify(id);
  return {
    signal: abort.signal,
    phase: (status: string) => {
      detail.status = status;
      detail.updatedAt = Date.now();
      notify(id);
    },
    frame: (frame: OmpFrame) => {
      if (frame.type === "agent_start") detail.status = undefined;
      applyOmpEvent(detail, frame, () => undefined);
      detail.busy = true;
      notify(id);
    },
    completedActivity: () => {
      const tools = detail.streamActivity?.filter(row => row.kind !== "reasoning");
      return tools?.length ? settleTranscriptActivity(tools) : undefined;
    },
    finish: () => { turns.delete(id); notify(id); },
  };
}

export function cancelBotLive(id: string) {
  turns.get(id)?.abort.abort(new OmpError("Bot turn stopped."));
}

export function stopBotLive() { for (const id of turns.keys()) cancelBotLive(id); }

export function watchBotLive(id: string, send: (state: OmpLiveState) => void) {
  const listeners = watchers.get(id) ?? new Set<() => void>();
  watchers.set(id, listeners);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      const detail = turns.get(id)?.detail;
      send({ busy: !!detail, status: detail?.status, stream: detail?.stream,
        startedAt: detail?.startedAt, updatedAt: detail?.updatedAt, writing: detail?.writing,
        streamThinking: detail?.streamThinking, streamActivity: detail?.streamActivity, streamParts: detail?.streamParts });
    }, 32);
  };
  listeners.add(refresh);
  refresh();
  return () => {
    clearTimeout(timer);
    listeners.delete(refresh);
    if (!listeners.size) watchers.delete(id);
  };
}
