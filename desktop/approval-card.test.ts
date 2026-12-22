// One card design for a tool ask, and an Inbox that counts a chat stopped on a shell approval.
import { strict as assert } from "node:assert";
import test from "node:test";
import { toolRequest } from "./src/components/tool-request";
import { initialWorkspace } from "./src/fixtures";
import { answerWithFocus, inboxItems } from "./src/lib/inbox";
import { readWaiting } from "./src/lib/use-waiting-chats";
import type { ConversationApproval } from "./src/conversation-tools-api";

test("a Ryoni tool without its own card reads as plain fields, not as a JSON blob", () => {
  const request = toolRequest("Allow tool: ryoni_tasks", 'Arguments: {"action":"create","botId":"scout","goal":"Check the build"}');
  assert.equal(request?.title, "Allow this action?");
  assert.deepEqual(request?.fields, [["Tool", "Checking assignments"], ["Action", "create"], ["Bot id", "scout"], ["Goal", "Check the build"]]);
  assert.equal(toolRequest("Allow tool: ryoni_tasks", "Arguments: not json"), undefined);
  assert.equal(toolRequest("Allow tool: bash", "Arguments: npm run check")?.title, "Run this command?");
});

test("a chat stopped on a shell approval is an Inbox item, unless its approval is already one", () => {
  const workspace = initialWorkspace();
  const stopped = [{ id: "chat-1", title: "Keyboard navigation" }, { id: "chat-2", title: "News" }];
  const approval = { id: "a1", origin: { kind: "project", id: "chat-2", title: "News" }, target: "Lena", action: "tool" } as ConversationApproval;
  assert.deepEqual(inboxItems(workspace, [], stopped).map(item => item.kind + ":" + item.id), ["chat:chat-1", "chat:chat-2"]);
  assert.deepEqual(inboxItems(workspace, [approval], stopped).map(item => item.kind + ":" + item.id), ["approval:a1", "chat:chat-1"]);
});

test("waiting chats fetch the chat list only when the waiting set changes", async () => {
  let lists = 0, attention = ["a"];
  const call = (async (request: { op: string }) => {
    if (request.op === "omp-chats") { lists++; return { ompChats: [{ id: "a", title: "News" }, { id: "b", title: "Tax" }] }; }
    return { ompChatActivity: Object.fromEntries(attention.map(id => [id, { attention: true }])) };
  }) as never;
  const seen = { ids: "", list: [] as { id: string; title: string }[] };
  assert.deepEqual((await readWaiting(call, seen))?.map(chat => chat.title), ["News"]);
  await readWaiting(call, seen); await readWaiting(call, seen);
  assert.equal(lists, 1);
  attention = ["a", "b"];
  assert.equal((await readWaiting(call, seen))?.length, 2);
  assert.equal(lists, 2);
});

test("a failed answer clears the remembered focus row", async () => {
  const slot: { current?: { id: string; index: number } } = {};
  assert.equal(await answerWithFocus(slot, { id: "a1", index: 0 }, async () => false), false);
  assert.equal(slot.current, undefined);
  assert.equal(await answerWithFocus(slot, { id: "a1", index: 0 }, async () => true), true);
  assert.deepEqual(slot.current, { id: "a1", index: 0 });
});
