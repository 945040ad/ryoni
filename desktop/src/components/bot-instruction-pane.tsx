import { ArrowsClockwiseIcon, ClipboardIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { BotDocumentName, BotFileDocument, BotTurnMode } from "../bot-files-api";
import type { EngineCall } from "../engine-api";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { DocumentMarkdown } from "./document-markdown";

const modeNames: Record<BotTurnMode, string> = { chat: "Conversation", automation: "Automation", connector: "Connector delivery" };

function EffectivePrompt({ botId, call }: { botId: string; call: EngineCall }) {
  const [mode, setMode] = useState<BotTurnMode>("chat");
  const [prompt, setPrompt] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setPrompt("");
    setError("");
    void call({ op: "bot-effective-prompt", botId, mode }).then(result => {
      if (!live) return;
      setPrompt(result?.botPrompt ?? "");
      setError(result?.botFileError ?? (result?.botPrompt ? "" : "Could not read the effective prompt."));
    });
    return () => { live = false; };
  }, [botId, call, mode, refresh]);
  return <div className="bot-effective-prompt">
    <div className="bot-document-toolbar">
      <ChoiceSelect aria-label="Bot turn type" value={mode} onValueChange={selectedValue => setMode(selectedValue as BotTurnMode)}>
        {(Object.entries(modeNames) as [BotTurnMode, string][]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </ChoiceSelect>
      <div className="bot-document-actions"><Button variant="ghost-muted" size="icon-xs" aria-label="Refresh effective prompt" title="Refresh effective prompt" onClick={() => setRefresh(value => value + 1)}><ArrowsClockwiseIcon /></Button>
      <Button variant="ghost-muted" size="xs" disabled={!prompt} onClick={() => void window.ryoni?.copyText(prompt)}><ClipboardIcon /> Copy prompt</Button></div>
    </div>
    <p>System prompt Ryoni passes to the bot runtime for this turn type.</p>
    {error ? <p className="bot-file-note" role="alert">{error}</p> : prompt ? <pre className="document-source">{prompt}</pre> : <p className="bot-file-note" role="status">Loading prompt…</p>}
  </div>;
}

export function BotInstructionPane({ botId, document, title, call, effective, visible = true }: {
  botId: string; document: BotDocumentName; title: string; call: EngineCall; effective?: boolean; visible?: boolean;
}) {
  const [file, setFile] = useState<BotFileDocument>();
  const [edit, setEdit] = useState<string>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<"document" | "prompt">("document");
  useEffect(() => {
    let live = true;
    void call({ op: "bot-file-read", botId, path: document }).then(result => {
      if (!live) return;
      setFile(result?.botFile);
      setError(result?.botFileError ?? (result?.botFile ? "" : "Could not read the document."));
    });
    return () => { live = false; };
  }, [botId, call, document, refresh]);

  async function save() {
    if (!file || edit === undefined || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await call({ op: "bot-document-save", botId, path: document, text: edit, revision: file.revision });
      if (result?.botFile) { setFile(result.botFile); setEdit(undefined); }
      else setError(result?.botFileError ?? "Could not save the document.");
    } finally { setSaving(false); }
  }

  return <section className="bot-document-pane" aria-label={title}>
    <header className="bot-document-toolbar">
      {effective ? <div className="document-switch" aria-label="Instruction view">
        <Button variant="ghost-muted" size="xs" aria-pressed={tab === "document"} onClick={() => setTab("document")}>Instructions</Button>
        <Button variant="ghost-muted" size="xs" aria-pressed={tab === "prompt"} onClick={() => setTab("prompt")}>Effective prompt</Button>
      </div> : <code>{document}</code>}
      {tab === "document" && <div className="bot-document-actions">
        <Button variant="ghost-muted" size="icon-xs" title="Reload document" aria-label="Reload document" disabled={saving}
          onClick={() => setRefresh(value => value + 1)}><ArrowsClockwiseIcon /></Button>
        {edit === undefined && <Button variant="outline" size="xs" disabled={!file} onClick={() => setEdit(file?.text)}>
          <PencilSimpleIcon /> Edit Markdown
        </Button>}
      </div>}
    </header>
    {tab === "prompt" ? visible && <EffectivePrompt botId={botId} call={call} /> : <>
      {effective && <p className="bot-document-filename"><code>{document}</code></p>}
      {error && <p role="alert" className="bot-file-note">{error}</p>}
      {edit !== undefined ? <>
        <textarea value={edit} onChange={event => setEdit(event.target.value)} autoFocus aria-label={`Edit ${title}`} rows={12} />
        <div className="bot-document-actions bot-document-save">
          <Button variant="ghost-muted" size="sm" disabled={saving} onClick={() => { setError(""); setEdit(undefined); }}>Cancel edit</Button>
          <Button size="sm" disabled={saving || edit === file?.text} onClick={() => void save()}>{saving ? "Saving…" : "Save document"}</Button>
        </div>
      </> : file ? <DocumentMarkdown body={file.text} botId={botId} path={document} call={call} /> : !error &&
        <p role="status" className="bot-file-note">Loading document…</p>}
    </>}
  </section>;
}
