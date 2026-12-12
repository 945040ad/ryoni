import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { characterIds, characterOf, nextCharacters, readCharacter } from "./src/bot-characters";
import { initialWorkspace } from "./test-workspace";
import { botGroups, botSchedules } from "./src/lib/bot-groups";
import { layoutTree, memberBottom } from "./src/lib/bot-tree";
import { controllerBotId, newRoutine, newTask } from "./src/model";
import { createGoal } from "../engine/src/team-goals";
import { saveTeam } from "../engine/src/worker-teams";

const viewports = [[366, 256], [486, 267], [586, 497], [886, 577], [1126, 626], [1316, 666], [1854, 1016]];

function checkLayout(count: number, width: number, height: number, groups?: number[]) {
  const chart = layoutTree(count, width, height, groups);
  assert.equal(chart.slots.length, count);
  assert.ok(chart.fit > 0 && chart.fit <= chart.initial);
  assert.ok(chart.width * chart.initial <= width && chart.height * chart.fit <= height);
  assert.ok(chart.manager.width <= chart.width);
  const ports = new Set<number>();
  const tracks = new Set<number>();
  const lanes = new Set<number>();
  for (const [i, item] of chart.slots.entries()) {
    assert.ok(item.x >= 0 && item.x + item.width <= chart.width + .001 && item.y > chart.rootY);
    assert.ok(item.y + item.height <= chart.height);
    const [port, rootY, track, lane, end, x] = item.path.slice(1).split(/[ HV]/).map(Number);
    assert.ok(Math.abs(port - chart.center) < chart.manager.width / 2);
    assert.equal(rootY, chart.rootY);
    assert.ok(rootY < track && chart.slots.every(other => track < other.y));
    assert.ok(lane > 0 && lane < item.x);
    assert.equal(end, item.y + item.height / 2);
    assert.equal(x, item.x);
    ports.add(port);
    tracks.add(track);
    lanes.add(lane);
    assert.ok(chart.slots.every(other => other.y > end || lane < other.x || lane > other.x + other.width));
    if (groups) assert.equal(memberBottom(item, groups[i] - 1), item.y + item.height);
    for (const prior of chart.slots.slice(0, i)) {
      assert.ok(item.x >= prior.x + prior.width || prior.x >= item.x + item.width || item.y >= prior.y + prior.height);
    }
  }
  assert.equal(ports.size, count);
  assert.equal(tracks.size, count);
  assert.equal(lanes.size, count);
}

test("Controller stays centered over disjoint worker rows with a clear path to every leaf", () => {
  for (const [width, height] of viewports) {
    for (let count = 0; count <= 64; count++) checkLayout(count, width, height);
  }
});

test("Group branches fit across wide and stacked layouts, including shared workers", () => {
  for (const [width, height] of viewports) {
    for (const groups of [[0], [3], [3, 6], [3, 6, 2], [2, 5, 9], [0, 3, 0, 2], [24, 1, 4, 8, 2, 7, 3, 3]]) {
      checkLayout(groups.length, width, height, groups);
    }
  }
  const team = layoutTree(2, 1316, 666, [3, 6]);
  assert.deepEqual(team.slots.map(s => s.columns), [1, 2]);
  assert.equal(team.initial, team.fit);
  const mixed = layoutTree(2, 1170, 620, [1, 3]);
  assert.equal(mixed.slots[0].columns, 1);
  assert.ok(mixed.slots[0].width < mixed.manager.width);
});

test("A trailing automation branch shares a row across the available space", () => {
  const sizes = [3, 6, 2];
  checkLayout(3, 895, 1010, sizes);
  const { slots: [team, workers, schedules] } = layoutTree(3, 895, 1010, sizes);
  assert.equal(schedules.x, team.x);
  assert.equal(schedules.x + schedules.width, workers.x + workers.width);
  assert.ok(schedules.y > workers.y + workers.height);
  assert.equal(memberBottom(schedules, 0), memberBottom(schedules, 1));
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
  for (const id of characterIds) {
    const file = readFileSync(`src/assets/team/portraits/${id}.webp`);
    assert.equal(file.toString("ascii", 8, 12), "WEBP");
  }
});

test("Automation-only workers move to their own branch, preserving mixed work and explicit team membership", () => {
  const ws = initialWorkspace();
  assert.deepEqual(botGroups(ws, "teams").map(g => g.kind), ["independent"]);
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
  const [free, automated] = botGroups(ws, "teams", schedules);
  assert.deepEqual(free.rows.map(r => r.botId), ["demo:disk"]);
  assert.equal(automated.kind, "automation");
  assert.deepEqual(automated.rows.map(r => r.botId), ["demo:focus", "demo:memory", "demo:updates"]);
  assert.equal(automated.rows[1].schedule?.nextAt, 20);
  const [direct, recurring] = botGroups(ws, "tasks", schedules);
  assert.deepEqual(direct.rows.map(r => r.task?.id), ["downloads-pass"]);
  assert.deepEqual(recurring.rows.map(r => r.schedule), schedules);
  const result = saveTeam(ws, { op: "team-save", name: "Ops", members: ["demo:focus", "demo:memory"].map(botId => ({ botId, research: false })) });
  const branches = botGroups(result.workspace, "teams", schedules);
  assert.deepEqual(branches.find(g => g.kind === "automation")?.rows.map(r => r.botId), ["demo:updates"]);
});

test("Saved membership and an active goal’s original participants remain separate", () => {
  const team = saveTeam(initialWorkspace(), { op: "team-save", name: "Release",
    members: ["demo:disk", "demo:memory", "demo:updates"].map(botId => ({ botId, research: botId === "demo:updates" })) });
  const staff = team.workspace.teams[0].members;
  const others = [staff[0], { botId: "demo:focus", research: true }];
  const shared = saveTeam(team.workspace, { op: "team-save", name: "QA", members: others });
  const branches = botGroups(shared.workspace, "teams");
  assert.equal(branches.filter(g => g.rows.some(r => r.botId === staff[0].botId)).length, 2);
  assert.ok(!branches.some(g => g.rows.some(r => r.botId === controllerBotId)));
  assert.equal(new Set(branches.flatMap(g => g.rows.map(r => r.botId))).size, shared.workspace.bots.length - 1);
  const goal = createGoal(shared.workspace, {
    teamId: team.result.teamId, title: "Ship", brief: "Review layout", dueAt: Date.now() + 86400000,
    pace: "spread", turns: 20, reserve: 10, web: false,
  });
  const edited = saveTeam(goal.workspace, { op: "team-save", id: team.result.teamId, name: "Release", members: others });
  const [work, direct] = botGroups(edited.workspace, "tasks");
  assert.deepEqual(work.participants?.map(bot => bot.id), staff.map(member => member.botId));
  assert.equal(work.rows.length, 1);
  assert.equal(work.rows[0].task?.assignment?.goalId, goal.result.goalId);
  assert.equal(direct.kind, "direct");
  assert.equal(direct.rows[0].task?.id, "downloads-pass");
});
