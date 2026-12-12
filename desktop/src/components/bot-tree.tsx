import { CornersOutIcon, MinusIcon, PlusIcon, UserCircleIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { layoutTree, memberBottom } from "../lib/bot-tree";
import { Button } from "../ui/button";
import "./bot-tree.css";

export interface TreeItem {
  id: string;
  memberIds?: string[];
  color?: string;
  working?: boolean;
  content: ReactNode;
}

type Point = { x: number; y: number };
const limit = (value: number) => Math.max(.2, Math.min(2, value));

export function BotTree({ manager, workers, roster, empty, selected }: {
  manager: ReactNode; workers: TreeItem[]; roster: string[]; empty: ReactNode; selected?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Point | null>(null);
  const anchor = useRef<Point | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number>();
  const [highlight, setHighlight] = useState<string>();
  const focused = workers.find(worker => worker.id === highlight)?.id;
  const { width, height } = size;
  const groups = workers[0]?.memberIds ? workers.map(worker => worker.memberIds?.length).join(",") : "";
  const chart = useMemo(() => layoutTree(workers.length, width, height, groups ? groups.split(",").map(Number) : undefined),
    [workers.length, width, height, groups]);
  const scale = zoom ?? chart.initial;
  const span = chart.width * scale;
  const depth = chart.height * scale;
  const keys = JSON.stringify(workers.map(worker => [worker.id, worker.memberIds]));
  const previous = useRef({ chart, keys, roster });
  const pan = useRef({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  function reset(value?: number) {
    anchor.current = null;
    setZoom(value);
    const view = viewport.current!;
    view.scrollLeft = chart.width * (value ?? chart.initial) / 2;
    view.scrollTop = Math.min(chart.height * (value ?? chart.initial) / 2, height / 2 - 18);
  }

  useLayoutEffect(() => {
    const view = viewport.current!;
    const reflow = previous.current.chart !== chart || previous.current.keys !== keys;
    if (reflow && zoom !== undefined) {
      // Position the new roster only once, after its default zoom has been applied.
      anchor.current = null;
      setZoom(undefined);
      return;
    }
    const prior = previous.current.roster;
    const target = roster.length > prior.length ? roster.slice().reverse().find(id => !prior.includes(id)) : selected;
    previous.current = { chart, keys, roster };
    if (anchor.current) {
      view.scrollLeft = pan.current.x * scale + width / 2 - anchor.current.x;
      view.scrollTop = pan.current.y * scale + height / 2 - anchor.current.y;
      anchor.current = null;
    } else {
      view.scrollLeft = span / 2;
      view.scrollTop = Math.min(depth / 2, height / 2 - 18);
      if (target && depth > height) {
        const index = workers.findIndex(item => item.id === target || item.memberIds?.includes(target));
        if (index < 0) return;
        const slot = chart.slots[index];
        const position = workers[index].memberIds?.indexOf(target);
        view.scrollTop = Math.max(view.scrollTop, memberBottom(slot, position) * scale - height / 2 + 20);
      }
    }
  }, [chart, depth, span, height, width, scale, keys, selected, zoom, roster.length]);

  useEffect(() => {
    const view = viewport.current!;
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = view.getBoundingClientRect();
      const next = limit(scale * Math.exp(-event.deltaY / 420));
      if (next === scale) return;
      const x = event.clientX - box.left, y = event.clientY - box.top;
      anchor.current = { x, y };
      pan.current = { x: (view.scrollLeft + x - width / 2) / scale, y: (view.scrollTop + y - height / 2) / scale };
      setZoom(next);
    }
    view.addEventListener("wheel", wheel, { passive: false });
    return () => view.removeEventListener("wheel", wheel);
  }, [width, height, scale]);

  function zoomBy(factor: number) {
    const view = viewport.current!;
    const next = limit(scale * factor);
    if (next === scale) return;
    anchor.current = { x: width / 2, y: height / 2 };
    pan.current = { x: view.scrollLeft / scale, y: view.scrollTop / scale };
    setZoom(next);
  }

  return <>
    <div className="bot-tree-viewport" ref={viewport} tabIndex={0} role="region" aria-label="Bot organization chart"
      onScroll={event => {
        const view = event.currentTarget;
        view.parentElement!.style.backgroundPosition = `${-view.scrollLeft % 20}px ${-view.scrollTop % 20}px`;
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey) return;
        if (event.key === "=" || event.key === "+") zoomBy(1.2);
        else if (event.key === "-") zoomBy(1/1.2);
        else if (event.key === "0") reset(chart.fit);
        else return;
        event.preventDefault();
      }}
      onPointerDown={event => {
        const target = event.target as HTMLElement;
        if (event.button !== 0 || !event.currentTarget.contains(target) || target.closest(".tree-node, .tree-owner, button")) return;
        const view = event.currentTarget;
        view.focus({ preventScroll: true });
        drag.current = { x: view.scrollLeft + event.clientX, y: view.scrollTop + event.clientY };
        view.setPointerCapture(event.pointerId);
        view.dataset.panning = "true";
      }}
      onPointerMove={event => {
        if (!drag.current) return;
        event.currentTarget.scrollLeft = drag.current.x - event.clientX;
        event.currentTarget.scrollTop = drag.current.y - event.clientY;
      }}
      onLostPointerCapture={event => { drag.current = null; delete event.currentTarget.dataset.panning; }}>
      {width > 0 && <div className="bot-tree-bounds" style={{ width: span + width, height: depth + height }}>
        <div className="bot-tree" data-tight={chart.tight || undefined}
          style={{ width: chart.width, height: chart.height, left: width / 2, top: height / 2, transform: `scale(${scale})` }}>
          <svg width={chart.width} height={chart.height} aria-hidden="true" className="tree-links">
            <path d={`M${chart.center} 32V${chart.manager.top}`} />
            {!workers.length && <path d={`M${chart.center} ${chart.rootY}V${chart.height - 92}`} />}
            {chart.slots.map((slot, i) => <path key={workers[i].id} d={slot.path} />)}
            {workers.map(({ id, color, working, memberIds }, i) =>
              <path key={id} d={chart.slots[i].path} className="tree-route" data-working={working || undefined}
                data-highlight={id === focused || id === selected || (selected && memberIds?.includes(selected)) || undefined}
                style={{ color: color ?? "var(--focus)" }} />)}
          </svg>
          <div className="tree-owner"><UserCircleIcon size={18} weight="duotone" />You<span>CEO</span></div>
          <div className="tree-node tree-lead" style={{ ...chart.manager, left: chart.center - chart.manager.width / 2 }}>{manager}</div>
          <ul aria-label={groups ? "Worker groups" : "Workers"}>
            {!workers.length && <li className="tree-node tree-report tree-empty" style={{
              left: chart.center - chart.manager.width / 2, top: chart.height - 92,
              height: 92, width: chart.manager.width,
            }}>{empty}</li>}
            {workers.map(({ id, content, color, memberIds, working }, i) => {
              const { x, y, width, height, columns } = chart.slots[i];
              return <li key={id} className={memberIds ? "tree-node tree-group" : "tree-node tree-report"}
                data-worker={memberIds ? undefined : id} onPointerEnter={() => setHighlight(id)}
                data-muted={!!focused && focused !== id && !working || undefined}
                onPointerLeave={() => setHighlight(undefined)} onFocus={() => setHighlight(id)} onBlur={() => setHighlight(undefined)}
                style={{ left: x, top: y, width, height, "--character": color, "--branch-columns": columns, "--arrival": Math.min(i, 8) * 18 + "ms" } as CSSProperties}>
                {content}
              </li>;
            })}
          </ul>
        </div>
      </div>}
    </div>
    <div className="tree-controls team-float" role="group" aria-label="Canvas zoom">
      <Button variant="ghost-muted" size="icon-sm" aria-label="Zoom out" title="Zoom out" disabled={scale <= .2} onClick={() => zoomBy(1/1.2)}><MinusIcon /></Button>
      <Button variant="ghost" size="compact" aria-label="Actual size" title="Actual size" onClick={() => reset(1)}>{Math.round(scale * 100)}%</Button>
      <Button variant="ghost-muted" size="icon-sm" aria-label="Zoom in" title="Zoom in" disabled={scale >= 2} onClick={() => zoomBy(1.2)}><PlusIcon /></Button>
      <Button variant="ghost-muted" size="icon-sm" aria-label="Fit team to view" title="Fit team to view" onClick={() => reset(chart.fit)}><CornersOutIcon /></Button>
    </div>
  </>;
}
