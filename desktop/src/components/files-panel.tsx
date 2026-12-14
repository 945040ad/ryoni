import { ArrowClockwiseIcon, ArrowLeftIcon, AtIcon, CaretRightIcon, CopyIcon, FileTextIcon, FolderIcon, FolderOpenIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { startContextDrag } from "../lib/context-drag";
import { useHighlighter } from "../lib/use-highlight";
import type { WorkspaceFile } from "../workspace-tools-api";
import { Button } from "../ui/button";
import { OmpAnswerBody } from "./chat/transcript";

const matchLimit = 300;

interface Folder { folders: Map<string, Folder>; files: string[] }
function folder(): Folder { return { folders: new Map(), files: [] }; }

function buildTree(files: string[]) {
  const root = folder();
  for (const path of files) {
    let at = root;
    for (const part of path.split("/").slice(0, -1)) {
      if (!at.folders.has(part)) at.folders.set(part, folder());
      at = at.folders.get(part)!;
    }
    at.files.push(path);
  }
  return root;
}

/** Higher is better. Letters must appear in order, and a match inside the file name counts more. */
export function matchFile(path: string, term: string) {
  const text = path.toLowerCase(), name = text.slice(text.lastIndexOf("/") + 1);
  if (name.startsWith(term)) return 4 - name.length / 1000;
  if (name.includes(term)) return 3 - name.length / 1000;
  if (text.includes(term)) return 2 - text.length / 10_000;
  let at = -1;
  for (const letter of term) if ((at = text.indexOf(letter, at + 1)) < 0) return 0;
  return 1 - text.length / 10_000;
}

function FileView({ file, line }: { file: WorkspaceFile; line?: number }) {
  const highlighter = useHighlighter();
  const marked = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => {
    const text = (file.text ?? "").replace(/\n$/, "");
    return highlighter ? highlighter.highlightLines(text, highlighter.languageOf(file.path)) : undefined;
  }, [file, highlighter]);
  useEffect(() => { marked.current?.scrollIntoView({ block: "center" }); }, [line, lines]);
  const plain = (file.text ?? "").replace(/\n$/, "").split("\n");
  return <div className="file-code">{plain.map((text, index) => <div key={index} className="diff-line" ref={index + 1 === line ? marked : undefined} data-marked={index + 1 === line || undefined}>
    <i className="diff-number">{index + 1}</i>{lines ? <code dangerouslySetInnerHTML={{ __html: lines[index] }} /> : <code>{text}</code>}
  </div>)}</div>;
}

export function FilesPanel({ call, cwd, active, target, mention }: {
  call: EngineCall; cwd: string; active: boolean; target?: { path?: string; line?: number; at: number }; mention: (text: string) => void;
}) {
  const [files, setFiles] = useState<string[]>();
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<{ path: string; line?: number }>();
  const [file, setFile] = useState<WorkspaceFile>();
  const [source, setSource] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const reply = await call({ op: "workspace-files", cwd });
    setFiles(reply?.workspaceFiles?.files ?? []);
    setMore(!!reply?.workspaceFiles?.more);
  }, [call, cwd]);
  useEffect(() => { if (active) void load(); }, [active, load]);
  const choose = useCallback((path: string, line?: number) => {
    setSelected({ path, line });
    setOpen(current => new Set([...current, ...path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"))]));
  }, []);
  useEffect(() => {
    if (!target) return;
    if (target.path) choose(target.path, target.line);
    else search.current?.focus();
  }, [target, choose]);
  const path = selected?.path;
  useEffect(() => {
    if (!path || !active) return;
    let live = true;
    void call({ op: "workspace-file", cwd, path }).then(reply => {
      if (live) setFile(reply?.workspaceFile ?? { path, size: 0, reason: "Could not open this file." });
    });
    return () => { live = false; };
  }, [call, cwd, path, active]);
  const tree = useMemo(() => buildTree(files ?? []), [files]);
  const term = query.trim().toLowerCase();
  const matches = useMemo(() => term ? (files ?? []).map(item => ({ item, score: matchFile(item, term) })).filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, matchLimit).map(row => row.item) : [], [files, term]);

  const reference = (kind: "file" | "folder", item: string) => ({ kind, id: `${cwd}/${item}`, label: item.slice(item.lastIndexOf("/") + 1), detail: item });
  const fileRow = (item: string, depth: number, full = false, index = -1) => {
    const cut = item.lastIndexOf("/") + 1;
    return <button type="button" key={item} className="tree-row" style={{ paddingInlineStart: 10 + depth * 13 }} title={item}
      data-selected={item === path || undefined} data-cursor={index === cursor || undefined}
      onPointerDown={event => startContextDrag(event, reference("file", item))} onClick={() => choose(item)}>
      <FileTextIcon size={14} /><span>{item.slice(cut)}</span>{full && <small>{item.slice(0, cut - 1)}</small>}</button>;
  };
  const rows = (at: Folder, prefix: string, depth: number): React.ReactNode[] => [
    ...[...at.folders].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, child]) => {
      // Folders that only hold another folder share one row, the way editors show them.
      let id = prefix + name, label = name, inner = child;
      while (!inner.files.length && inner.folders.size === 1) {
        const [next, only] = [...inner.folders][0];
        id += "/" + next; label += "/" + next; inner = only;
      }
      const expanded = open.has(id);
      return [<button type="button" key={id + "/"} className="tree-row" aria-expanded={expanded} style={{ paddingInlineStart: 10 + depth * 13 }}
        onPointerDown={event => startContextDrag(event, reference("folder", id))} onClick={() => setOpen(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; })}>
        <CaretRightIcon size={11} />{expanded ? <FolderOpenIcon size={14} /> : <FolderIcon size={14} />}<span>{label}</span></button>,
      ...(expanded ? rows(inner, id + "/", depth + 1) : [])];
    }),
    ...at.files.map(item => fileRow(item, depth + .9)),
  ];
  const markdown = !!file?.text && /\.(md|mdx|markdown)$/i.test(file.path);
  const shown = file?.path === path ? file : undefined;
  return <section className="files-panel" aria-label="Project files" data-open={!!path || undefined}>
    <div className="files-tree">
      <div className="panel-toolbar">
        <label className="omp-search"><MagnifyingGlassIcon size={13} /><input ref={search} type="search" value={query} placeholder="Find a file" aria-label="Find a file"
          onChange={event => { setQuery(event.target.value); setCursor(0); }} onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setCursor(value => Math.max(0, Math.min(matches.length - 1, value + (event.key === "ArrowDown" ? 1 : -1))));
            } else if (event.key === "Enter" && matches[cursor]) choose(matches[cursor]);
            else if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); }
          }} /></label>
        <Button size="icon-xs" variant="ghost-muted" aria-label="Refresh files" title="Refresh" onClick={() => void load()}><ArrowClockwiseIcon /></Button>
      </div>
      <div className="panel-scroll">
        {term ? matches.length ? matches.map((item, index) => fileRow(item, 0, true, index)) : <p className="diff-note">No matching files.</p> : rows(tree, "", 0)}
        {!files && <p className="diff-note">Reading files…</p>}
        {files?.length === 0 && <p className="diff-note">This folder has no files.</p>}
        {more && <p className="diff-note">This project has more files than the list can show. Search covers the ones listed.</p>}
      </div>
    </div>
    <div className="files-view">
      {!path ? <div className="panel-empty"><FileTextIcon size={22} />Choose a file to read it here.</div> : <>
        <div className="panel-toolbar">
          <Button className="files-back" size="icon-xs" variant="ghost-muted" aria-label="Back to files" onClick={() => setSelected(undefined)}><ArrowLeftIcon /></Button>
          <span className="files-path" title={path}><bdi>{path}</bdi></span>
          {markdown && <Button size="xs" variant="ghost-muted" onClick={() => setSource(!source)}>{source ? "Preview" : "Source"}</Button>}
          <Button size="icon-xs" variant="ghost-muted" aria-label="Mention this file in the chat" title="Mention in chat" onClick={() => mention(path)}><AtIcon /></Button>
          <Button size="icon-xs" variant="ghost-muted" aria-label="Copy path" title="Copy path" onClick={() => void window.ryoni?.copyText(path)}><CopyIcon /></Button>
        </div>
        <div className="panel-scroll">
          {shown?.reason ? <div className="panel-empty"><FileTextIcon size={22} />{shown.reason}</div>
            : shown?.image ? <div className="file-image"><img src={shown.image} alt={shown.path} /></div>
              : shown && markdown && !source ? <div className="file-document"><OmpAnswerBody text={shown.text!} /></div>
                : shown && <FileView file={shown} line={selected?.line} />}
        </div>
      </>}
    </div>
  </section>;
}
