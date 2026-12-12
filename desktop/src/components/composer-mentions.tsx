import {
  AtIcon as AtSign, RobotIcon as Bot, FileIcon as File, FolderIcon as Folder,
  ChatTeardropTextIcon as MessageSquare, XIcon as X,
} from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { ComposerInputHandle } from "./chat-composer-input";
import type { ComposerSelection } from "./composer-document";
import { parseRyoniChatLink } from "../chat-links-api";
import type { ComposerMentionOption, ComposerMentionScope } from "../composer-mentions-api";
import type { EngineCall } from "../engine-api";
import "./composer-mentions.css";

const storeKey = "ryoni.composer-mentions";
const icons = { bot: Bot, chat: MessageSquare, folder: Folder, file: File };
const kinds = { bot: "Bot", chat: "Chat", folder: "Folder", file: "File" };
const unique = (ref: ComposerMentionOption) => `${ref.kind}:${ref.botId ?? ""}:${ref.id}`;

function loadDrafts(): Record<string, ComposerMentionOption[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storeKey) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, refs]) => Array.isArray(refs)).map(([id, refs]) => [id,
      (refs as ComposerMentionOption[]).filter(ref => ref && typeof ref.id === "string" && typeof ref.label === "string" && Object.hasOwn(icons, ref.kind)).slice(0, 12)]));
  } catch { return {}; }
}

export function useComposerMentions({ value, change, identity, scope, input, call, enabled = true }: {
  value: string; change: (value: string) => void; identity: string; scope: ComposerMentionScope;
  input: RefObject<ComposerInputHandle | null>; call: EngineCall; enabled?: boolean;
}) {
  const menuId = useId();
  const [drafts, setDrafts] = useState(loadDrafts);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState("");
  const [active, setActive] = useState(0);
  const [lookup, setLookup] = useState<{ key: string; rows: ComposerMentionOption[] }>();
  const scopeKind = "botId" in scope ? "botId" : "chatId";
  const scopeId = "botId" in scope ? scope.botId : scope.chatId;
  const candidate = enabled && focused && identity && !/^\s*\//.test(value) ? /(^|[\s([{])@([^\n@]{0,100})$/u.exec(value.slice(0, caret)) : undefined;
  const query = candidate?.[2] ?? "";
  const key = candidate ? `${identity}:${caret}:${query}` : "";
  const open = !!key && dismissed !== key;
  const options = lookup?.key === key ? lookup.rows : [];
  const selected = drafts[identity] ?? [];

  useEffect(() => {
    if (!open || !scopeId) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const scope = scopeKind === "botId" ? { botId: scopeId } : { chatId: scopeId };
      const reply = await call({ op: "mention-search", scope, query });
      if (!cancelled) {
        setLookup({ key, rows: reply?.mentionOptions ?? [] });
        setActive(0);
      }
    }, 110);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [call, key, open, query, scopeId, scopeKind]);

  useEffect(() => {
    if (open) document.getElementById(`${menuId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, menuId, open, lookup]);

  function store(refs: ComposerMentionOption[]) {
    const next = { ...draftsRef.current };
    if (refs.length) next[identity] = refs;
    else delete next[identity];
    draftsRef.current = next;
    setDrafts(next);
    try { localStorage.setItem(storeKey, JSON.stringify(Object.fromEntries(Object.entries(next).slice(-60)))); }
    catch { /* Keep the current draft in memory if local storage is unavailable. */ }
  }

  function add(option: ComposerMentionOption) {
    if (selected.length >= 12) return;
    if (!selected.some(ref => unique(ref) === unique(option))) store([...selected, option]);
  }

  function pick(option: ComposerMentionOption) {
    if (!candidate) return;
    add(option);
    const position = caret - query.length - 1;
    change(value.slice(0, position) + value.slice(caret));
    setDismissed(key);
    setCaret(position);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(position, position); });
  }

  function keys(event: KeyboardEvent) {
    if (!open || event.isComposing) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissed(key);
      return true;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(previous => Math.max(0, Math.min(options.length - 1, previous + (event.key === "ArrowDown" ? 1 : -1))));
      return true;
    }
    if ((event.key === "Tab" && options[active]) || (event.key === "Enter" && !event.shiftKey)) {
      event.preventDefault();
      if (options[active]) pick(options[active]);
      return true;
    }
    return false;
  }

  function paste(event: ClipboardEvent, { start, end }: ComposerSelection) {
    if (!enabled || !scopeId || selected.length >= 12) return false;
    const raw = event.clipboardData?.getData("text/plain") ?? "";
    const link = parseRyoniChatLink(raw.trim());
    if (!link || link.prompt) return false;
    event.preventDefault();
    void call({ op: "mention-search", scope, query: `chat:${link.id}` }).then(reply => {
      const match = reply?.mentionOptions?.find(item => item.id === link.id && item.botId === (link.kind === "bot" ? link.botId : undefined));
      if (match) add(match);
      else change(value.slice(0, start) + raw + value.slice(end));
    });
    return true;
  }

  return {
    selected,
    clear: () => { if (selected.length) store([]); },
    updateCaret: setCaret,
    openFocus: (offset: number) => { setFocused(true); setCaret(offset); },
    closeFocus: () => setFocused(false),
    keys,
    paste,
    inputAria: { "aria-autocomplete": "list" as const, "aria-controls": open ? menuId : undefined,
      "aria-activedescendant": open && options[active] ? `${menuId}-${active}` : undefined },
    chips: !!selected.length && <div className="composer-references" aria-label="Referenced context">
      {selected.map(ref => { const Icon = icons[ref.kind]; return <span key={unique(ref)} className="composer-reference" title={ref.detail ?? ref.label}>
        <Icon size={12} /><span>{ref.label}</span><button type="button" aria-label={`Remove reference ${ref.label}`} onClick={() => store(selected.filter(item => unique(item) !== unique(ref)))}><X size={12} /></button>
      </span>; })}
    </div>,
    popup: open && <div className="composer-mentions">
      <header><AtSign size={13} /> Add context</header>
      <div className="composer-mentions-list" id={menuId} role="listbox" aria-label="Mention suggestions">
        {options.map((ref, index) => { const Icon = icons[ref.kind]; return <div key={unique(ref)} role="option" id={`${menuId}-${index}`}
          aria-selected={index === active} onMouseEnter={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => pick(ref)}>
          <Icon size={14} /><div><strong>{ref.label}</strong>{ref.detail && <small>{ref.detail}</small>}</div><small>{kinds[ref.kind]}</small>
        </div>; })}
        {!options.length && <p>{lookup?.key === key ? "No matching context" : "Finding context…"}</p>}
      </div>
    </div>,
  };
}
