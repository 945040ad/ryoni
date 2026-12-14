import { ArrowDownIcon, ArrowUpIcon, CrosshairIcon, SidebarSimpleIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { environmentStorageKey } from "../../ssh-environment-api";
import { Button } from "../../ui/button";
import { detailNames as names, fitDetails, type DetailBlock as Block } from "../../lib/conversation-details";

type Layout = { order: Block[]; hidden: Block[] };

const key = "ryoni.thread.details.v1";
const defaults: Layout = { order: Object.keys(names) as Block[], hidden: ["load", "limits"] };
const fixed = new Set<Block>(["goal", "agents", "tasks"]);

function readLayout(): Layout {
  try {
    const value = JSON.parse(localStorage.getItem(environmentStorageKey(key)) ?? "null");
    if (Array.isArray(value?.order) && Array.isArray(value.hidden)) {
      const order = new Set<Block>(value.order.filter((id: Block) => Object.hasOwn(names, id)));
      return { order: [...new Set([...order, ...defaults.order])], hidden: defaults.order.filter(id => !fixed.has(id) && value.hidden.includes(id)) };
    }
  } catch { /* Session-only settings still work without storage. */ }
  return defaults;
}

export function DetailsLayout({ close, newGoal, blocks }: { close: () => void; newGoal?: () => void; blocks: Record<Block, ReactNode> }) {
  const [editing, setEditing] = useState(false);
  const [layout, setLayout] = useState(readLayout);

  const card = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState<Block[]>([]);
  const [showAll, setShowAll] = useState(false);
  const visible = layout.order.filter(id => !layout.hidden.includes(id) && blocks[id]);
  const contentKey = visible.join(",");
  useLayoutEffect(() => {
    const panel = card.current;
    const area = panel?.parentElement;
    const form = area?.querySelector(".omp-composer");
    if (!panel || !area || !form) return;
    const header = panel.querySelector<HTMLElement>(".omp-details-header")!;
    const slots = Array.from(panel.querySelectorAll<HTMLElement>("[data-detail-block]"));
    const measure = () => {
      const composer = form.getBoundingClientRect();
      const region = area.getBoundingClientRect();
      const overlap = composer.right > panel.getBoundingClientRect().left - 8;
      const clearance = overlap ? Math.ceil(region.bottom - composer.top) : 0;
      const limit = Math.min(region.height - clearance - 20, region.height * (region.width < 780 ? .55 : 1));
      panel.style.maxHeight = Math.max(0, Math.floor(limit)) + "px";
      if (editing) return;
      const heights: Partial<Record<Block, number>> = {};
      for (const slot of slots) {
        const block = slot.firstElementChild as HTMLElement | null;
        if (!block) continue;
        // Expanding a list on purpose should never make the section disappear.
        let height = block.offsetHeight;
        for (const item of block.querySelectorAll<HTMLElement>("details[open]")) {
          height -= item.offsetHeight - (item.querySelector("summary")?.offsetHeight ?? 0);
        }
        heights[slot.dataset.detailBlock as Block] = height;
      }
      const next = fitDetails(heights, Math.floor(limit) - header.offsetHeight - 2);
      setCollapsed(old => old.join() === next.join() ? old : next);
      if (!next.length) setShowAll(false);
    };
    const observer = new ResizeObserver(measure);
    for (const node of [area, form, header, ...slots]) observer.observe(node);
    // A folded block is still measurable, including late provider data and live task updates.
    for (const slot of slots) if (slot.firstElementChild) observer.observe(slot.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [contentKey, editing]);

  function save(next: Layout) {
    setLayout(next);
    try { localStorage.setItem(environmentStorageKey(key), JSON.stringify(next)); } catch { /* Session only. */ }
  }

  function move(from: number, to: number) {
    const order = layout.order.slice();
    order.splice(to, 0, ...order.splice(from, 1));
    save({ ...layout, order });
  }

  return <aside ref={card} id="omp-conversation-details" className="omp-conversation-details" aria-label="Conversation details"
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); if (editing) setEditing(false); else close(); } }}>
    <div className="omp-details-card">
      <header className="omp-details-header">
        <h2>{editing ? "Customize details" : "Conversation details"}</h2>
        {editing ? <Button size="xs" variant="secondary" onClick={() => setEditing(false)}>Done</Button>
          : <>
            {!!collapsed.length && <Button size="xs" variant="ghost-muted" aria-pressed={showAll}
              aria-label={showAll ? "Fit details to space" : "Show all details"}
              title={showAll ? "Fit details to space" : collapsed.map(id => names[id]).join(", ")}
              onClick={() => setShowAll(!showAll)}>{showAll ? "Auto" : "+" + collapsed.length}</Button>}
            {newGoal && <Button size="icon-xs" variant="ghost-muted" aria-label="Set a goal" title="Set a goal" onClick={newGoal}><CrosshairIcon /></Button>}
            <Button size="icon-xs" variant="ghost-muted" aria-label="Customize details" title="Customize details" onClick={() => setEditing(true)}><SlidersHorizontalIcon /></Button>
          </>}
        <Button size="icon-xs" variant="ghost-muted" aria-label="Close conversation details" title="Close details" onClick={close}><SidebarSimpleIcon /></Button>
      </header>
      {editing ? <div className="omp-detail-section">
        {layout.order.map((id, index) => <div className="omp-detail-layout-item" key={id}>
          <label><input type="checkbox" checked={!layout.hidden.includes(id)} disabled={fixed.has(id)}
            onChange={event => save({ ...layout, hidden: event.target.checked ? layout.hidden.filter(item => item !== id) : [...layout.hidden, id] })} />{names[id]}</label>
          <Button size="icon-xs" variant="ghost-muted" disabled={!index} aria-label={"Move " + names[id] + " up"} onClick={() => move(index, index - 1)}><ArrowUpIcon /></Button>
          <Button size="icon-xs" variant="ghost-muted" disabled={index === layout.order.length - 1} aria-label={"Move " + names[id] + " down"} onClick={() => move(index, index + 1)}><ArrowDownIcon /></Button>
        </div>)}
        <Button variant="ghost-muted" size="xs" onClick={() => save(defaults)}>Restore defaults</Button>
      </div> : <>
        {visible.map(id => <div key={id} data-detail-block={id}
          data-folded={!showAll && collapsed.includes(id) || undefined}>{blocks[id]}</div>)}
        <button type="button" className="omp-details-empty" onClick={() => setEditing(true)}>Choose what to show</button>
      </>}
    </div>
  </aside>;
}
