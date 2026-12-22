import type { OmpActivity } from "../chat/transcript-api";

const readers = new Set(["web_read", "web_images", "web_browse"]);
const opening = new Set(["open", "goto", "navigate"]);

/** The address a browse step opened, or nothing for a click, a key or any other step. */
function browsed(row: OmpActivity) {
  const [action, target] = row.summary?.split(" · ") ?? [];
  return action && target && opening.has(action) && URL.canParse(target) ? target : undefined;
}

/**
 * The pages and picture searches the agent read in this turn, oldest first. A quick read never goes
 * through the visible browser, so the panel is told about it from the rows the chat already has.
 */
export function agentReads(rows: readonly OmpActivity[] | undefined): OmpActivity[] {
  return (rows ?? []).flatMap(row => [
    ...(readers.has(row.name) && (row.name === "web_images" ? row.gallery?.length || row.state !== "complete"
      : row.name === "web_browse" ? browsed(row) : true) ? [row] : []),
    ...agentReads(row.children),
  ]);
}

export const readAddress = (row: OmpActivity) => row.page?.url ?? (row.name === "web_browse" ? browsed(row) : URL.canParse(row.summary ?? "") ? row.summary : undefined);

/** The newest read, for the panel to open on when the owner lets the agent open it. */
export const opensForReading = (live: readonly OmpActivity[] | undefined) => agentReads(live).at(-1);
