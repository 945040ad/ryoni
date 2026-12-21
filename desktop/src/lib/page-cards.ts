import type { OmpActivity } from "../chat/transcript-api";

/**
 * The pages a turn read. They sit together as cards under one step row. Picks are the answer to a
 * shopping question, so the cards start folded when a turn has them and open when it does not.
 */
export function pageGroup(items: readonly OmpActivity[]) {
  const rows = items.filter(row => row.name === "web_read" && !!row.page);
  return { rows, rest: items.filter(row => !rows.includes(row)), open: !items.some(row => !!row.picks?.length) };
}

export const pageLabel = (count: number) => `Read ${count} page${count === 1 ? "" : "s"}`;
