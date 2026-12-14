import { randomUUID } from "node:crypto";
import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import { OmpError } from "./omp";

const pending = new Map<string, { request: ConversationApproval; answer: (allow: boolean) => void }>();

export function pendingConversationApprovals() {
  return [...pending.values()].map(value => value.request);
}

export function answerConversationApproval(id: string, allow: boolean) {
  if (typeof allow !== "boolean") throw new OmpError("Choose whether to allow this request.");
  const approval = pending.get(id);
  if (!approval) throw new OmpError("This conversation request has expired.");
  approval.answer(allow);
}

export async function approveConversationAction(request: Omit<ConversationApproval, "id">, signal: AbortSignal) {
  signal.throwIfAborted();
  // Only the engine can mark an owner-initiated bot turn as trusted. Separate
  // machine, desktop and connector grants still have their own consent flow.
  if (request.origin.kind === "bot" && request.origin.fullAccess &&
      !["vault", "ryoport", "ryoport-view", "ryoku-desktop", "connector-access"].includes(request.action)) return;
  // One reply often asks for several commands at once. They wait in line, and only a flood is refused.
  if (pending.size >= 32 || [...pending.values()].filter(value => value.request.origin.id === request.origin.id).length >= 8) {
    throw new OmpError("Too many actions are waiting for approval. Wait for the user’s answers.");
  }
  const id = randomUUID();
  const allow = await new Promise<boolean>(resolve => {
    function finish(allowed: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      pending.delete(id);
      resolve(allowed);
    }
    const abort = () => finish(false);
    // Long enough to come back to from a notification or the inbox.
    const timer = setTimeout(abort, 30 * 60_000).unref();
    pending.set(id, { request: { ...request, id }, answer: finish });
    signal.addEventListener("abort", abort, { once: true });
  });
  if (!allow) throw new OmpError("The user did not approve this conversation action. Do not retry it without a new user request.");
  signal.throwIfAborted();
}
