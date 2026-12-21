// Deleting a chat must keep Ryoni's own data recoverable and never touch another agent's files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { chmod, mkdir, lstat, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Workspace } from "../desktop/src/model";
import type { Entry } from "./src/chat/saved-chats";

const child = process.argv[2] === "trash-crash-probe";
const scratch = child ? process.argv[3] : await mkdtemp(join(tmpdir(), "ryoni-chat-delete-"));
const actual = join(scratch, "actual"), root = join(scratch, "linked");
if (!child) {
  await mkdir(actual);
  await symlink(actual, root, "dir");
}
process.env.RYONI_ENGINE_HOME = root;
process.env.HOME = root;
process.env.PATH = root;
for (const key of ["PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "OMP_CONFIG_DIR", "OMP_PROFILE", "PI_PROFILE"]) delete process.env[key];
for (const key of ["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR"]) process.env[key] = join(root, key);
after(() => rm(scratch, { recursive: true, force: true }));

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
const { deleteChatBatch, recoverChatTrash, restoreChatBatch } = await import("./src/chat/trash-requests");
const { openStore } = await import("./src/store");
const { ompChatRequest } = await import("./src/chat/session");
const { chatDataRoots, deleteBlocker, deleteStoredChat, deletedChats, purgeStoredChat, restoreStoredChat, trashedChatIds,
  withoutChatRecords, withChatRecords, chatTrashBusy, trackChatTrash, waitForChatTrash, showTrashFiles } = await import("./src/chat/chat-trash");

const roots = async () => chatDataRoots(await ompSessionRoots());
const listed = async (id: string) => !!(await ompChats(true)).find(chat => chat.id === id);

const crashId = "crash-window";
if (child) {
  const phase = process.argv[4], step = Number(process.argv[5]);
  const store = await openStore();
  if (phase === "recover") {
    await recoverChatTrash(store);
    if (!await listed(crashId)) {
      assert.ok((await deletedChats()).some(row => row.id === crashId && !row.attention), "the chat must remain recoverable");
      assert.equal((await restoreChatBatch([crashId], store)).ompRestored.length, 1);
    }
    assert.equal(await readFile(sessionFile(crashId), "utf8"), transcript(crashId));
    assert.equal(await readFile(join(sessionFile(crashId).slice(0, -6), "helper.jsonl"), "utf8"), "subagent");
    assert.equal(store.read().workspace.ompDrafts?.[crashId], "unsent draft");
  } else {
    await createRyoniChat(crashId, { harness: "ryoni" });
    await store.write(({ workspace }) => ({ workspace: { ...workspace, ompDrafts: { [crashId]: "unsent draft" } }, result: undefined }));
    const dir = join(trash, crashId);
    const checkpoint = (method: (...args: any[]) => Promise<unknown>) => async (...args: any[]) => {
      const result = await method(...args);
      if (args.some(path => typeof path === "string" && (path === dir || path.startsWith(dir + "/"))) && ++mutations === step) process.exit(77);
      return result;
    };
    let mutations = 0;
    if (phase === "restoring") assert.equal((await deleteChatBatch([crashId], store, async () => undefined, async () => {}))[0].status, "deleted");
    const methods = ["mkdir", "writeFile", "rename", "link", "unlink", "rmdir"] as const;
    Object.assign(fs, Object.fromEntries(methods.map(name => [name, checkpoint(fs[name])])));
    syncBuiltinESMExports();
    if (phase === "restoring") assert.equal((await restoreChatBatch([crashId], store)).ompRestored.length, 1);
    else assert.equal((await deleteChatBatch([crashId], store, async () => undefined, async () => {}))[0].status, "deleted");
  }
  process.exit(0);
}

test("a fresh engine can reopen a chat after each on-disk trash checkpoint", async t => {
  const local = await mkdtemp(join(tmpdir(), "ryoni-crash-probe-"));
  t.after(() => rm(local, { recursive: true, force: true }));
  const run = (home: string, phase: string, step = 0) => spawnSync(process.execPath,
    [fileURLToPath(import.meta.url), "trash-crash-probe", home, phase, String(step)], { timeout: 5000, encoding: "utf8" });
  for (const phase of ["moving", "restoring"]) {
    let interrupted = 0;
    for (let step = 1; step < 60; step++) {
      const home = join(local, `${phase}-${step}`), target = join(home, "actual"), linked = join(home, "linked");
      await mkdir(target, { recursive: true });
      await symlink(target, linked, "dir");
      const path = sessionFile(crashId).replace(root, linked), children = path.slice(0, -6);
      await mkdir(children, { recursive: true });
      await writeFile(path, transcript(crashId, join(linked, "garden")));
      await writeFile(join(children, "helper.jsonl"), "subagent");
      const gone = run(home, phase, step);
      if (!gone.status) break;
      assert.equal(gone.status, 77, gone.stderr);
      interrupted++;
      const recovered = run(home, "recover");
      assert.equal(recovered.status, 0, `${phase} step ${step}: ${recovered.stderr}`);
    }
    assert.ok(interrupted >= 6, `${phase} should exercise each file and manifest step`);
  }
});

test("a symlinked engine home works but a planted trash symlink is refused", async t => {
  const id = "linked-engine", before = await seed(id);
  const outside = join(scratch, "outside.jsonl");
  const saved = join(trash, id, "chat.jsonl");
  t.after(() => rm(join(trash, id), { recursive: true, force: true }));
  await createRyoniChat(id, { harness: "ryoni" });
  await ompChats(true);
  const paths = await roots();
  await deleteStoredChat(await findOmpChat(id), paths, {});
  await restoreStoredChat(id);
  assert.equal(await readFile(sessionFile(id), "utf8"), before);
  await deleteStoredChat(await findOmpChat(id), paths, {});
  await rename(saved, outside);
  await symlink(outside, saved);
  await assert.rejects(restoreStoredChat(id), /verify this trash manifest/i);
  await assert.rejects(purgeStoredChat(id), /verify this trash manifest|needs attention/i);
  assert.equal(await readFile(outside, "utf8"), before);
  await rm(saved);
  await rename(outside, saved);
  await purgeStoredChat(id);
  assert.ok(await gone(saved));
});

test("trash ids retry after one EIO and after a hidden index fallback", async t => {
  const id = "hidden-after-error", index = join(root, "hidden-chats.json");
  const hidden = JSON.parse(await readFile(index, "utf8").catch(() => "[]"));
  const readdir = fs.readdir;
  const read = fs.readFile;
  await seed("force-trash-cache-reset");
  await createRyoniChat("force-trash-cache-reset", { harness: "ryoni" });
  await ompChats(true);
  const entry = await findOmpChat("force-trash-cache-reset");
  t.after(async () => {
    fs.readdir = readdir;
    fs.readFile = read;
    syncBuiltinESMExports();
    await writeFile(index, JSON.stringify(hidden));
    await restoreStoredChat(entry.id);
  });
  await deleteStoredChat(entry, await roots(), {});
  let fail = true;
  fs.readdir = ((path, options) => {
    if (path === trash && fail) { fail = false; return Promise.reject(Object.assign(new Error("injected readdir EIO"), { code: "EIO" })); }
    return readdir(path, options);
  }) as typeof fs.readdir;
  fs.readFile = ((path, options) => path === index && fail ? Promise.reject(new Error("injected read error")) : read(path, options)) as typeof fs.readFile;
  syncBuiltinESMExports();
  await assert.rejects(trashedChatIds(), /injected readdir EIO/);
  fs.readdir = readdir;
  syncBuiltinESMExports();
  await writeFile(index, JSON.stringify([...hidden, id]));
  fail = true;
  assert.equal((await trashedChatIds()).has(id), false, "a read failure uses the last known hidden set");
  fail = false;
  assert.ok((await trashedChatIds()).has(id), "the next call re-reads the hidden index");
});

test("startup recovers an interrupted delete and restore at each journal step", async () => {
  for (const phase of ["moving", "restoring"] as const) {
    for (const step of ["directory", "temporary", "planned", "transcript", "children", "records"]) {
      const id = `${phase}-${step}`, content = await seed(id), path = sessionFile(id), dir = join(trash, id);
      const children = path.replace(/\.jsonl$/, "");
      const journal = join(dir, "manifest.json");
      await mkdir(children);
      await writeFile(join(children, "helper.jsonl"), "the subagent data");
      const item = async (name: string, from: string) => {
        const st = await lstat(from);
        return { name, from, object: `${st.dev}:${st.ino}` };
      };
      const planned = [await item("chat.jsonl", path), await item("children", children)];
      const value = { id, phase, title: "Garden", cwd: join(root, "garden"), own: true, deletedAt: Date.now(),
        record: { harness: "ryoni", origin: "ryoni", used: 1 }, data: { draft: id }, planned, moved: phase === "restoring" ? planned : [] };
      await mkdir(dir, { recursive: true });
      if (step === "temporary") await writeFile(`${journal}.12345678-1234-1234-1234-123456789012.new`, JSON.stringify(value));
      if (step !== "directory" && step !== "temporary") {
        await writeFile(journal, JSON.stringify(value));
        if (phase === "moving" ? step !== "planned" : step === "planned") await rename(path, join(dir, "chat.jsonl"));
        if (phase === "moving" ? step === "children" || step === "records" : step !== "records") await rename(children, join(dir, "children"));
        if (phase === "restoring" && step === "children") await mkdir(children);
      }
      await recoverChatTrash?.(await openStore());
      assert.ok(await listed(id), `${id} must not stay hidden after restart`);
      assert.equal(await readFile(path, "utf8"), content);
      assert.equal(await readFile(join(children, "helper.jsonl"), "utf8"), "the subagent data");
      assert.ok(await gone(dir));
      if (step !== "directory" && step !== "temporary") assert.equal((await openStore()).read().workspace.ompDrafts?.[id], id);
    }
  }
});

test("trash work stays busy across the full request and shutdown drains it", async () => {
  const gate = Promise.withResolvers<void>();
  const running = trackChatTrash(async () => { await gate.promise; });
  try {
    assert.equal(chatTrashBusy(), true);
    let finished = false;
    const drained = waitForChatTrash().then(() => { finished = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(finished, false, "stop must wait for in-flight trash work");
    gate.resolve();
    await drained;
    assert.equal(chatTrashBusy(), false);
  } finally { gate.resolve(); await running; }
});

test("Show files opens only the verified chat trash directory", async t => {
  const dir = join(trash, "open-trash"), other = join(trash, "linked-trash");
  const opener = join(root, "xdg-open"), log = join(root, "opened-folder");
  await mkdir(dir, { recursive: true });
  t.after(async () => { for (const path of [dir, other, opener, log]) await rm(path, { recursive: true, force: true }); });
  await symlink(scratch, other, "dir");
  await writeFile(join(dir, "manifest.json"), "unreadable journal");
  await writeFile(opener, '#!/bin/sh\nprintf "%s" "$1" > "$HOME/opened-folder"\n', { mode: 0o700 });
  await assert.rejects(showTrashFiles("linked-trash"), /verify this trash manifest/i);
  assert.ok(await gone(log));
  await showTrashFiles("open-trash");
  assert.equal(await readFile(log, "utf8"), join(actual, "chat-trash", "open-trash"));
});

test("an untitled saved chat is named by its first message", async () => {
  const id = "untitled-chat";
  const text = await seed(id);
  await writeFile(sessionFile(id), text + JSON.stringify({ type: "session_info", name: "New conversation" }) + "\n");
  await ompChats(true);
  const entry = await findOmpChat(id);
  assert.equal(entry.title, "Plan the garden beds");
});

test("a chat that is still running says why it cannot be deleted", () => {
  assert.equal(deleteBlocker(undefined), undefined);
  assert.equal(deleteBlocker({ working: false, attention: false }), undefined);
  assert.match(deleteBlocker({ working: true })!, /stop this conversation/i);
  assert.match(deleteBlocker({ attention: true })!, /answer what this conversation/i);
  assert.match(deleteBlocker({ working: true, attention: true })!, /stop this conversation/i, "stopping comes first");
});

test("a Ryoni chat moves to the trash and comes back with its file intact", async t => {
  const mine = "own-round-trip";
  const before = await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  t.after(() => rm(trash, { recursive: true, force: true }));
  assert.ok(await listed(mine), "the chat starts in the list");

  const removed = await deleteStoredChat(await findOmpChat(mine), await roots(), { draft: "ask about soil", state: { settledAt: 5 } });
  assert.equal(removed.own, true, "Ryoni wrote this chat, so it moves Ryoni's own data");
  assert.ok((await trashedChatIds()).has(mine));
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
  const mine = "own-switched";
  await seed(mine);
  t.after(() => rm(trash, { recursive: true, force: true }));
  await createRyoniChat(mine, { harness: "ryoni" });
  await updateChatHarness(mine, { harness: "omp" });
  assert.equal(chatHarness(mine)?.origin, "ryoni", "switching harness never rewrites who wrote the chat");
  await ompChats(true);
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

  const all = await roots();
  for (const id of ["../evil", "..", "a/b", "", "no", `${"x".repeat(200)}`, ".hidden", "11111111-2222-4333-8444-555555555555/.."]) {
    await assert.rejects(async () => deleteStoredChat({ ...entry, id }, all, {}), /chat is unavailable/i, `${id} is not a chat id`);
  }
});

test("subagent folders and Ryoni's own harness copies go to the trash with the chat", async t => {
  const mine = "own-with-subagents";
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
  await ompChats(true);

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
  const mine = "own-expired";
  await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  t.after(() => rm(trash, { recursive: true, force: true }));
  await ompChats(true);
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

test("deleting now removes Ryoni's leftovers without touching another agent's data", async t => {
  const theirs = "foreign-native", adopted = "foreign-sharing";
  await seed(theirs);
  const native = join(root, "harness", "ryoni", "sessions", "hidden.jsonl");
  const other = join(root, "external-session.jsonl");
  const shared = join(root, "harness", "ryoni", "sessions", "shared.jsonl");
  await mkdir(join(native, ".."), { recursive: true });
  await writeFile(native, "Ryoni's native copy");
  await writeFile(other, "another agent's native copy");
  await writeFile(shared, "another chat references this copy");
  await updateChatHarness(adopted, { native: { pi: { id: adopted, file: shared, upTo: null } } });
  await updateChatHarness(theirs, { harness: "ryoni", native: {
    ryoni: { id: theirs, file: native, upTo: null }, claude: { id: theirs, file: other, upTo: null }, pi: { id: adopted, file: shared, upTo: null },
  } });
  t.after(() => rm(trash, { recursive: true, force: true }));
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(theirs), await roots(), {});
  assert.ok(await exists(native), "hiding leaves the native file alone until Delete now");
  assert.equal((await deletedChats()).length, 1);
  await purgeStoredChat(theirs);
  assert.deepEqual(await deletedChats(), []);
  assert.ok(await gone(join(trash, theirs)), "the kept record is gone");
  assert.ok(await gone(native), "only Ryoni's native copy is removed");
  assert.equal(chatHarness(theirs), undefined, "the harness record is removed");
  assert.equal(await readFile(other, "utf8"), "another agent's native copy");
  assert.equal(await readFile(shared, "utf8"), "another chat references this copy", "shared references are not this chat's leftovers");
  assert.equal(await readFile(sessionFile(theirs), "utf8"), transcript(theirs), "the agent's own file was never at risk");
  assert.equal(await listed(theirs), false, "a chat the owner deleted stays out of the list after the purge");
  assert.ok((await trashedChatIds()).has(theirs), "the hiding outlives the kept data");
});

test("repeated and overlapping deletes cannot replace the first transcript", async () => {
  const mine = "own-overlap";
  const before = await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  await ompChats(true);
  const entry = await findOmpChat(mine), paths = await roots();
  const attempts = await Promise.allSettled([deleteStoredChat(entry, paths, {}), deleteStoredChat(entry, paths, {})]);
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  try {
    await assert.rejects(deleteStoredChat(entry, paths, {}), /already|trash/i, "a retry must not replace a trash folder");
    assert.equal(await readFile(join(trash, mine, "chat.jsonl"), "utf8"), before);
  } finally {
    if (await kept(mine)) await restoreStoredChat(mine).catch(() => undefined);
  }
});

test("a failed second move rolls the transcript back", { skip: process.getuid?.() === 0 }, async t => {
  t.after(() => rm(trash, { recursive: true, force: true }));
  const mine = "own-rollback", before = await seed(mine);
  const folder = join(root, "harness", "ryoni", "read-only");
  const native = join(folder, "session.jsonl");
  await mkdir(folder, { recursive: true });
  await writeFile(native, "native transcript");
  await createRyoniChat(mine, { harness: "ryoni", native: { ryoni: { id: mine, file: native, upTo: null } } });
  await ompChats(true);
  await chmod(folder, 0o500);
  try { await assert.rejects(deleteStoredChat(await findOmpChat(mine), await roots(), {})); }
  finally { await chmod(folder, 0o700); }
  assert.equal(await readFile(sessionFile(mine), "utf8"), before, "first move is rolled back");
  assert.equal(await readFile(native, "utf8"), "native transcript");
});

test("restore keeps both transcripts when the original path was recreated", async () => {
  const mine = "own-recreated";
  const before = await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(mine), await roots(), {});
  await writeFile(sessionFile(mine), "a late terminal write\n");
  await assert.rejects(restoreStoredChat(mine), /already exists/i, "a conflict must not report success");
  assert.equal(await readFile(sessionFile(mine), "utf8"), "a late terminal write\n");
  assert.equal(await readFile(join(trash, mine, "chat.jsonl"), "utf8"), before);
  await rm(sessionFile(mine));
  await restoreStoredChat(mine);
  assert.equal(await readFile(sessionFile(mine), "utf8"), before);
});

test("a legacy trash entry with uncertain ownership is marked for recovery", async () => {
  const id = "legacy-trash";
  const original = await seed(id);
  await mkdir(join(trash, id), { recursive: true });
  await rename(sessionFile(id), join(trash, id, "chat.jsonl"));
  await writeFile(join(trash, id, "manifest.json"), JSON.stringify({ id, own: true, title: "Adopted conversation", cwd: join(root, "garden"),
    deletedAt: Date.now() - 40 * 86_400_000, moved: [{ name: "chat.jsonl", from: sessionFile(id) }], record: { harness: "claude", used: 1 } }));
  assert.equal((await deletedChats()).find(row => row.id === id)?.attention, true, "an older move does not prove Ryoni wrote the file");
  await restoreStoredChat(id);
  assert.equal(await readFile(sessionFile(id), "utf8"), original);
});

test("restore does not mistake a recreated path for a missing trash transcript", async () => {
  const id = "missing-transcript";
  const before = await seed(id);
  await createRyoniChat(id, { harness: "ryoni" });
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(id), await roots(), { draft: "still recoverable" });
  const copy = join(trash, id, "chat.jsonl");
  const saved = join(root, "retained-copy.jsonl");
  await rename(copy, saved);
  await writeFile(sessionFile(id), "new file, not the restored transcript\n");
  await assert.rejects(restoreStoredChat(id), /missing/i, "restore needs proof that the moved file came back");
  assert.ok(await kept(id), "records are kept with an incomplete restore");
  await rename(saved, copy);
  await rm(sessionFile(id));
  assert.equal((await restoreStoredChat(id))?.data.draft, "still recoverable");
  assert.equal(await readFile(sessionFile(id), "utf8"), before);
});

test("a conflicted restore explains the conflict and can purge verified trash only", async () => {
  const id = "conflicting-file", before = await seed(id);
  await createRyoniChat(id, { harness: "ryoni" });
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(id), await roots(), {});
  await writeFile(sessionFile(id), "new file");
  await assert.rejects(restoreStoredChat(id), /already exists/);
  const manifest = join(trash, id, "manifest.json");
  await writeFile(manifest, JSON.stringify({ ...JSON.parse((await kept(id))!), deletedAt: Date.now() - 31 * 86_400_000 }));
  const row = (await deletedChats()).find(row => row.id === id)!;
  assert.match(row.attentionReason ?? "", /restoring would replace it/i);
  assert.equal(row.canPurge, true);
  assert.equal(await readFile(join(trash, id, "chat.jsonl"), "utf8"), before, "the sweep skips attention rows");
  await purgeStoredChat(id);
  assert.equal(await readFile(sessionFile(id), "utf8"), "new file");
  assert.ok(await gone(join(trash, id)));
});

test("the sweep removes a hidden chat's unshared native copy and record", async () => {
  const id = "hidden-expired", before = await seed(id);
  const native = join(root, "harness", "ryoni", "hidden-expired.jsonl");
  await mkdir(join(native, ".."), { recursive: true });
  await writeFile(native, "native transcript");
  await updateChatHarness(id, { native: { ryoni: { id, file: native, upTo: null } } });
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(id), await roots(), {});
  await writeFile(join(trash, id, "manifest.json"), JSON.stringify({ ...JSON.parse((await kept(id))!), deletedAt: Date.now() - 31 * 86_400_000 }));
  assert.equal((await deletedChats()).some(row => row.id === id), false);
  assert.ok(await gone(native), "the sweep must remove the native copy");
  assert.equal(chatHarness(id), undefined);
  assert.equal(await readFile(sessionFile(id), "utf8"), before);
  assert.equal(await listed(id), false);

});

test("unreadable and invalid journals stay visible and cannot be purged", async () => {
  const id = "missing-manifest";
  const dir = join(trash, id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "chat.jsonl"), transcript(id));
  assert.equal((await deletedChats()).find(row => row.id === id)?.attention, true, "manifestless data is visible");
  await assert.rejects(purgeStoredChat(id), /restore|attention/i);
  await restoreStoredChat(id);
  assert.ok(await listed(id), "the recovered file is listed");
});

test("manifest validation retains the transcript when a destination is outside the chat roots", async () => {
  const mine = "own-bad-destination";
  await seed(mine);
  await createRyoniChat(mine, { harness: "ryoni" });
  await ompChats(true);
  await deleteStoredChat(await findOmpChat(mine), await roots(), {});
  const manifest = join(trash, mine, "manifest.json");
  const original = await readFile(manifest, "utf8");
  const value = JSON.parse(original);
  const destination = join(root, "not-a-session.jsonl");
  for (const item of [{ name: "chat.jsonl", from: destination }, { name: "unknown.jsonl", from: sessionFile(mine) }]) {
    await writeFile(manifest, JSON.stringify({ ...value, planned: [item], moved: [item] }));
    await assert.rejects(restoreStoredChat(mine), /manifest/i, "an invalid manifest is refused intact");
    assert.ok(await gone(destination));
    assert.equal(await readFile(join(trash, mine, "chat.jsonl"), "utf8"), transcript(mine));
  }
  await writeFile(manifest, original);
  await restoreStoredChat(mine);
});

test("restore keeps its journal if workspace records cannot be reapplied", async () => {
  const mine = "own-workspace-retry";
  await createRyoniChat(mine, { harness: "ryoni" });
  const before = await seed(mine);
  await ompChats(true);
  const draft = "only in the journal";
  await deleteStoredChat(await findOmpChat(mine), await roots(), { draft });
  await assert.rejects(restoreStoredChat(mine, async () => { throw new Error("workspace write failed"); }), /workspace write failed/);
  assert.equal(JSON.parse((await kept(mine))!).data.draft, draft, "the draft remains recoverable");
  assert.equal((await deletedChats()).find(row => row.id === mine)?.attention, true);
  const restored = await restoreStoredChat(mine);
  assert.equal(restored?.data.draft, draft);
  assert.equal(await readFile(sessionFile(mine), "utf8"), before);
});

test("bulk delete reports earlier success and rechecks activity after closing", async () => {
  const ready = "ready-chat", running = "running-chat", waiting = "waiting-chat";
  for (const id of [ready, running, waiting]) await seed(id);
  await ompChats(true);
  const store = await openStore();
  let becameBusy = false;
  const results = await deleteChatBatch([ready, running, waiting], store, async id =>
    id === running ? { working: true } : id === waiting && becameBusy ? { attention: true } : undefined,
  async id => { if (id === waiting) becameBusy = true; });
  assert.deepEqual(results.map(row => [row.id, row.status]), [[ready, "hidden"], [running, "blocked"], [waiting, "blocked"]]);
  assert.equal(await listed(ready), false);
  assert.ok(await listed(running));
  assert.ok(await listed(waiting));
  await restoreStoredChat(ready);
});

test("a workspace write during delete survives and a send cannot reopen the chat", async () => {
  const id = "deleting-chat";
  await seed(id);
  await createRyoniChat(id, { harness: "ryoni" });
  await ompChats(true);
  const store = await openStore();
  await store.write(({ workspace }) => ({ result: undefined, workspace: { ...workspace, ompDrafts: { [id]: "keep in trash" } } }));
  let sentDuringClose = false;
  const result = await deleteChatBatch([id], {
    read: store.read,
    async write(change) {
      assert.equal(await readFile(join(trash, id, "chat.jsonl"), "utf8"), transcript(id), "files moved before the workspace write");
      assert.equal((await ompChatRequest({ op: "omp-chat", chatId: id })).ompChat, undefined, "an in-flight read does not report the chat missing");
      await store.write(({ workspace }) => ({ result: undefined, workspace: {
        ...workspace, ompDrafts: { ...workspace.ompDrafts, [mine]: "landed during delete", [id]: "latest draft in the deleted chat" },
      } }));
      return store.write(change);
    },
  }, async () => undefined, async () => {
    await assert.rejects(ompChatRequest({ op: "omp-send", chatId: id, text: "Do not start" }), /being deleted/i);
    sentDuringClose = true;
  });
  assert.ok(sentDuringClose);
  assert.equal(result[0].status, "deleted");
  assert.deepEqual(store.read().workspace.ompDrafts, { [mine]: "landed during delete" });
  assert.equal((await restoreStoredChat(id))?.data.draft, "latest draft in the deleted chat");
});

test("concurrent hidden updates both persist", async () => {
  const a = "hidden-first", b = "hidden-second";
  await seed(a);
  await seed(b);
  await ompChats(true);
  const first = await findOmpChat(a), second = await findOmpChat(b), paths = await roots();
  await Promise.all([deleteStoredChat(first, paths, {}), deleteStoredChat(second, paths, {})]);
  await purgeStoredChat(a);
  await purgeStoredChat(b);
  assert.equal(await listed(a), false, "the first hidden chat stays hidden after purge");
  assert.equal(await listed(b), false);
});

test("a corrupt hidden index is never overwritten", async () => {
  const id = "cannot-hide", index = join(root, "hidden-chats.json");
  await seed(id);
  await ompChats(true);
  const entry = await findOmpChat(id), paths = await roots();
  const valid = await readFile(index, "utf8").catch(error => { if (error.code !== "ENOENT") throw error; return "[]"; });
  await writeFile(index, "not readable JSON");
  try {
    await assert.rejects(deleteStoredChat(entry, paths, {}), /hidden/i, "do not write after a parse failure");
    assert.equal(await readFile(index, "utf8"), "not readable JSON");
  } finally { await writeFile(index, valid); }
});

test("the hidden index prunes only a verified missing file, not the oldest chat", async () => {
  const index = join(root, "hidden-chats.json"), oldest = "oldest-hidden", added = "add-to-hidden-index";
  const missingId = "known-missing";
  await seed(oldest);
  await seed(added);
  await ompChats(true);
  const entry = await findOmpChat(added);
  const previous = await readFile(index, "utf8").catch(error => { if (error.code !== "ENOENT") throw error; return "[]"; });
  await writeFile(index, JSON.stringify([oldest, ...Array.from({ length: 10_000 }, (_, i) => `legacy-${i}`),
    { id: missingId, path: sessionFile(missingId) }]));
  try {
    await deleteStoredChat(entry, await roots(), {});
    const hidden = await trashedChatIds();
    assert.ok(hidden.has(oldest), "a chat that still exists stays hidden at the cap");
    assert.ok(hidden.has(added));
    assert.equal(hidden.has(missingId), false, "the known missing file is pruned");
    await restoreStoredChat(added);
  } finally { await writeFile(index, previous); }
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
