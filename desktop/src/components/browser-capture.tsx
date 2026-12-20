import { ArrowSquareOutIcon, CameraIcon, CheckCircleIcon, CopyIcon, CursorClickIcon, DotsThreeIcon, KeyboardIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { DropdownMenu as Menu } from "radix-ui";
import "./thread-menu.css";
import { Button } from "../ui/button";
import type { BrowserElement, VisualBrowserState } from "../visual-browser-api";
import "./browser-capture.css";

export type AttachCapture = (image: File, comment?: string, annotation?: string) => Promise<boolean>;
type Pick = { element: BrowserElement; frame: string; width: number; height: number };
type Saved = { path: string; frame: string };

async function captureFile(frame: string, selection?: Pick) {
  const image = new Image();
  image.src = "data:image/jpeg;base64," + frame;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const brush = canvas.getContext("2d");
  if (!brush) throw new Error("Image unavailable");
  brush.drawImage(image, 0, 0);
  if (selection) {
    const { bounds, label } = selection.element;
    const colors = getComputedStyle(document.body);
    const color = colors.getPropertyValue("--signal").trim() || colors.color;
    brush.scale(canvas.width / selection.width, canvas.height / selection.height);
    brush.lineWidth = 3;
    brush.strokeStyle = color;
    brush.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
    brush.font = "600 15px sans-serif";
    const width = Math.min(selection.width, brush.measureText(label).width + 18);
    const left = Math.max(0, Math.min(bounds.x, selection.width - width));
    const top = Math.max(0, bounds.y - 26);
    brush.fillStyle = color;
    brush.fillRect(left, top, width, 26);
    brush.fillStyle = colors.getPropertyValue("--paper").trim() || colors.backgroundColor;
    brush.fillText(label, left + 8, top + 18, width - 16);
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Screenshot unavailable");
  return new File([blob], selection ? "Annotation.png" : "Screenshot.png", { type: blob.type });
}

export function useBrowserCapture(scope: string, state: VisualBrowserState | undefined, attach?: AttachCapture, sendKey?: (key: string) => void) {
  const [picking, setPicking] = useState(false);
  const [hover, setHover] = useState<BrowserElement>();
  const [selection, setSelection] = useState<Pick>();
  const [comment, setComment] = useState("");
  const [saved, setSaved] = useState<Saved>();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const request = useRef(0);
  const hoverTimer = useRef(0);
  const capturing = useRef(false);
  const current = state?.tabs.find(tab => tab.id === state.active);
  function clear() {
    request.current++;
    capturing.current = false;
    window.clearTimeout(hoverTimer.current);
    setPicking(false); setHover(undefined); setSelection(undefined); setComment("");
    setError(""); setHint("");
  }
  useEffect(() => {
    clear();
    return () => { request.current++; window.clearTimeout(hoverTimer.current); };
  }, [scope, current?.id, current?.url, state?.width, state?.height]);
  useEffect(() => {
    if (!picking && !saved) return;
    function escape(event: KeyboardEvent) {
      if (!event.defaultPrevented && event.key === "Escape") { clear(); setSaved(undefined); }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [picking, saved]);

  async function save() {
    if (!state?.frame || busy) return;
    clear();
    setBusy(true);
    const frame = state.frame;
    try {
      const path = await window.ryoni?.saveBrowserShot(frame);
      if (path) setSaved({ path, frame });
      else setError("Could not save this screenshot.");
    } catch { setError("Could not write to the Pictures folder."); }
    finally { setBusy(false); }
  }
  async function add(frame: string, pick?: Pick) {
    if (!attach || busy) return;
    const token = request.current;
    setBusy(true); setError("");
    try {
      const file = await captureFile(frame, pick);
      if (request.current !== token) return;
      const ok = await attach(file, pick ? comment.trim() : undefined, pick && JSON.stringify(pick.element));
      if (request.current !== token) return;
      if (ok) { clear(); setSaved(undefined); setHint("Attached to message"); }
      else setError("Make room for an image in the message first.");
    } catch { setError("Could not attach the screenshot."); }
    finally { setBusy(false); }
  }
  function inspect(event: MouseEvent<HTMLDivElement>, capture: boolean) {
    event.preventDefault(); event.stopPropagation();
    if (!state || !current || selection || capturing.current) return;
    capturing.current = capture;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) * state.width / box.width;
    const y = (event.clientY - box.top) * state.height / box.height;
    const token = ++request.current;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(async () => {
      try {
        const result = await window.ryoni?.engine({ op: "visual-browser-inspect", scope, tabId: current.id, x, y, capture });
        if (request.current !== token) return;
        const element = result?.browserElement;
        setHover(element);
        if (capture && element && result?.annotationFrame) {
          setError("");
          setSelection({ element, frame: result.annotationFrame, width: state.width, height: state.height });
        } else if (capture) setError("The page moved. Select the element again.");
      } catch { if (capture && request.current === token) setError("Could not inspect this element."); }
      finally { if (request.current === token) capturing.current = false; }
    }, capture ? 0 : 48);
  }
  async function copy(value: string) {
    const copied = await window.ryoni?.copyText(value);
    setHint(copied ? "Copied" : "Clipboard unavailable");
  }
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(""), 2200);
    return () => window.clearTimeout(timer);
  }, [hint]);
  const element = selection?.element ?? hover;
  const bounds = element?.bounds;
  const toolbar = current && <div className="capture-actions">
    <Button type="button" size="icon-xs" variant={picking ? "secondary" : "ghost-muted"} title="Annotate element" aria-label="Annotate element"
      aria-pressed={picking} disabled={!attach || !state?.frame} onClick={() => { clear(); setSaved(undefined); setPicking(!picking); }}><CursorClickIcon /></Button>
    <Button type="button" size="icon-xs" variant="ghost-muted" title="Save screenshot" aria-label="Save screenshot"
      disabled={!state?.frame || busy} onClick={() => void save()}><CameraIcon /></Button>
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Browser options" title="Browser options">
        <DotsThreeIcon weight="bold" />
      </Button></Menu.Trigger>
      <Menu.Portal><Menu.Content className="omp-thread-menu capture-menu" align="end" sideOffset={5} collisionPadding={8}>
        <Menu.Item onSelect={() => void copy(current.url)}><CopyIcon size={14} />Copy address</Menu.Item>
        <Menu.Item onSelect={async () => {
          if (!await window.ryoni?.openDocumentLink(current.url)) setError("This address cannot open externally.");
        }}><ArrowSquareOutIcon size={14} />Open in browser</Menu.Item>
        <Menu.Separator />
        <Menu.Item disabled={!attach || !state?.frame} onSelect={() => state?.frame && void add(state.frame)}>
          <CameraIcon size={14} />Attach screenshot
        </Menu.Item>
        {sendKey && !picking && state?.frame && <>
          <Menu.Separator />
          {["Tab", "Shift+Tab", "Escape", "Space"].map(key => <Menu.Item key={key} onSelect={() => sendKey(key === "Space" ? " " : key)}>
            <KeyboardIcon size={14} />Send {key}
          </Menu.Item>)}
        </>}
      </Menu.Content></Menu.Portal>
    </Menu.Root>
  </div>;
  const overlay = picking && state && <div className="browser-pick" onMouseMove={event => inspect(event, false)}
    onMouseLeave={() => { if (!selection && !capturing.current) { request.current++; window.clearTimeout(hoverTimer.current); setHover(undefined); } }}
    onClick={event => inspect(event, true)} onWheel={event => event.stopPropagation()}>
    {bounds && <span style={{ left: bounds.x / state.width * 100 + "%", top: bounds.y / state.height * 100 + "%",
      width: bounds.width / state.width * 100 + "%", height: bounds.height / state.height * 100 + "%" }} />}
    {bounds && <b style={{ left: Math.max(0, Math.min(55, bounds.x / state.width * 100)) + "%",
      top: "max(0px, calc(" + bounds.y / state.height * 100 + "% - 21px))" }}>{element.label}</b>}
  </div>;
  const feedback = <>
    {saved && <aside className="capture-toast" role="status">
      <div><CheckCircleIcon weight="fill" size={17} /><strong>Screenshot saved</strong>
        <Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Dismiss screenshot" onClick={() => setSaved(undefined)}><XIcon /></Button></div>
      <div><Button type="button" size="xs" variant="outline" onClick={() => void copy(saved.path)}>{hint || "Copy path"}</Button>
        <Button type="button" size="xs" variant="outline" onClick={() => void window.ryoni?.revealBrowserShot(saved.path)}>Reveal in Files</Button>
        <Button type="button" size="xs" disabled={!attach || busy} onClick={() => void add(saved.frame)}>Attach to chat</Button></div>
    </aside>}
    {picking && <form className="capture-note" onSubmit={event => {
      event.preventDefault(); if (selection && comment.trim()) void add(selection.frame, selection);
    }}>
      <div><CursorClickIcon size={14} /><strong>{selection?.element.selector ?? "Select an element on the page"}</strong>
        <Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Cancel annotation" onClick={clear}><XIcon /></Button></div>
      {selection && <div><input autoFocus placeholder="What should change?" aria-label="Annotation comment" value={comment}
        onChange={event => setComment(event.target.value)} maxLength={1200} />
        <Button type="submit" size="xs" disabled={!comment.trim() || busy}>Attach to chat</Button></div>}
    </form>}
    {error && <p role="alert" className="visual-error">{error}</p>}
    {!saved && hint && <span className="capture-hint" role="status">{hint}</span>}
  </>;
  const attachView = attach && <Button type="button" size="compact" variant="outline" disabled={picking || busy || !state?.frame}
    aria-label="Attach browser screenshot to draft" title="Add a screenshot to your message" onClick={() => state?.frame && void add(state.frame)}>
    <CameraIcon /><span>Add to chat</span>
  </Button>;
  return { picking, frame: selection?.frame, toolbar, overlay, feedback, attachView };
}
