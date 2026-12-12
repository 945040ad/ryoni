import {
  BookmarkIcon as Bookmark, CaretDownIcon as ChevronDown, CaretLeftIcon, CaretRightIcon,
  CircleHalfTiltIcon as CircleDot, ArrowSquareOutIcon as ExternalLink, FunnelSimpleIcon as Filter,
  GithubLogoIcon as Github, GitPullRequestIcon as GitPullRequest,
  FolderSimpleIcon, GitBranchIcon, PlusIcon as Plus, ArrowsClockwiseIcon as RefreshCw, MagnifyingGlassIcon as Search, XIcon as X,
} from "@phosphor-icons/react";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EngineCall } from "../engine-api";
import type { ForgeChange, ForgeItem, ForgeKind, ForgePage, ForgeReply, ForgeState } from "../source-control-api";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { SourceControlDetail } from "./source-control-detail";
import { ForgeWorkItemList, type WorkItemSource, type WorkItemView } from "./forge-work-item-list";
import "./source-control.css";

type Filters = { state: ForgeState; query: string; author: string; label: string; assignee: string; reviewedBy: string };
type SavedView = { name: string; filters: Filters };
const defaults: Filters = { state: "open", query: "", author: "", label: "", assignee: "", reviewedBy: "" };
const saveKey = (cwd: string, kind: ForgeKind) => `ryoni-forge-views:${kind}:${cwd}`;
type DiscussItem = WorkItemSource;

export function SourceControlNavigation({ selected, open }: { selected?: ForgeKind; open: (kind: ForgeKind) => void }) {
  return <nav className="forge-sidebar-utilities" aria-label="Source control">
    <Button size="compact" variant="ghost-muted" aria-current={selected === "issues" ? "page" : undefined}
      onClick={() => open("issues")}><CircleDot /> Issues</Button>
    <Button size="compact" variant="ghost-muted" aria-current={selected === "pulls" ? "page" : undefined}
      onClick={() => open("pulls")}><GitPullRequest /> Pull requests</Button>
  </nav>;
}

function FilterMenu({ filters, use, pull, open, load }: { filters: Filters; use: (filters: Filters) => void; pull: boolean;
  open: boolean; load: (value: boolean) => void }) {
  return <Popover.Root open={open} onOpenChange={load}>
    <Popover.Trigger render={<Button size="sm" variant="ghost-muted" />}><Filter /> Filters
      {(filters.author || filters.label || filters.assignee || filters.reviewedBy) && <span className="forge-active-filter" aria-label="Active filters" />}
    </Popover.Trigger>
    <Popover.Portal><Popover.Positioner sideOffset={6} align="end" className="forge-popover-position">
      <Popover.Popup className="forge-popover">
        {([["author", "Author"], ["label", "Label"], ["assignee", "Assignee"], ...(pull ? [["reviewedBy", "Requested reviewer"]] : [])] as
          [keyof Filters, string][]).map(([key, label]) => <label className="forge-field" key={key}>
            <span>{label}</span><input type="text" value={filters[key]} onChange={event => use({ ...filters, [key]: event.target.value })} />
          </label>)}
        <Button size="xs" variant="ghost-muted" onClick={() => use({ ...defaults, query: filters.query, state: filters.state })}>Clear filters</Button>
      </Popover.Popup>
    </Popover.Positioner></Popover.Portal>
  </Popover.Root>;
}

function CreateForgeItem({ kind, call, cwd, repository, onClose, onCreated }: {
  kind: ForgeKind; call: EngineCall; cwd: string; repository?: ForgePage["repository"]; onClose: () => void; onCreated: (number: number) => void;
}) {
  const [options, setOptions] = useState<ForgeReply["forgeOptions"]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pull = kind === "pulls";
  useEffect(() => {
    if (!pull) return;
    let live = true;
    void call({ op: "forge-options", cwd }).then(reply => { if (live) setOptions(reply?.forgeOptions); });
    return () => { live = false; };
  }, [call, cwd, pull]);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (key: string) => String(values.get(key) ?? "");
    const title = get("title"), body = get("body");
    const change: ForgeChange = pull ? { action: "new-pull", title, body, base: get("base"), head: get("head"), draft: values.has("draft") }
      : { action: "new-issue", title, body };
    setBusy(true);
    setError("");
    try {
      const reply = await call({ op: "forge-change", kind, cwd, change });
      if (reply?.forgeChanged?.number) onCreated(reply.forgeChanged.number);
      else setError(reply?.forgeError ?? "Could not create this item.");
    } finally { setBusy(false); }
  }
  return <Overlay open close={onClose} title={pull ? "New pull request" : "New issue"}
    description={repository ? `${repository.owner}/${repository.name}` : undefined}>
    <form className="forge-form" onSubmit={send}>
      <label className="forge-field"><span>Title</span><input name="title" required maxLength={256} autoFocus /></label>
      {pull && <div className="forge-branch-fields">
        <label className="forge-field"><span>Base branch</span><input key={options?.repository.defaultBranch ?? "base"}
          name="base" defaultValue={options?.repository.defaultBranch} required /></label>
        <label className="forge-field"><span>Compare branch</span><input key={options?.branch ?? "head"} name="head" defaultValue={options?.branch} required /></label>
      </div>}
      <label className="forge-field"><span>Description</span><textarea name="body" rows={6} /></label>
      {pull && <label className="forge-inline-field"><input name="draft" type="checkbox" />Create as draft</label>}
      {error && <p role="alert" className="forge-error">{error}</p>}
      <div className="forge-form-actions"><Button size="sm" type="button" variant="ghost-muted" onClick={onClose}>Cancel</Button>
        <Button size="sm" type="submit" disabled={busy}>{busy ? "Creating…" : pull ? "Create pull request" : "Create issue"}</Button></div>
    </form>
  </Overlay>;
}

function SavedViews({ cwd, kind, filters, apply }: { cwd: string; kind: ForgeKind; filters: Filters; apply: (filters: Filters) => void }) {
  const [views, setViews] = useState<SavedView[]>(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(saveKey(cwd, kind)) ?? "[]");
      return Array.isArray(parsed) ? parsed.filter(value => value && typeof value.name === "string" && value.filters) : [];
    }
    catch { return []; }
  });
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  function update(values: SavedView[]) {
    setViews(values);
    try { localStorage.setItem(saveKey(cwd, kind), JSON.stringify(values)); }
    catch { /* This window still keeps the view. */ }
  }
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger render={<Button size="xs" variant="ghost-muted" />}><Bookmark /> Views <ChevronDown /></Popover.Trigger>
    <Popover.Portal><Popover.Positioner sideOffset={6} align="end" className="forge-popover-position">
      <Popover.Popup className="forge-popover">
        {views.map(view => <div key={view.name} className="forge-saved-view">
          <Button size="xs" variant="ghost-muted" onClick={() => { apply(view.filters); setOpen(false); }}>{view.name}</Button>
          <Button size="icon-xs" variant="ghost-muted" aria-label={`Remove ${view.name}`} onClick={() => update(views.filter(item => item !== view))}><X /></Button>
        </div>)}
        <form className="forge-save-view" onSubmit={event => {
          event.preventDefault();
          if (!name.trim()) return;
          update([{ name: name.trim(), filters }, ...views.filter(view => view.name !== name.trim())].slice(0, 15));
          setName("");
          setOpen(false);
        }}>
          <input aria-label="View name" placeholder="Name this view" value={name} maxLength={50} required onChange={event => setName(event.target.value)} />
          <Button size="xs" type="submit">Save view</Button>
        </form>
      </Popover.Popup>
    </Popover.Positioner></Popover.Portal>
  </Popover.Root>;
}

export function SourceControlView({ cwd, projects, kind, call, startChat, selectKind, showLocal, toolbarStart }: {
  cwd?: string; projects?: string[]; kind: ForgeKind; call: EngineCall; startChat: (draft: string, project: string) => Promise<boolean>;
  toolbarStart?: ReactNode;
  selectKind?: (kind: ForgeKind) => void; showLocal?: () => void;
}) {
  const [filters, setFilters] = useState<Filters>(defaults);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ForgePage>();
  const [selected, setSelected] = useState<{ number: number; cwd: string; view?: WorkItemView }>();
  const [starting, setStarting] = useState<DiscussItem>();
  const [startBusy, setStartBusy] = useState(false);
  const [startError, setStartError] = useState("");
  const [startFolder, setStartFolder] = useState<string>();
  const [showProjects, setShowProjects] = useState(false);
  const [scope, setScope] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, refresh] = useState(0);
  const [creating, setCreating] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const listScroll = useRef<HTMLDivElement>(null);
  const scrollPosition = useRef(0);
  const detailPage = useRef<HTMLDivElement>(null);
  const changing = useRef(new Set<string>());
  const pull = kind === "pulls";
  const projectKey = [...new Set([...(cwd ? [cwd] : []), ...(projects ?? [])])].join("\0");
  const launchCwd = scope || data?.project || cwd || projects?.[0];

  useLayoutEffect(() => {
    if (selected !== undefined) detailPage.current?.querySelector<HTMLButtonElement>(".forge-detail-back")?.focus({ preventScroll: true });
    else if (listScroll.current && opener.current) {
      listScroll.current.scrollTop = scrollPosition.current;
      if (opener.current.isConnected) opener.current.focus({ preventScroll: true });
    }
  }, [selected]);

  useEffect(() => {
    const paths = projectKey.split("\0").filter(Boolean);
    if (!paths.length) return;
    let live = true;
    setError("");
    setLoading(true);
    const timer = window.setTimeout(() => {
      void call({ op: "forge-list", cwd: scope || paths[0], projects: !scope ? paths : undefined, kind, ...filters, page }).then(reply => {
        if (!live) return;
        const next = reply?.forgePage;
        if (next) setData(next);
        else setError(reply?.forgeError ?? "Could not open this project’s source control.");
        setLoading(false);
      });
    }, filters.query ? 300 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [call, projectKey, scope, kind, filters, page, revision]);

  function apply(next: Filters) {
    setPage(1);
    setFilters(next);
  }

  function chooseWorkspace(item: DiscussItem) {
    setStarting(item);
    setStartError("");
    setStartFolder(undefined);
  }

  async function startWorkspace(isolate: boolean) {
    if (!starting || startBusy) return;
    const selected = starting.project || launchCwd;
    if (!selected) return;
    setStartBusy(true);
    setStartError("");
    let folder = startFolder ?? selected;
    try {
      if (isolate && !startFolder) {
        const reply = await call({ op: "forge-worktree", cwd: selected, kind, number: starting.number });
        if (!reply?.forgeWorktree) { setStartError(reply?.forgeError ?? "Could not create the worktree."); return; }
        folder = reply.forgeWorktree;
        setStartFolder(folder);
      }
      const draft = `Let’s discuss this ${pull ? "pull request" : "issue"}.\n\n#${starting.number} ${starting.title}\n${starting.url}`;
      if (await startChat(draft, folder)) setStarting(undefined);
      else setStartError("Could not open the conversation. You can retry here.");
    } finally { setStartBusy(false); }
  }

  const total = data?.total ?? 0;
  const maxPage = Math.max(1, Math.ceil(Math.min(1000, total) / (data?.pageSize ?? 30)));
  function openDetail(item: Pick<ForgeItem, "number" | "project">, view?: WorkItemView) {
    const folder = item.project || launchCwd;
    if (!folder) return;
    opener.current = document.activeElement as HTMLElement | null;
    scrollPosition.current = listScroll.current?.scrollTop ?? 0;
    setSelected({ number: item.number, cwd: folder, view });
  }
  function closeDetail() { setSelected(undefined); }
  async function changeItem(item: ForgeItem, change: ForgeChange) {
    const folder = item.project || launchCwd;
    if (!folder || changing.current.has(item.url)) return;
    changing.current.add(item.url);
    setError("");
    try {
      const response = await call({ op: "forge-change", cwd: folder, kind, number: item.number, change });
      if (!response?.forgeChanged) { setError(response?.forgeError ?? "GitHub could not save this change."); return; }
      refresh(value => value + 1);
    } finally { changing.current.delete(item.url); }
  }

  return <section className="forge-view" aria-label={pull ? "Pull requests" : "Issues"}>
    <div className="forge-list-pane" hidden={selected !== undefined}>
      <header className="forge-toolbar">
        <div className="forge-toolbar-row">
          {toolbarStart}
          <h2 className="forge-tasks-title">Tasks</h2>
          <div className="forge-provider"><Github size={15} /><span className="sr-only">GitHub</span></div>
          {projectKey && <ChoiceSelect compact aria-label="Project scope" value={scope} onValueChange={selectedValue => { setScope(selectedValue); setPage(1); setData(undefined); }}>
            <option value="">All projects</option>{projectKey.split("\0").map(path => <option value={path} key={path}>{path.split("/").filter(Boolean).at(-1)}</option>)}
          </ChoiceSelect>}
          {data?.repository && <Button variant="ghost-muted" size="icon-sm" aria-label="Open repository on GitHub" title="Open repository on GitHub"
            onClick={() => void window.ryoni?.openGitHubPage(data.repository.url)}><ExternalLink /></Button>}
          <div className="forge-toolbar-actions">
            <Button size="icon-sm" variant="ghost-muted" title="Refresh list" aria-label="Refresh list" disabled={loading}
              onClick={() => { setPage(1); refresh(value => value + 1); }}><RefreshCw /></Button>
            {data?.repository && <Button size="sm" aria-label={pull ? "New pull request" : "New issue"} onClick={() => setCreating(true)}><Plus /> New</Button>}
          </div>
        </div>
        <div className="forge-toolbar-row forge-query-row">
          <nav className="forge-mode" aria-label="Task sources">
            <button type="button" aria-label="Pull requests" aria-current={pull && !showProjects ? "page" : undefined} onClick={() => { setShowProjects(false); selectKind?.("pulls"); }}>PRs</button>
            <button type="button" aria-current={!pull && !showProjects ? "page" : undefined} onClick={() => { setShowProjects(false); selectKind?.("issues"); }}>Issues</button>
            <button type="button" aria-current={showProjects ? "page" : undefined} onClick={() => setShowProjects(true)}>Projects</button>
            {showLocal && <button type="button" onClick={showLocal}>Bot tasks</button>}
          </nav>
          <FilterMenu filters={filters} use={apply} pull={pull} open={showFilters} load={setShowFilters} />
          <label className="forge-search"><Search size={15} /><input value={filters.query} type="search" aria-label={pull ? "Search pull requests" : "Search issues"}
            placeholder={pull ? "Search pull requests…" : "Search issues…"} onChange={event => apply({ ...filters, query: event.target.value })} /></label>
          <ChoiceSelect compact aria-label="State filter" value={filters.state} onValueChange={selectedValue => apply({ ...filters, state: selectedValue as ForgeState })}>
            <option value="open">Open</option><option value="closed">Closed</option>{pull && <option value="merged">Merged</option>}<option value="all">All</option>
          </ChoiceSelect>
          <SavedViews key={launchCwd} cwd={launchCwd ?? ""} kind={kind} filters={filters} apply={apply} />
        </div>
      </header>
      {error && <p className="forge-error forge-list-notice" role="alert">{error}</p>}
      {showProjects ? <div className="forge-project-list" aria-label="Task projects">
        {projectKey ? projectKey.split("\0").map(path => <Button key={path} variant="ghost-muted" size="sm" onClick={() => {
          setScope(path); setPage(1); setData(undefined); setShowProjects(false);
        }}><FolderSimpleIcon /><span>{path.split("/").filter(Boolean).at(-1)}</span><small>{path}</small><CaretRightIcon /></Button>) :
          <p className="forge-muted">Add a project from the OMP sidebar.</p>}
      </div> : <div className="forge-list-scroll" ref={listScroll} aria-busy={loading || undefined}>
        {!!data?.items.length && <ForgeWorkItemList items={data.items} kind={kind} open={openDetail} start={chooseWorkspace} change={(item, value) => void changeItem(item, value)} />}
        {!projectKey && <div className="forge-no-project"><h2>Choose a project</h2><p>Add a GitHub project to see its issues and pull requests.</p></div>}
        {loading && !data?.items.length && <p className="forge-list-notice forge-muted" role="status">Loading…</p>}
        {!loading && !error && data && !data.items.length && <div className="forge-empty-list">
          {pull ? <GitPullRequest size={22} /> : <CircleDot size={22} />}<p>No {filters.query ? "matching" : filters.state === "all" ? "" : filters.state} {pull ? "pull requests" : "issues"}.</p>
        </div>}
      </div>}
      {!showProjects && data && maxPage > 1 && <footer className="forge-list-footer" aria-label="Pages">
        <Button size="xs" variant="ghost-muted" disabled={loading || page === 1} onClick={() => { setPage(value => value - 1); if (listScroll.current) listScroll.current.scrollTop = 0; }}><CaretLeftIcon /> Previous</Button>
        {[...new Set([1, Math.max(1, page - 1), page, Math.min(maxPage, page + 1), maxPage])].sort((a, b) => a - b).map(value =>
          <Button key={value} size="xs" variant={page === value ? "default" : "ghost-muted"} aria-current={page === value ? "page" : undefined} disabled={loading}
            onClick={() => { setPage(value); if (listScroll.current) listScroll.current.scrollTop = 0; }}>{value}</Button>)}
        <Button size="xs" variant="ghost-muted" disabled={loading || page >= maxPage} onClick={() => { setPage(value => value + 1); if (listScroll.current) listScroll.current.scrollTop = 0; }}>Next <CaretRightIcon /></Button>
      </footer>}
    </div>
    {selected !== undefined && <div className="forge-detail-page" ref={detailPage}>
      <SourceControlDetail key={`${selected.cwd}/${selected.number}`} cwd={selected.cwd} kind={kind} id={selected.number} initial={selected.view} call={call}
        discuss={item => chooseWorkspace({ ...item, project: selected.cwd })} close={closeDetail} report={() => refresh(value => value + 1)} />
    </div>}
    {starting && <Overlay open title="Start workspace" description={`#${starting.number} ${starting.title}`} close={() => { if (!startBusy) setStarting(undefined); }}>
      <div className="forge-form">
        {startFolder && <p className="forge-muted">{startFolder}</p>}
        <Button variant="outline" type="button" size="sm" disabled={startBusy} onClick={() => void startWorkspace(false)}><FolderSimpleIcon /> {startFolder ? "Open new worktree" : "Current project"}</Button>
        {!startFolder && <Button type="button" size="sm" disabled={startBusy} onClick={() => void startWorkspace(true)}><GitBranchIcon /> New worktree</Button>}
        {startBusy && <p className="forge-muted" role="status">Opening workspace…</p>}
        {startError && <p className="forge-error" role="alert">{startError}</p>}
      </div>
    </Overlay>}
    {creating && launchCwd && <CreateForgeItem cwd={launchCwd} kind={kind} call={call} repository={data?.repository} onClose={() => setCreating(false)} onCreated={id => {
      setCreating(false); openDetail({ number: id }); setPage(1); refresh(value => value + 1);
    }} />}
  </section>;
}
