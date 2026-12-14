/** Reads quoted CSV, up to `limit` rows. Semicolons and tabs are taken when the first line uses them instead of commas. */
export function parseCsv(text: string, limit: number): string[][] {
  const first = text.slice(0, text.search(/\r?\n|$/));
  const separator = [",", ";", "\t"].reduce((best, mark) => first.split(mark).length > first.split(best).length ? mark : best);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let at = text.startsWith("﻿") ? 1 : 0; at < text.length && rows.length < limit; at++) {
    const mark = text[at];
    if (quoted) {
      if (mark !== "\"") cell += mark;
      else if (text[at + 1] === "\"") { cell += mark; at++; }
      else quoted = false;
    } else if (mark === "\"" && !cell) quoted = true;
    else if (mark === separator) { row.push(cell); cell = ""; }
    else if (mark === "\n") { rows.push([...row, cell.replace(/\r$/, "")]); row = []; cell = ""; }
    else cell += mark;
  }
  if ((cell || row.length) && rows.length < limit) rows.push([...row, cell]);
  return rows;
}
