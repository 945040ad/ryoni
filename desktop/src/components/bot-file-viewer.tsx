import { ClipboardIcon, FileMdIcon, FileTextIcon, FolderSimpleIcon, ListBulletsIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { BotFileDocument } from "../bot-files-api";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import { isImageFile, isMarkdownFile } from "./bot-file-browser";
import { DocumentMarkdown } from "./document-markdown";
import "./bot-workspace.css";

export function BotFileViewer({ botId, path, call, close, openFile }: { botId: string; path: string; call: EngineCall; close: () => void; openFile: (path: string) => void }) {
  const [file, setFile] = useState<BotFileDocument>();
  const [data, setData] = useState<string>();
  const [error, setError] = useState("");
  const markdown = isMarkdownFile(path);
  const image = isImageFile(path);
  const [source, setSource] = useState(false);
  const [outline, setOutline] = useState(true);
  const name = path.split("/").at(-1) ?? path;
  useEffect(() => {
    let open = true;
    void call({ op: image ? "bot-file-image" : "bot-file-read", botId, path }).then(result => {
      if (!open) return;
      setFile(result?.botFile);
      setData(result?.botFileImage);
      setError(result?.botFileError ?? (result?.botFile || result?.botFileImage ? "" : "Could not open this file."));
    });
    return () => { open = false; };
  }, [botId, call, image, path]);
  return <section className="bot-file-viewer" aria-label={`File preview for ${name}`} tabIndex={-1}
    onKeyDown={event => {
      if (event.key === "Escape") { close(); return; }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m" && markdown) {
        event.preventDefault();
        setSource(value => !value);
      }
    }}>
      <header className="bot-file-viewer-header">
        <div className="bot-file-location"><FolderSimpleIcon size={14} /><span>{path}</span></div>
        <div className="bot-file-viewer-actions">
          {markdown && <div className="document-switch" aria-label="Markdown view">
            <Button size="xs" variant="ghost-muted" aria-pressed={!source} onClick={() => setSource(false)}><FileMdIcon /> Preview</Button>
            <Button size="xs" variant="ghost-muted" aria-pressed={source} onClick={() => setSource(true)}><FileTextIcon /> Source</Button>
          </div>}
          {markdown && !source && <Button size="icon-xs" variant="ghost-muted" aria-label="Toggle outline" title="Toggle outline"
            aria-pressed={outline} onClick={() => setOutline(value => !value)}><ListBulletsIcon /></Button>}
          <Button size="icon-xs" variant="ghost-muted" aria-label="Copy relative path" title="Copy relative path" onClick={() => void window.ryoni?.copyText(path)}><ClipboardIcon /></Button>
          <Button size="icon-sm" variant="ghost-muted" aria-label="Close file preview" onClick={close}><XIcon /></Button>
        </div>
      </header>
      <div className="bot-file-viewer-body" key={path}>
        {error ? <p className="bot-file-note" role="alert">{error}</p> :
          data ? <img className="bot-file-image" src={data} alt={name} /> :
          file ? !file.text.length ? <p className="bot-file-note">This file is empty.</p> : markdown && !source ? <DocumentMarkdown body={file.text} botId={botId} path={path} call={call} openFile={openFile} outline={outline} /> :
            <pre className="document-source">{file.text}</pre> : <p className="bot-file-note" role="status">Loading file…</p>}
      </div>
  </section>;
}
