import { controllerBotId, replaceById, type Workspace } from "../../desktop/src/model";
import { cleanupOptions, teamInUse, type TeamGoal, type WorkerTeam } from "../../desktop/src/team-api";
import { OmpError } from "./harness/omp/client";

export function cleanupDelay(value: number) {
  if (!cleanupOptions.includes(value)) throw new OmpError("Choose a valid team cleanup interval.");
  return value;
}

export function getTeam(ws: Workspace, id: string) {
  const team = ws.teams?.find(row => row.id === id);
  if (!team) throw new OmpError("This team no longer exists.");
  return team;
}

export function keepTeam(ws: Workspace, id: string) {
  const team = getTeam(ws, id);
  return { workspace: { ...ws, teams: replaceById(ws.teams!, { ...team, deleteAt: undefined, cleanupMinutes: 0 }) },
    result: { teamId: id } };
}

function removeRoom(ws: Workspace, team: WorkerTeam): Workspace {
  const { id, name, posts, members } = team;
  const keepHistory = ws.goals?.some(goal => goal.teamId === id || goal.researchTeamId === id);
  return { ...ws, teams: ws.teams!.filter(t => t.id !== id),
    archivedRooms: keepHistory ? [...ws.archivedRooms ?? [], { id, name, posts, members }] : ws.archivedRooms };
}

export function deleteTeam(ws: Workspace, id: string, managerTurn?: string) {
  const team = getTeam(ws, id);
  if (teamInUse(ws, id)) throw new OmpError("Finish or cancel this team’s open goals before deleting it.");
  const closingHere = managerTurn && team.current?.id === managerTurn && team.current.botId === controllerBotId &&
    team.current.kind === "chat" && team.replies.length === 1;
  if (!closingHere && (team.current || team.replies.length)) throw new OmpError("Wait for this team’s replies before deleting it.");
  // Let Controller post the final reply before retiring its own room.
  const workspace = closingHere ? { ...ws, teams: replaceById(ws.teams!, { ...team, deleteAt: Date.now() }) } : removeRoom(ws, team);
  return { workspace, result: { teamId: id } };
}

export function scheduleCleanup(ws: Workspace, goal: TeamGoal): Workspace {
  if (goal.status !== "done" || !goal.completedAt) return ws;
  const at = goal.completedAt;
  return { ...ws, teams: ws.teams?.map(team => {
    if (!team.cleanupMinutes || (team.id !== goal.teamId && team.id !== goal.researchTeamId) || teamInUse(ws, team.id)) return team;
    return { ...team, deleteAt: at + team.cleanupMinutes * 60000 };
  }) };
}

export function expireTeams(ws: Workspace, now = Date.now()) {
  let next = ws;
  for (const team of ws.teams ?? []) {
    if (team.deleteAt && team.deleteAt <= now && !team.current && !team.replies.length && !teamInUse(ws, team.id)) {
      next = removeRoom(next, team);
    }
  }
  return next;
}
