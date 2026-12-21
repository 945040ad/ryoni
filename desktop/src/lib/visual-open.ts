import type { OmpActivity } from "../chat/transcript-api";
import { actionHost } from "./tool-phrase";

export function visualRows(rows: readonly OmpActivity[]): OmpActivity[] {
  return rows.flatMap(row => [...(row.visual ? [row] : []), ...visualRows(row.children ?? [])]);
}

export const isBrowserOpening = (action?: string) => action === "open" || action === "new";

function addressedBrowser(row: OmpActivity) {
  return row.visual === "browser" && row.name === "ryoni_browser" &&
    isBrowserOpening(row.summary?.split(" · ", 1)[0]) && actionHost(row.summary);
}

function opensAt(row: OmpActivity) {
  return row.state === "running" && addressedBrowser(row) && row.startedAt !== undefined ? row.startedAt + 400 : Infinity;
}

export function nextPanelOpen(live: readonly OmpActivity[] | undefined, now: number) {
  return Math.min(...visualRows(live ?? []).map(opensAt).filter(at => at > now));
}

/**
 * The side panel opens for a browser the owner can watch or for desktop control. Searching,
 * reading a page, walking a form and showing picks all stay in the chat, so none of them open it.
 */
export function opensPanel(live: readonly OmpActivity[] | undefined, now = Date.now()): OmpActivity | undefined {
  return visualRows(live ?? []).filter(row => row.visual === "computer" ||
    (row.state === "complete" && addressedBrowser(row)) || opensAt(row) <= now).at(-1);
}
