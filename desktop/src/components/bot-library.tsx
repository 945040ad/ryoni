import { BookmarkSimpleIcon, ChatTeardropTextIcon, FileIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import type { OmpActivity } from "../chat/transcript-api";
import { plain } from "../lib/task-view";
import type { Thread } from "../model";
import { Button } from "../ui/button";

const filters = ["All", "Saved", "Outputs"] as const;
const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function outputTitles(rows?: OmpActivity[]): string[] {
  return rows?.flatMap(row => row.shown ? [row.shown.title] : outputTitles(row.children)) ?? [];
}

/** An index of existing messages. Saving a reply neither copies its contents nor adds it to bot memory. */
export function BotLibrary({ threads, botId, open }: {
  threads: Thread[]; botId: string; open: (threadId: string, messageId: string) => void;
}) {
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(20);
  const entries = useMemo(() => threads.filter(thread => thread.botId === botId).flatMap(thread =>
    thread.messages.flatMap(message => {
      if (message.role !== "bot" || message.preview || message.failed) return [];
      const titles = outputTitles(message.activity);
      return message.text || titles.length ? [{ id: thread.id, chat: thread.title, message, titles }] : [];
    })).sort((a, b) => b.message.at - a.message.at), [threads, botId]);
  const search = query.trim().toLocaleLowerCase();
  const results = entries.filter(({ message, chat, titles }) =>
    (filter === "All" || (filter === "Saved" ? message.bookmarked : titles.length > 0)) &&
    (!search || [chat, ...titles, message.text].some(value => value.toLocaleLowerCase().includes(search))));

  return <section className="bot-library" aria-label="Bot library">
    <label className="bot-file-filter"><MagnifyingGlassIcon size={14} />
      <input type="search" placeholder="Search replies and outputs…" aria-label="Search bot library" value={query}
        onChange={event => { setQuery(event.target.value); setCount(20); }} />
    </label>
    <div className="library-filters" role="group" aria-label="Show replies">
      {filters.map(value => <Button size="xs" variant="ghost-muted" key={value} aria-pressed={filter === value}
        onClick={() => { setFilter(value); setCount(20); }}>{value}</Button>)}
    </div>
    {!results.length && <p className="bot-file-note" role="status">{search ? "No matches. Try another word or filter."
      : filter === "Saved" ? "Bookmark a reply to find it here. Bookmarks stay out of bot memory."
      : filter === "Outputs" ? "Files and previews shown by this bot will appear here."
      : "Replies from this bot’s conversations will appear here."}</p>}
    {results.slice(0, count).map(({ id, chat, message, titles }) => {
      const Icon = titles.length ? FileIcon : ChatTeardropTextIcon;
      const title = (search && titles.find(value => value.toLocaleLowerCase().includes(search))) || titles[0] || chat;
      const preview = plain(message.text.slice(0, 360));
      return <button key={id + "/" + message.id} type="button" className="library-reply" title="Open in conversation" onClick={() => open(id, message.id)}>
        <span><Icon size={14} /><strong>{title}</strong>
          {message.bookmarked && <BookmarkSimpleIcon size={14} weight="fill" aria-label="Saved" />}</span>
        {preview && <span className="library-excerpt">{preview}</span>}
        <small>{when.format(message.at)}{message.run === "scheduled" ? " · Scheduled" : message.run === "connector" ? " · Connector" : ""}
          {titles.length > 1 && ` · ${titles.length} outputs`}</small>
      </button>;
    })}
    {results.length > count && <Button size="sm" variant="outline" onClick={() => setCount(count + 20)}>Show more</Button>}
  </section>;
}
