// Deleting a chat must keep Ryoni's own data recoverable and never touch another agent's files.
import assert from "node:assert/strict";
import { mkdir, lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Workspace } from "../desktop/src/model";
import type { Entry } from "./src/chat/saved-chats";

const root = await mkdtemp(join(tmpdir(), "ryoni-chat-delete-"));
process.env.RYONI_ENGINE_HOME = root;
process.env.HOME = root;
process.env.PATH = root;
after(() => rm(root, { recursive: true, force: true }));

const mine = "11111111-2222-4333-8444-555555555555";
const theirs = "66666666-7777-4888-9888-999999999999";
const elsewhere = "12121212-3434-4545-8656-787878787878";
const adopted = "33333333-4444-4555-9666-777777777777";
const trash = join(root, "chat-trash");

const sessionFile = (id: string) => join(root, ".omp", "agent", "sessions", "-garden", `2026-01-05T09-00-00-000Z_${id}.jsonl`);

function transcript(id: string, cwd = join(root, "garden")) {
  return [
    { type: "session", version: 3, id, timestamp: "2026-01-05T09:00:00.000Z", cwd },
    { type: "message", id: "m1", parentId: null, timestamp: "2026-01-05T09:00:01.000Z", message: { role: "user", content: "Plan the garden beds" } },
    { type: "message", id: "m2", parentId: "m1", timestamp: "2026-01-05T09:00:05.000Z", message: { role: "assistant", content: "Four beds, north facing." } },
  ].map(row => JSON.stringify(row)).join("\n") + "\n";
}

async function seed(id: string, cwd = join(root, "garden")) {
  const path = sessionFile(id);
  const text = transcript(id, cwd);
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  await writeFile(path, text, { mode: 0o600 });
  return text;
}

const kept = (id: string) => readFile(join(trash, id, "manifest.json"), "utf8").catch(() => undefined);
const exists = async (path: string) => !!(await lstat(path).catch(() => undefined));
const gone = async (path: string) => !(await exists(path));

const { ompChats, ompSessionRoots, findOmpChat } = await import("./src/chat/saved-chats");
const { chatHarness, createRyoniChat, updateChatHarness } = await import("./src/harness/chat-state");
const { chatDataRoots, deleteBlocker, deleteStoredChat, deletedChats, purgeStoredChat, restoreStoredChat, trashedChatIds,
  withoutChatRecords, withChatRecords } = await import("./src/chat/chat-trash");

const roots = async () => chatDataRoots(await ompSessionRoots());
const listed = async (id: string) => !!(await ompChats(true)).find(chat => chat.id === id);

test("a chat that is still running says why it cannot be deleted", () => {
  assert.equal(deleteBlocker(undefined), undefined);
  assert.equal(deleteBlocker({ working: false, attention: false }), undefined);
  assert.match(deleteBlocker({ working: true })!, /stop this conversation/i);
  assert.match(deleteBlocker({ attention: true })!, /answer what this conversation/i);
  assert.match(deleteBlocker({ working: true, attention: true })!, /stop this conversation/i, "stopping comes first");
});

test("a Ryoni chat moves to the trash and comes back with its file intact", async t => {
  const before = await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  t.after(() => rm(trash, { recursive: true, force: true }));
  assert.ok(await listed(mine), "the chat starts in the list");

  const removed = await deleteStoredChat(await findOmpChat(mine), await roots(), { draft: "ask about soil", state: { settledAt: 5 } });
  assert.equal(removed.own, true, "Ryoni wrote this chat, so it moves Ryoni's own data");
  assert.deepEqual([...await trashedChatIds()], [mine]);
  assert.equal(await listed(mine), false, "the chat list drops a deleted chat");
  await assert.rejects(() => findOmpChat(mine), /chat is unavailable/i, "the deleted chat cannot be opened");
  assert.ok(await gone(sessionFile(mine)), "the session file left its folder");
  assert.deepEqual(await deletedChats(), [{ id: mine, title: "Plan the garden beds", cwd: join(root, "garden"), deletedAt: removed.deletedAt, own: true }]);

  const restored = await restoreStoredChat(mine);
  assert.equal(await readFile(sessionFile(mine), "utf8"), before, "restore returns the transcript byte for byte");
  assert.equal(chatHarness(mine)?.harness, "ryoni", "restore puts the harness record back");
  assert.deepEqual(restored?.data, { draft: "ask about soil", state: { settledAt: 5 } });
  assert.ok(await listed(mine), "the chat returns to the list");
  assert.deepEqual(await deletedChats(), []);
  assert.equal(await kept(mine), undefined, "restoring empties the trash");
});

// data-safety#3, engine#4: a harness record says where the chat runs now, not who wrote the file.
test("a chat another agent wrote is only hidden after it is switched to another harness", async t => {
  const before = await seed(adopted);
  t.after(() => rm(trash, { recursive: true, force: true }));
  await ompChats(true);
  // The owner opened an OMP terminal's chat in Ryoni and picked a Claude model, which is what changeHarness does.
  await updateChatHarness(adopted, { harness: "claude" });
  const removed = await deleteStoredChat(await findOmpChat(adopted), await roots(), {});
  assert.equal(removed.own, false, "only a chat Ryoni wrote itself is Ryoni's to move");
  assert.equal(await readFile(sessionFile(adopted), "utf8"), before, "the other agent keeps its own file");
  assert.equal(await listed(adopted), false, "the chat still leaves Ryoni's list");
  await restoreStoredChat(adopted);
  assert.ok(await listed(adopted), "and comes back");
});

test("a chat Ryoni wrote keeps its marker when it is handed to OMP", async t => {
  await seed(mine);
  t.after(() => rm(trash, { recursive: true, force: true }));
  await createRyoniChat(mine, { harness: "ryoni" });
  await updateChatHarness(mine, { harness: "omp" });
  assert.equal(chatHarness(mine)?.origin, "ryoni", "switching harness never rewrites who wrote the chat");
  const removed = await deleteStoredChat(await findOmpChat(mine), await roots(), {});
  assert.equal(removed.own, true);
  assert.ok(await gone(sessionFile(mine)), "Ryoni's own file moves to the trash with it");
  await restoreStoredChat(mine);
  assert.equal(chatHarness(mine)?.origin, "ryoni", "restore returns the marker too");
});

test("another agent's own session is only removed from Ryoni's list", async t => {
  const before = await seed(theirs);
  t.after(() => rm(trash, { recursive: true, force: true }));
  await ompChats(true);
  const removed = await deleteStoredChat(await findOmpChat(theirs), await roots(), {});
  assert.equal(removed.own, false, "Ryoni never claims a chat it did not write");
  assert.equal(await readFile(sessionFile(theirs), "utf8"), before, "the agent keeps its own file");
  assert.equal(await listed(theirs), false);
  assert.ok(await kept(theirs), "the hiding is recorded so it can be undone");
  await restoreStoredChat(theirs);
  assert.ok(await listed(theirs), "restore shows the agent's chat again");
});

test("a file in a folder Ryoni does not own is never moved, and bad ids are refused", async () => {
  const path = join(root, ".codex", "sessions", `2026-01-05T09-00-00-000Z_${elsewhere}.jsonl`);
  const text = transcript(elsewhere);
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  await writeFile(path, text, { mode: 0o600 });
  await createRyoniChat(elsewhere, { harness: "ryoni" });
  const entry: Entry = { id: elsewhere, cwd: root, path, title: "Elsewhere", local: false, updated: Date.now(), harness: "ryoni" };
  const removed = await deleteStoredChat(entry, await roots(), {});
  assert.equal(await readFile(path, "utf8"), text, "a file in another agent's folder stays put");
  assert.equal(removed.own, false, "a chat is only Ryoni's when Ryoni can prove it wrote the file");
  await restoreStoredChat(elsewhere);

  const known = await findOmpChat(mine);
  const all = await roots();
  for (const id of ["../evil", "..", "a/b", "", "no", `${"x".repeat(200)}`, ".hidden", "11111111-2222-4333-8444-555555555555/.."]) {
    await assert.rejects(async () => deleteStoredChat({ ...known, id }, all, {}), /chat is unavailable/i, `${id} is not a chat id`);
  }
});

test("subagent folders and Ryoni's own harness copies go to the trash with the chat", async t => {
  const before = await seed(mine);
  const child = sessionFile(mine).replace(/\.jsonl$/, "");
  const worker = join(child, "Helper.jsonl");
  const native = join(root, "harness", "ryoni", "sessions", `2026-01-05T09-00-00-000Z_${mine}.jsonl`);
  await mkdir(child, { recursive: true, mode: 0o700 });
  await mkdir(join(native, ".."), { recursive: true, mode: 0o700 });
  await writeFile(worker, JSON.stringify({ type: "session", forkTrigger: "task", parentSession: sessionFile(mine) }));
  await writeFile(native, "native copy");
  await createRyoniChat(mine, { harness: "ryoni", native: { ryoni: { id: mine, file: native, upTo: null } } });
  t.after(() => rm(trash, { recursive: true, force: true }));

  await deleteStoredChat(await findOmpChat(mine), await roots(), {});
  assert.ok(await gone(worker) && await gone(native), "everything Ryoni stored only for this chat moved");
  assert.ok(await gone(child), "the subagent folder moved with the chat");
  assert.equal(await readFile(join(trash, mine, "children", "Helper.jsonl"), "utf8").then(() => true, () => false), true);
  assert.equal(await readFile(join(trash, mine, "native", "ryoni.jsonl"), "utf8"), "native copy");

  await restoreStoredChat(mine);
  assert.equal(await readFile(sessionFile(mine), "utf8"), before);
  assert.equal(await readFile(worker, "utf8").then(() => true, () => false), true, "the subagent transcript returns");
  assert.equal(await readFile(native, "utf8"), "native copy", "the harness copy returns");
});

test("trash keeps a chat for thirty days, then purges it", async t => {
  await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  t.after(() => rm(trash, { recursive: true, force: true }));
  const entry = await findOmpChat(mine);
  const first = await deleteStoredChat(entry, await roots(), {});
  const manifest = join(trash, mine, "manifest.json");
  const aged = async (days: number) => writeFile(manifest, JSON.stringify({ ...JSON.parse(await kept(mine)!), deletedAt: first.deletedAt - days * 86_400_000 }));
  await aged(29);
  assert.equal((await deletedChats()).length, 1, "twenty-nine days is still inside the window");
  await aged(31);
  assert.deepEqual(await deletedChats(), [], "a thirty-one day old deletion leaves the list");
  assert.ok(await gone(manifest) && await gone(join(trash, mine, "chat.jsonl")), "the purge removes the kept data");
  assert.ok(await gone(sessionFile(mine)), "a purged chat is not written back");
  assert.deepEqual(await restoreStoredChat(mine), undefined, "there is nothing left to restore");
});

test("deleting now empties the trash for that chat at once", async t => {
  await seed(theirs);
  t.after(() => rm(trash, { recursive: true, force: true }));
  await deleteStoredChat(await findOmpChat(theirs), await roots(), {});
  assert.equal((await deletedChats()).length, 1);
  await purgeStoredChat(theirs);
  assert.deepEqual(await deletedChats(), []);
  assert.ok(await gone(join(trash, theirs)), "the kept record is gone");
  assert.equal(await readFile(sessionFile(theirs), "utf8"), transcript(theirs), "the agent's own file was never at risk");
  assert.equal(await listed(theirs), false, "a chat the owner deleted stays out of the list after the purge");
  assert.deepEqual([...await trashedChatIds()], [theirs], "the hiding outlives the kept data");
});

test("a deletion clears only that chat's workspace records, and restore returns them", () => {
  const workspace = {
    ompDrafts: { [mine]: "write it", [theirs]: "keep" },
    ompThreadStates: { [mine]: { settledAt: 9 }, [theirs]: { keepActive: true } },
    ompChatAccess: { [mine]: "full" },
  } as Workspace;
  const { next, data } = withoutChatRecords(workspace, mine);
  assert.deepEqual(next.ompDrafts, { [theirs]: "keep" }, "another chat's draft survives");
  assert.deepEqual(next.ompThreadStates, { [theirs]: { keepActive: true } });
  assert.equal(next.ompChatAccess?.[mine], undefined);
  assert.deepEqual(data, { draft: "write it", state: { settledAt: 9 }, access: "full" });
  assert.deepEqual(withChatRecords(next, mine, data), workspace, "restore returns the workspace unchanged");
  assert.deepEqual(withoutChatRecords({} as Workspace, mine), { next: {}, data: {} }, "an empty workspace stays empty");
});
