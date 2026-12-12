import { PictureInPictureIcon, DotsSixVerticalIcon, ArrowsInIcon, ArrowsOutIcon, ArrowClockwiseIcon, ArrowLeftIcon, ArrowRightIcon, BrowserIcon, CameraIcon, CursorIcon, GlobeIcon, HandPalmIcon,
  HardDrivesIcon, MonitorIcon, PlusIcon, ScreencastIcon, SquareIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { ChatImageRef } from "../chat-images-api";
import type { OmpActivity, OmpTranscriptMessage } from "../omp-transcript-api";
import type { ConversationApproval } from "../conversation-tools-api";
import { browserViewports, type VisualBrowserAction, type VisualBrowserState } from "../visual-browser-api";
import { ChoiceSelect } from "../ui/choice-select";
import { Tooltip } from "../ui/tooltip";
import { Button } from "../ui/button";
import { SentChatImages } from "./chat-images";
import { MachineWorkspace } from "./machine-workspace";
import { useRyokuHost } from "../use-ryoku-native";
import { useBrowserCapture, type AttachCapture } from "./browser-capture";
import { useFloatingBrowser } from "./floating-browser";
import { useVisualSplit } from "./visual-split";
import "./visual-workspace.css";

type Surface = "browser" | "computer" | "machine";
const names = { browser: "Browser", computer: "Desktop", machine: "Machines" } as const;
const icons = { browser: BrowserIcon, computer: MonitorIcon, machine: HardDrivesIcon } as const;

function visualRows(rows: readonly OmpActivity[]): OmpActivity[] {
  return rows.flatMap(row => [...(row.visual ? [row] : []), ...visualRows(row.children ?? [])]);
}

export function useVisualWorkspace(scope: string, live: readonly OmpActivity[] | undefined, autoOpen: boolean, approved?: ConversationApproval) {
  const { machines } = useRyokuHost();
  const [selected, setSelected] = useState<{ scope: string; surface: Surface; machine?: string }>();
  const dismissed = useRef("");
  const seen = useRef<{ scope: string; calls: Set<string> }>({ scope, calls: new Set() });
  const handledApproval = useRef("");
  useEffect(() => {
    if (!approved || handledApproval.current === approved.id || !machines || !autoOpen) return;
    const owner = approved.origin;
    if (scope !== `${owner.kind === "project" ? "omp" : "bot"}-${owner.id}`) return;
    handledApproval.current = approved.id;
    setSelected({ scope, surface: "machine", machine: approved.target });
  }, [approved, scope, machines, autoOpen]);
  useEffect(() => {
    if (seen.current.scope !== scope) seen.current = { scope, calls: new Set() };
    if (!live?.length && dismissed.current === scope) dismissed.current = "";
    if (!scope || !autoOpen || dismissed.current === scope) return;
    const newest = visualRows(live ?? []).filter(row => row.visual === "computer" || row.name === "ryoni_browser").at(-1);
    if (!newest) return;
    const surface = newest.visual;
    if (!surface || seen.current.calls.has(newest.id)) return;
    if (seen.current.calls.size > 100) seen.current.calls.clear();
    seen.current.calls.add(newest.id);
    setSelected(current => current?.scope === scope ? current : { scope, surface });
  }, [scope, live, autoOpen]);
  return {
    surface: selected?.scope === scope ? selected.surface === "machine" && !machines ? "browser" as const : selected.surface : undefined,
    machine: selected?.scope === scope ? selected.machine : undefined,
    select: (surface?: Surface) => {
      if (!surface && live?.length) dismissed.current = scope;
      if (surface) dismissed.current = "";
      setSelected(surface ? { scope, surface } : undefined);
    },
  };
}

export function VisualWorkspaceButton({ open, click }: { open: boolean; click: () => void }) {
  return <Button type="button" size="icon-sm" variant={open ? "secondary" : "ghost-muted"} onClick={click}
    aria-label="Browser and desktop" title="Browser and desktop" aria-expanded={open} aria-controls="visual-workspace">
    <BrowserIcon />
  </Button>;
}

function BrowserView({ scope, attach, mini, resizing }: { scope: string; attach?: AttachCapture; mini: boolean; resizing: boolean }) {
  const [state, setState] = useState<VisualBrowserState>();
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [streamError, setStreamError] = useState("");
  const [starting, setStarting] = useState(false);
  const [marker, setMarker] = useState(0);
  const pinned = useRef(false);
  const inFlight = useRef(0);
  const commands = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const stateRef = useRef<VisualBrowserState>(undefined);
  const scrollAt = useRef(0);
  const activeTab = state?.tabs.find(tab => tab.id === state.active);
  const capture = useBrowserCapture(scope, state, attach);
  const controlling = !capture.picking && state?.control === "user";

  function report(cause: unknown) {
    setError(cause instanceof Error ? cause.message.split(": Error: ").at(-1) ?? cause.message : "The browser could not complete the action.");
  }

  function update(next?: VisualBrowserState) {
    const previous = stateRef.current;
    if (next && previous && next.revision < previous.revision) return;
    const retainFrame = next && previous && next.active === previous.active && next.width === previous.width && next.height === previous.height;
    const updated = next && { ...next, frame: next.frame ?? (retainFrame ? previous?.frame : undefined) };
    stateRef.current = updated;
    setState(updated);
  }

  useEffect(() => {
    mounted.current = true;
    let retry: number | undefined;
    let stop: (() => void) | undefined;
    function watch() {
      if (document.hidden) return;
      stop = window.ryoni?.watchVisualBrowser(scope, reply => {
        if (!reply) { stop?.(); retry = window.setTimeout(watch, 650); return; }
        if (reply.error) { setStreamError(reply.error); return; }
        setStreamError("");
        if (reply.visualBrowser || !inFlight.current) update(reply.visualBrowser);
      });
    }
    function changeVisibility() { stop?.(); window.clearTimeout(retry); watch(); }
    document.addEventListener("visibilitychange", changeVisibility);
    watch();
    return () => {
      mounted.current = false;
      stop?.();
      window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", changeVisibility);
    };
  }, [scope]);

  useEffect(() => {
    if (!pinned.current) setAddress(activeTab?.url === "about:blank" ? "" : activeTab?.url ?? "");
  }, [activeTab?.url]);

  useEffect(() => {
    const at = state?.pointer?.at;
    if (!at || Date.now() - at > 2400) return;
    setMarker(at);
    const timer = window.setTimeout(() => setMarker(0), 2400);
    return () => window.clearTimeout(timer);
  }, [state?.pointer?.at]);

  function act(action: VisualBrowserAction) {
    inFlight.current++;
    if (!stateRef.current) setStarting(true);
    commands.current = commands.current.then(async () => {
      try {
        if (!mounted.current) return;
        const result = await window.ryoni?.engine({ op: "visual-browser-action", scope, ...action });
        if (!mounted.current) return;
        if (action.action === "stop") stateRef.current = undefined;
        update(result?.visualBrowser);
        setError("");
      } catch (cause) {
        if (mounted.current) report(cause);
      } finally {
        inFlight.current--;
        if (mounted.current) setStarting(false);
      }
    });
    return commands.current;
  }

  const stage = useRef<HTMLDivElement>(null);
  const fit = useEffectEvent(() => {
    const node = stage.current;
    if (!node || !state?.active || state.viewport !== "fit" || mini || resizing || capture.picking) return;
    const width = node.clientWidth, height = node.clientHeight;
    if (!width || !height || width === state.width && height === state.height) return;
    void act({ action: "viewport", viewport: "fit", width, height, automatic: true });
  });
  // A floating preview mirrors the current page. Picking must also keep the inspected pixels stable.
  useEffect(() => {
    if (!stage.current || !state?.active || state.viewport !== "fit" || mini || resizing || capture.picking) return;
    let timer: number;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(fit, 100);
    });
    observer.observe(stage.current);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [state?.active, state?.viewport, mini, resizing, capture.picking]);

  function point(event: MouseEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * (state?.width ?? 1) / bounds.width,
      y: (event.clientY - bounds.top) * (state?.height ?? 1) / bounds.height };
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!controlling || event.ctrlKey || event.metaKey || event.altKey || event.key === "Tab") return;
    if (event.key === "Escape") { event.currentTarget.blur(); return; }
    event.preventDefault();
    if (event.key.length === 1) void act({ action: "type", text: event.key });
    else if (["Enter", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
      void act({ action: "key", text: event.key });
    }
  }

  return <>
    <div className="visual-browser-chrome">
      {state && <div className="visual-tabs" aria-label="Browser tabs">
        <div>{state.tabs.map(tab => <div className="visual-tab" key={tab.id} data-selected={tab.id === state.active || undefined}>
          <button type="button" aria-current={tab.id === state.active ? "page" : undefined}
            onClick={() => void act({ action: "select", tabId: tab.id })}><GlobeIcon size={12} /><span>{tab.title || "New tab"}</span></button>
          <Tooltip label="Close tab" target={<button type="button" aria-label={`Close ${tab.title || "tab"}`}
            onClick={() => void act({ action: "close", tabId: tab.id })}><XIcon size={11} /></button>} />
        </div>)}</div>
        <Button type="button" aria-label="New browser tab" title="New tab" variant="ghost-muted" size="icon-xs" onClick={() => void act({ action: "new", url: "about:blank" })}><PlusIcon /></Button>
      </div>}
      <form className="visual-location" onSubmit={event => {
        event.preventDefault();
        if (!address.trim()) return;
        pinned.current = false;
        input.current?.blur();
        void act({ action: "navigate", url: address });
      }}>
        <Button type="button" aria-label="Go back" title="Back" disabled={!activeTab} variant="ghost-muted" size="icon-xs" onClick={() => void act({ action: "back" })}><ArrowLeftIcon /></Button>
        <Button type="button" aria-label="Go forward" title="Forward" disabled={!activeTab} variant="ghost-muted" size="icon-xs" onClick={() => void act({ action: "forward" })}><ArrowRightIcon /></Button>
        <Button type="button" aria-label="Reload page" title="Reload" disabled={!activeTab} variant="ghost-muted" size="icon-xs" onClick={() => void act({ action: "reload" })}><ArrowClockwiseIcon /></Button>
        <label className="visual-address"><GlobeIcon size={13} /><input ref={input} aria-label="Browser address" value={address}
          onFocus={() => { pinned.current = true; }} onBlur={() => { pinned.current = false; }} onChange={event => setAddress(event.target.value)}
          spellCheck={false} placeholder="Enter a web address" maxLength={4096} /></label>
        {capture.toolbar}
        {!state && <Button type="submit" size="compact" variant="secondary" disabled={starting || !address.trim()}>Open</Button>}
      </form>
    </div>
    {(error || streamError) && <p className="visual-error" role="alert">{error || streamError}</p>}
    <div className="visual-stage" ref={stage}>
      {state?.frame ? <div className="visual-frame" style={mini ? undefined : {
        aspectRatio: `${state.width} / ${state.height}`, width: `min(100cqw, calc(100cqh * ${state.width / state.height}))`,
      }} data-control={controlling ? "user" : "agent"} tabIndex={controlling ? 0 : -1}
        role={controlling ? "application" : undefined} aria-label={controlling ? "Interactive browser viewport" : undefined}
        onClick={event => { if (controlling) void act({ action: "click", ...point(event) }); }}
        onKeyDown={keyboard} onPaste={event => {
          if (!controlling) return;
          event.preventDefault();
          void act({ action: "type", text: event.clipboardData.getData("text/plain") });
        }}
        onWheel={event => {
          if (!controlling || performance.now() - scrollAt.current < 65) return;
          scrollAt.current = performance.now();
          void act({ action: "scroll", ...point(event), deltaX: event.deltaX, deltaY: event.deltaY });
        }}>
        <img src={`data:image/jpeg;base64,${capture.frame ?? state.frame}`} style={{ aspectRatio: `${state.width} / ${state.height}` }}
          alt={activeTab?.title ? `Live view of ${activeTab.title}` : "Live browser view"} draggable={false} />
        {capture.overlay}
        {!capture.picking && state.pointer && marker === state.pointer.at && <span aria-hidden="true" className="visual-pointer" data-by={state.pointer.by}
          style={{ left: `${state.pointer.x / state.width * 100}%`, top: `${state.pointer.y / state.height * 100}%` }}>
          <CursorIcon weight="fill" size={16} /><small>{state.pointer.by === "agent" ? "Agent" : "You"}</small>
        </span>}
      </div> : <div className="visual-idle"><BrowserIcon size={27} weight="duotone" />
        <strong>{starting || activeTab ? "Opening browser…" : "No page open"}</strong>
        {!state && !starting && <span>Open an address or ask the agent to use the visual browser.</span>}
      </div>}
    </div>
    {capture.feedback}
    {state && <footer className="visual-browser-footer">
      <span className="visual-owner" data-owner={state.control}><i />{controlling ? "You have control" : "Agent control"}</span>
      <ChoiceSelect compact value={state.viewport}
        aria-label="Browser viewport" onValueChange={selectedValue => void act({ action: "viewport", viewport: selectedValue as keyof typeof browserViewports,
          width: stage.current?.clientWidth, height: stage.current?.clientHeight })}>
        {Object.entries(browserViewports).map(([id, viewport]) => <option key={id} value={id}>{viewport.label}</option>)}
      </ChoiceSelect>
      <Button type="button" size="compact" variant={controlling ? "secondary" : "outline"} onClick={() => void act({ action: controlling ? "release" : "take" })}>
        <HandPalmIcon />{controlling ? "Return control" : "Take control"}
      </Button>
      <Button type="button" size="icon-xs" variant="ghost-muted" aria-label="End browser session" title="End session" onClick={() => void act({ action: "stop" })}><SquareIcon /></Button>
    </footer>}
    {state?.action && <div className="visual-last-action"><CursorIcon size={12} /><span>{state.action}</span></div>}
  </>;
}

function DesktopView({ recent, stopAgent }: { recent?: OmpActivity; stopAgent?: () => void }) {
  const [stream, setStream] = useState<MediaStream>();
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const source = useRef<MediaStream>(undefined);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; source.current?.getTracks().forEach(track => track.stop()); };
  }, []);
  useEffect(() => { if (video.current) video.current.srcObject = stream ?? null; }, [stream]);

  function stop() {
    source.current?.getTracks().forEach(track => track.stop());
    source.current = undefined;
    setStream(undefined);
  }

  async function share() {
    setOpening(true);
    setError("");
    try {
      const share = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 12, max: 20 } }, audio: false });
      if (!alive.current) { share.getTracks().forEach(track => track.stop()); return; }
      source.current = share;
      share.getVideoTracks()[0]?.addEventListener("ended", stop, { once: true });
      setStream(share);
    } catch (cause) {
      if (alive.current && (!(cause instanceof Error) || cause.name !== "NotAllowedError")) setError("Desktop sharing is unavailable on this display.");
    } finally { if (alive.current) setOpening(false); }
  }

  return <>
    <div className="visual-stage visual-desktop-stage">
      {stream ? <video ref={video} autoPlay playsInline muted aria-label="Live desktop view" />
        : <div className="visual-idle"><MonitorIcon size={27} weight="duotone" /><strong>Watch desktop activity</strong>
          <Button type="button" size="compact" variant="outline" disabled={opening} onClick={() => void share()}><ScreencastIcon />{opening ? "Choosing a source…" : "Share a window or display"}</Button>
        </div>}
    </div>
    {(stream || recent) && <div className="visual-browser-footer">
      {stream && <span className="visual-owner" data-owner="user"><i />Live preview</span>}
      {recent && <span className="visual-desktop-status">{recent.state === "running" ? "Agent using desktop" : recent.state === "complete" ? "Desktop action complete" : "Desktop action interrupted"}</span>}
      {recent?.state === "running" && stopAgent && <Button type="button" size="compact" variant="outline" onClick={stopAgent}><HandPalmIcon />Stop agent</Button>}
      {stream && <Button type="button" size="compact" variant="outline" onClick={stop}>Stop sharing</Button>}
    </div>}
    {error && <p className="visual-error" role="alert">{error}</p>}
  </>;
}

export function VisualWorkspace({ scope, chatId, surface, initialMachine, change, close, messages, live, stopAgent, attach }: {
  scope: string; chatId?: string; surface: Surface; change: (surface: Surface) => void; close: () => void;
  attach?: AttachCapture; initialMachine?: string; messages?: OmpTranscriptMessage[]; live?: readonly OmpActivity[]; stopAgent?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const floating = useFloatingBrowser();
  const split = useVisualSplit(floating.panel);
  const mini = floating.active && surface === "browser";
  const [selection, setSelection] = useState<{ initial?: string; name: string }>();
  const machine = selection?.initial === initialMachine ? selection?.name ?? initialMachine : initialMachine;
  const { machines } = useRyokuHost();
  const ongoing = visualRows(live ?? []).filter(row => row.visual === surface).at(-1);
  const captures = new Map<string, ChatImageRef>();
  for (const row of [...(messages ?? []).flatMap(message => visualRows(message.activity ?? [])), ...visualRows(live ?? [])]) {
    if (row.visual === surface) for (const image of row.images ?? []) captures.set(image.id, image);
  }
  const images = [...captures.values()].slice(-12).reverse();
  return <aside ref={floating.panel} className="visual-workspace" data-floating={mini || undefined}
    data-surface={surface} data-resizing={split.dragging || undefined}
    style={mini ? floating.style : { flexBasis: split.basis }} data-expanded={expanded && !mini || undefined} aria-label="Browser and desktop panel" id="visual-workspace">
    {!mini && !expanded && split.divider}
    <header className="visual-panel-header">
      {mini && <div className="floating-handle" {...floating.handle}><DotsSixVerticalIcon size={15} /><BrowserIcon size={14} />Browser</div>}
      <nav aria-label="Visual workspace">
        {(Object.keys(names) as Surface[]).filter(value => value !== "machine" || machines).map(value => {
          const Icon = icons[value];
          return <button type="button" aria-pressed={value === surface} aria-label={names[value]} title={names[value]} key={value}
            onClick={() => change(value)}><Icon size={15} /><span>{names[value]}</span></button>;
        })}
      </nav>
      <div className="visual-panel-actions">
        {surface === "browser" && <Button type="button" size="icon-xs" variant={mini ? "secondary" : "ghost-muted"}
          title={mini ? "Dock browser" : "Float over chat"} aria-label={mini ? "Dock browser" : "Float over chat"}
          onClick={() => { setExpanded(false); floating.toggle(); }}><PictureInPictureIcon /></Button>}
        <Button className="visual-expand" size={mini ? "icon-xs" : "xs"} type="button" variant="ghost-muted" aria-pressed={expanded} aria-label={expanded ? "Restore side panel" : "Expand visual workspace"}
          title={expanded ? "Restore side panel" : "Expand visual workspace"} onClick={() => { if (mini) floating.toggle(); setExpanded(!expanded); }}>
          {expanded ? <ArrowsInIcon /> : <ArrowsOutIcon />}
          {!mini && <span>{expanded ? "Restore" : "Expand"}</span>}
        </Button>
        <Button size="icon-xs" type="button" aria-label="Close browser and desktop panel" variant="ghost-muted" onClick={close}><XIcon /></Button>
      </div>
    </header>
    {mini && <div className="floating-resize" aria-label="Resize floating browser" {...floating.resize} />}
    <div className="visual-panel-content">
      {surface === "browser" ? <BrowserView scope={scope} attach={attach} mini={mini} resizing={split.dragging} /> : surface === "computer" ? <DesktopView recent={ongoing} stopAgent={stopAgent} />
        : <MachineWorkspace selection={machine} select={name => setSelection({ initial: initialMachine, name })} browse={async port => {
          const browser = await window.ryoni?.engine({ op: "visual-browser-state", scope });
          await window.ryoni?.engine({ op: "visual-browser-action", scope, action: browser?.visualBrowser?.active ? "new" : "navigate",
            url: `http://127.0.0.1:${port}/` });
          change("browser");
        }} />}
      {!!images.length && !mini && <details className="visual-captures"><summary><CameraIcon size={14} />Agent captures <small>{images.length}</small></summary>
        <SentChatImages images={images} chatId={chatId} label="Agent screenshots" />
      </details>}
    </div>
  </aside>;
}
