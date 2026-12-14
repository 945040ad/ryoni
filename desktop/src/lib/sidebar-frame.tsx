const widthKey = "ryoni.sidebar.width", closedKey = "ryoni.sidebar.closed";
const least = 220, most = 440, usual = 272;
const root = document.documentElement;

function read(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function save(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* Session only. */ } }
function setWidth(value: number, keep = true) {
  const width = Math.round(Math.min(most, Math.max(least, value)));
  root.style.setProperty("--sidebar-width", `${width}px`);
  if (keep) save(widthKey, String(width));
}

setWidth(Number(read(widthKey)) || usual, false);
if (read(closedKey) === "true") root.dataset.sidebar = "closed";

/** A sidebar that covers the page is opened by its view. One beside the page folds away and stays folded. */
export function toggleSidebar(overlay: (open?: boolean) => void, open?: boolean) {
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  if (!sidebar) return;
  const closed = root.dataset.sidebar === "closed";
  if (getComputedStyle(sidebar).position === "fixed") { overlay(open ?? !sidebar.dataset.expanded); return; }
  if (open ?? closed) delete root.dataset.sidebar; else root.dataset.sidebar = "closed";
  save(closedKey, String(root.dataset.sidebar === "closed"));
}

export function SidebarResizer() {
  const width = () => document.querySelector(".sidebar")?.clientWidth ?? usual;
  return <div className="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" tabIndex={0}
    aria-valuemin={least} aria-valuemax={most} title="Drag to resize · Double-click to reset" onDoubleClick={() => setWidth(usual)}
    onKeyDown={event => {
      const step = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
      if (!step) return;
      event.preventDefault();
      setWidth(width() + step);
    }}
    onPointerDown={event => { if (event.button === 0) { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); } }}
    onPointerMove={event => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) setWidth(event.clientX - event.currentTarget.parentElement!.getBoundingClientRect().left, false);
    }}
    onLostPointerCapture={() => setWidth(width())} />;
}
