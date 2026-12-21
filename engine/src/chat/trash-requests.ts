import type { ChatDeleteResult, ChatTrashFailure, DeletedChat } from "../../../desktop/src/chat/chat-api";
import type { OmpThreadActivity } from "../../../desktop/src/chat/thread-state";
import { OmpError } from "../harness/omp/client";
import type { openStore } from "../store";
import { chatDataRoots, chatTrashJob, deleteBlocker, deleteStoredChat, deletingChats,
  recoverTrash, restoreStoredChat, withChatRecords, withoutChatRecords, type ChatRecords } from "./chat-trash";
import { findOmpChat, forgetOmpChat, ompSessionRoots } from "./saved-chats";
import { forgetStagedOmpChat, stagedOmpChats, updateStagedOmpChat } from "./staged-chats";

type Store = Pick<Awaited<ReturnType<typeof openStore>>, "read" | "write">;

export function trashError(error: unknown, fallback: string) {
  return error instanceof OmpError ? error.message : fallback;
}

export async function deleteChatBatch(ids: string[], store: Store, activity: (id: string) => Promise<OmpThreadActivity | undefined>,
  close: (id: string) => Promise<void>) {
  const results: ChatDeleteResult[] = [];
  const roots = ompSessionRoots().then(chatDataRoots).catch(() => undefined);
  for (const id of ids) results.push(await chatTrashJob(id, async (): Promise<ChatDeleteResult> => {
    deletingChats.add(id);
    try {
      const blocked = async (): Promise<ChatDeleteResult | undefined> => {
        const state = await activity(id), reason = deleteBlocker(state);
        if (reason) return { id, status: "blocked", reason, waiting: !state?.working && !!state?.attention };
      };
      const before = await blocked();
      if (before) return before;
      const entry = await findOmpChat(id);
      try { await close(id); }
      catch (error) {
        if (!(error instanceof OmpError)) throw error;
        return { id, status: "blocked", reason: error.message };
      }
      const after = await blocked();
      if (after) return after;
      const paths = await roots;
      if (!paths) throw new OmpError("Ryoni could not open the configured chat profile.");
      const staged = (await stagedOmpChats()).get(id);
      const { data } = withoutChatRecords(store.read().workspace, id);
      const chat = await deleteStoredChat(entry, paths, { ...data, staged }, async keep => {
        const latestStaged = (await stagedOmpChats()).get(id);
        await store.write(async ({ workspace }) => {
          const { next, data } = withoutChatRecords(workspace, id);
          await keep({ ...data, staged: latestStaged ?? staged });
          return { result: undefined, workspace: next };
        });
        if (latestStaged) await forgetStagedOmpChat(id);
      });
      forgetOmpChat(entry);
      return { id, chat, status: chat.own ? "deleted" : "hidden" };
    } catch (error) {
      return { id, status: "failed", reason: trashError(error, "Could not remove this conversation. Check Recently deleted for recovery.") };
    } finally { deletingChats.delete(id); }
  }));
  return results;
}

async function reapplyChat(store: Store, id: string, data: ChatRecords, moving = false) {
  if (data.staged && (!moving || !(await stagedOmpChats()).has(id))) {
    await updateStagedOmpChat(data.staged, data.staged.draftOnly ? "draft" : "create");
  }
  await store.write(({ workspace }) => ({ result: undefined,
    workspace: withChatRecords(workspace, id, moving ? { ...data, ...withoutChatRecords(workspace, id).data } : data),
  }));
}

export const recoverChatTrash = (store: Store) => recoverTrash((id, data, moving) => reapplyChat(store, id, data, moving));

export async function restoreChatBatch(ids: string[], store: Store) {
  const ompRestored: DeletedChat[] = [], ompRestoreFailures: ChatTrashFailure[] = [];
  for (const id of ids) {
    try {
      const back = await restoreStoredChat(id, data => reapplyChat(store, id, data));
      if (back) ompRestored.push(back.chat);
      else ompRestoreFailures.push({ id, reason: "This chat is no longer in Recently deleted." });
    } catch (error) {
      ompRestoreFailures.push({ id, reason: trashError(error, "Could not restore this conversation. Its trash entry was kept.") });
    }
  }
  return { ompRestored, ompRestoreFailures };
}
