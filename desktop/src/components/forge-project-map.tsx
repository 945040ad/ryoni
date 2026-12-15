import { ArrowsOutSimpleIcon, CaretRightIcon, FolderOpenIcon, SidebarSimpleIcon, FolderSimpleIcon, MagnifyingGlassIcon, TreeStructureIcon, MinusIcon, PlusIcon, CrosshairIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { reducedMotion, useCamera, type CameraView } from "../lib/use-camera";
import type { EngineCall } from "../engine-api";
import type { ForgeCheckout, ForgeDiscovery, ForgeItem, ForgeKind, ForgePage } from "../source-control-api";
import { ProjectIcon } from "./projects/project-menu";
import { Button } from "../ui/button";
import { ForgeStateIcon } from "./source-control-detail";
import "./forge-project-map.css";

export interface ProjectNode {
  id: string;
  label: string;
  order?: number;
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
    node.order = nodes.length;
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
const width = 182, height = 54, indent = 23, gap = 12, pad = 24;
type Position = { leaving?: boolean; node: ProjectNode; x: number; y: number; path?: string };

function arrangement(top: ProjectNode, collapsed: Set<string>, needle: string, space: number) {
  const visible = new Map<ProjectNode, ProjectNode[]>();
  // Column widths must not change when the deepest branch folds.
  function depthOf(node: ProjectNode): number {
    return node.children.length ? 1 + Math.max(...node.children.map(depthOf)) : 0;
  }
  const depth = Math.max(1, depthOf(top));
  function include(node: ProjectNode, reveal = false): boolean {
    const match = reveal || !needle || (node.path + " " + (node.checkout ? repoName(node.checkout) : node.label)).toLowerCase().includes(needle);
    const children = !needle && collapsed.has(node.id) ? [] : node.children.filter(child => include(child, match));
    if (!match && !children.length) return false;
    visible.set(node, children);
    return true;
  }
  include(top);
  const groups = visible.get(top) ?? [];
  const lane = width + gap + indent * (depth - 1);
  const groupCount = (needle ? groups : top.children).length;
  const columns = Math.min(groupCount || 1, Math.max(1, Math.floor((space / .87 - pad * 2 + gap) / lane)));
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
    const y = bottom + 48;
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

export interface MapSnapshot {
  active: string;
  query: string;
  collapsed: Set<string>;
  view: CameraView;
  preview: boolean;
}

type MapProps = {
  top: ProjectNode;
  active: ProjectNode;
  select: (id: string) => void;
  memory: RefObject<MapSnapshot | undefined>;
};

// Retain closing branches until their actual transitions settle. The same keyed
// elements can reverse direction immediately, even halfway through a fold.
function useBranches(points: Position[], world: RefObject<HTMLDivElement | null>) {
  const [last, setLast] = useState(points);
  const live = new Set(points.map(point => point.node.id));
  const closing = last === points ? [] : last.filter(point => !live.has(point.node.id));
  useLayoutEffect(() => {
    if (last === points) return;
    const motion = reducedMotion() ? [] : Array.from(world.current!.querySelectorAll(".forge-map-node[inert]")).flatMap(el => el.getAnimations());
    if (!motion.length) { setLast(points); return; }
    let current = true;
    void Promise.allSettled(motion.map(animation => animation.finished)).then(() => { if (current) setLast(points); });
    return () => { current = false; };
  }, [points, last, world]);
  // Moving an exiting element to the end of the DOM cancels its CSS transitions.
  return closing.length ? [...points, ...closing.map(point => ({ ...point, leaving: true }))]
    .sort((a, b) => a.node.order! - b.node.order!) : points;
}

function ProjectCanvas({ top, active, select, memory, preview, togglePreview }: MapProps & {
  preview: boolean; togglePreview: () => void;
}) {
  const [saved] = useState(() => memory.current);
  const [query, setQuery] = useState(saved?.active === active.id ? saved.query : "");
  const [collapsed, setCollapsed] = useState(() => saved?.collapsed ?? initialFolds(top, active));
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const { size, percent, place, zoom, view } = useCamera(viewport, world, null);
  const needle = query.trim().toLowerCase();
  const graph = useMemo(() => arrangement(top, collapsed, needle, size.width), [top, collapsed, needle, size.width]);
  const points = useBranches(graph.points, world);
  const previous = useRef<{ size: typeof size; query: string; active: string }>(undefined);
  const opening = useRef<ProjectNode>(undefined);
  const beforeSearch = useRef<CameraView>(undefined);
  const selected = graph.points.find(point => point.node === active);

  function frame(all: boolean, duration = 240) {
    const fit = Math.min(size.width / graph.width, (size.height - 92) / graph.height);
    const k = Math.max(all ? .2 : .87, Math.min(1.05, fit));
    place({ k, x: (size.width - graph.width * k) / 2, y: Math.max(46, (size.height - graph.height * k) / 2) }, duration);
  }

  function reveal(point: Position, { center = false, branch = false, duration = 200 } = {}) {
    const { x, y, k } = view.current;
    let right = point.x, bottom = point.y;
    if (branch) for (const child of graph.points) {
      if (!contains(point.node, child.node)) continue;
      right = Math.max(right, child.x);
      bottom = Math.max(bottom, child.y);
    }
    // Pan only past an edge. If the branch is too tall, keep its folder above the children.
    function adjust(start: number, end: number, card: number, space: number, inset: number) {
      if (center || card + inset * 2 >= space) return (space - card) / 2 - start;
      return Math.max(inset - start, Math.min(0, space - inset - end));
    }
    const moveX = adjust(x + point.x * k, x + (right + width) * k, width * k, size.width, 14);
    const moveY = adjust(y + point.y * k, y + (bottom + height) * k, height * k, size.height, 58);
    if (moveX || moveY) place({ k, x: x + moveX, y: y + moveY }, duration);
  }

  useLayoutEffect(() => {
    if (!size.width || !size.height) return;
    const old = previous.current;
    const resized = old && (old.size.width !== size.width || old.size.height !== size.height);
    previous.current = { size, query: needle, active: selected ? active.id : "" };
    if (!old) {
      if (saved) place(saved.view);
      else frame(false, 0);
    } else if (old.query !== needle) {
      if (!old.query) beforeSearch.current = view.current;
      if (!needle && beforeSearch.current) place(beforeSearch.current, 200);
      else frame(false);
    } else if (resized) {
      frame(false);
    }
    const expanded = opening.current && graph.points.find(point => point.node === opening.current);
    opening.current = undefined;
    if (expanded) reveal(expanded, { branch: true });
    else if (selected && ((old?.active ?? saved?.active) !== active.id || resized || old && old.query !== needle))
      reveal(selected, { duration: old ? 200 : 0 });
  }, [size, needle, active.id, selected, saved, graph]);

  useLayoutEffect(() => () => {
    memory.current = { active: active.id, query, collapsed, view: view.current, preview };
  }, [memory, active.id, query, collapsed, view, preview]);

  // A selection made through the scope picker may be inside a hidden branch.
  useLayoutEffect(() => {
    if (needle && !selected) setQuery("");
    setCollapsed(old => {
      const next = new Set(old);
      function expand(node: ProjectNode) {
        if (node === active || !contains(node, active)) return;
        next.delete(node.id);
        node.children.forEach(expand);
      }
      expand(top);
      return next.size === old.size ? old : next;
    });
  }, [active, top]);

  function fold(node: ProjectNode) {
    opening.current = collapsed.has(node.id) ? node : undefined;
    if (!collapsed.has(node.id) && contains(node, active) && node !== active) select(node.id);
    setCollapsed(old => {
      const next = new Set(old);
      if (next.has(node.id)) next.delete(node.id); else next.add(node.id);
      return next;
    });
  }
  function center() {
    if (selected) reveal(selected, { center: true });
    else setQuery("");
  }

  const empty = !!needle && graph.points.length === 1;
  return <div className="forge-map" onKeyDown={event => {
    if (event.target === search.current || event.altKey || event.metaKey || event.ctrlKey) return;
    switch (event.key) {
      case "/": search.current?.focus(); break;
      case "+": case "=": zoom(1.2); break;
      case "-": zoom(1 / 1.2); break;
      case "0": frame(true); break;
      case "1": zoom(1 / view.current.k); break;
      case "f": center(); break;
      default: return;
    }
    event.preventDefault();
  }}>
    <div className="forge-map-tools">
      <label className="forge-search"><MagnifyingGlassIcon size={15} />
        <input ref={search} type="search" aria-label="Find a folder or repository" placeholder="Find a folder or repository…" value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter" && !empty) {
              const result = graph.points.find(({ node }) => node !== top &&
                (node.label + " " + (node.checkout ? repoName(node.checkout) : "")).toLowerCase().includes(needle));
              if (result) { select(result.node.id); setQuery(""); viewport.current?.focus(); }
            }
          }} />
      </label>
      <Button size="icon-sm" variant="ghost-muted" aria-label={preview ? "Hide work panel" : "Show work panel"}
        title={preview ? "Hide work panel" : "Show work panel"} aria-expanded={preview} onClick={togglePreview}>
        <SidebarSimpleIcon weight={preview ? "fill" : "regular"} />
      </Button>
    </div>
    <div className="forge-map-scroll" ref={viewport} tabIndex={0} role="group" aria-label="Project map canvas">
      {empty && <p role="status" className="forge-muted">No matching folders or repositories.</p>}
      <div className="forge-map-scene" ref={world} role="group" aria-label="Repository tree"
        style={{ width: graph.width, height: graph.height }} hidden={empty || !size.width}>
        <svg width={graph.width} height={graph.height} fill="none" aria-hidden="true">
          {points.map(({ node, path, leaving }) => path &&
            <path key={node.id} d={path} pathLength={1} data-leaving={leaving}
              data-route={active !== top && (contains(node, active) || contains(active, node)) || undefined} />)}
        </svg>
        {points.map(point => {
          const { node, x, y } = point;
          const { id, path, checkout, label } = node;
          const folded = !needle && collapsed.has(id);
          const Icon = node === top ? TreeStructureIcon : folded ? FolderSimpleIcon : FolderOpenIcon;
          return <div key={id} className="forge-map-node" data-selected={node === active || undefined}
            data-root={node === top || undefined} data-repo={!!checkout || undefined} inert={point.leaving}
            style={{ transform: `translate(${x}px,${y}px)`, width, height }}
            onFocus={e => { if (e.target.matches(":focus-visible")) reveal(point); }}
            onKeyDown={e => {
              if (!checkout && !needle && e.key === (folded ? "ArrowRight" : "ArrowLeft")) {
                e.preventDefault();
                fold(node);
              }
            }}>
            <button type="button" aria-pressed={node === active} title={checkout ? repoName(checkout) + " • " + path : path || label}
              aria-label={"Select " + (checkout ? "repository " + repoName(checkout) + " in " + path : "folder " + (path || label))}
              onClick={() => {
                if (!checkout && !needle && (folded || (node === active && preview))) fold(node);
                select(id);
              }}>
              {checkout ? <ProjectIcon repository path={checkout.cwd} size={25} /> : <Icon size={22} weight="duotone" />}
              <span><strong>{label}</strong><small>{checkout ? repoName(checkout) : count(node)}</small></span>
            </button>
            {!checkout && !needle && <Button variant="ghost-muted" size="icon-sm" aria-expanded={!folded}
              aria-label={(folded ? "Expand " : "Collapse ") + label} onClick={() => fold(node)}>
              <CaretRightIcon weight="bold" /></Button>}
          </div>;
        })}
      </div>
    </div>
    <div className="forge-map-camera" role="group" aria-label="Map controls">
      <Button size="icon-sm" variant="ghost-muted" aria-label="Zoom out" title="Zoom out (−)" disabled={percent <= 20} onClick={() => zoom(1 / 1.2)}><MinusIcon /></Button>
      <button type="button" title="Actual size (1)" aria-label="Reset zoom" onClick={() => zoom(1 / view.current.k)}>{percent}%</button>
      <Button size="icon-sm" variant="ghost-muted" aria-label="Zoom in" title="Zoom in (+)" disabled={percent >= 175} onClick={() => zoom(1.2)}><PlusIcon /></Button>
      <Button size="icon-sm" variant="ghost-muted" aria-label="Fit map" title="Fit map (0)" onClick={() => frame(true)}><ArrowsOutSimpleIcon /></Button>
      <Button size="icon-sm" variant="ghost-muted" aria-label="Center selection" title="Center selection (F)" onClick={center}><CrosshairIcon /></Button>
    </div>
  </div>;
}

export function ForgeProjectMap({ top, active, select, call, list, open, revision, fresh, memory }: MapProps & {
  call: EngineCall;
  list: (kind: ForgeKind) => void; open: (item: ForgeItem, kind: ForgeKind) => void; revision: number; fresh: boolean;
}) {
  const Icon = active === top ? TreeStructureIcon : FolderSimpleIcon;
  const [preview, setPreview] = useState(() => memory.current?.preview ?? true);
  return <div className="forge-projects" data-preview={preview || undefined}>
    <ProjectCanvas top={top} active={active} memory={memory} preview={preview} togglePreview={() => setPreview(open => !open)}
      select={id => { select(id); setPreview(true); }} />
    <aside className="forge-preview" aria-label="Open work in selection" inert={!preview}>
      <div className="forge-preview-content" key={active.id + ":" + revision}>
      <header>{active.checkout ? <ProjectIcon repository path={active.checkout.cwd} size={38} /> : <Icon size={32} weight="duotone" />}<div><h3>{active.path && active.path !== "." ? active.path : active.label}</h3>
        <span>{active.checkout ? repoName(active.checkout) : count(active)}</span></div></header>
      {(["issues", "pulls"] as const).map(kind => <Preview key={kind} call={call} node={active} kind={kind} fresh={fresh}
        show={() => list(kind)} open={item => open(item, kind)} />)}
      </div>
    </aside>
  </div>;
}
