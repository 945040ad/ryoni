import type { OmpActivity } from "../chat/transcript-api";

function surfaces(rows: readonly OmpActivity[]): OmpActivity[] {
  return rows.flatMap(row => [...(row.visual ? [row] : []), ...surfaces(row.children ?? [])]);
}

/**
 * The side panel opens for a browser the owner can watch or for desktop control. Searching,
 * reading a page, walking a form and showing picks all stay in the chat, so none of them open it.
 */
export function opensPanel(live: readonly OmpActivity[] | undefined): OmpActivity | undefined {
  const newest = surfaces(live ?? []).filter(row => row.visual === "computer" ||
    (row.name === "ryoni_browser" && row.state === "complete")).at(-1);
  return newest?.visual ? newest : undefined;
}
