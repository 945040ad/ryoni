import type { OmpActivity, OmpTranscriptMessage } from "../chat/transcript-api";

export type TimelineRow = { key: string; message: OmpTranscriptMessage } | { key: string; activity: OmpActivity[] } | { key: "fork-origin" };
export type WorkedRow = { key: string; worked: TimelineRow[]; ms: number };

/** Results the user came for, and anything that went wrong, stay on screen. */
const stays = (row: OmpActivity) => row.state !== "complete" || row.name === "ryoni_show" || row.name === "ryoni_secret";

export function splitWork(items: readonly OmpActivity[] = []) {
  return { work: items.filter(row => !stays(row)), kept: items.filter(stays) };
}

/** Puts the steps of each finished turn behind one row, leaving the answer. A turn still running does not end in plain text. */
export function foldTurns(rows: TimelineRow[]): (TimelineRow | WorkedRow)[] {
  const result: (TimelineRow | WorkedRow)[] = [];
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && !starts(rows[end])) end++;
    result.push(...foldTurn(rows.slice(start, end)));
    start = end;
  }
  return result;
}

const starts = (row: TimelineRow) => row.key === "fork-origin" || ("message" in row && row.message.role !== "bot");

function foldTurn(turn: TimelineRow[]): (TimelineRow | WorkedRow)[] {
  const [asked, ...rest] = turn, last = rest.at(-1);
  if (!last || !("message" in asked) || asked.message.role !== "user" || !("message" in last) || !last.message.text) return turn;
  const { sequence, activity, ...answer } = last.message;
  const ms = (last.message.endedAt ?? answer.at) - asked.message.at;
  if (!(ms > 0) || sequence?.at(-1)?.kind === "activity") return turn;
  const steps = rest.slice(0, -1);
  const final = sequence?.at(-1);
  if (sequence && final?.kind === "text") {
    steps.push({ key: `${last.key}:before`, message: { ...last.message, text: "", sequence: sequence.slice(0, -1) } });
    answer.text = final.text;
  } else if (activity?.length) steps.push({ key: `${last.key}:before`, activity });
  const kept: OmpActivity[] = [];
  const worked = steps.flatMap((row): TimelineRow[] => {
    const items = "activity" in row ? row.activity : "message" in row ? row.message.activity : undefined;
    const split = splitWork(items);
    kept.push(...split.kept);
    if ("activity" in row) return split.work.length ? [{ ...row, activity: split.work }] : [];
    return "message" in row ? [{ ...row, message: { ...row.message, activity: split.work } }] : [row];
  });
  if (!worked.length) return turn;
  return [asked, { key: `${asked.key}:worked`, worked, ms }, ...(kept.length ? [{ key: `${asked.key}:kept`, activity: kept }] : []), { key: last.key, message: answer }];
}
