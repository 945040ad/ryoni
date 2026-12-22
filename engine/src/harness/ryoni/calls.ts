import { record, text, type HarnessEvents, type ToolResult } from "../adapter";

// A small model that cannot reach the tool protocol writes the call into its answer instead, and the
// owner reads a wall of markup where the cards should be. Three shapes come out of free lanes: a tool
// tag followed by parameter tags, a function tag, and a tool_call wrapper that names the tool by itself
// or holds one JSON object. Ryoni runs them as the real call and takes the markup out of the answer.
// Tags are written as \u003c so this file has no markup for a renderer to mistake for a call.

/** One call the model wrote as text. */
export interface TextCall { name: string; args: Record<string, unknown> }
export interface Parsed {
  /** The calls in the order the model wrote them. Only names this chat was given are here. */
  calls: TextCall[];
  /** The answer with every call-shaped block taken out. */
  text: string;
  /** Call-shaped text Ryoni could not turn into a call, one entry per block. */
  broken: string[];
}

const wrappers = new Set(["tool_call", "function", "name", "parameter"]);
/** The Ryoni tools a model may run by writing them into its answer. All read the web and draw something;
 *  none of them change a file, run a command or reach the desktop. */
export const writtenTools = ["show_picks", "web_search", "web_images", "web_read"];

/** A tag a chunk cut off in the middle, so the answer waits for the next one instead of leaking it. */
function partial(body: string, names: readonly string[]) {
  const at = body.lastIndexOf("\u003c");
  if (at < 0) return -1;
  const head = body.slice(at + 1);
  if (!/^[\w./-]*$/u.test(head)) return -1;
  const lower = head.toLowerCase();
  return [...wrappers, ...names].some(name => name.startsWith(lower)) ? at : -1;
}
const anyTag = /\u003c\s*\/?\s*([a-z][a-z0-9_.-]{1,63})((?:"[^"]*"|'[^']*'|[^\u003e"])*)\u003e/gi;
const fence = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^\n`]*`/g;

const spaces = (text: string, at: number) => { while (at < text.length && /\s/u.test(text[at])) at++; return at; };

/** Spans the model quoted as code: a reply about markup is not a call. */
function quoted(text: string) {
  const spans: [number, number][] = [];
  for (const hit of text.matchAll(fence)) spans.push([hit.index, hit.index + hit[0].length]);
  return spans;
}

const inside = (spans: [number, number][], at: number) => spans.some(([from, to]) => at >= from && at < to);

/** The name a parameter or function tag carries: `=key`, `name="key"` or `name='key'`. */
function attrTag(attrs: string) {
  const plain = /^\s*=\s*"?([\w.-]+)"?\s*$/u.exec(attrs)?.[1];
  return plain ?? /=\s*"?([\w.-]+)"?/u.exec(attrs)?.[1] ?? /name\s*=\s*"?([\w.-]+)"?/iu.exec(attrs)?.[1];
}

/** A value is text unless the model wrote JSON in it. */
function coerce(body: string) {
  const trimmed = body.trim().replace(/[\r\n]+$/u, "");
  if (!/^[[{]/u.test(trimmed)) return trimmed;
  try { return JSON.parse(trimmed) as unknown; } catch { return trimmed; }
}

/** Where a parameter's value ends: its own close, or the close of the call around it. */
function valueEnd(text: string, from: number, owner: string | undefined) {
  const closers = ["\u003c/parameter\u003e", "\u003c/tool_call\u003e", "\u003c/function\u003e",
    ...(owner ? ["\u003c/" + owner + "\u003e"] : [])];
  let best = -1, stop = text.length;
  for (const closer of closers) {
    const at = text.indexOf(closer, from);
    if (at < 0) continue;
    if (best < 0 || at < best) { best = at; stop = at + closer.length; }
  }
  return { body: text.slice(from, best < 0 ? text.length : best), end: best < 0 ? text.length : stop, closed: best >= 0 };
}

/**
 * Read one call starting at `at`, which points at its first tag. It consumes the tags that belong to a
 * call and stops at the first thing that does not, so prose after the call stays in the answer.
 */
function readCall(text: string, at: number, tools: ReadonlySet<string>) {
  let pos = at, name: string | undefined, params = 0, closed = false;
  const args: Record<string, unknown> = {};
  for (;;) {
    pos = spaces(text, pos);
    const hit = new RegExp("^\\u003c\\s*(\\/?)([a-z][a-z0-9_.-]{1,63})((?:\"[^\"]*\"|'[^']*'|[^\\u003e])*)\\u003e", "iu").exec(text.slice(pos, pos + 300));
    if (!hit) break;
    const tag = hit[2].toLowerCase(), slash = hit[1], body = pos + hit[0].length;
    pos = body;
    if (slash) {
      // The wrapper closes the call. A stray close of a tool tag does not end a parameter run.
      if (tag === "tool_call" || tag === "function" || (name && tag === name)) closed = true;
      continue;
    }
    if (closed) break;
    if (tag === "parameter") {
      const key = attrTag(hit[3]);
      if (!key) break;
      const value = valueEnd(text, body, name);
      args[key] = coerce(value.body);
      params += 1;
      pos = value.end;
      if (!value.closed) break;
      continue;
    }
    if (tag === "tool_call") {
      // The wrapper may hold one JSON object, or name the tool as plain text before its parameters.
      const next = spaces(text, pos);
      if (text[next] === "{") {
        const close = text.indexOf("\u003c/tool_call\u003e", next);
        const stop = close < 0 ? text.length : close;
        const end = text.lastIndexOf("}", stop);
        const row = end > next ? record(safeJson(text.slice(next, end + 1))) : undefined;
        const named = row && typeof row.name === "string" ? row.name.toLowerCase() : "";
        if (row && named) {
          const inner = record(row.arguments ?? row.args ?? row.parameters);
          const rest = Object.fromEntries(Object.entries(row).filter(([key]) => !["name", "arguments", "args", "parameters"].includes(key)));
          const call = { name: named, args: Object.keys(inner).length ? inner : rest };
          const done = close < 0 ? text.length : close + "\u003c/tool_call\u003e".length;
          return tools.has(named) ? { call, broken: undefined, end: done } : { call: undefined, broken: text.slice(at, done).trim(), end: done };
        }
      } else if (!name) {
        const word = /^[\w.-]+(?=\s*\u003cparameter)/u.exec(text.slice(next, next + 80))?.[0];
        if (word) { name = word.toLowerCase(); pos = next + word.length; }
      }
      continue;
    }
    if (tag === "name") {
      const stop = text.indexOf("\u003c/name\u003e", body);
      if (stop < 0) break;
      name = text.slice(body, stop).trim().toLowerCase();
      pos = stop + 7;
      continue;
    }
    if (tag === "function") {
      const named = attrTag(hit[3]);
      if (!named) break;
      name = named.toLowerCase();
      continue;
    }
    // A tool tag opens the call. Any other tag means this text was not a call after all.
    if (!name && tools.has(tag)) name = tag;
    else break;
  }
  const block = text.slice(at, pos);
  // No parameter and no wrapper name: only a JSON body can still make this a call.
  // A tag with no parameter that never closed is prose about markup, so it stays in the answer.
  if (!params && (!name || !closed)) return { call: undefined, broken: undefined, end: at };
  if (!name) {
    const start = block.indexOf("{"), stop = block.lastIndexOf("}");
    const row = start >= 0 && stop > start ? record(safeJson(block.slice(start, stop + 1))) : undefined;
    const named = row && typeof row.name === "string" ? row.name.toLowerCase() : "";
    if (row && named) {
      const inner = record(row.arguments ?? row.args ?? row.parameters);
      const rest = Object.fromEntries(Object.entries(row).filter(([key]) => !["name", "arguments", "args", "parameters"].includes(key)));
      return { call: { name: named, args: Object.keys(inner).length ? inner : rest }, broken: undefined, end: pos };
    }
  }
  if (!params || !name) return { call: undefined, broken: block.trim(), end: pos };
  if (!tools.has(name)) return { call: undefined, broken: block.trim(), end: pos };
  return { call: { name, args }, broken: undefined, end: pos };
}

function safeJson(body: string) {
  try { return JSON.parse(body) as unknown; } catch { return undefined; }
}

/**
 * The first place a call could begin at or after `from`, or -1. Used while an answer streams: everything
 * from here on is held back until the block is finished, so the markup never shows.
 */
export function callStart(text: string, names: readonly string[], from = 0) {
  const tools = new Set(names), spans = quoted(text);
  const at = new RegExp(anyTag.source, "gi");
  at.lastIndex = Math.max(0, from);
  for (const hit of text.matchAll(at)) {
    const tag = hit[1].toLowerCase();
    if (!wrappers.has(tag) && !tools.has(tag)) continue;
    if (inside(spans, hit.index)) continue;
    return hit.index;
  }
  return -1;
}

export function parseCalls(text: string, names: readonly string[]): Parsed {
  const tools = new Set(names), calls: TextCall[] = [], broken: string[] = [], kept: string[] = [];
  let at = 0;
  for (;;) {
    const from = callStart(text, names, at);
    if (from < 0) break;
    const read = readCall(text, from, tools);
    // Nothing readable there: move past the tag so an ordinary angle bracket does not loop.
    if (read.end <= from) {
      kept.push(text.slice(at, from + 1));
      at = from + 1;
      continue;
    }
    kept.push(text.slice(at, from));
    if (read.call) calls.push(read.call); else if (read.broken) broken.push(read.broken.slice(0, 400));
    at = read.end;
  }
  kept.push(text.slice(at));
  return { calls, text: kept.join("").replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/u, "\n\n").trim(), broken };
}
/**
 * Holds a call out of a streamed answer and runs it for real. The harness hands this the tools it built
 * itself, which are the read-only ones whose cards and rows the owner is waiting for: a call written as
 * text never runs a shell command or a host action the turn did not approve.
 */
export function callWriter(events: HarnessEvents, names: readonly string[],
  run: (call: TextCall, id: string) => Promise<ToolResult>) {
  const held = new Map<string, string>();
  let running: Promise<void> = Promise.resolve();
  let calls = 0;
  let finished: { call: TextCall; result: ToolResult }[] = [];

  async function fire(call: TextCall) {
    const id = `ryoni-text-call-${++calls}`;
    events.toolStart({ id, name: call.name, args: call.args });
    const result = await run(call, id).catch(error => ({
      content: text(error instanceof Error ? error.message : "That call failed."), isError: true, details: {},
    }));
    events.toolEnd(id, result);
    finished.push({ call, result });
  }

  return {
    /** The part of a streamed chunk that may go on screen; the rest waits for the block to settle. */
    pour(key: string, chunk: string) {
      const raw = (held.get(key) ?? "") + chunk;
      const at = callStart(raw, names), cut = at < 0 ? partial(raw, names) : at;
      const out = cut < 0 ? raw : raw.slice(0, cut);
      held.set(key, cut < 0 ? "" : raw.slice(cut));
      return out;
    },
    /** The finished block: clean text right away, and its calls run before the turn may end. */
    block(key: string, whole: string) {
      held.delete(key);
      const parsed = parseCalls(whole, names);
      for (const line of parsed.broken) console.warn("Ryoni dropped a tool call it could not read:", line.slice(0, 200));
      for (const call of parsed.calls) running = running.then(() => fire(call));
      return parsed.text;
    },
    /** A new answer starts, so nothing held back for the last one is still owed. */
    step() { held.clear(); },
    /** The calls that finished since the last take, so the model can be handed what they found. */
    take() { const done = finished; finished = []; return done; },
    /** Resolves once every call this turn wrote as text has reported its result. */
    idle() { return running; },
  };
}
