import type { OmpActivity, OmpSource } from "../chat/transcript-api";

/**
 * The pages a turn read. They sit together as cards under one step row. Picks are the answer to a
 * shopping question, so the cards start folded when a turn has them and open when it does not.
 */
export function pageGroup(items: readonly OmpActivity[]) {
  const rows = items.filter(row => row.name === "web_read" && !!row.page);
  return { rows, rest: items.filter(row => !rows.includes(row)), open: !items.some(row => !!row.picks?.length) };
}

export const pageLabel = (count: number) => `Read ${count} page${count === 1 ? "" : "s"}`;

/**
 * The cards a search row shows. One site's banner repeats across its pages, and the same picture twice
 * in a row says nothing twice, so only the first card of an image keeps it.
 */
export function uniqueShots(sources: readonly OmpSource[]): OmpSource[] {
  const seen = new Set<string>();
  return sources.map(source => {
    if (!source.image) return source;
    if (seen.has(source.image.id)) return { ...source, image: undefined };
    seen.add(source.image.id);
    return source;
  });
}
