import type { ProwlActivity, ProwlReference } from "../../desktop/src/chat/transcript-api";

const tabularHeader = /^(?:- )?(?:[\w-]+)?\[\d+\]\{([\w,]+)\}:$/;
const limit = 8;

function columns(row: string) {
  const cells = [...row.matchAll(/("(?:[^"\\]|\\.)*"|[^",]*)(,|$)/g)];
  if (!row.endsWith(",") && cells.at(-1)?.index === row.length) cells.pop();
  return cells.map((cell, index) => {
    const previous = cells[index - 1];
    if (!previous ? cell.index !== 0 : cell.index !== previous.index! + previous[0].length) return undefined;
    if (!cell[1].startsWith('"')) return cell[1];
    try { return JSON.parse(cell[1]) as string; } catch { return undefined; }
  });
}

function lineNumber(value?: string) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function reference(fields: Record<string, string | undefined>, allowedPath: (path: string) => boolean): ProwlReference | undefined {
  const path = fields.path ?? fields.file;
  if (!path || path.startsWith("/") || path.includes("://") || !allowedPath(path)) return;
  const start = lineNumber(fields.line_start ?? fields.start_line ?? fields.line);
  const end = lineNumber(fields.line_end ?? fields.end_line);
  return { path, start, end: end && start && end > start ? end : undefined };
}

export function prowlReferences(output: string, allowedPath: (path: string) => boolean): ProwlActivity {
  const references = new Map<string, ProwlReference>();
  let header: { fields: string[]; indent: number } | undefined;
  const flat: Record<string, string | undefined> = {};
  function add(fields: Record<string, string | undefined>) {
    const found = reference(fields, allowedPath);
    if (found) references.set(JSON.stringify(found), found);
  }

  for (const line of output.split("\n")) {
    const text = line.trim();
    const indent = line.length - line.trimStart().length;
    const match = tabularHeader.exec(text);
    if (match) {
      const fields = match[1].split(",");
      header = fields.includes("file") || fields.includes("path") ? { fields, indent } : undefined;
    } else if (header && indent > header.indent && text) {
      const cells = columns(text);
      if (cells.length === header.fields.length && cells.every(cell => cell !== undefined)) {
        add(Object.fromEntries(header.fields.map((key, index) => [key, cells[index]])));
      }
    } else {
      header = undefined;
      const field = /^(file|path|line|start_line|end_line|line_start|line_end):\s+(.+)$/.exec(line);
      if (field) flat[field[1]] = columns(field[2])[0];
    }
  }
  add(flat);
  return {
    ...(references.size ? { references: [...references.values()].slice(0, limit) } : {}),
    ...(references.size > limit || output.endsWith("[Output shortened. Narrow the query.]") ? { more: true } : {}),
    ...(/^\[0\]:|^Prowl returned no results\.$/u.test(output) ? { empty: true } : {}),
  };
}
