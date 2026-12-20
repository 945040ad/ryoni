import { ArrowsClockwiseIcon, ClipboardIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { botMemoryLimit, type BotDocumentName, type BotFileDocument, type BotTurnMode } from "../bot-files-api";
import type { Bot } from "../model";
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

export function BotInstructionPane({ botId, document, title, call, onDirty, effective, visible = true, memoryUse }: {
  memoryUse?: Bot["memoryUse"];
  botId: string; document: BotDocumentName; title: string; call: EngineCall; effective?: boolean; visible?: boolean;
  onDirty: (document: BotDocumentName, dirty: boolean) => void;
}) {
  const [file, setFile] = useState<BotFileDocument>();
  const [edit, setEdit] = useState<{ text: string; revision: string }>();
  const [loading, setLoading] = useState(true);
  const dirty = !!edit && edit.text !== file?.text;
  useEffect(() => onDirty(document, dirty), [onDirty, document, dirty]);
  const memory = document === "MEMORY.md";
  const conflict = file && edit && file.revision !== edit.revision;
  const length = edit?.text.length ?? file?.text.length ?? 0;
  const over = memory && length > botMemoryLimit && length >= (file?.text.length ?? 0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<"document" | "prompt">("document");
  useEffect(() => {
    let live = true;
    setLoading(true);
    void call({ op: "bot-file-read", botId, path: document }).then(result => {
      if (!live) return;
      setLoading(false);
      setFile(result?.botFile);
      setError(result?.botFileError ?? (result?.botFile ? "" : "Could not read the document."));
    });
    return () => { live = false; };
  }, [botId, call, document, refresh]);

  async function save() {
    if (!file || !edit || saving || loading || over || conflict) return;
    setSaving(true);
    setError("");
    try {
      const result = await call({ op: "bot-document-save", botId, path: document, text: edit.text, revision: edit.revision,
        expectedMemoryUse: memory ? memoryUse ?? "all" : undefined });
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
        <Button variant="ghost-muted" size="icon-xs" title="Reload document" aria-label="Reload document" disabled={saving || loading}
          onClick={() => setRefresh(value => value + 1)}><ArrowsClockwiseIcon /></Button>
        {edit === undefined && <Button variant="outline" size="xs" disabled={loading || !file} onClick={() => setEdit(file)}>
          <PencilSimpleIcon /> {memory ? file?.text.trim() ? "Edit notes" : "Add a note" : "Edit Markdown"}
        </Button>}
      </div>}
    </header>
    {tab === "prompt" ? visible && <EffectivePrompt botId={botId} call={call} /> : <>
      {effective && <p className="bot-document-filename"><code>{document}</code></p>}
      {error && <p role="alert" className="bot-file-note">{error}</p>}
      {edit !== undefined ? <>
        {conflict && <div className="document-conflict" role="alert">
          <p>This file changed while you were editing. Compare the latest version below with your draft.</p>
          <pre>{file.text || "(Empty file)"}</pre>
          <Button variant="outline" size="xs" onClick={() => setEdit(file)}>Use latest version</Button>
          <Button variant="ghost-muted" size="xs" onClick={() => setEdit({ ...edit, revision: file.revision })}>Keep my draft</Button>
        </div>}
        <textarea value={edit.text} onChange={event => setEdit({ ...edit, text: event.target.value })} readOnly={saving}
          placeholder={memory ? "I prefer a short summary before the details." : undefined}
          autoFocus aria-label={`Edit ${title}`} rows={memory ? 8 : 12} />
        {memory && <p className="bot-file-note" role={over ? "alert" : "status"}>{length.toLocaleString()} of {botMemoryLimit.toLocaleString()} characters. {over
          ? "Shorten the notes to save." : file?.text && !length ? "Saving will clear this bot’s notes." : "Leave out passwords and keys."}</p>}
        <div className="bot-document-actions bot-document-save">
          <Button variant="ghost-muted" size="sm" disabled={saving} onClick={() => { setError(""); setEdit(undefined); }}>Cancel edit</Button>
          <Button size="sm" disabled={saving || loading || !file || over || conflict || edit.text === file?.text} onClick={() => void save()}>
            {saving ? "Saving…" : memory ? edit.text.trim() ? "Save notes" : "Clear notes" : "Save document"}
          </Button>
        </div>
      </> : file && memory && !file.text.trim() ? <div className="empty-memory">
        <strong>No saved notes yet</strong>
        <p>Add a preference here or choose “Save to bot memory” on a message.</p>
      </div> : file ? <DocumentMarkdown body={file.text} botId={botId} path={document} call={call} /> : !error &&
        <p role="status" className="bot-file-note">Loading document…</p>}
    </>}
  </section>;
}
