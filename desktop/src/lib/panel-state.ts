export type PanelKind = "browser" | "terminal" | "files" | "diff" | "agents" | "agent" | "side" | "computer" | "machine";
export interface PanelTab { id: string; kind: PanelKind; ref?: string; title?: string }
export interface PanelState { open: boolean; tabs: PanelTab[]; active?: string; maximized?: boolean }

export const closedPanel: PanelState = { open: false, tabs: [] };
const kinds: readonly PanelKind[] = ["browser", "terminal", "files", "diff", "agents", "agent", "side", "computer", "machine"];
const tabLimit = 24;

/** Panels with their own subject get one tab each. The rest keep a single tab per chat. */
export function panelTab(kind: PanelKind, ref?: string, title?: string): PanelTab {
  const several = kind === "terminal" || kind === "agent" || kind === "side";
  return { id: several && ref ? `${kind}:${ref}` : kind, kind, ref, title };
}

export function showTab(state: PanelState, tab: PanelTab, focus = true): PanelState {
  const known = state.tabs.some(item => item.id === tab.id);
  const tabs = known ? state.tabs.map(item => item.id === tab.id ? { ...item, ...tab, title: tab.title ?? item.title } : item)
    : [...state.tabs, tab].slice(-tabLimit);
  return { ...state, open: true, tabs, active: focus || !state.open ? tab.id : state.active };
}

/** Closing the tab in view moves to its neighbour. Closing the last one closes the panel. */
export function closeTab(state: PanelState, id: string): PanelState {
  const index = state.tabs.findIndex(tab => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter(tab => tab.id !== id);
  if (!tabs.length) return closedPanel;
  return { ...state, tabs, active: state.active === id ? (tabs[index] ?? tabs[index - 1]).id : state.active };
}

export function replaceTab(state: PanelState, id: string, tab: PanelTab): PanelState {
  if (!state.tabs.some(item => item.id === id)) return state;
  const tabs = state.tabs.filter(item => item.id !== tab.id || item.id === id).map(item => item.id === id ? tab : item);
  return { ...state, tabs, active: state.active === id ? tab.id : state.active };
}

export function moveTab(state: PanelState, id: string, before: string): PanelState {
  const from = state.tabs.findIndex(tab => tab.id === id), to = state.tabs.findIndex(tab => tab.id === before);
  if (from < 0 || to < 0 || from === to) return state;
  const tabs = state.tabs.slice();
  tabs.splice(to, 0, ...tabs.splice(from, 1));
  return { ...state, tabs };
}

export function readPanels(text: string | null): Record<string, PanelState> {
  try {
    const value = JSON.parse(text ?? "{}");
    return Object.fromEntries(Object.entries(value as Record<string, PanelState>).flatMap(([scope, saved]) => {
      if (!Array.isArray(saved?.tabs)) return [];
      const tabs = saved.tabs.filter(tab => tab && kinds.includes(tab.kind) && typeof tab.id === "string")
        .map(({ id, kind, ref, title }) => ({ id, kind, ref: typeof ref === "string" ? ref : undefined, title: typeof title === "string" ? title : undefined }));
      return tabs.length ? [[scope, { open: saved.open === true, tabs, active: tabs.find(tab => tab.id === saved.active)?.id ?? tabs[0].id }]] : [];
    }));
  } catch { return {}; }
}
