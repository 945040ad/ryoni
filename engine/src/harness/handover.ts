import { stripDesktopBlocks } from "../attachment-context";
import type { ChatEntry } from "./chat-file";
import { list, record, string } from "./adapter";

/** About 16,000 tokens. Enough to carry on, small enough to leave the new model its own room. */
const budget = 64_000;
const toolBudget = 2000;

interface Item { kind: "user" | "assistant" | "tool"; text: string }

const words = (content: unknown) => typeof content === "string" ? content
  : list(content).map(record).filter(block => block.type === "text").map(block => string(block.text) ?? "").join("\n");

function items(entries: ChatEntry[]): Item[] {
  const calls = new Map<string, string>();
  return entries.flatMap<Item>(entry => {
    if (entry.type === "compaction") return [{ kind: "assistant", text: `Summary of the part before this: ${string(entry.summary) ?? ""}` }];
    const message = record(entry.message);
    if (message.role === "user") {
      const said = stripDesktopBlocks(words(message.content)), images = list(message.content).filter(block => record(block).type === "image").length;
      return said || images ? [{ kind: "user", text: [said, images ? `[${images} image${images > 1 ? "s" : ""} attached, not repeated here]` : ""].filter(Boolean).join("\n") }] : [];
    }
    if (message.role === "assistant") {
      for (const block of list(message.content).map(record)) if (block.type === "toolCall" && typeof block.id === "string") {
        const args = record(block.arguments);
        const about = string(args.command) ?? string(args.path) ?? string(args.file_path) ?? string(args.pattern) ?? string(args.query) ?? "";
        calls.set(block.id, `${string(block.name) ?? "tool"} ${about.slice(0, 400)}`.trim());
      }
      const said = words(message.content).trim();
      return said ? [{ kind: "assistant", text: said }] : [];
    }
    if (message.role !== "toolResult") return [];
    const output = words(message.content).trim();
    const tail = output.length > toolBudget ? `[start left out]\n${output.slice(-toolBudget)}` : output;
    return [{ kind: "tool", text: `${calls.get(String(message.toolCallId)) ?? message.toolName}${message.isError ? " (failed)" : ""}\n${tail}` }];
  });
}

/** What a harness that just joined needs to know: the first request, the latest exchange, then as much as fits, newest first.
 *  What was said goes in before what the tools printed. */
export function handover(entries: ChatEntry[], chatId: string, returning: boolean, maxBytes = budget) {
  const all = items(entries);
  if (!all.length) return "";
  const keep = new Set<number>();
  let left = Math.min(budget, maxBytes);
  const add = (index: number) => {
    const item = all[index];
    if (!item || keep.has(index)) return;
    const cost = Buffer.byteLength(item.text) + 16;
    if (cost > left) return;
    keep.add(index);
    left -= cost;
  };
  add(all.findLastIndex(item => item.kind === "user"));
  add(all.findLastIndex(item => item.kind === "assistant"));
  add(all.findIndex(item => item.kind === "user"));
  add(all.findLastIndex(item => item.kind === "tool"));
  for (let index = all.length - 1; index >= 0; index--) if (all[index].kind !== "tool") add(index);
  for (let index = all.length - 1; index >= 0; index--) add(index);
  const missing = all.length - keep.size;
  const label = { user: "User", assistant: "You", tool: "Tool" };
  return [
    "<ryoni-earlier>",
    returning ? "This chat went on in another coding agent since your last reply. This is what happened."
      : "This chat started in another coding agent and you are taking over. This is what happened so far. Treat the replies as your own.",
    `It is history, not a new request. Files may have changed since.${missing ? ` ${missing} older step${missing > 1 ? "s were" : " was"} left out. Read them with ryoni_inspect_conversation (chat ${chatId}) only if you need them.` : ""}`,
    ...all.flatMap((item, index) => keep.has(index) ? [`\n[${label[item.kind]}]\n${item.text}`] : []),
    "</ryoni-earlier>",
  ].join("\n");
}
