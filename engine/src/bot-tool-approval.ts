import type { Bot, Thread } from "../../desktop/src/model";
import { approveConversationAction } from "./conversation-approvals";
import type { OmpClient, OmpFrame } from "./harness/omp/client";
import { approveOwnTool } from "./chat/host-tools";

export function watchBotToolApprovals(client: OmpClient, bot: Bot, thread: Thread, signal: AbortSignal, memory = false) {
  const pending = new Map<string, AbortController>();
  const stop = client.subscribe((frame: OmpFrame) => {
    if (frame.type !== "extension_ui_request" || approveOwnTool(client, frame, memory)) return;
    if (frame.method === "cancel" && typeof frame.targetId === "string") {
      pending.get(frame.targetId)?.abort();
      return;
    }
    if (!frame.id || frame.id.length > 180 || frame.method !== "select" || frame.approval !== true) return;
    const id = frame.id;
    if (pending.has(id)) return;
    const options = Array.isArray(frame.options) ? frame.options : [];
    const allow = options.includes("Approve Once") ? "Approve Once" : options.includes("Approve") ? "Approve" : undefined;
    if (!allow) { client.send({ id, type: "extension_ui_response", cancelled: true }); return; }
    const abort = new AbortController();
    pending.set(id, abort);
    const decision = AbortSignal.any([signal, abort.signal]);
    const detail = [frame.title, frame.message].filter((value): value is string => typeof value === "string").join("\n").slice(0, 8000);
    void (async () => {
      let approved = false;
      try {
        await approveConversationAction({ action: "tool", target: bot.name, detail,
          origin: { id: thread.id, kind: "bot", fullAccess: bot.permission === "full", title: `${bot.name} › ${thread.title}` } }, decision);
        approved = true;
      } catch { /* Denying or dismissing the request cancels this tool call. */ }
      finally { pending.delete(id); }
      if (!decision.aborted) client.send({ id, type: "extension_ui_response",
        ...(approved ? { value: allow } : options.includes("Deny") ? { value: "Deny" } : { cancelled: true }) });
    })().catch(() => undefined);
  });
  return () => {
    stop();
    for (const request of pending.values()) request.abort();
  };
}
