import { CheckIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import type { EngineCall } from "../engine-api";
import { poolCatalog } from "../harness/pool-api";
import type { CatalogEntry, HarnessRequest, HarnessStatus } from "../harness/harness-api";
import { RyoniConnections } from "../harness/ryoni-connections";

// pi's providers (the list OMP uses), OpenCode's models.dev list, Ember and a local server: one place to add any of them
const kinds = [["all", "All"], ["subscription", "Subscriptions"], ["key", "API keys"], ["opencode", "More"], ["local", "Local"]] as const;
type Kind = typeof kinds[number][0];
const kindOf = (entry: CatalogEntry): Kind[] => [
  ...entry.subscription ? ["subscription" as const] : [],
  ...entry.key && entry.source !== "models.dev" ? ["key" as const] : [],
  ...entry.source === "models.dev" ? ["opencode" as const] : [],
  ...entry.id === "local" ? ["local" as const] : [],
];
const free = new Set(poolCatalog.map(item => item.id));

export function ProviderCatalog({ call, row, busy, change, refresh, version }: {
  call: EngineCall; row: HarnessStatus; busy: boolean; refresh: () => void; version: string;
  change: (action: Extract<HarnessRequest, { id: "ryoni" }>) => Promise<boolean>;
}) {
  const [entries, setEntries] = useState<CatalogEntry[]>();
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>();
  // read again whenever the connections change, so "Connected" stays true
  useEffect(() => { void call({ op: "harness-catalog", id: "ryoni" }).then(reply => setEntries(reply?.catalog ?? []), () => setEntries([])); }, [call, version]);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return (entries ?? []).filter(entry => entry.id !== "ember" && (kind === "all" || kindOf(entry).includes(kind))
      && (!words || `${entry.name} ${entry.id} ${entry.subscription ?? ""}`.toLowerCase().includes(words)))
      .sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || a.name.localeCompare(b.name));
  }, [entries, kind, query]);
  const picked = entries?.find(entry => entry.id === chosen);
  const count = (id: Kind) => (entries ?? []).filter(entry => entry.id !== "ember" && (id === "all" || kindOf(entry).includes(id))).length;

  return <section className="pool-lane provider-catalog" aria-label="Add a provider">
    <div className="settings-section-heading"><h2>Add a provider</h2>
      <p>For Ryoni chats, with an API key or the plan you already pay for. Free keys for the pool are further down.</p></div>
    <div className="provider-catalog-bar">
      <label className="provider-search"><MagnifyingGlassIcon aria-hidden="true" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={entries ? `Search ${entries.length - 1} providers` : "Loading providers…"}
          aria-label="Search providers" spellCheck={false} /></label>
      <div className="provider-kinds" role="radiogroup" aria-label="Show">
        {kinds.map(([id, label]) => <button type="button" key={id} role="radio" aria-checked={kind === id} onClick={() => setKind(id)}>
          {label}<small>{entries ? count(id) : ""}</small></button>)}
      </div>
    </div>
    {!entries ? <p className="pool-empty">Reading the provider list…</p> : !shown.length ? <p className="pool-empty">No provider matches.</p>
      : <ul className="provider-grid">{shown.slice(0, query ? 120 : 48).map(entry => <li key={entry.id}>
        <button type="button" className="provider-tile" aria-pressed={chosen === entry.id} data-connected={entry.connected || undefined}
          onClick={() => setChosen(chosen === entry.id ? undefined : entry.id)}>
          <span className="pool-initial" aria-hidden="true">{entry.name.slice(0, 1)}</span>
          <span className="provider-tile-text"><strong>{entry.name}</strong>
            <small>{entry.subscription ?? (entry.id === "local" ? "Ollama, LM Studio, llama.cpp" : entry.models ? `${entry.models} models` : "Models load once connected")}</small></span>
          {entry.connected ? <span className="provider-badge" data-on><CheckIcon weight="bold" />Connected</span>
            : entry.subscription ? <span className="provider-badge">Plan</span> : free.has(entry.id) ? <span className="provider-badge">Free tier</span> : null}
        </button>
      </li>)}</ul>}
    {!query && shown.length > 48 && <p className="pool-empty">{shown.length - 48} more: search to find them.</p>}
    {picked && <div className="provider-connect" key={picked.id}>
      <h3><span className="pool-initial" aria-hidden="true">{picked.name.slice(0, 1)}</span>{picked.name}
        {picked.source === "models.dev" && <small>OpenAI-compatible</small>}</h3>
      {/* tried 2026-12-17: Zen refuses its free models to any client but OpenCode's own */}
      {picked.id === "opencode" && <p className="pool-empty">OpenCode Zen’s free models answer only inside OpenCode: pick OpenCode in a chat for those. Here Zen bills each request to your key.</p>}
      <RyoniConnections entry={picked} row={row} busy={busy} call={call} change={change} refresh={refresh} />
    </div>}
  </section>;
}
