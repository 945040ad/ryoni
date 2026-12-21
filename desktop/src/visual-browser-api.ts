export const browserViewports = {
  // Until a viewer attaches, Fit uses the same viewport as a desktop session.
  fit: { label: "Fit panel", width: 1280, height: 800 },
  desktop: { label: "Desktop", width: 1280, height: 800 },
  tablet: { label: "Tablet", width: 800, height: 1024 },
  phone: { label: "Phone", width: 390, height: 844 },
} as const;

export interface VisualBrowserPreferences {
  agent: boolean;
  openPanel: boolean;
  desktopForBots: boolean;
  viewport: keyof typeof browserViewports;
  appearance: "system" | "light" | "dark";
}

export const defaultVisualBrowser: VisualBrowserPreferences = { agent: true, openPanel: true, desktopForBots: false, viewport: "fit", appearance: "system" };

export interface VisualTab {
  id: string;
  title: string;
  url: string;
}

export interface VisualBrowserState {
  viewport: VisualBrowserPreferences["viewport"];
  tabs: VisualTab[];
  active?: string;
  control: "agent" | "user";
  action?: string;
  pointer?: { x: number; y: number; by: "agent" | "user"; at: number };
  width: number;
  height: number;
  revision: number;
  frame?: string;
}

export type VisualBrowserAction =
  | { action: "take" | "release" | "reload" | "back" | "forward" | "stop" }
  // One-way: the panel pauses a page nobody can watch, the user presses play to resume.
  | { action: "pause" }
  | { action: "navigate" | "new"; url: string }
  | { action: "select" | "close"; tabId: string }
  | { action: "click"; x: number; y: number }
  | { action: "type" | "key"; text: string }
  | { action: "scroll"; x: number; y: number; deltaX: number; deltaY: number }
  | { action: "viewport"; viewport: VisualBrowserPreferences["viewport"]; width?: number; height?: number; automatic?: boolean };

export type VisualBrowserRequest =
  | { op: "visual-browser-inspect"; scope: string; tabId: string; x: number; y: number; capture?: boolean }
  | { op: "visual-browser-state"; scope: string; frame?: boolean }
  | ({ op: "visual-browser-action"; scope: string } & VisualBrowserAction);

export interface VisualBrowserProblem { reason: string; url?: string; kind?: "blocked" | "closed" | "missing" }

export interface VisualBrowserReply {
  visualBrowser?: VisualBrowserState;
  browserElement?: BrowserElement;
  annotationFrame?: string;
  pending?: { action: string; url: string };
  problem?: VisualBrowserProblem;
}

export interface BrowserElement {
  title: string;
  url: string;
  selector: string;
  tag: string;
  label: string;
  html: string;
  styles: Record<string, string>;
  bounds: { x: number; y: number; width: number; height: number };
}
