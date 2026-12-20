import { ArrowCounterClockwiseIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { readRecovery, writeRecovery } from "../chat-recovery";
import type { EngineCall } from "../engine-api";
import { addContext } from "../lib/context-drag";
import { chatMessageLimit, type Message } from "../model";
import type { ComposerInputHandle } from "./chat-composer-input";
import "./composer-comfort.css";

export function DraftWarning({ text }: { text: string }) {
  const excess = text.length - chatMessageLimit;
  return excess > 0 && <p className="composer-draft-warning" role="alert">
    Shorten your draft by {excess.toLocaleString()} {excess === 1 ? "character" : "characters"} to send it. The full text stays here.
  </p>;
}

const occupied = ["input", "textarea", "select", "[contenteditable=true]", "[role=textbox]", "button", "a[href]", "summary", "video", "audio",
  "[role=button]", "[role=menuitem]", "[role=option]", "[role=tab]", "[role=application]", ".terminal-panel"].join(",");
const floating = '[data-app-modal], [role="dialog"], [role="alertdialog"], [role="menu"]';

/** Prompt history, a stashed draft, long pastes and typing without a focused field, for both composers. */
export function useComposerComfort({ identity, value, change, messages, input, call, enabled = true }: {
  identity: string; value: string; change: (value: string) => void; messages?: readonly Message[];
  input: RefObject<ComposerInputHandle | null>; call: EngineCall; enabled?: boolean;
}) {
  const recalled = useRef<{ at: number; text: string }>(undefined);
  const inline = useRef(false);
  const pasteSession = useRef(0);
  useLayoutEffect(() => () => {
    pasteSession.current++;
    inline.current = false;
    recalled.current = undefined;
  }, [identity, enabled]);
  const stashKey = `stash.${identity}`;
  const [, refresh] = useState(0);
  const stash = identity ? readRecovery(stashKey) : null;
  const prompts = useMemo(() => [...new Set((messages ?? []).filter(message => message.role === "user" && !message.source && (message.text.trim() || message.skill))
    .map(message => message.skill ? `/skill:${message.skill.name} ${message.text}` : message.text).reverse())], [messages]);

  function write(text: string) {
    change(text);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(text.length, text.length); });
  }
  function keep(text: string | null) {
    writeRecovery(stashKey, text);
    refresh(count => count + 1);
  }
  function swap() {
    keep(value.trim() ? value : null);
    write(stash ?? "");
  }

  function keys(event: KeyboardEvent) {
    if (!enabled || event.isComposing) return false;
    const control = (event.ctrlKey || event.metaKey) && !event.altKey, key = event.key.toLowerCase();
    inline.current = control && event.shiftKey && key === "v";
    if (control && !event.shiftKey && key === "s") {
      event.preventDefault();
      if (value.trim() || stash) swap();
      return true;
    }
    if (control || event.altKey || event.shiftKey) return false;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") { recalled.current = undefined; return false; }
    const at = recalled.current?.text === value ? recalled.current.at : -1;
    if (at < 0 && (value || event.key === "ArrowDown")) return false;
    event.preventDefault();
    const next = at + (event.key === "ArrowUp" ? 1 : -1);
    if (next >= prompts.length) return true;
    recalled.current = { at: next, text: prompts[next] ?? "" };
    write(recalled.current.text);
    return true;
  }

  function paste(event: ClipboardEvent) {
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!enabled || inline.current || !text || value.length + text.length <= chatMessageLimit) return false;
    event.preventDefault();
    const session = pasteSession.current;
    void call({ op: "paste-file", text }).then(reply => {
      if (session === pasteSession.current && reply?.pastedFile) addContext({ kind: "file", id: reply.pastedFile, label: reply.pastedFile.split("/").at(-1)!, detail: `${text.length.toLocaleString()} characters` });
    });
    return true;
  }

  // Which keys may move to the composer follows T3 Code, MIT. See licenses/t3code-MIT.txt.
  const typed = useEffectEvent((event: KeyboardEvent) => {
    if (!enabled || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
      || event.key.length !== 1 || event.key === " " || (event.target as Element | null)?.closest?.(occupied) || document.querySelector(floating)) return;
    input.current?.focus();
  });
  useEffect(() => {
    const receive = (event: KeyboardEvent) => typed(event);
    window.addEventListener("keydown", receive);
    return () => window.removeEventListener("keydown", receive);
  }, []);

  return { keys, paste, stashed: enabled && stash && <div className="composer-stash">
    <span>Stashed: {stash.replace(/\s+/g, " ").slice(0, 160)}</span>
    <button type="button" aria-label="Restore the stashed draft" title={value.trim() ? "Swap with this draft (Ctrl+S)" : "Restore (Ctrl+S)"} onClick={swap}><ArrowCounterClockwiseIcon size={13} /></button>
    <button type="button" aria-label="Discard the stashed draft" title="Discard" onClick={() => { keep(null); input.current?.focus(); }}><XIcon size={13} /></button>
  </div> };
}
