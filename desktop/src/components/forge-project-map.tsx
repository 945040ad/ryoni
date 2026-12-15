import { ArrowsOutSimpleIcon, CaretRightIcon, CaretDownIcon, FolderSimpleIcon, MagnifyingGlassIcon, TreeStructureIcon, MinusIcon, PlusIcon, CrosshairIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import type { ForgeCheckout, ForgeDiscovery, ForgeItem, ForgeKind, ForgePage } from "../source-control-api";
import { ProjectIcon } from "./projects/project-menu";
import { Button } from "../ui/button";
import { ForgeStateIcon } from "./source-control-detail";
import "./forge-project-map.css";

export interface ProjectNode {
  id: string;
  label: string;
  path: string;
  checkout?: ForgeCheckout;
  children: ProjectNode[];
  repos: ForgeCheckout[];
}

const repoName = ({ repository }: ForgeCheckout) => repository.owner + "/" + repository.name;
const basename = (path: string) => path.split("/").at(-1) || path;
const count = (node: ProjectNode) => node.repos.length + (node.repos.length === 1 ? " repository" : " repositories");

// Keep every working copy in the map. Deduplicate GitHub identities only within the selected subtree.
export function projectTree({ root, repositories }: ForgeDiscovery) {
  const top: ProjectNode = { id: "", label: basename(root), path: "", children: [], repos: [] };
  const folders = new Map([["", top]]);
  const parents = new Set<string>();
  for (const { cwd } of repositories) {
    for (let i = cwd.lastIndexOf("/"); i > root.length; i = cwd.lastIndexOf("/", i - 1))
      parents.add(cwd.slice(0, i));
  }
  for (const checkout of repositories) {
    const path = checkout.cwd.slice(root.length + 1);
    const parts = path.split("/");
    let parent = top;
    // A workspace can track its own work as well as the projects inside it.
    const group = parents.has(checkout.cwd);
    for (const part of group ? parts : parts.slice(0, -1)) {
      const key = parent.path ? parent.path + "/" + part : part;
      let folder = folders.get(key);
      if (!folder) {
        folder = { id: "folder:" + key, label: part, path: key, children: [], repos: [] };
        parent.children.push(folder);
        folders.set(key, folder);
      }
      parent = folder;
    }
    parent.children.push({ id: "repo:" + checkout.cwd, label: basename(checkout.cwd), path: path || ".",
      children: [], repos: [checkout], checkout });
  }
  const nodes: ProjectNode[] = [];
  function visit(node: ProjectNode) {
    nodes.push(node);
    if (node.checkout) return;
    node.children.sort((a, b) => Number(!!a.checkout) - Number(!!b.checkout) || a.label.localeCompare(b.label));
    const seen = new Set<string>();
    for (const child of node.children) {
      visit(child);
      for (const repo of child.repos) {
        const key = repoName(repo).toLowerCase();
        if (!seen.has(key)) { node.repos.push(repo); seen.add(key); }
      }
    }
  }
  visit(top);
  return { top, nodes };
}

export function scopeName(node: ProjectNode) {
  if (node.checkout) return repoName(node.checkout);
  if (!node.path && node.repos.length === 1 && node.children.length === 1) return repoName(node.repos[0]);
  return (node.path || "All repositories") + " · " + node.repos.length;
}

function Preview({ call, node, kind, show, open, fresh }: {
  call: EngineCall; node: ProjectNode; kind: ForgeKind; fresh: boolean; show: () => void; open: (item: ForgeItem) => void;
}) {
  const [data, setData] = useState<ForgePage>();
  const [error, setError] = useState("");
  const title = kind === "issues" ? "Issues" : "Pull requests";
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      const projects = node.repos.map(repo => repo.cwd);
      void call({ op: "forge-list", cwd: projects[0], projects, kind, refresh: fresh,
        expectedRepositories: Object.fromEntries(node.repos.map(repo => [repo.cwd, repo.repository.url])), state: "open", query: "", page: 1 }).then(reply => {
        if (!live) return;
        if (reply?.forgePage) setData(reply.forgePage);
        else setError(reply?.forgeError || "Could not load " + title.toLowerCase() + ".");
      });
    }, 120);
    return () => { live = false; window.clearTimeout(timer); };
  }, [call, node, kind, title, fresh]);
  return <section className="forge-preview-group">
    <Button size="sm" variant="ghost-muted" onClick={show} aria-label={"Show all " + title.toLowerCase()}>
      {title} {data && <small>{data.total}</small>}<CaretRightIcon />
    </Button>
    {error && <p role="alert" className="forge-error">{error}</p>}
    {data?.warnings?.map(message => <p key={message}>{message}</p>)}
    {!error && !data && <p role="status">Loading…</p>}
    {data && !data.items.length && !data.warnings?.length && <p>No open {title.toLowerCase()}</p>}
    {data?.items.slice(0, 6).map(item => <button key={item.url} type="button" className="forge-preview-item" onClick={() => open(item)}>
      <ForgeStateIcon kind={kind} item={item} />
      <span><strong>{item.title}</strong><small>{item.repository?.owner}/{item.repository?.name} #{item.number}</small></span>
    </button>)}
    {data && data.total > 6 && <Button variant="ghost-muted" size="xs" onClick={show}>View all {data.total} {title.toLowerCase()}</Button>}
  </section>;
}

// The workspace sits above its branches. Wrap wide rows as a group so a large
// project stays readable without forcing the work panel off screen.
const width = 174, height = 54, indent = 22, gap = 14, pad = 26;
type Position = { node: ProjectNode; x: number; y: number; path?: string };

function arrangement(top: ProjectNode, collapsed: Set<string>, needle: string, space: number) {
  const visible = new Map<ProjectNode, ProjectNode[]>();
  let depth = 1;
  function include(node: ProjectNode, level = 0, reveal = false): boolean {
    const match = reveal || !needle || (node.path + " " + (node.checkout ? repoName(node.checkout) : node.label)).toLowerCase().includes(needle);
    const children = !needle && collapsed.has(node.id) ? [] : node.children.filter(child => include(child, level + 1, match));
    if (!match && !children.length) return false;
    depth = Math.max(level, depth);
    visible.set(node, children);
    return true;
  }
  include(top);
  const groups = visible.get(top) ?? [];
  const lane = width + gap + indent * (depth - 1);
  const columns = Math.min(groups.length || 1, Math.max(1, Math.floor((space / .87 - pad * 2 + gap) / lane)));
  const span = columns * lane - gap + pad * 2;
  const root = { node: top, x: (span - width) / 2, y: pad };
  const points: Position[] = [root];
  const start = pad + height;
  let bottom = start;
  function branch(point: Position): number {
    points.push(point);
    const stem = point.x + indent / 2;
    let end = point.y + height;
    for (const child of visible.get(point.node) ?? []) {
      const x = point.x + indent, y = end + gap;
      const path = `M ${stem} ${point.y + height} V ${y + height / 2 - 9} q 0 9 9 9 H ${x}`;
      end = branch({ node: child, x, y, path });
    }
    return end;
  }
  for (let i = 0; i < groups.length; i += columns) {
    const line = groups.slice(i, i + columns);
    const y = bottom + 54;
    line.forEach((node, index) => {
      const x = (span - line.length * lane + gap) / 2 + index * lane;
      const center = x + width / 2;
      const path = i === 0
        ? `M ${span / 2} ${start} C ${span / 2} ${y - 18}, ${center} ${start + 18}, ${center} ${y}`
        : `M ${span / 2} ${start} v 12 q 0 10 -10 10 H 22 q -10 0 -10 10 V ${y - 37} q 0 10 10 10 H ${center - 10} q 10 0 10 10 V ${y}`;
      bottom = Math.max(bottom, branch({ node, x, y, path }));
    });
  }
  return { points, width: span, height: bottom + pad };
}

export function contains(node: ProjectNode, active: ProjectNode) {
  return node === active || !node.checkout && (!node.path || active.path === node.path || active.path.startsWith(node.path + "/"));
}

function initialFolds(top: ProjectNode, active: ProjectNode) {
  const folds = new Set<string>();
  if (top.repos.length > 12) {
    const visit = (node: ProjectNode) => {
      if (!node.checkout && !contains(node, active)) folds.add(node.id);
      node.children.forEach(visit);
    };
    visit(top);
  }
  return folds;
}

function ProjectCanvas({ top, active, select }: { top: ProjectNode; active: ProjectNode; select: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(() => initialFolds(top, active));
  const [zoom, setZoom] = useState<number>();
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const viewport = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();
  const graph = useMemo(() => arrangement(top, collapsed, needle, space.w), [top, collapsed, needle, space.w]);
  const fit = Math.min(space.w / graph.width, space.h / graph.height);
  const scale = zoom ?? Math.max(.87, Math.min(1.1, fit));
  function center() {
    const pane = viewport.current;
    const focus = pane?.querySelector<HTMLElement>("[data-selected]");
    if (focus) focus.scrollIntoView({ block: "center", inline: "center" });
  }
  useLayoutEffect(() => {
    const pane = viewport.current!;
    const observer = new ResizeObserver(() => setSpace({ w: pane.clientWidth, h: pane.clientHeight }));
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    // The scope picker can select a repository in a folded branch.
    setCollapsed(old => {
      if (!old.size) return old;
      const next = new Set(old);
      function expand(node: ProjectNode) {
        if (!contains(node, active)) return;
        next.delete(node.id);
        node.children.forEach(expand);
      }
      expand(top);
      return next.size === old.size ? old : next;
    });
  }, [active, top]);
  useLayoutEffect(() => {
    if (needle) viewport.current?.scrollTo(0, 0);
    else center();
  }, [active, needle, scale, graph]);
  function fold(id: string) {
    setCollapsed(old => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  const resize = (value: number) => setZoom(Math.min(1.75, Math.max(.35, value)));
  return <div className="forge-map">
    <div className="forge-map-tools">
      <label className="forge-search"><MagnifyingGlassIcon size={15} />
        <input type="search" aria-label="Find a folder or repository" placeholder="Find a folder or repository…" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <div role="group" aria-label="Map controls">
        <Button size="icon-sm" variant="ghost-muted" aria-label="Zoom out" title="Zoom out" disabled={scale <= .35} onClick={() => resize(scale - .15)}><MinusIcon /></Button>
        <button type="button" title="Reset zoom" aria-label="Reset zoom" onClick={() => setZoom(undefined)}>{Math.round(scale * 100)}%</button>
        <Button size="icon-sm" variant="ghost-muted" aria-label="Zoom in" title="Zoom in" disabled={scale >= 1.75} onClick={() => resize(scale + .15)}><PlusIcon /></Button>
        <Button size="icon-sm" variant="ghost-muted" aria-label="Fit map" title="Fit map" onClick={() => resize(Math.min(1.1, fit))}><ArrowsOutSimpleIcon /></Button>
        <Button size="icon-sm" variant="ghost-muted" aria-label="Center selection" title="Center selection" onClick={center}><CrosshairIcon /></Button>
      </div>
    </div>
    <div className="forge-map-scroll" ref={viewport} onPointerDown={e => {
      if (e.button !== 0 || (e.target as Element).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
    }} onPointerMove={e => {
      const pane = e.currentTarget;
      if (pane.hasPointerCapture(e.pointerId)) pane.scrollBy(-e.movementX, -e.movementY);
    }}>
      {needle && graph.points.length === 1 ? <p role="status" className="forge-muted">No matching folders or repositories.</p> :
        <div className="forge-map-scene" role="group" aria-label="Repository tree" style={{ width: graph.width, height: graph.height, zoom: scale }}>
          <svg width={graph.width} height={graph.height} fill="none" aria-hidden="true">
            {graph.points.map(({ node, path }) => path &&
              <path key={node.id} d={path} data-route={active !== top && (contains(node, active) || contains(active, node)) || undefined} />)}
          </svg>
          {graph.points.map(({ node, x, y }) => {
            const { id, path, checkout, label } = node;
            const Icon = node === top ? TreeStructureIcon : FolderSimpleIcon;
            const folded = collapsed.has(id);
            return <div key={id} className="forge-map-node" data-selected={node === active || undefined}
              data-root={node === top || undefined} data-repo={!!checkout || undefined} style={{ left: x, top: y, width, height }}>
              <button type="button" aria-pressed={node === active} title={checkout ? repoName(checkout) + " • " + path : path || label}
                aria-label={"Select " + (checkout ? "repository " + repoName(checkout) + " in " + path : "folder " + (path || label))}
                onClick={() => { if (folded) fold(id); select(id); }}>
                {checkout ? <ProjectIcon repository path={checkout.cwd} size={26} /> : <Icon size={20} weight="duotone" />}
                <span><strong>{label}</strong><small>{checkout ? repoName(checkout) : count(node)}</small></span>
              </button>
              {!checkout && !needle && <Button variant="ghost-muted" size="icon-sm" aria-expanded={!folded}
                aria-label={(folded ? "Expand " : "Collapse ") + label} onClick={() => fold(id)}>
                {folded ? <CaretRightIcon /> : <CaretDownIcon />}</Button>}
            </div>;
          })}
        </div>}
    </div>
  </div>;
}

export function ForgeProjectMap({ top, active, select, call, list, open, revision, fresh }: {
  top: ProjectNode; active: ProjectNode; select: (id: string) => void; call: EngineCall;
  list: (kind: ForgeKind) => void; open: (item: ForgeItem, kind: ForgeKind) => void; revision: number; fresh: boolean;
}) {
  const Icon = active === top ? TreeStructureIcon : FolderSimpleIcon;
  return <div className="forge-projects">
    <ProjectCanvas top={top} active={active} select={select} />
    <aside className="forge-preview" aria-label="Open work in selection" key={active.id + ":" + revision}>
      <header>{active.checkout ? <ProjectIcon repository path={active.checkout.cwd} size={38} /> : <Icon size={32} weight="duotone" />}<div><h3>{active.path && active.path !== "." ? active.path : active.label}</h3>
        <span>{active.checkout ? repoName(active.checkout) : count(active)}</span></div></header>
      {(["issues", "pulls"] as const).map(kind => <Preview key={kind} call={call} node={active} kind={kind} fresh={fresh}
        show={() => list(kind)} open={item => open(item, kind)} />)}
    </aside>
  </div>;
}
