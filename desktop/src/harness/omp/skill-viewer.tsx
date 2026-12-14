import { ArrowLeftIcon, ArrowsClockwiseIcon, CodeIcon, CopyIcon, FileImageIcon, FileTextIcon, FloppyDiskIcon, FolderOpenIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { EngineCall } from "../../engine-api";
import type { OmpLibraryRequest, OmpSkill, OmpSkillDetail, OmpSkillRevision } from "./library-api";
import { Button } from "../../ui/button";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Tooltip } from "../../ui/tooltip";
import { SkillHistory } from "./skill-history";
import { OmpAnswerBody } from "../../components/chat/transcript";

export const originLabels: Record<OmpSkill["origin"], string> = { preinstalled: "Preinstalled", profile: "OMP profile", global: "Global",
  project: "Project", registry: "Registry", generated: "OMP generated" };
const drafts = new Map<string, { revision: string; text: string }>();

export function OmpSkillViewer({ call, cwd, skill, source, command, close, exclude }: {
  call: EngineCall; cwd?: string; skill: OmpSkill; source: string; command: boolean; close: () => void; exclude?: () => void;
}) {
  const [active, setActive] = useState<string>();
  const [detail, setDetail] = useState<OmpSkillDetail>();
  const [sourceMode, setSourceMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [base, setBase] = useState<string>();
  const [previewEdits, setPreviewEdits] = useState(false);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(false);
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState<() => void>();
  const selected = detail?.selected;
  const selectedKey = selected ? `${skill.id}:${selected.path}` : "";
  const dirty = editing && selected?.text !== draft;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setCopied(false);
    setError("");
    void call({ op: "omp-skill-detail", cwd, id: skill.id, file: active }).then(reply => {
      if (!live) return;
      setLoading(false);
      if (reply?.ompSkillDetail) {
        const next = reply.ompSkillDetail.selected;
        const saved = drafts.get(`${skill.id}:${next.path}`);
        setDetail(reply.ompSkillDetail);
        setEditing(!!saved && next.editable === true);
        setBase(saved?.revision ?? next.revision);
        setDraft(saved?.text ?? next.text ?? "");
        setPreviewEdits(false);
        if (saved && saved.revision !== next.revision) setError("This file changed on disk. Your draft is still open.");
      } else setError(reply?.ompSkillError ?? "This skill file could not be opened.");
    });
    return () => { live = false; };
  }, [active, call, cwd, reload, skill.id]);

  const show = selected?.kind === "markdown" && (editing ? previewEdits : !sourceMode);
  const displayed = editing ? draft : selected?.text;
  const provenance = detail?.provenance;
  function navigate(action: () => void) {
    if (saving || loading) return;
    if (dirty) setConfirm(() => action);
    else action();
  }
  function update(text: string) {
    setDraft(text);
    if (!selectedKey || !base) return;
    if (text === selected?.text) drafts.delete(selectedKey);
    else drafts.set(selectedKey, { revision: base, text });
  }
  async function save(version?: OmpSkillRevision) {
    const revision = version ? selected?.revision : base;
    if (!selected || !revision || saving || loading) return false;
    setSaving(true);
    setError("");
    const target = { cwd, id: skill.id, file: selected.path, revision };
    const action: OmpLibraryRequest = version ? { ...target, op: "omp-skill-restore", version: version.id } : { ...target, op: "omp-skill-save", text: draft };
    try {
      const reply = await call(action);
      if (!reply?.ompSkillDetail) { setError(reply?.ompSkillError ?? "Could not save the skill."); return false; }
      drafts.delete(selectedKey);
      setDetail(reply.ompSkillDetail);
      setBase(reply.ompSkillDetail.selected.revision);
      setDraft(reply.ompSkillDetail.selected.text ?? "");
      setEditing(false);
      setStatus(version ? "Restored as a new version" : "Saved");
      return true;
    } finally { setSaving(false); }
  }

  function chooseFile(file: string) {
    if (file === selected?.path) return;
    navigate(() => { setActive(file); setStatus(""); });
  }
  function resolveLink(url: string) {
    if (url.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(url)) return;
    let path: string;
    try { path = decodeURIComponent(url.split(/[?#]/, 1)[0]); }
    catch { return; }
    if (!path) return;
    const parts = selected?.path.split("/").slice(0, -1) ?? [];
    for (const part of path.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") { if (!parts.length) return; parts.pop(); }
      else parts.push(part);
    }
    return detail?.files.find(file => file.path === parts.join("/"))?.path;
  }
  return <div className="omp-skill-viewer">
    <div className="omp-library-heading">
      <Button size="icon-sm" variant="ghost-muted" aria-label="Back to skills" onClick={() => navigate(close)}><ArrowLeftIcon /></Button>
      <div className="omp-skill-identity"><h2>{skill.name}</h2><small>{source}</small></div>
      <span className="omp-skill-origin" data-origin={skill.origin}>{skill.kind === "agent" ? "Bundled agent" : originLabels[skill.origin]}</span>
    </div>
    {!!skill.description && <p className="omp-skill-description">{skill.description}</p>}
    {!skill.kind && <code className="omp-skill-source-path">{skill.path}</code>}
    {(command || provenance || skill.hidden) && <div className="omp-skill-metadata">
      {command && <code>/skill:{skill.name}</code>}
      {skill.hidden && <span>Hidden from the model prompt</span>}
      {!!provenance?.projects && <span>{provenance.projects} {provenance.projects === 1 ? "project" : "projects"}</span>}
      {!!provenance?.sessions && <span>{provenance.sessions} {provenance.sessions === 1 ? "session" : "sessions"}</span>}
      {provenance?.updated && <span>Updated {new Date(provenance.updated).toLocaleDateString()}</span>}
    </div>}
    {history && detail?.history ? <SkillHistory call={call} cwd={cwd} skillId={skill.id} history={detail.history} file={selected?.path}
      editable={selected?.editable && !dirty} busy={saving || loading} restore={save}
      openFile={file => navigate(() => { setHistory(false); setActive(file); setStatus(""); })}
      close={() => { if (!saving) setHistory(false); }} /> : <div className="omp-skill-document">
      <nav className="omp-skill-files" aria-label="Skill files">
        <header><span>Files</span>{detail?.root && <Tooltip label="Open skill folder" target={<Button size="icon-xs" variant="ghost-muted"
          aria-label="Open skill folder" onClick={() => { if (detail.root) void window.ryoni?.revealWorkspace(detail.root); }}><FolderOpenIcon /></Button>} />}</header>
        {detail?.files.map(file => {
          const parts = file.path.split("/");
          const Icon = file.kind === "image" ? FileImageIcon : file.kind === "markdown" ? FileTextIcon : CodeIcon;
          return <button type="button" key={file.path} aria-current={(active ?? detail.files[0]?.path) === file.path ? "true" : undefined}
            aria-label={file.path} onClick={() => chooseFile(file.path)}>
            <Icon size={14} /><span>{parts.length > 1 && <small>{parts.slice(0, -1).join("/")}/</small>}{parts.at(-1)}</span>
          </button>;
        })}
      </nav>
      <section className="omp-skill-file-view" aria-label="Skill document">
        <header><span>{selected?.path ?? (skill.kind === "agent" ? `${skill.name}.md` : "SKILL.md")}</span>
          {selected?.version && <small className="omp-skill-revision">v{selected.version}</small>}
          {selected?.kind === "markdown" && <Button size="xs" variant="ghost-muted" onClick={() => editing ? setPreviewEdits(!previewEdits) : setSourceMode(!sourceMode)}>
            {show ? editing ? "Write" : "Source" : "Preview"}
          </Button>}
          {selected?.text !== undefined && <Tooltip label={copied ? "Copied" : "Copy file"} target={<Button size="icon-xs" variant="ghost-muted" aria-label="Copy file"
            onClick={async () => setCopied(!!await window.ryoni?.copyText(selected.text!))}><CopyIcon /></Button>} />}
          {!!detail?.history?.length && <Button size="xs" variant="ghost-muted" onClick={() => setHistory(true)}>History</Button>}
          {selected?.editable && !editing && <Button size="xs" variant="outline" disabled={loading} onClick={() => {
            setEditing(true); setPreviewEdits(false); setBase(selected.revision); setDraft(selected.text ?? ""); setStatus("");
          }}><PencilSimpleIcon />Edit</Button>}
        </header>
        {error && <div className="omp-skill-editor-notice" role="alert"><span>{error}</span>
          {editing && <Button size="xs" variant="outline" onClick={() => navigate(() => setReload(value => value + 1))}>
            <ArrowsClockwiseIcon />Load latest saved file
          </Button>}
        </div>}
        <div className="omp-skill-file-content" data-editing={editing && !show || undefined}>
          {loading ? <p role="status">Reading the skill…</p> : editing && !show ?
            <textarea aria-label={`Edit ${selected?.path}`} value={draft} autoFocus spellCheck={false} maxLength={275000}
              onChange={event => update(event.target.value)} onKeyDown={event => {
                if (event.key === "s" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); if (dirty) void save(); }
              }} />
            : selected?.image ? <img src={`data:${selected.mime};base64,${selected.image}`} alt={selected.path} />
            : displayed === undefined ? !error && <p>Preview unavailable. Open the skill folder to view this file.</p>
            : show ? <OmpAnswerBody text={displayed.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")}
              documentLink={{ resolve: resolveLink, open: chooseFile }} />
            : <pre>{displayed}</pre>}
        </div>
        {(editing || status) && <footer className="omp-skill-editor-bar">
          <span role="status">{editing ? dirty ? "Unsaved changes" : "Editing" : status}</span>
          {editing && <>
            <Button size="xs" variant="ghost-muted" disabled={saving} onClick={() => navigate(() => { setEditing(false); setError(""); })}>Cancel</Button>
            <Button size="xs" disabled={!dirty || saving} onClick={() => void save()}><FloppyDiskIcon />{saving ? "Saving…" : "Save changes"}</Button>
          </>}
        </footer>}
      </section>
    </div>}
    {exclude && !history && <div className="workspace-actions"><Button size="sm" variant="outline" onClick={() => navigate(exclude)}>Exclude from discovery</Button></div>}
    {confirm && <AlertDialog.Root open onOpenChange={open => { if (!open) setConfirm(undefined); }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="overlay-scrim settings-confirm-scrim" />
        <AlertDialog.Popup className="overlay-content settings-confirm-popup">
          <div className="overlay-heading"><div>
            <AlertDialog.Title>Discard unsaved edits?</AlertDialog.Title>
            <AlertDialog.Description>Your saved version will stay in the skill’s history.</AlertDialog.Description>
          </div></div>
          <div className="overlay-footer">
            <AlertDialog.Close render={<Button size="sm" variant="ghost-muted" />}>Keep editing</AlertDialog.Close>
            <Button size="sm" variant="destructive-outline" onClick={() => {
              drafts.delete(selectedKey); setDraft(selected?.text ?? ""); setEditing(false); setConfirm(undefined); confirm();
            }}>Discard edits</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>}
  </div>;
}
