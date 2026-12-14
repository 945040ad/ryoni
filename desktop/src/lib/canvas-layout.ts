export const controllerWidth = 336, deskWidth = 288, teamHeader = 40;
export const deskHeights = { idle: 56, open: 128, ask: 156 } as const;
export type DeskSize = keyof typeof deskHeights;
export interface Point { x: number; y: number }
interface Box extends Point { width: number; height: number }
export interface CanvasTeam { id: string; desks: { id: string; size: DeskSize }[] }
export interface CanvasLayout extends Box { teams: Record<string, Box & { route: Point[] }>; desks: Record<string, Box> }

const gap = 8, gutter = 64, lane = 26;
const columnsFor = (count: number) => count > 14 ? 3 : count > 5 ? 2 : 1;
const teamWidth = (count: number) => columnsFor(count) * (deskWidth + gap) - gap;
export const deskKey = (team: string, bot: string) => `${team}/${bot}`;

/** How many teams stand side by side. It counts bots and not what they do, so nothing rearranges when one starts working. */
function perRow(teams: CanvasTeam[], view: { width: number; height: number }) {
  let best = 1, score = 0;
  for (let across = 1; across <= teams.length; across++) {
    let width = 0, height = 0;
    for (let i = 0; i < teams.length; i += across) {
      const row = teams.slice(i, i + across).map(team => team.desks.length);
      width = Math.max(width, row.reduce((sum, count) => sum + teamWidth(count) + gutter, 0));
      height += Math.max(...row.map(count => teamHeader + Math.ceil(count / columnsFor(count)) * 92)) + gutter;
    }
    const scale = Math.min(1, view.width / (controllerWidth + width), view.height / height);
    if (scale > score) { best = across; score = scale; }
  }
  return best;
}

/** Controller on the left, teams to its right. Lines run only in the gutters, unless the owner put a team in the way. */
export function layoutCanvas(teams: CanvasTeam[], controllerHeight: number, view: { width: number; height: number }, moved: Record<string, Point> = {}): CanvasLayout {
  const out: CanvasLayout = { x: 0, y: 0, width: controllerWidth, height: controllerHeight, teams: {}, desks: {} };
  const across = perRow(teams, view), bus = controllerWidth + gutter / 2;
  let y = 0;
  for (let i = 0; i < teams.length; i += across) {
    let x = controllerWidth + gutter, tallest = 0;
    for (const team of teams.slice(i, i + across)) {
      const columns = columnsFor(team.desks.length), ends = Array<number>(columns).fill(0);
      const spot = moved[team.id] ?? { x, y };
      // A bot keeps its column whatever its size, so it is always found in the same place.
      team.desks.forEach(({ id, size }, index) => {
        const column = index % columns, height = deskHeights[size];
        out.desks[deskKey(team.id, id)] = { x: spot.x + column * (deskWidth + gap), y: spot.y + teamHeader + ends[column], width: deskWidth, height };
        ends[column] += height + gap;
      });
      const width = teamWidth(team.desks.length), height = teamHeader + Math.max(0, ...ends) - (team.desks.length ? gap : 0);
      const enter = spot.x + 14;
      out.teams[team.id] = { ...spot, width, height, route: [{ x: controllerWidth, y: 32 }, { x: bus, y: 32 }, { x: bus, y: spot.y - lane }, { x: enter, y: spot.y - lane }, { x: enter, y: spot.y }] };
      tallest = Math.max(tallest, height);
      x += width + gutter;
    }
    y += tallest + gutter;
  }
  const boxes = Object.values(out.teams);
  const left = Math.min(0, ...boxes.map(box => box.x)), top = Math.min(-lane, ...boxes.map(box => box.y - lane));
  return { ...out, x: left, y: top, width: Math.max(controllerWidth, ...boxes.map(box => box.x + box.width)) - left,
    height: Math.max(controllerHeight, ...boxes.map(box => box.y + box.height)) - top };
}

/** An SVG path with its corners rounded, or cut at 45° for a style that cuts its corners. */
export function routePath(points: Point[], corner = 10, cut = false) {
  return points.map((point, i) => {
    const before = points[i - 1], after = points[i + 1];
    if (!before) return `M${point.x} ${point.y}`;
    if (!after) return `L${point.x} ${point.y}`;
    const toward = (to: Point) => {
      const far = Math.abs(to.x - point.x) + Math.abs(to.y - point.y), step = Math.min(corner, far / 2);
      return far ? `${point.x + (to.x - point.x) / far * step} ${point.y + (to.y - point.y) / far * step}` : `${point.x} ${point.y}`;
    };
    return `L${toward(before)}${cut ? "L" : `Q${point.x} ${point.y} `}${toward(after)}`;
  }).join("");
}
