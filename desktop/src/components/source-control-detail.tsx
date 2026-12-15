import {
  ArrowLeftIcon as ArrowLeft, CheckIcon as Check, CheckCircleIcon as CheckCircle2,
  CaretRightIcon as ChevronRight, CircleIcon as CircleDot, CopyIcon as Copy,
  ArrowSquareOutIcon as ExternalLink, GitCommitIcon as GitCommitHorizontal, GitMergeIcon as GitMerge,
  GitPullRequestIcon as GitPullRequest, ChatTeardropTextIcon as MessageSquare, PencilSimpleIcon as Pencil,
  PlusIcon as Plus, ArrowsClockwiseIcon as RefreshCw, DotsThreeIcon, ArrowRightIcon, ListChecksIcon, FilesIcon,
} from "@phosphor-icons/react";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EngineCall } from "../engine-api";
import type { ForgeChange, ForgeContent, ForgeDetail, ForgeFile, ForgeKind, ForgeTab } from "../source-control-api";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { ForgeMarkdown } from "./forge-markdown";
import { VoiceComposerControl, type DictationTarget, type VoiceSubmitHandle } from "./voice-composer-control";

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
export function forgeDate(value?: string) {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? shortDate.format(timestamp) : "";
}

export function ForgeStateIcon({ item, kind }: { item: Pick<ForgeDetail, "state" | "draft">; kind: ForgeKind }) {
  const Icon = item.state === "merged" ? GitMerge : kind === "issues" ? item.state === "closed" ? CheckCircle2 : CircleDot : GitPullRequest;
  return <Icon size={15} className="forge-state-icon" data-kind={kind} data-state={item.draft ? "draft" : item.state} aria-hidden="true" />;
}

export function ForgeStateLabel({ item, caret }: { item: Pick<ForgeDetail, "state" | "draft" | "stateReason">; caret?: ReactNode }) {
  return <span className="forge-state-label" data-state={item.draft ? "draft" : item.state}>{item.state === "merged" ? "Merged" : item.state === "closed" ? item.stateReason === "not_planned" ? "Not planned" : "Closed" : item.draft ? "Draft" : "Open"}{caret}</span>;
}

function Label({ title, children }: { title: string; children: ReactNode }) {
  return <label className="forge-field"><span>{title}</span>{children}</label>;
}

type DetailEditor = { kind: "edit" | "labels" | "assignees" | "reviewers" | "review" | "merge" } |
  { kind: "line-comment"; path: string; line: number; side: "LEFT" | "RIGHT"; sha: string };

function DetailEditorDialog({ editor, detail, close, submit, choices }: {
  editor: DetailEditor; detail: ForgeDetail; close: () => void; submit: (change: ForgeChange) => Promise<boolean>;
  choices?: { labels: { name: string }[]; people: string[] };
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [decision, setDecision] = useState<"COMMENT" | "APPROVE" | "REQUEST_CHANGES">("COMMENT");
  const listId = useId();
  const title = {
    edit: "Edit details", labels: "Edit labels", assignees: "Assign people", reviewers: "Request reviewers",
    review: "Submit review", merge: "Merge pull request", "line-comment": "Comment on a line",
  }[editor.kind];
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const field = (key: string) => String(fields.get(key) ?? "");
    const separated = (key: string) => field(key).split(",").map(value => value.trim()).filter(Boolean);
    let change: ForgeChange;
    switch (editor.kind) {
      case "edit": change = { action: "edit", title: field("title"), body: field("body") }; break;
      case "labels": change = { action: "labels", labels: separated("labels") }; break;
      case "assignees": case "reviewers": change = { action: editor.kind, logins: separated("people") }; break;
      case "review": change = { action: "review", decision, body: field("body") }; break;
      case "line-comment": change = { action: "line-comment", path: editor.path, line: editor.line, side: editor.side, sha: editor.sha, body: field("body") }; break;
      case "merge": change = { action: "merge", method: field("method") as "merge" | "squash" | "rebase", sha: detail.headSha ?? "" }; break;
    }
    setBusy(true);
    setFailed(false);
    try { if (await submit(change)) close(); else setFailed(true); }
    finally { setBusy(false); }
  }
  return <Overlay open close={close} title={title}>
    <form onSubmit={save} className="forge-form">
      {editor.kind === "edit" && <Label title="Title"><input name="title" defaultValue={detail.title} maxLength={256} required /></Label>}
      {editor.kind === "review" && <Label title="Review outcome"><ChoiceSelect aria-label="Review outcome" value={decision} onValueChange={selectedValue => setDecision(selectedValue as typeof decision)}>
        <option value="COMMENT">Comment</option><option value="APPROVE">Approve</option><option value="REQUEST_CHANGES">Request changes</option>
      </ChoiceSelect></Label>}
      {(editor.kind === "edit" || editor.kind === "review" || editor.kind === "line-comment") && <Label title={editor.kind === "edit" ? "Description" : "Comment"}>
        <textarea name="body" rows={5} defaultValue={editor.kind === "edit" ? detail.body : ""} required={editor.kind === "line-comment" || (editor.kind === "review" && decision !== "APPROVE")} />
      </Label>}
      {editor.kind === "line-comment" && <small className="forge-muted">{editor.path} · Line {editor.line}</small>}
      {editor.kind === "labels" && <Label title="Labels, separated by commas">
        <input name="labels" list={listId} defaultValue={detail.labels.map(label => label.name).join(", ")} />
        <datalist id={listId}>{choices?.labels.map(label => <option key={label.name} value={label.name} />)}</datalist>
      </Label>}
      {(editor.kind === "assignees" || editor.kind === "reviewers") && <Label title="GitHub usernames, separated by commas">
        <input name="people" list={listId} defaultValue={editor.kind === "assignees" ? detail.assignees.join(", ") : ""} required={editor.kind === "reviewers"} />
        <datalist id={listId}>{choices?.people.map(login => <option key={login} value={login} />)}</datalist>
      </Label>}
      {editor.kind === "merge" && <>
        <p>Merge <strong>{detail.head}</strong> into <strong>{detail.base}</strong> on GitHub.</p>
        <Label title="Merge method"><ChoiceSelect aria-label="Merge method" name="method"><option value="squash">Squash and merge</option><option value="merge">Merge commit</option><option value="rebase">Rebase and merge</option></ChoiceSelect></Label>
      </>}
      {failed && <p role="alert" className="forge-error">GitHub did not save the change. Your draft is still here.</p>}
      <div className="forge-form-actions"><Button type="button" variant="ghost-muted" size="sm" onClick={close}>Cancel</Button>
        <Button type="submit" size="sm" disabled={busy}>{busy ? "Saving…" : title === "Edit details" || title === "Edit labels" || title === "Assign people" ? "Save" : title}</Button></div>
    </form>
  </Overlay>;
}

function Patch({ file, comment }: { file: ForgeFile; comment?: (line: number, side: "LEFT" | "RIGHT") => void }) {
  if (!file.patch) return <p className="forge-muted forge-file-placeholder">GitHub did not provide a text patch for this file.</p>;
  let oldLine = 0, newLine = 0;
  return <div className="forge-patch" role="region" aria-label={`Diff for ${file.name}`} tabIndex={0}>
    {file.patch.split("\n").map((content, index) => {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(content);
      if (hunk) {
        oldLine = Number(hunk[1]);
        newLine = Number(hunk[2]);
        return <div className="forge-hunk" key={index}>{content}</div>;
      }
      const removed = content.startsWith("-"), added = content.startsWith("+"), context = content.startsWith(" ");
      const old = !added && (removed || context) ? oldLine++ : undefined;
      const next = !removed && (added || context) ? newLine++ : undefined;
      const line = next ?? old;
      return <div className="forge-diff-line" data-change={added ? "addition" : removed ? "deletion" : undefined} key={index}>
        <span>{old}</span><span>{next}</span>
        {comment && !!line && <button type="button" title="Add line comment" aria-label={`Comment on ${file.name} line ${line}`}
          onClick={() => comment(line, removed ? "LEFT" : "RIGHT")}><Plus size={12} /></button>}
        <code>{content}</code>
      </div>;
    })}
  </div>;
}

const tabs: readonly { id: ForgeTab; label: string }[] = [
  { id: "conversation", label: "Conversation" }, { id: "checks", label: "Checks" }, { id: "files", label: "Files" }, { id: "commits", label: "Commits" },
];

export function SourceControlDetail({ cwd, expectedRepository, kind, id, call, report, close, discuss, initial }: {
  cwd: string; expectedRepository: string; kind: ForgeKind; id: number; call: EngineCall; report: () => void; close: () => void;
  discuss: (item: Pick<ForgeDetail, "number" | "title" | "url" | "repository">) => void;
  initial?: ForgeTab | "merge" | "reviewers" | "assignees";
}) {
  const [detail, setDetail] = useState<ForgeDetail>();
  const [failure, setFailure] = useState("");
  const [tab, setTab] = useState<ForgeTab>(initial === "checks" || initial === "files" || initial === "commits" ? initial : "conversation");
  const [content, setContent] = useState<ForgeContent>();
  const [checks, setChecks] = useState<ForgeContent["checks"]>();
  const [loadingContent, setLoadingContent] = useState(false);
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<DetailEditor>();
  const [options, setOptions] = useState<{ labels: { name: string }[]; people: string[] }>();
  const [comment, setComment] = useState("");
  const [dictatingComment, setDictatingComment] = useState(false);
  const commentForm = useRef<HTMLFormElement>(null);
  const commentInput = useRef<HTMLTextAreaElement>(null);
  const commentVoice = useRef<VoiceSubmitHandle>(null);
  const commentPosting = useRef(false);
  const commentTarget = useRef<DictationTarget>({
    focus: () => commentInput.current?.focus(),
    captureText() {
      const input = commentInput.current;
      if (!input) return () => false;
      const { value, selectionStart, selectionEnd } = input;
      return text => {
        if (!text || commentInput.current !== input) return false;
        const current = input.value;
        const from = current === value ? selectionStart : input.selectionStart;
        const to = current === value ? selectionEnd : input.selectionEnd;
        const start = current.slice(0, from), end = current.slice(to);
        const before = /\S$/.test(start) ? " " : "";
        const after = /^\S/.test(end) ? " " : "";
        setComment(start + before + text + after + end);
        return true;
      };
    },
  });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [revision, refresh] = useState(0);
  const pull = kind === "pulls";

  useEffect(() => {
    let open = true;
    void call({ op: "forge-detail", cwd, expectedRepository, kind, number: id }).then(reply => {
      if (!open) return;
      if (reply?.forgeDetail) setDetail(reply.forgeDetail);
      else setFailure(reply?.forgeError ?? "Could not load the item.");
    });
    return () => { open = false; };
  }, [call, cwd, expectedRepository, kind, id, revision]);

  const activeTab = tab;
  useEffect(() => {
    let open = true;
    setLoadingContent(true);
    void call({ op: "forge-content", cwd, expectedRepository, kind, number: id, tab: activeTab, page }).then(reply => {
      if (!open) return;
      const next = reply?.forgeContent;
      if (next) setContent(previous => page > 1 ? {
        comments: [...previous?.comments ?? [], ...next.comments ?? []],
        files: [...previous?.files ?? [], ...next.files ?? []],
        commits: [...previous?.commits ?? [], ...next.commits ?? []], references: [...previous?.references ?? [], ...next.references ?? []],
        checks: next.checks, more: next.more,
      } : next);
      else setFailure(reply?.forgeError ?? "Could not load this tab.");
      setLoadingContent(false);
    });
    return () => { open = false; };
  }, [call, cwd, expectedRepository, kind, id, activeTab, page, revision]);

  useEffect(() => {
    if (!pull || activeTab !== "conversation") return;
    let current = true;
    void call({ op: "forge-content", cwd, expectedRepository, kind, number: id, tab: "checks" }).then(reply => {
      if (current) setChecks(reply?.forgeContent?.checks);
    });
    return () => { current = false; };
  }, [call, cwd, expectedRepository, kind, id, activeTab, pull, revision]);

  useEffect(() => {
    if (initial !== "merge" && initial !== "reviewers" && initial !== "assignees") return;
    setEditor({ kind: initial });
    if (initial !== "merge") void call({ op: "forge-options", cwd, expectedRepository }).then(reply => setOptions(reply?.forgeOptions));
  }, [call, cwd, expectedRepository, initial]);

  function showTab(next: typeof tab) {
    if (next === tab) return;
    setFailure("");
    setContent(undefined);
    setPage(1);
    setTab(next);
  }

  async function change(change: ForgeChange) {
    setFailure("");
    setBusy(true);
    try {
      const reply = await call({ op: "forge-change", cwd, expectedRepository, kind, number: id, change });
      if (!reply?.forgeChanged) { setFailure(reply?.forgeError ?? "GitHub could not save this change."); return false; }
      setPage(1);
      refresh(value => value + 1);
      report();
      return true;
    } finally { setBusy(false); }
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || commentPosting.current || commentVoice.current?.finalize(() => commentForm.current?.requestSubmit()) || !comment.trim()) return;
    commentPosting.current = true;
    try {
      if (await change({ action: "comment", body: comment })) setComment(value => value === comment ? "" : value);
    } finally {
      commentPosting.current = false;
    }
  }

  function edit(next: DetailEditor) {
    setEditor(next);
    if (next.kind === "labels" || next.kind === "assignees" || next.kind === "reviewers") {
      void call({ op: "forge-options", cwd, expectedRepository }).then(reply => setOptions(reply?.forgeOptions));
    }
  }

  const detailLabel = pull ? "Pull request details" : "Issue details";
  const open = detail?.state === "open";
  const editableMerge = !!detail && open && !detail.draft && !!detail.headSha && detail.mergeable !== false;
  const top = (
    <header className="forge-detail-top">
      <div className="forge-detail-identity">
        <Button size="sm" variant="ghost-muted" className="forge-detail-back" aria-label={`Back to ${pull ? "pull requests" : "issues"}`} onClick={close}><ArrowLeft />{!pull && "GitHub list"}</Button>
        {detail?.repository && <span>{detail.repository.owner} / {detail.repository.name}</span>}
        <span><code>#{id}</code></span>
      </div>
      {detail && <div className="forge-detail-tools">
        {pull && open && <Button size="xs" variant="outline" disabled={busy} onClick={() => edit({ kind: "review" })}><MessageSquare /> Review</Button>}
        <Button size="xs" variant={pull ? "outline" : "default"} onClick={() => discuss(detail)}><ArrowRightIcon /> Start workspace</Button>
        <Button title={copied ? "Copied" : "Copy GitHub link"} aria-label="Copy GitHub link" size="icon-sm" variant="ghost-muted"
          onClick={async () => setCopied(!!await window.ryoni?.copyText(detail.url))}>{copied ? <Check /> : <Copy />}</Button>
        <Button title="Open on GitHub" aria-label="Open on GitHub" size="icon-sm" variant="ghost-muted" onClick={() => void window.ryoni?.openGitHubPage(detail.url)}><ExternalLink /></Button>
        <Button title="Refresh details" aria-label="Refresh details" size="icon-xs" variant="ghost-muted" onClick={() => { setPage(1); refresh(value => value + 1); }}><RefreshCw /></Button>
        <Popover.Root>
          <Popover.Trigger render={<Button size="icon-sm" variant="ghost-muted" aria-label="Item actions" />}><DotsThreeIcon weight="bold" /></Popover.Trigger>
          <Popover.Portal><Popover.Positioner sideOffset={5} align="end" className="forge-popover-position"><Popover.Popup className="forge-popover forge-action-menu">
            <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => edit({ kind: "edit" })}><Pencil /> Edit details</Popover.Close>
            {detail.state !== "merged" && <Popover.Close render={<Button size="xs" variant="ghost-muted" />} disabled={busy}
              onClick={() => void change({ action: "state", state: open ? "closed" : "open" })}>{open ? "Close" : "Reopen"}{pull ? " pull request" : " issue"}</Popover.Close>}
            {pull && open && <>
              <Popover.Close render={<Button size="xs" variant="ghost-muted" />} disabled={busy} onClick={() => void change({ action: "draft", draft: !detail.draft })}>{detail.draft ? "Mark ready for review" : "Convert to draft"}</Popover.Close>
              <Popover.Close render={<Button size="xs" variant="ghost-muted" />} disabled={busy || !detail.headSha} onClick={() => void change({ action: "update-branch", sha: detail.headSha! })}>Update branch</Popover.Close>
            </>}
          </Popover.Popup></Popover.Positioner></Popover.Portal>
        </Popover.Root>
      </div>}
    </header>
  );
  if (!detail) return <section className="forge-detail" aria-label={detailLabel}>{top}
    <p className={failure ? "forge-error" : "forge-muted"} role="status">{failure || "Loading details…"}</p></section>;

  return <section className="forge-detail" aria-label={detailLabel}>
    {top}
    <div className="forge-detail-heading">
      <h2>{detail.title}{!pull && <small> #{id}</small>}</h2>
      <div className="forge-detail-meta-row">
        <div className="forge-detail-byline">
          <ForgeStateLabel item={detail} />
          {detail.author && <><span className="forge-author-avatar" aria-hidden="true">{detail.author.slice(0, 1).toUpperCase()}</span><strong>{detail.author}</strong></>}
          <time dateTime={detail.created}>{forgeDate(detail.created)}</time>
          {detail.head && detail.base && <span className="forge-branches"><code>{detail.base}</code><ArrowLeft size={12} /><code>{detail.head}</code></span>}
        </div>
      </div>
    </div>
    {pull && <nav className="forge-detail-tabs" aria-label="Pull request sections">
      {tabs.map(item => <button key={item.id} type="button" aria-current={tab === item.id ? "page" : undefined} onClick={() => showTab(item.id)}>
        {item.id === "conversation" ? <MessageSquare size={14} /> : item.id === "checks" ? <ListChecksIcon size={14} /> : item.id === "files" ? <FilesIcon size={14} /> : <GitCommitHorizontal size={14} />}
        {item.label}{item.id === "files" && typeof detail.changedFiles === "number" && <small>{detail.changedFiles}</small>}
      </button>)}
    </nav>}
    {pull && <div className="forge-merge-bar"><span><GitMerge size={14} />{detail.state === "merged" ? "Merged" : open && detail.mergeable === false ? "Merge conflicts" : "Merge"}</span>
      {open && <Button variant="outline" size="sm" disabled={busy || !editableMerge} onClick={() => edit({ kind: "merge" })}><GitMerge /> Merge pull request</Button>}
    </div>}
    <div className="forge-detail-scroll" key={tab}>
      {failure && <p className="forge-error" role="alert">{failure}</p>}
      {!pull && <div className="forge-issue-fields">
        <div><header>Status</header><ChoiceSelect aria-label="Issue status" disabled={busy} value={open ? "open" : detail.stateReason === "not_planned" ? "not_planned" : "completed"}
          onValueChange={selectedValue => { const value = selectedValue; void change(value === "open" ? { action: "state", state: "open" } : { action: "state", state: "closed", reason: value === "not_planned" ? "not_planned" : "completed" }); }}>
          <option value="open">Open</option><option value="completed">Closed as completed</option><option value="not_planned">Closed as not planned</option>
        </ChoiceSelect></div>
        <div><header><span>Assignees</span><Button size="icon-xs" variant="ghost-muted" aria-label="Assign people" onClick={() => edit({ kind: "assignees" })}><Pencil /></Button></header><span>{detail.assignees.join(", ") || "No one assigned"}</span></div>
        <div><header><span>Labels</span><Button size="icon-xs" variant="ghost-muted" aria-label="Edit labels" onClick={() => edit({ kind: "labels" })}><Pencil /></Button></header><span>{detail.labels.length ? detail.labels.map(label => <span className="forge-label" key={label.name}>{label.name}</span>) : "No labels"}</span></div>
        <div><header>Workspace</header><Button variant="ghost-muted" size="xs" onClick={() => discuss(detail)}>Start workspace</Button></div>
      </div>}
      <div className="forge-detail-body" data-properties={pull && tab === "conversation" || undefined}>
      <div className="forge-detail-main">
      {tab === "conversation" && <section aria-label="Description" className="forge-detail-description">
        <header><strong>{detail.author}</strong><small>Updated {forgeDate(detail.updated)}</small><Button size="icon-xs" variant="ghost-muted" aria-label="Edit description" onClick={() => edit({ kind: "edit" })}><Pencil /></Button></header>
        <div>{detail.body ? <ForgeMarkdown body={detail.body} call={call} /> : <p className="forge-muted">No description.</p>}</div>
      </section>}
      {activeTab === "conversation" && <>
        <h3 className="forge-activity-heading"><MessageSquare size={14} /> Comments</h3>
        {!!content?.references?.length && <div className="forge-checks" aria-label="Linked items">{content.references.map(reference => <article key={reference.url}>
          {reference.kind === "pulls" ? <GitPullRequest size={14} /> : <CircleDot size={14} />}
          <span><strong>{reference.title}</strong><small>#{reference.number}</small></span>
          <Button size="icon-xs" variant="ghost-muted" aria-label={`Open linked item ${reference.number}`}
            onClick={() => void window.ryoni?.openGitHubPage(reference.url)}><ExternalLink /></Button>
        </article>)}</div>}
        <div className="forge-comments">
          {content?.comments?.map(row => <article key={row.id}>
            <header><MessageSquare size={13} /><strong>{row.author}</strong><time>{forgeDate(row.at)}</time>{row.state && <small>{row.state.toLowerCase().replaceAll("_", " ")}</small>}</header>
            {row.path && <small>{row.path}</small>}
            {row.body && <ForgeMarkdown body={row.body} call={call} />}
          </article>)}
        </div>
        <form className="forge-comment-form" ref={commentForm} onSubmit={submitComment}>
          <textarea ref={commentInput} aria-label="Comment" placeholder="Write a comment…" rows={3} value={comment} onChange={event => setComment(event.target.value)} />
          <div className="forge-comment-actions">
            <VoiceComposerControl ref={commentVoice} composer={commentTarget} project={cwd} label="Dictate comment"
              disabled={busy} onActiveChange={setDictatingComment} />
            <Button size="sm" type="submit" disabled={busy || (!comment.trim() && !dictatingComment)}>Comment</Button>
          </div>
        </form>
      </>}
      {activeTab === "files" && content?.files?.map(file => <details key={file.name} className="forge-file">
        <summary><ChevronRight size={13} /><span>{file.name}</span><small className="forge-add">+{file.additions}</small><small className="forge-delete">−{file.deletions}</small></summary>
        <Patch file={file} comment={detail.headSha && detail.state === "open" ? (line, side) => edit({ kind: "line-comment", path: file.name, line, side, sha: detail.headSha! }) : undefined} />
      </details>)}
      {activeTab === "commits" && <div className="forge-checks">{content?.commits?.map(commit => <article key={commit.sha}>
        <GitCommitHorizontal size={15} /><span><strong>{commit.title}</strong><small>{commit.author} · {commit.sha.slice(0, 7)}</small></span>
        {commit.url && <Button size="icon-xs" variant="ghost-muted" aria-label="Open commit on GitHub" onClick={() => void window.ryoni?.openGitHubPage(commit.url!)}><ExternalLink /></Button>}
      </article>)}</div>}
      {activeTab === "checks" && <div className="forge-checks">{content?.checks?.map((check, index) => <article key={`${check.name}-${index}`}>
        <CircleDot size={15} data-kind={check.result} /><span><strong>{check.name}</strong><small>{check.result || check.status}</small>
          {check.output && <details className="forge-check-output"><summary>Check output</summary><ForgeMarkdown body={check.output} call={call} /></details>}</span>
        {check.run && (check.result === "failure" || check.result === "timed_out") && <Button size="xs" variant="ghost-muted" disabled={busy}
          onClick={() => void change({ action: "rerun-checks", run: check.run! })}>Rerun failed jobs</Button>}
        {check.url && check.url.startsWith("https://github.com/") && <Button size="icon-xs" variant="ghost-muted" aria-label="Open check on GitHub" onClick={() => void window.ryoni?.openGitHubPage(check.url!)}><ExternalLink /></Button>}
      </article>)}{content && !content.checks?.length && <p className="forge-muted">No checks reported.</p>}</div>}
      {loadingContent && <p className="forge-muted" role="status">Loading…</p>}
      {content?.more && <Button size="xs" variant="ghost-muted" disabled={loadingContent} onClick={() => setPage(value => value + 1)}>Show more</Button>}
      </div>
      {pull && tab === "conversation" && <aside className="forge-properties" aria-label="Properties">
        <div><header><span>Labels</span><Button size="icon-xs" title="Edit labels" aria-label="Edit labels" variant="ghost-muted" onClick={() => edit({ kind: "labels" })}><Pencil /></Button></header>
          <div>{detail.labels.length ? detail.labels.map(label => <span className="forge-label" key={label.name}>{label.name}</span>) : "No labels"}</div></div>
        <div><header><span>Assignees</span><Button size="icon-xs" title="Assign people" aria-label="Assign people" variant="ghost-muted" onClick={() => edit({ kind: "assignees" })}><Pencil /></Button></header>
          <div>{detail.assignees.join(", ") || "Unassigned"}</div></div>
        {pull && <div><header><span>Reviewers</span>{detail.state === "open" && <Button size="icon-xs" title="Request reviewers" aria-label="Request reviewers" variant="ghost-muted"
          onClick={() => edit({ kind: "reviewers" })}><Plus /></Button>}</header><div>{detail.requestedReviewers.join(", ") || "No pending requests"}</div></div>}
        <div className="forge-side-checks"><header><span>Checks</span><Button size="xs" variant="ghost-muted" onClick={() => showTab("checks")}>View </Button></header>
          {checks ? checks.length ? checks.slice(0, 5).map(check => <span key={`${check.name}/${check.url}`}><CircleDot size={12} />{check.name}</span>) : <span>No checks</span> : <span>Loading…</span>}
        </div>
      </aside>}
      </div>
    </div>
    {editor && <DetailEditorDialog editor={editor} detail={detail} choices={options} close={() => setEditor(undefined)} submit={change} />}
  </section>;
}
