export interface PatchLine { kind: "context" | "add" | "remove"; old?: number; new?: number; text: string }
export interface PatchHunk { header: string; skipped: number; lines: PatchLine[] }
export interface PatchPair { left?: PatchLine; right?: PatchLine }

/** Reads one file's unified diff. `skipped` counts the unchanged lines hidden above each hunk. */
export function parsePatch(patch: string): PatchHunk[] {
  const hunks: PatchHunk[] = [];
  let before = 0, after = 0, oldLeft = 0, newLeft = 0, end = 1;
  for (const row of patch.split("\n")) {
    const hunk = hunks.at(-1);
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      const text = row.slice(1);
      if (row[0] === "+") { hunk.lines.push({ kind: "add", new: after++, text }); newLeft--; }
      else if (row[0] === "-") { hunk.lines.push({ kind: "remove", old: before++, text }); oldLeft--; }
      else if (row[0] !== "\\") { hunk.lines.push({ kind: "context", old: before++, new: after++, text }); oldLeft--; newLeft--; }
      end = after;
      continue;
    }
    const start = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(row);
    if (!start) continue;
    before = Number(start[1]); after = Number(start[3]);
    oldLeft = Number(start[2] ?? 1); newLeft = Number(start[4] ?? 1);
    hunks.push({ header: start[5], skipped: Math.max(0, after - end), lines: [] });
  }
  return hunks;
}

/** Lines up each run of removals with the additions that replace it. */
export function splitLines(lines: PatchLine[]): PatchPair[] {
  const pairs: PatchPair[] = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i].kind === "context") { pairs.push({ left: lines[i], right: lines[i] }); i++; continue; }
    const removed: PatchLine[] = [], added: PatchLine[] = [];
    while (lines[i]?.kind === "remove") removed.push(lines[i++]);
    while (lines[i]?.kind === "add") added.push(lines[i++]);
    for (let row = 0; row < Math.max(removed.length, added.length); row++) pairs.push({ left: removed[row], right: added[row] });
  }
  return pairs;
}
