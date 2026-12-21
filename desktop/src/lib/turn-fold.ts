import type { OmpActivity, OmpOutputPart, OmpTranscriptMessage } from "../chat/transcript-api";

export type TimelineRow = { key: string; message: OmpTranscriptMessage } | { key: string; activity: OmpActivity[] } | { key: "fork-origin" };
export type WorkedRow = { key: string; worked: TimelineRow[]; ms: number };

/** Results the user came for, and anything that went wrong, stay on screen. */
export const stays = (row: OmpActivity): boolean => row.state !== "complete" || row.name === "ryoni_show" || row.name === "ryoni_secret"
  || !!(row.shown || row.images?.length || row.sources?.length || row.picks?.length || row.children?.some(stays));

type ResponsePart = Exclude<OmpOutputPart, { kind: "prompt" }>;
type LiveSteps = { kind: "steps"; id: string; parts: ResponsePart[]; items: OmpActivity[] };

/** Keep the current action in view without moving text or results across a tool call. */
export function foldLiveSteps(parts: readonly ResponsePart[], thinking: boolean) {
  const rows: (ResponsePart | LiveSteps)[] = [];
  for (const part of parts) {
    const fold = part.kind === "thinking" && !(thinking && part === parts.at(-1)) ||
      part.kind === "activity" && !stays(part.activity) && part.activity.kind !== "subagent" &&
        !part.activity.children?.some(child => child.kind === "subagent");
    if (!fold) {
      rows.push(part);
      continue;
    }
    const last = rows.at(-1);
    const group: LiveSteps = last?.kind === "steps" ? last : { id: part.id, kind: "steps", parts: [], items: [] };
    if (last !== group) rows.push(group);
    group.parts.push(part);
    if (part.kind === "activity") group.items.push(part.activity);
  }
  return rows;
}

export function labelsForActivity(items: readonly OmpActivity[]) {
  if (items.length === 1) {
    const item = items[0];
    if (item.name === "todo") return "Updated tasks";
    if (item.name === "web_search" && item.summary) return "Searched for " + item.summary;
  }
  const phrases = [
    ["bash", "Ran % command"], ["read", "Read % file"], ["edit write", "Changed % file"],
    ["web_search web_fetch", "Used % web tool"], ["find grep ryoni_prowl", "Ran % search"],
    ["ryoni_browser", "Took % browser step"],
  ];
  const visible: { phrase: string; count: number }[] = [];
  let other = items.length;
  for (const [names, phrase] of phrases) {
    const tools = names.split(" ");
    const matches = items.filter(item => tools.includes(item.name));
    if (!matches.length) continue;
    other -= matches.length;
    const files = phrase.endsWith(" file") && matches.every(item => item.summary && !item.summary.endsWith("…"));
    const count = files ? new Set(matches.map(item => item.summary!.replace(/^\.\//, ""))).size : matches.length;
    visible.push({ phrase, count });
    if (visible.length === 2) break;
  }
  if (other) visible.push({ phrase: visible.length ? "% other action" : "% tool action", count: other });
  return visible.map(({ phrase, count }) => phrase.replace("%", String(count)) + (count === 1 ? "" : phrase.endsWith("search") ? "es" : "s")).join(" · ");
}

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
    if (sequence.length > 1) steps.push({ key: `${last.key}:before`, message: { ...last.message, text: "", sequence: sequence.slice(0, -1) } });
    answer.text = final.text;
  } else if (activity?.length) steps.push({ key: `${last.key}:before`, activity });
  const kept: OmpActivity[] = [];
  const worked = steps.flatMap((row): TimelineRow[] => {
    const items = "activity" in row ? row.activity : "message" in row ? row.message.activity : undefined;
    const split = splitWork(items);
    kept.push(...split.kept);
    if ("activity" in row) return split.work.length ? [{ ...row, activity: split.work }] : [];
    if (!("message" in row)) return [row];
    const sequence = row.message.sequence?.filter(part => part.kind === "text" || split.work.some(item => item.id === part.id));
    if (!row.message.text && !sequence?.length && !split.work.length) return [];
    return [{ ...row, message: { ...row.message, sequence, activity: split.work } }];
  });
  if (!worked.length) return turn;
  return [asked, { key: `${asked.key}:worked`, worked, ms }, ...(kept.length ? [{ key: `${asked.key}:kept`, activity: kept }] : []), { key: last.key, message: answer }];
}
