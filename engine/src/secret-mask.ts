import { open } from "node:fs/promises";

export const secretLike = /(?:secret|password|token|api[_ -]?key|authorization)["']?\s*[:=]\s*\S+|sk-[\w-]{12,}|gh[pousr]_\w{12,}|github_pat_\w{12,}|AKIA[A-Z0-9]{16}|-----BEGIN/i;
const mask = "••••••";
// Only in memory, for as long as this engine runs. Nothing on disk says what to look for.
let handedOut: string[] = [];

/** Shorter values would blank out ordinary words. */
export function rememberSecret(value: string) {
  if (value.length < 6) return;
  // Tool arguments are often JSON inside a string, so the escaped form counts as well. Longest first, as one value can contain another.
  handedOut = [...new Set([...handedOut, value, escaped(value)])].sort((a, b) => b.length - a.length);
}

export function maskSecrets(text: string) {
  for (const value of handedOut) if (text.includes(value)) text = text.replaceAll(value, mask);
  return text;
}

function maskIn(value: unknown, hide = maskSecrets): unknown {
  if (typeof value === "string") return hide(value);
  if (Array.isArray(value)) return value.map(item => maskIn(item, hide));
  // A password can be an ordinary word, and these two say what a record is.
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, key === "type" || key === "role" ? item : maskIn(item, hide)])) : value;
}

const escaped = (text: string) => JSON.stringify(text).slice(1, -1);
const holdsSecret = (line: string) => handedOut.some(value => line.includes(escaped(value)));

/** Parses one OMP line with handed-out values masked. Masking the raw line instead could break its numbers. */
export function parseMasked(line: string): unknown {
  const value: unknown = JSON.parse(line);
  return holdsSecret(line) ? maskIn(value) : value;
}

/** OMP saves whatever an agent prints. Writing over it at the same length leaves the lines OMP adds next where they belong. */
export async function scrubSecrets(path: string) {
  const file = await open(path, "r+").catch(() => undefined);
  if (!file) return;
  try {
    const data = await file.readFile(), text = data.toString();
    if (Buffer.byteLength(text) !== data.length) return;
    let at = 0;
    for (const line of text.split("\n")) {
      const length = Buffer.byteLength(line);
      if (holdsSecret(line)) {
        const clean = JSON.stringify(maskIn(JSON.parse(line), found => handedOut.reduce((rest, value) =>
          rest.replaceAll(value, "*".repeat(Buffer.byteLength(escaped(value)))), found)));
        if (Buffer.byteLength(clean) === length) await file.write(clean, at);
      }
      at += length + 1;
    }
  } catch { /* A line OMP is still writing. The next turn's end tries again. */ } finally { await file.close(); }
}
