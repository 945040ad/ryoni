// One card design for a tool ask, and an Inbox that counts a chat stopped on a shell approval.
import { strict as assert } from "node:assert";
import test from "node:test";
import { toolRequest } from "./src/components/tool-request";
import { initialWorkspace } from "./src/fixtures";
import { inboxItems } from "./src/lib/inbox";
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
