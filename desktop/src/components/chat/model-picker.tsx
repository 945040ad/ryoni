import { Popover } from "@base-ui/react/popover";
import { CheckIcon as Check, CaretDownIcon as ChevronDown, KeyIcon as KeyRound, MagnifyingGlassIcon as Search } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import type { EngineCall } from "../../engine-api";
import { providerName } from "../../model";
import type { OmpChatModel, OmpModelRow } from "../../chat/chat-api";
import { Button } from "../../ui/button";
import "./chats.css";
import "./model-picker.css";

const effortLabels: Record<string, string> = {
  auto: "Auto", off: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High",
  xhigh: "Extra high", max: "Max",
};

type Effort = { value?: string; change: (level: string) => Promise<boolean> };

export function OmpModelPicker({ call, chatId, model, onPick, credentials, open, setOpen, useDefault, effort, modelEffort,
  defaultLabel = "Default for bots", defaultAction = "Use default for bots", triggerText, inline = false, placement = "top", focusEffort, modelLocked, useProviderDefault }: {
  call: EngineCall; chatId?: string; model?: OmpChatModel; onPick: (model: OmpModelRow) => Promise<boolean>;
  credentials?: () => void; useDefault?: () => void; open: boolean; setOpen: (open: boolean) => void;
  useProviderDefault?: (provider: string) => void;
  effort?: Effort & { levels: string[]; disabled: boolean }; modelEffort?: Effort;
  inline?: boolean;
  defaultLabel?: string; defaultAction?: string; triggerText?: string; placement?: "top" | "bottom";
  focusEffort?: boolean;
  modelLocked?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("");
  const [providers, setProviders] = useState<string[]>([]);
  const [rows, setRows] = useState<OmpModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const selectedEffort = useRef<HTMLButtonElement>(null);
  const [changingEffort, setChangingEffort] = useState(false);
  const [changingModel, setChangingModel] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const resultId = useId();
  const [selectedRow, setSelectedRow] = useState<OmpModelRow>();
  const modelProvider = model?.provider, modelId = model?.id;
  const configurableModel = !!modelEffort;

  function close() { if (!inline) { setOpen(false); trigger.current?.focus(); } }

  useEffect(() => {
    if (!open) return;
    let live = true;
    void call({ op: "providers" }).then(data => {
      if (live) setProviders(data?.providers?.filter(item => item.connected && item.modelCount > 0).map(item => item.id) ?? []);
    });
    setQuery("");
    setProvider("");
    return () => { live = false; };
  }, [open, call]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      const value = provider ? `${provider}/${query}` : query;
      void call({ op: "omp-model-picker", chatId, query: value, limit: 80 }).then(data => {
        if (!live) return;
        const available = (data?.ompModelPicker?.rows ?? []).filter(row => chatId || !row.role);
        setRows(available);
        setTotal(data?.ompModelPicker?.total ?? 0);
        setFailed(!data?.ompModelPicker);
        setCursor(query.trim() ? 0 : Math.max(0, available.findIndex(row => row.current && !row.role)));
        setLoading(false);
      });
    }, query ? 145 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [call, chatId, open, provider, query]);

  useEffect(() => {
    if (!open || !configurableModel || !modelProvider || !modelId) return;
    let live = true;
    void call({ op: "omp-model-picker", query: `${modelProvider}/${modelId}`, limit: 5 }).then(data => {
      if (!live) return;
      const match = data?.ompModelPicker?.rows.find(row => row.provider === modelProvider && row.id === modelId && !row.role);
      if (match) setSelectedRow(match);
    });
    return () => { live = false; };
  }, [call, open, configurableModel, modelProvider, modelId]);

  useEffect(() => {
    if (!open || inline || placement !== "bottom") return;
    function dismissPicker(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
      trigger.current?.focus();
    }
    window.addEventListener("keydown", dismissPicker, true);
    return () => window.removeEventListener("keydown", dismissPicker, true);
  }, [inline, open, placement, setOpen]);

  async function pick(row: OmpModelRow) {
    if (changingModel || changingEffort || modelLocked) return;
    setChangingModel(true);
    try {
      if (!await onPick(row)) return;
      if (configurableModel) setSelectedRow(row);
      if (inline) return;
      if (chatId || (configurableModel && row.thinking?.some(level => level !== "off"))) requestAnimationFrame(() => (selectedEffort.current ?? input.current)?.focus());
      else close();
    } finally { setChangingModel(false); }
  }

  const options = selectedRow?.provider === modelProvider && selectedRow?.id === modelId ? selectedRow : undefined;
  const modelOptions = options && modelEffort ? { levels: options.thinking ?? [], value: modelEffort.value ?? options.thinkingLevel,
    disabled: !!modelLocked, change: modelEffort.change } : undefined;
  const selectedThinking = effort ?? modelOptions;
  const currentEffort = selectedThinking?.value ?? modelEffort?.value;
  const effortAvailable = !!selectedThinking?.levels.some(level => level !== "off");
  const label = (level: string) => effortLabels[level] ?? level;
  const settingsPortal = open && placement === "bottom" ? trigger.current?.closest<HTMLElement>("[data-app-modal]") : undefined;
  const content = <>
      <div className="omp-model-layout" data-effort={effortAvailable || undefined}>
      <div className="omp-model-options">
      <label className="omp-popup-search"><Search size={15} />
        <input ref={input} type="search" placeholder="Find a provider or model" aria-label="Search models" value={query}
          aria-controls={resultId} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const index = Math.max(0, Math.min(rows.length - 1, cursor + (event.key === "ArrowDown" ? 1 : -1)));
              setCursor(index);
              document.getElementById(`${resultId}-option-${index}`)?.scrollIntoView({ block: "nearest" });
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (!loading && rows[cursor]) void pick(rows[cursor]);
            }
          }} />
      </label>
      {(providers.length > 1 || (!!useProviderDefault && providers.length > 0)) && <div className="omp-popup-filters" aria-label="Filter providers">
        <button type="button" aria-pressed={!provider} onClick={() => setProvider("")}>All providers</button>
        {providers.map(id => <button type="button" key={id} aria-pressed={provider === id} onClick={() => setProvider(id)}>{providerName(id)}</button>)}
      </div>}
      <div className="omp-popup-list" id={resultId}>
        {!rows.length && <p role="status">{loading ? "Loading available models…" : failed ? "Could not load models from OMP." : "No matching available models."}</p>}
        {rows.map((row, index) => {
          const current = model ? row.provider === model.provider && row.id === model.id && !row.role : !!chatId && row.current;
          return <button type="button" id={`${resultId}-option-${index}`} key={`${row.provider}/${row.id}/${row.role ?? ""}`}
            className="omp-popup-option" data-highlight={index === cursor || undefined} onMouseMove={() => setCursor(index)}
            onClick={() => void pick(row)} disabled={loading || changingModel || changingEffort || modelLocked} aria-current={current || undefined}>
            <span><strong>{row.name || row.id}</strong><small>{providerName(row.provider)}{row.role ? ` · ${row.role}` : ""}{row.overContext ? " · requires compaction" : ""}</small></span>
            {current && <Check size={15} />}
          </button>;
        })}
        {rows.length < total && <p>{total - rows.length} more. Refine your search to show them.</p>}
      </div>
      </div>
      {effortAvailable && selectedThinking && <div className="omp-effort-options" role="radiogroup" aria-label="Reasoning effort"
        onKeyDown={event => {
          if (event.key === "ArrowLeft") { event.preventDefault(); input.current?.focus(); }
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          if (!buttons.length) return;
          event.preventDefault();
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }}>
        <h3>Reasoning effort</h3>
        {selectedThinking.levels.map((level, index) => {
          const selected = currentEffort === level;
          return <button key={level} ref={selected || (!selectedThinking.levels.includes(currentEffort ?? "") && index === 0) ? selectedEffort : undefined}
            type="button" role="radio" aria-checked={selected} disabled={selectedThinking.disabled || changingEffort || changingModel}
            onClick={async () => {
              setChangingEffort(true);
              try { await selectedThinking.change(level); }
              finally { setChangingEffort(false); }
            }}>
            <span className="omp-effort-glyph" aria-hidden="true">{[1, 2, 3, 4].map(mark =>
              <i key={mark} data-filled={mark <= Math.round((index / Math.max(1, selectedThinking.levels.length - 1)) * 4) || undefined} />)}</span>
            {label(level)}{selected && <Check size={13} />}
          </button>;
        })}
      </div>}
      </div>
      <div className="omp-popup-footer">
        {changingModel && <span role="status">Switching model…</span>}
        {!changingModel && modelLocked && <span>Model switching is available after this reply.</span>}
        {!changingModel && !modelLocked && (chatId || options) && model && !effortAvailable && <span>This model has fixed reasoning effort.</span>}
        {useProviderDefault && provider && <Button size="sm" type="button" variant="ghost-muted" disabled={modelLocked || changingModel || changingEffort}
          onClick={() => { useProviderDefault(provider); close(); }}>Use {providerName(provider)} default</Button>}
        {useDefault && <Button size="sm" type="button" variant="ghost-muted" disabled={modelLocked || changingModel || changingEffort}
          onClick={() => { useDefault(); close(); }}>{defaultAction}</Button>}
        {credentials && <Button size="sm" type="button" variant="ghost-muted" onClick={() => { setOpen(false); credentials(); }}>
        <KeyRound /> Add or manage providers
        </Button>}</div>
    </>;

  if (inline) return <section className="omp-popup omp-model-inline" aria-label="Available models">{content}</section>;
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger render={<Button ref={trigger} className="omp-composer-chip omp-model-trigger" variant={placement === "bottom" ? "outline" : "ghost-muted"}
      size="sm" aria-label="Choose provider and model" />}>
      {triggerText ?? (model ? <><span className="omp-provider-label">{providerName(model.provider)}</span><span className="omp-model-name">{options?.name || model.name || model.id}</span></> : useDefault ? defaultLabel : "Choose model")}
      {!triggerText && currentEffort && (effortAvailable || configurableModel) && <span className="omp-effort-label">{label(currentEffort)}</span>}
      <ChevronDown />
    </Popover.Trigger>
    <Popover.Portal container={settingsPortal}>
    <Popover.Positioner className="omp-model-positioner" align="start" side={placement} sideOffset={7} collisionPadding={8}
      collisionAvoidance={{ side: "shift", align: "shift" }}>
    <Popover.Popup className="omp-popup omp-model-popup" aria-label="Provider and model"
      initialFocus={() => focusEffort && selectedEffort.current ? selectedEffort.current : input.current}>
      {content}
    </Popover.Popup>
    </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
