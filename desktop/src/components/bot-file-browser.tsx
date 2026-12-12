import { ArrowsClockwiseIcon, CaretDownIcon, CaretRightIcon, FileIcon, FileMdIcon, FolderSimpleIcon, ArrowSquareOutIcon, MagnifyingGlassIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { BotFileEntry } from "../bot-files-api";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import "./bot-workspace.css";

export const isMarkdownFile = (name: string) => /\.(?:md|markdown|mdown|mkd)$/i.test(name);
export const isImageFile = (name: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(name);

function FolderRows({ botId, path, depth, filter, current, call, open }: {
  botId: string; path: string; depth: number; filter: string; current?: string; call: EngineCall; open: (path: string) => void;
}) {
  const [rows, setRows] = useState<BotFileEntry[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void call({ op: "bot-files", botId, path }).then(result => {
      if (!live) return;
      setRows(result?.botFiles);
      setError(result?.botFileError ?? (result?.botFiles ? "" : "Unable to read this folder."));
    });
    return () => { live = false; };
  }, [botId, call, path]);
  if (error || !rows) return <p className="bot-file-note" role={error ? "alert" : "status"}>{error || "Loading files…"}</p>;
  const visible = rows.filter(entry => entry.directory || !filter || entry.name.toLocaleLowerCase().includes(filter));
  if (!visible.length) return <p className="bot-file-note">{filter ? "No matching files." : "This folder is empty."}</p>;
  return <ul className="bot-file-rows">{visible.map(entry => <FileRow key={entry.path} entry={entry} botId={botId} depth={depth} filter={filter} current={current} call={call} open={open} />)}</ul>;
}

function FileRow({ entry, botId, depth, filter, current, call, open }: {
  entry: BotFileEntry; botId: string; depth: number; filter: string; current?: string; call: EngineCall; open: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (entry.directory && current?.startsWith(entry.path + "/")) setExpanded(true);
  }, [current, entry.directory, entry.path]);
  const Icon = entry.directory ? FolderSimpleIcon : isMarkdownFile(entry.name) ? FileMdIcon : FileIcon;
  return <li>
    <button type="button" className="bot-file-row" style={{ paddingInlineStart: 6 + depth * 13 }}
      aria-current={current === entry.path ? "page" : undefined} aria-expanded={entry.directory ? expanded : undefined} onClick={() => entry.directory ? setExpanded(value => !value) : open(entry.path)}>
      {entry.directory ? expanded ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} /> : <span aria-hidden="true" className="bot-file-indent" />}
      <Icon size={15} /><span>{entry.name}</span>
    </button>
    {entry.directory && expanded && <FolderRows key={entry.path} botId={botId} path={entry.path} depth={depth + 1} filter={filter} current={current} call={call} open={open} />}
  </li>;
}

export function BotFileBrowser({ botId, call, current, open, reveal }: { botId: string; current?: string; call: EngineCall; open: (path: string) => void; reveal: () => void }) {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("");
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");

  async function importFiles() {
    setImporting(true);
    setNotice("");
    try {
      const reply = await window.ryoni?.importBotFiles(botId);
      if (reply?.botFileError) setNotice(reply.botFileError);
      if (reply?.botFileImport) {
        const { imported, skipped } = reply.botFileImport;
        if (imported.length) { setFilter(""); setRefresh(value => value + 1); }
        setNotice([imported.length ? `Imported ${imported.length} ${imported.length === 1 ? "file" : "files"}.` : "",
          skipped.length ? `Could not import ${skipped.join(", ")}.` : ""].filter(Boolean).join(" "));
      }
    } catch { setNotice("Could not import these files."); }
    finally { setImporting(false); }
  }

  return <section className="bot-file-browser" aria-label="Bot files">
    <header><h3>Workspace files</h3>
      <Button size="icon-xs" variant="ghost-muted" title="Import files" aria-label="Import files" disabled={importing} onClick={() => void importFiles()}><UploadSimpleIcon /></Button>
      <Button size="icon-xs" variant="ghost-muted" title="Refresh files" aria-label="Refresh files" onClick={() => setRefresh(value => value + 1)}><ArrowsClockwiseIcon /></Button>
      <Button size="icon-xs" variant="ghost-muted" title="Open folder in system file manager" aria-label="Open folder in system file manager" onClick={reveal}><ArrowSquareOutIcon /></Button>
    </header>
    <label className="bot-file-filter"><MagnifyingGlassIcon size={14} /><input type="search" aria-label="Filter files" placeholder="Filter files…" value={filter} onChange={event => setFilter(event.target.value)} /></label>
    {notice && <p className="bot-file-note" role="status">{notice}</p>}
    <FolderRows key={refresh} botId={botId} path="" depth={0} filter={filter.trim().toLocaleLowerCase()} current={current} call={call} open={open} />
  </section>;
}
