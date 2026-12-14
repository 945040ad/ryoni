import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { TerminalWindowIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";

const dark = ["#2b2b2e", "#f87171", "#4ade80", "#facc15", "#7aa2ff", "#d09bff", "#4fd1dc", "#d4d4d8",
  "#71717a", "#fca5a5", "#86efac", "#fde047", "#a5bfff", "#e2c1ff", "#8be4ec", "#fafafa"];
const light = ["#27272a", "#c81e1e", "#15803d", "#a16207", "#2549cf", "#8126c9", "#0e7490", "#52525b",
  "#71717a", "#dc2626", "#16a34a", "#b7791f", "#3b62e6", "#9d3fe0", "#0891b2", "#18181b"];
const colors = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];

function theme() {
  const root = document.documentElement, style = getComputedStyle(root);
  const value = (name: string) => style.getPropertyValue(name).trim();
  const palette = root.classList.contains("dark") ? dark : light;
  return { background: value("--paper"), foreground: value("--ink"), cursor: value("--signal"), cursorAccent: value("--paper"),
    selectionBackground: root.classList.contains("dark") ? "#7aa2ff55" : "#3b62e638",
    ...Object.fromEntries(colors.map((name, index) => [name, palette[index]])) };
}

export default function TerminalPanel({ call, id, restart, openLink }: {
  call: EngineCall; id: string; restart: () => void; openLink: (url: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ended, setEnded] = useState(false);
  const follow = useRef(openLink);
  follow.current = openLink;
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    setEnded(false);
    const terminal = new Terminal({ fontFamily: '"JetBrains Mono", "Cascadia Code", ui-monospace, monospace', fontSize: 12.5, lineHeight: 1.25,
      cursorBlink: true, scrollback: 8000, theme: theme(), linkHandler: { activate: (_event, url) => follow.current(url) } });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    // Keys go out in order: each batch waits for the one before it.
    let waiting = "", sending = false, stopped = false, replaying = false;
    async function flush() {
      if (sending) return;
      sending = true;
      while (waiting && !stopped) {
        const data = waiting;
        waiting = "";
        await call({ op: "terminal-input", terminalId: id, data });
      }
      sending = false;
    }
    // Old output can hold a question for the terminal. Its answer must not reach the shell a second time.
    terminal.onData(data => { if (replaying) return; waiting += data; void flush(); });
    terminal.attachCustomKeyEventHandler(event => {
      if (event.type !== "keydown") return true;
      const key = event.key.toLowerCase();
      if (event.ctrlKey && event.shiftKey && key === "c") {
        event.preventDefault();
        if (terminal.hasSelection()) void window.ryoni?.copyText(terminal.getSelection());
        return false;
      }
      if (event.ctrlKey && event.shiftKey && key === "v") return false;
      // Leave the panel shortcuts to the app.
      return !(event.ctrlKey && (event.altKey || key === "j"));
    });
    let timer = 0, size = "";
    function resize() {
      if (!element?.offsetWidth) return;
      fit.fit();
      const next = `${terminal.cols}x${terminal.rows}`;
      if (next === size) return;
      size = next;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void call({ op: "terminal-resize", terminalId: id, cols: terminal.cols, rows: terminal.rows }), 90);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const restyle = new MutationObserver(() => { terminal.options.theme = theme(); });
    restyle.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    let unwatch: (() => void) | undefined, retry = 0;
    const watch = () => window.ryoni?.watchTerminal(id, frame => {
      // The connection dropped. The shell may well be running still, so ask again before calling it over.
      if (!frame) { unwatch?.(); window.clearTimeout(retry); retry = window.setTimeout(() => { if (!stopped) unwatch = watch(); }, 800); return; }
      if (frame.replay !== undefined) { replaying = true; terminal.reset(); terminal.write(frame.replay, () => { replaying = false; }); }
      if (frame.data) terminal.write(frame.data);
      if (frame.exited) setEnded(true);
    });
    unwatch = watch();
    terminal.focus();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(retry);
      unwatch?.();
      observer.disconnect();
      restyle.disconnect();
      terminal.dispose();
    };
  }, [call, id]);
  return <section className="terminal-panel" aria-label="Terminal">
    <div className="terminal-host" ref={host} />
    {ended && <div className="terminal-ended" role="status"><TerminalWindowIcon size={14} /><span>This terminal has ended.</span>
      <Button size="xs" variant="secondary" onClick={restart}>Start a new one</Button></div>}
  </section>;
}
