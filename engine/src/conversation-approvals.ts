import { randomUUID } from "node:crypto";
import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import { OmpError } from "./harness/omp/client";

const pending = new Map<string, { request: ConversationApproval; answer: (allow: boolean) => void }>();

let changed = () => {};
export function onApprovalChange(listener: () => void) { changed = listener; }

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
  if (!await askOwner(request, signal)) throw new OmpError("The user did not approve this conversation action. Do not retry it without a new user request.");
  signal.throwIfAborted();
}

/** Undefined means nobody answered in time, or the turn ended first. */
export async function askOwner(request: Omit<ConversationApproval, "id">, signal: AbortSignal, id: string = randomUUID()) {
  // One reply often asks for several commands at once. They wait in line, and only a flood is refused.
  if (pending.size >= 32 || [...pending.values()].filter(value => value.request.origin.id === request.origin.id).length >= 8) {
    throw new OmpError("Too many actions are waiting for approval. Wait for the user’s answers.");
  }
  return new Promise<boolean | undefined>(resolve => {
    function finish(allowed?: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      pending.delete(id);
      changed();
      resolve(allowed);
    }
    const abort = () => finish();
    // Long enough to come back to from a notification or the inbox.
    const timer = setTimeout(abort, 30 * 60_000).unref();
    pending.set(id, { request: { ...request, id }, answer: finish });
    changed();
    signal.addEventListener("abort", abort, { once: true });
  });
}
