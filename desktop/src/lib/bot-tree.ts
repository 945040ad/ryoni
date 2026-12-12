// Adapted from Paperclip's org-chart/layout.ts (MIT, see licenses/paperclip-MIT.txt).
interface Slot {
  x: number; y: number; width: number; height: number; columns: number;
  path: string;
}
const groupHeader = 54;
const memberPitch = 108;
const gap = 28;

export function memberBottom(slot: Slot, index?: number) {
  if (index === undefined) return slot.y + slot.height;
  return slot.y + groupHeader + (1 + Math.floor(index / slot.columns)) * memberPitch;
}

// Paperclip assigns each report a distinct port, horizontal track and column lane.
// Keep the lanes in the gutters so no connection passes through another card.
function routeReportingEdges(slots: Slot[], center: number, rootY: number, managerWidth: number, levelGap: number) {
  const columns = new Map<number, Slot[]>();
  for (const child of slots) {
    const column = columns.get(child.x) ?? [];
    column.push(child);
    columns.set(child.x, column);
  }
  const lanes: { child: Slot; x: number; port: number }[] = [];
  for (const column of columns.values()) {
    column.forEach((child, row) => lanes.push({
      child, x: child.x - gap * (row + 1) / (column.length + 1), port: 0,
    }));
  }
  lanes.sort((a, b) => a.x - b.x);
  lanes.forEach((lane, index) => {
    lane.port = center - (managerWidth - gap) / 2 + (managerWidth - gap) * (index + 1) / (lanes.length + 1);
  });
  const left = lanes.filter(lane => lane.x < lane.port);
  const right = lanes.filter(lane => lane.x >= lane.port).reverse();
  const tracks = [...left, ...right];
  tracks.forEach(({ child, port, x }, index) => {
    const track = rootY + 6 + (levelGap - 12) * (index + 1) / (tracks.length + 1);
    const end = child.y + child.height / 2;
    child.path = `M${port} ${rootY}V${track}H${x}V${end}H${child.x}`;
  });
}

// Stack short branches in a common column. Give long branches extra internal
// columns before shrinking the whole chart, especially on tall displays.
function pack(sizes: number[], lanes: number, units: number, available: number, top: number, grouped: boolean) {
  const columns = Array.from({ length: lanes }, () => ({ units: 1, height: 0, indices: [] as number[] }));
  const height = (count: number, across: number) => grouped ? groupHeader + Math.ceil(count / across) * memberPitch : 122;
  const tallest = () => columns.reduce((a, b) => a.height >= b.height ? a : b);
  for (let index = 0; index < sizes.length; index++) {
    const column = columns.reduce((a, b) => a.height <= b.height ? a : b);
    column.indices.push(index);
    column.height += height(sizes[index], 1) + gap;
  }
  for (let i = lanes; grouped && i < units; i++) {
    const column = tallest();
    // A solo assignment should not stretch across a wider branch in another row.
    if (column.indices.some(index => sizes[index] > 0 && sizes[index] <= column.units)) break;
    const next = column.indices.reduce((sum, index) => sum + height(sizes[index], column.units + 1) + gap, 0);
    if (next >= column.height || column.height <= height(3, 1) + gap) break;
    column.height = next;
    column.units++;
  }
  const total = columns.reduce((sum, column) => sum + column.units, 0);
  const pitch = Math.min(grouped ? 376 : 282, Math.floor((Math.max(376, available) - gap) / total));
  const width = Math.max(376, total * pitch + gap);
  const slots: Slot[] = [];
  let x = (width - total * pitch + gap) / 2;
  for (const column of columns) {
    let y = top;
    for (const index of column.indices) {
      const h = height(sizes[index], column.units);
      slots[index] = { x, y, width: pitch * column.units - gap, height: h, columns: column.units, path: "" };
      y += h + gap;
    }
    x += column.units * pitch;
  }
  if (grouped) {
    // A trailing group can use the space below adjacent, shorter columns.
    // Its reporting line still enters from the original gutter.
    columns.forEach(({ indices }, i) => {
      const index = indices.at(-1)!;
      if (sizes[index] < 2) return;
      const last = slots[index];
      for (const next of columns.slice(i + 1)) {
        if (top + next.height > last.y || last.columns >= sizes[index]) break;
        last.width += pitch * next.units;
        last.columns += next.units;
      }
      last.height = height(sizes[index], last.columns);
    });
  }
  const depth = slots.reduce((end, slot) => Math.max(end, slot.y + slot.height), top);
  return { slots, width, height: depth };
}

export function layoutTree(count: number, width: number, height: number, groups?: number[]) {
  const available = Math.max(1, width - 28);
  const space = Math.max(1, height - 36);
  const sizes = groups ?? Array<number>(count).fill(1);
  const people = sizes.reduce((sum, n) => sum + n, 0);
  const density = Math.min(1, Math.max(0, (people - 4) / 8));
  const maxFit = 1 + .16 * density;
  const tight = space < 670;
  const manager = { width: 376, top: tight ? 48 : 60, height: tight ? 124 : 146 };
  const rootY = manager.top + manager.height;
  const levelGap = tight ? 52 : 72;
  const top = rootY + levelGap;
  const capacity = Math.max(1, Math.min(8, Math.floor((available - gap) / (groups ? 273 : 234))));
  const fitScale = (block: { width: number; height: number }) => Math.min(available / block.width, space / block.height, maxFit);
  let best = { slots: [] as Slot[], width: manager.width, height: top + 92 };
  let bestScore = -Infinity;
  for (let lanes = 1; lanes <= Math.min(count, capacity); lanes++) {
    const candidate = pack(sizes, lanes, capacity, available, top, !!groups);
    const scale = fitScale(candidate);
    const occupied = candidate.slots.reduce((sum, slot) => sum + slot.width * slot.height, 0);
    const coverage = occupied * scale * scale / (available * space);
    const score = scale * (.8 + coverage * .2);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  const center = best.width / 2;
  routeReportingEdges(best.slots, center, rootY, manager.width, levelGap);
  const fit = fitScale(best);
  const initial = Math.min(Math.max(fit, .88), available / best.width);
  return { ...best, tight, manager, rootY, center, fit, initial };
}
