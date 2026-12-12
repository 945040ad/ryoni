import { parseRyoniChatLink } from "../chat-links-api";
import { controllerBotId, type Bot } from "../model";

export type WorkerCard = { bot: Bot; description?: string; href?: string };
type Part = { text: string } | { cards: WorkerCard[] };

// Resolve links by stable worker ID, including in old conversations. Plain
// labels are only authoritative when exactly one current worker has the name.
export function controllerCards(text: string, roster: Bot[], workerIds: string[] = []): Part[] {
  const workers = new Map(roster.filter(bot => bot.id !== controllerBotId).map(bot => [bot.id, bot]));
  const names = new Map<string, Bot | undefined>();
  for (const bot of workers.values()) {
    const name = bot.name.trim().toLowerCase();
    if (name) names.set(name, names.has(name) ? undefined : bot);
  }
  const linked = (url: string) => {
    const ref = parseRyoniChatLink(url);
    return ref?.kind === "bot" ? workers.get(ref.botId) : undefined;
  };
  const parts: Part[] = [];
  const mentions = new Map<string, WorkerCard>();
  const shown = new Set<string>();
  const lines: string[] = [];
  let fence = "";
  function flush() {
    const body = lines.join("\n").trimEnd();
    if (body.trim()) parts.push({ text: body });
    lines.length = 0;
  }
  function card(value: WorkerCard) {
    flush();
    const prev = parts.at(-1);
    if (prev && "cards" in prev) prev.cards.push(value);
    else parts.push({ cards: [value] });
    shown.add(value.bot.id);
  }
  for (const line of text.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker || fence) {
      if (!fence) fence = marker!;
      else if (marker?.startsWith(fence)) fence = "";
      lines.push(line);
      continue;
    }
    const bullet = line.match(/^\s*(?:[-+*]|\d+[.)])\s+(.+)$/)?.[1];
    if (bullet) {
      const label = bullet.replace(/^\*\*(.+?)\*\*/, "$1");
      const link = label.match(/^\[([^\]]+)\]\((ryoni:\/\/bot\/[^)]+)\)/);
      const plain = label.split(/\s+[—–-]\s+|:\s+/, 1)[0];
      const bot = link ? linked(link[2]) : names.get(plain.trim().toLowerCase());
      if (bot) {
        const description = label.slice((link?.[0] ?? plain).length).replace(/^\s*[—–:-]\s*/, "").trim();
        card({ bot, description, href: link?.[2] });
        continue;
      }
    }
    for (const match of line.matchAll(/\[([^\]]+)\]\((ryoni:\/\/bot\/[^)]+)\)|\*\*([^*]+)\*\*/g)) {
      const bot = match[2] ? linked(match[2]) : names.get(match[3]?.trim().toLowerCase());
      if (bot) mentions.set(bot.id, { bot, href: match[2] });
    }
    const confirmation = line.match(/^(?:I(?:'ve|’ve)? )?(?:created|updated|configured|added) (?:the bot )?([^.!?\n]+)(?:[.!?]|$)/i);
    const named = confirmation && names.get(confirmation[1].trim().toLowerCase());
    if (named && !mentions.has(named.id)) mentions.set(named.id, { bot: named });
    lines.push(line);
  }
  flush();
  for (const id of workerIds) {
    const bot = workers.get(id);
    if (bot && !mentions.has(id)) mentions.set(id, { bot });
  }
  for (const [id, value] of mentions) if (!shown.has(id)) card(value);
  return parts;
}
