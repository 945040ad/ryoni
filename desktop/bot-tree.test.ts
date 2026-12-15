import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { botCharacters, characterIds, characterOf, nextCharacters, readCharacter } from "./src/bot-characters";
import { initialWorkspace } from "./test-workspace";
import { botSchedules, botTeams } from "./src/lib/bot-groups";
import { controllerWidth, deskKey, layoutCanvas, routePath, type DeskSize, type Point } from "./src/lib/canvas-layout";
import { controllerBotId, newRoutine, newTask } from "./src/model";
import { saveTeam } from "../engine/src/worker-teams";

const views = [{ width: 486, height: 420 }, { width: 1126, height: 626 }, { width: 1854, height: 1016 }];
const sizes: DeskSize[] = ["idle", "open", "ask"];
const staff = (counts: number[], size = (n: number) => sizes[n % 3]) => counts.map((count, t) => ({ id: `t${t}`, desks: Array.from({ length: count }, (_, n) => ({ id: `b${n}`, size: size(n + t) })) }));
/** True when an upright or level piece of line runs through the inside of a box. */
const crosses = (a: Point, b: Point, box: Point & { width: number; height: number }) =>
  Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height;

test("Desks never overlap and no line runs through one, from one bot to sixty", () => {
  for (const view of views) for (const counts of [[], [1], [3], [5, 4, 3], [12], [1, 24, 2, 7], [20, 15, 15, 10]]) {
    const teams = staff(counts), layout = layoutCanvas(teams, 340, view);
    const boxes = [...Object.values(layout.desks), { x: 0, y: 0, width: controllerWidth, height: 340 }];
    assert.equal(boxes.length, counts.reduce((sum, count) => sum + count, 1));
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= layout.x && a.y >= layout.y && a.x + a.width <= layout.x + layout.width && a.y + a.height <= layout.y + layout.height);
      for (const b of boxes.slice(0, i)) assert.ok(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height);
    }
    for (const { route } of Object.values(layout.teams)) for (const [i, point] of route.slice(1).entries()) {
      assert.ok(point.x === route[i].x || point.y === route[i].y);
      for (const box of boxes) assert.ok(!crosses(route[i], point, box));
    }
  }
});

test("A bot that starts working keeps its column, and a moved team stays where it was put", () => {
  const quiet = layoutCanvas(staff([9, 4], () => "idle"), 64, views[1]), busy = layoutCanvas(staff([9, 4], n => n === 2 ? "ask" : "idle"), 64, views[1]);
  for (const [id, desk] of Object.entries(quiet.desks)) assert.equal(busy.desks[id].x, desk.x);
  const moved = layoutCanvas(staff([9, 4]), 64, views[1], { t1: { x: -600, y: 240 } });
  assert.equal(moved.desks[deskKey("t1", "b0")].x, -600);
  assert.equal(moved.x, -600);
  assert.deepEqual(moved.teams.t0, layoutCanvas(staff([9, 4]), 64, views[1]).teams.t0);
  assert.match(routePath(moved.teams.t1.route), /^M336 32L[^N]*$/);
  assert.ok(!routePath(moved.teams.t1.route, 10, true).includes("Q"));
});

test("Both worker creation paths can draw from a complete set of distinct portraits", () => {
  const ws = initialWorkspace();
  const manager = ws.bots.find(b => b.id === controllerBotId)!;
  assert.equal(characterOf(manager), "crown");
  const saved = { id: "saved", name: "Original" };
  const renamed = { ...saved, name: "Renamed" };
  assert.equal(characterOf(saved), characterOf(renamed));
  assert.equal(readCharacter("golden-hour"), "crown");
  assert.equal(readCharacter("toString"), undefined);
  assert.equal(characterOf({ id: manager.id, character: "mug" }), "mug");
  const used = new Set(ws.bots.map(characterOf));
  const next = nextCharacters(ws.bots, 3);
  assert.equal(new Set(next).size, 3);
  assert.ok(next.every(id => !used.has(id)));
  const full = characterIds.map(character => ({ id: character, character }));
  assert.notEqual(nextCharacters(full)[0], "crown");
  assert.notEqual(nextCharacters([...full, { id: "extra", character: "cloud" }])[0], "cloud");
});

test("Each pet has unique art and a name that maps back to its saved Kit character", () => {
  assert.equal(characterIds.length, 24);
  assert.equal(botCharacters[characterOf({ id: controllerBotId })].name, "Aka Oni");
  assert.equal(readCharacter("Nekomata"), "cat");
  assert.equal(readCharacter("Yūrei"), "ghost");
  const portraits = new Set<string>();
  for (const id of characterIds) {
    assert.equal(readCharacter(id), id);
    assert.equal(readCharacter(botCharacters[id].name), id);
    const file = readFileSync(`src/assets/team/portraits/${id}.webp`);
    assert.equal(file.toString("ascii", 8, 12), "WEBP");
    portraits.add(file.toString("base64"));
  }
  assert.equal(portraits.size, characterIds.length);
});

test("Every bot has one place: its teams, or the group for the rest", () => {
  const ws = initialWorkspace();
  assert.deepEqual(botTeams(ws).map(team => team.title), ["Bots"]);
  const daily = { ...newTask("demo:memory"), title: "Check memory", status: "done" as const };
  const storage = { ...newTask("demo:disk"), title: "Check space" };
  const disabled = { ...newTask("demo:updates"), title: "Update", status: "canceled" as const };
  ws.tasks.push(daily, storage, disabled);
  ws.routines.push(
    { ...newRoutine(daily.botId, daily.id), paused: true },
    { ...newRoutine(daily.botId, daily.id), nextAt: 20 },
    { ...newRoutine(daily.botId, daily.id), completed: true },
    { ...newRoutine(storage.botId, storage.id), nextAt: 30 },
    newRoutine(disabled.botId, disabled.id),
  );
  const schedules = botSchedules(ws, {
    "demo:focus": { unit: "focus.timer", title: "Focus", active: true, nextAt: 10 },
    "demo:updates": { unit: "update.timer", title: "Update", active: false },
  });
  assert.deepEqual(schedules.map(s => s.title), ["Focus", "Check memory", "Check space", "Check memory", "Update"]);
  const ops = saveTeam(ws, { op: "team-save", name: "Ops", members: ["demo:focus", "demo:memory"].map(botId => ({ botId, research: false })) }).workspace;
  const shared = saveTeam(ops, { op: "team-save", name: "QA", members: ["demo:focus", "demo:updates"].map(botId => ({ botId, research: false })) }).workspace;
  const [first, second, rest] = botTeams(shared);
  assert.deepEqual([first.title, second.title, rest.title], ["Ops", "QA", "On their own"]);
  assert.ok(first.botIds.includes("demo:focus") && second.botIds.includes("demo:focus") && !rest.botIds.includes("demo:focus"));
  assert.equal(new Set([first, second, rest].flatMap(team => team.botIds)).size, shared.bots.length - 1);
  assert.ok(![first, second, rest].some(team => team.botIds.includes(controllerBotId)));
});
