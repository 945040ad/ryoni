import { ArrowDownIcon, ArrowSquareOutIcon, ArrowUpIcon, CaretDownIcon, CheckIcon, CopyIcon, DotsSixVerticalIcon, FireIcon, LightningIcon, XIcon } from "@phosphor-icons/react";
import { Fragment, useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { EngineCall } from "../engine-api";
import { learnedNames, poolCatalog, poolModels, type PoolCatalogModel, type PoolCatalogProvider, type PoolLogEntry, type PoolMemberStatus, type PoolModelId, type PoolReply, type PoolStatus, type PoolTier } from "../harness/pool-api";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { emberPlanPage } from "../harness/harness-api";
import { ProviderCatalog } from "./provider-catalog";
import { useHarnesses } from "../harness/use-harnesses";
import "./model-pool.css";

const catalog = new Map(poolCatalog.map(item => [item.id, item]));
const number = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat();
let offered = new Map<string, PoolCatalogModel[]>();
// the free providers come from the catalog; connected ones (keys, plans, Ember) from the pool's status
const nameOf = (id: string) => catalog.get(id)?.name ?? learnedNames.get(id) ?? id;
const providerOf = (member: PoolMemberStatus): PoolCatalogProvider => catalog.get(member.id)
  ?? { id: member.id, name: member.name, tier: member.tier, baseUrl: member.gateway ? "gateway" : "", models: member.available, ryoni: member.id, subscription: member.subscription, keyless: member.keyless };
const modelName = (provider: string, id?: string) => (offered.get(provider) ?? catalog.get(provider)?.models)?.find(model => model.id === id)?.name ?? id ?? "";
const ago = (at: number) => { const s = Math.round((Date.now() - at) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`; };
const until = (at: number) => { const s = Math.max(1, Math.round((at - Date.now()) / 1000)); return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`; };
const stateWords: Record<PoolMemberStatus["state"], string> = { ready: "Ready", cooling: "Resting", off: "Off", "no-key": "Add a key", rejected: "Key refused" };
// "tokens this minute" fits a row as "tok/min", a plan's "% of the 5-hour window" as "% of 5h"
const short = (label: string) => label.replace("% of the 5-hour window", "% of 5h").replace("% of the weekly limit", "% of week").replace("requests", "req").replace("tokens", "tok").replace(" this minute", "/min").replace(" this hour", "/hr")
  .replace(" today", "/day").replace(" this month", "/mo").replace("free req/day", "free/day");
const paidWords: Partial<Record<PoolMemberStatus["state"], string>> = { "no-key": "Not connected" };

export function ModelPool({ call }: { call: EngineCall }) {
  const { harnesses, request } = useHarnesses(call);
  const ryoni = harnesses.find(row => row.id === "ryoni");
  const [connecting, setConnecting] = useState(false);
  const [emberNote, setEmberNote] = useState("");
  const change = useCallback(async (action: Parameters<typeof request>[0]) => { setConnecting(true); const ok = await request(action).catch(() => false); setConnecting(false); return ok; }, [request]);
  // a sign-in finished elsewhere shows up when this page opens
  useEffect(() => { void request({ op: "harnesses", refresh: true }); }, [request]);
  const [pool, setPool] = useState<PoolStatus>();
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState<string>();
  const [tests, setTests] = useState<Record<string, NonNullable<PoolReply["poolTest"]> | "running">>({});
  const [pulse, setPulse] = useState<PoolLogEntry>();
  const lastLog = useRef<string>(undefined);

  const apply = useCallback((reply?: PoolReply) => {
    if (!reply?.pool) return;
    const newest = reply.pool.log[0];
    // a new request plays once along the flow; at rest nothing moves
    if (lastLog.current !== undefined && newest && newest.id !== lastLog.current) setPulse(newest);
    lastLog.current = newest?.id ?? "";
    for (const member of reply.pool.members) learnedNames.set(member.id, member.name);
    setPool(reply.pool);
  }, []);

  const ask = useCallback(async (request: Parameters<EngineCall>[0]) => {
    try { const reply = await call(request); setProblem(""); apply(reply); return reply; }
    catch (error) { setProblem(error instanceof Error ? error.message : "The model pool did not answer."); }
  }, [call, apply]);

  useEffect(() => {
    void ask({ op: "pool" });
    const timer = setInterval(() => { if (!document.hidden) void ask({ op: "pool" }); }, 2500);
    return () => clearInterval(timer);
  }, [ask]);

  async function test(provider?: string, model?: PoolModelId) {
    const id = provider ?? `pool:${model}`;
    setTests(value => ({ ...value, [id]: "running" }));
    const reply = await ask({ op: "pool-test", provider, model });
    setTests(value => ({ ...value, [id]: reply?.poolTest ?? { ok: false, ms: 0, attempts: [], text: "The test did not finish." } }));
  }

  function move(id: string, to: string | number) {
    if (!pool) return;
    const order = pool.order.filter(item => item !== id);
    const at = typeof to === "number" ? to : order.indexOf(to);
    order.splice(Math.max(0, Math.min(order.length, at)), 0, id);
    setPool({ ...pool, order, members: order.map(item => pool.members.find(member => member.id === item)!).filter(Boolean) });
    void ask({ op: "pool-order", order });
  }

  const adding = (freeDoor: ReactNode) => ryoni && <ProviderCatalog call={call} row={ryoni} busy={connecting} change={change} version={(ryoni.connections ?? []).join()}
    refresh={() => void request({ op: "harnesses" })} freeDoor={freeDoor} door="free" />;
  // keys and plans can be added even while the pool does not answer
  if (!pool) return <div className="pool">{adding(<p className="pool-loading" role="status">{problem || "Opening the model pool…"}</p>)}</div>;
  const members = new Map(pool.members.map(member => [member.id, member]));
  offered = new Map(pool.members.map(member => [member.id, member.available]));
  const keyless = pool.members.find(member => catalog.get(member.id)?.keyless && !member.on);
  const lane = (tier: PoolTier) => pool.order.map(id => members.get(id)!).filter(member => member?.tier === tier);
  const live = pool.members.filter(member => member.state === "ready" || member.state === "cooling");
  const freeLive = live.filter(member => member.tier === "free");
  const ember = ryoni?.connections?.includes("ember");
  const firstReply = pool.log.filter(entry => entry.ok).map(entry => entry.attempts.at(-1)!.ms);
  const typical = firstReply.length ? firstReply.sort((a, b) => a - b)[Math.floor(firstReply.length / 2)] : undefined;

  const lanes = (tier: PoolTier) => <section className="pool-lane" aria-label={tier === "free" ? "Free providers" : "Your providers"}>
    {tier === "paid" ? <div className="settings-section-heading"><h2>Your providers</h2>
      <p>What you connected: Ember, plans and keys. Pick any of their models in a chat, or switch one on to back Ryoni Auto and Ryoni Paid.</p></div>
      : <p className="pool-note">Tried from the top. Drag to change the order. One that fails rests for a while, then comes back.</p>}
    <ol className="pool-cards">
      {lane(tier).map((member, index, all) => <PoolCard key={member.id} member={member} provider={providerOf(member)}
        remove={member.tier === "paid" ? () => void change({ op: "harness-disconnect", id: "ryoni", provider: member.id }) : undefined}
        open={open === member.id} toggle={() => setOpen(open === member.id ? undefined : member.id)}
        first={index === 0} last={index === all.length - 1} served={pulse?.provider === member.id ? pulse.id : undefined}
        up={() => move(member.id, all[index - 1].id)} down={() => move(member.id, pool.order.indexOf(all[index + 1].id))}
        drop={from => from !== member.id && members.get(from)?.tier === tier && move(from, member.id)}
        test={() => void test(member.id)} result={tests[member.id]}
        change={patch => ask({ op: "pool-set", provider: member.id, ...patch })} />)}
    </ol>
  </section>;

  return <div className="pool">
    <section className="pool-hero" aria-label="Model pool">
      <div className="pool-hero-copy">
        <h2>One model, every provider behind it</h2>
        <p>Pick <strong>Ryoni Free</strong> in any chat. Ryoni sends each request to the first provider that can take it.
          When one is busy, out of quota or down, the next one answers and the chat never sees the switch.</p>
      </div>
      {pool.totals.requests > 0 && <dl className="pool-stats">
        <div><dt>Requests</dt><dd>{whole.format(pool.totals.requests)}</dd></div>
        <div><dt>Rescued</dt><dd data-good={pool.totals.rescued > 0 || undefined}>{whole.format(pool.totals.rescued)}</dd></div>
        <div><dt>Tokens</dt><dd>{number.format(pool.totals.input + pool.totals.output)}</dd></div>
        <div><dt>First reply</dt><dd>{typical === undefined ? "–" : `${whole.format(typical)} ms`}</dd></div>
      </dl>}
      <PoolFlow members={live} pulse={pulse} />
      <div className="pool-model-chips">
        {(Object.entries(poolModels) as [PoolModelId, typeof poolModels[PoolModelId]][]).map(([id, item]) => {
          const ready = item.tiers.every(tier => live.some(member => member.tier === tier));
          const result = tests[`pool:${id}`];
          return <button type="button" key={id} className="pool-model-chip" data-setting={id === "auto" ? "ryoni-auto" : undefined} data-ready={ready || undefined} disabled={!ready || result === "running"}
            onClick={() => void test(undefined, id)} title={ready ? `Send a short test through ${item.name}` : undefined}>
            <span className="pool-dot" aria-hidden="true" />
            <strong>{item.name}</strong>
            <small>{ready ? result === "running" ? "Testing…" : item.blurb : id === "free" ? "Add a free key below" : id === "paid" ? "Turn on one of your providers below" : "Needs a free and a paid provider"}</small>
          </button>;
        })}
      </div>
      {Object.entries(tests).filter(([id]) => id.startsWith("pool:")).slice(-1).map(([id, result]) => result !== "running" &&
        <TestResult key={id} result={result} />)}
    </section>

    {problem && <p className="pool-problem" role="alert">{problem}</p>}

    {ryoni && !ember && <section className="ember-card" aria-label="Ryoku Ember">
      <span className="ember-mark" aria-hidden="true"><FireIcon weight="fill" /></span>
      <div><h2>Start with Ryoku Ember</h2>
        <p>Ryoku's own models through your Ryoku Account. No keys to paste and nothing to run on this computer. Chat, voice commands and the computer agent all work with it.</p>
        {emberNote && <p role="status" className="ember-note">{emberNote}</p>}</div>
      <div className="ember-actions">
        <Button size="sm" disabled={connecting} onClick={() => void change({ op: "harness-connect", id: "ryoni", provider: "ember" })
          .then(ok => setEmberNote(ok ? "" : "Sign in to your Ryoku Account in Ryoku Settings first."))}>Use my Ryoku Account</Button>
        <Button size="sm" variant="ghost-muted" onClick={() => void window.ryoni?.openDocumentLink(emberPlanPage)}>What Ember gives you <ArrowSquareOutIcon /></Button>
      </div>
    </section>}

    {lane("paid").length > 0 && lanes("paid")}
    {adding(<>
      {!freeLive.length && <div className="pool-start">
        {keyless && <Button size="sm" onClick={() => void ask({ op: "pool-set", provider: keyless.id, on: true }).then(() => test(undefined, "free"))}>
          <LightningIcon weight="fill" /> Start free now, no key</Button>}
        <p>{keyless ? `Uses ${catalog.get(keyless.id)?.name}, which needs no sign-up. ` : ""}For more room, add free keys from Cerebras and Groq: each takes a minute and both answer fast.</p>
      </div>}
      {lanes("free")}
    </>)}

    {pool.log.length > 0 && <section className="pool-lane" aria-label="Recent requests">
      <div className="settings-section-heading"><h2>Recent requests</h2><p>What each request tried, newest first. A crossed-out provider was skipped without the chat seeing it.</p></div>
      <ol className="pool-log">{pool.log.slice(0, 14).map(entry => <PoolLogRow key={entry.id} entry={entry} />)}</ol>
    </section>}

    <Elsewhere pool={pool} />
  </div>;
}

// Ryoni on the left, the providers on the right, one wire each: the wire of the provider that
// answered the newest request draws itself once, the ones it skipped flash. At rest nothing moves.
function PoolFlow({ members, pulse }: { members: PoolMemberStatus[]; pulse?: PoolLogEntry }) {
  const rows = members.slice(0, 7), row = 34, height = Math.max(1, rows.length) * row;
  const failed = new Set(pulse?.attempts.filter(item => typeof item.status !== "number" || item.status >= 300).map(item => item.provider));
  const source = <span className="pool-node" data-you><span className="pool-initial" aria-hidden="true">R</span>{pulse ? poolModels[pulse.model]?.name ?? "Ryoni" : "Ryoni"}</span>;
  if (!rows.length) return <div className="pool-flow" data-empty aria-hidden="true">{source}<span className="pool-wire" /><span className="pool-node" data-ghost>No providers yet</span></div>;
  return <div className="pool-flow" aria-label="Providers in the order Ryoni tries them" style={{ "--rows": rows.length } as React.CSSProperties}>
    <div className="pool-flow-source">{source}</div>
    <svg className="pool-flow-wires" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true" key={pulse?.id}>
      {rows.map((member, index) => {
        const y = index * row + row / 2, mid = height / 2;
        const state = pulse?.provider === member.id ? "served" : failed.has(member.id) ? "skipped" : member.state;
        return <path key={member.id} d={`M0 ${mid} C 55 ${mid}, 45 ${y}, 100 ${y}`} data-state={state} data-direct={member.direct || undefined}
          vectorEffect="non-scaling-stroke" style={{ "--hop": index } as React.CSSProperties} />;
      })}
    </svg>
    <ol className="pool-flow-targets">
      {rows.map(member => <li key={member.id}>
        <span className="pool-node" data-state={member.state} data-served={pulse?.provider === member.id || undefined} data-skipped={failed.has(member.id) || undefined}>
          <Initial id={member.id} />{member.name}
          {member.direct && <em className="pool-direct-tag">direct</em>}
          <small>{member.state === "cooling" && member.until ? `back in ${until(member.until)}` : member.latency !== undefined ? `${whole.format(member.latency)} ms` : ""}</small>
        </span>
      </li>)}
      {members.length > rows.length && <li className="pool-more">+{members.length - rows.length} more</li>}
    </ol>
  </div>;
}

const Initial = ({ id }: { id: string }) => <span className="pool-initial" aria-hidden="true">{nameOf(id).slice(0, 1)}</span>;

function Meter({ member, provider }: { member: PoolMemberStatus; provider: PoolCatalogProvider }) {
  const left = member.left?.find(item => item.limit);
  if (!left || !left.limit) return member.today.served ? <span className="pool-meter-text">{whole.format(member.today.served)} today</span> : null;
  const share = Math.max(0, Math.min(1, left.remaining / left.limit));
  return <span className="pool-meter" data-low={share < .15 || undefined} title={`${whole.format(left.remaining)} of ${whole.format(left.limit)} ${left.label}${left.resetAt ? `, refills in ${until(left.resetAt)}` : ""}${provider.daily && !member.left?.length ? " (counted by Ryoni)" : ""}`}>
    <span className="pool-meter-bar"><span style={{ inlineSize: `${share * 100}%` }} /></span>
    <span className="pool-meter-text">{number.format(left.remaining)}{left.label.startsWith("%") ? "" : " "}{short(left.label)} left</span>
  </span>;
}

function PoolCard({ member, provider, open, toggle, first, last, served, up, down, drop, test, result, change, remove }: {
  member: PoolMemberStatus; provider: PoolCatalogProvider; open: boolean; toggle: () => void; first: boolean; last: boolean; served?: string;
  up: () => void; down: () => void; drop: (from: string) => void; test: () => void; result?: NonNullable<PoolReply["poolTest"]> | "running";
  change: (patch: { key?: string; on?: boolean; models?: string[]; forget?: boolean; direct?: boolean }) => Promise<PoolReply | undefined>; remove?: () => void;
}) {
  const [over, setOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const paid = provider.tier === "paid";
  const usable = member.keyed;
  const offeredHere = member.available.length ? member.available : provider.models;
  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, key = String(new FormData(form).get("key") ?? "").trim();
    if (!key) return;
    setSaving(true);
    const reply = await change({ key });
    setSaving(false);
    if (reply) { form.reset(); test(); }
  }
  function chooseModel(id: string) {
    const models = member.models.includes(id) ? member.models.filter(item => item !== id) : [...member.models, id];
    if (models.length) void change({ models });
  }
  const dragging = (event: DragEvent) => event.dataTransfer.types.includes("application/x-ryoni-pool");
  return <li className="pool-card" data-state={member.state} data-open={open || undefined} data-over={over || undefined} data-served={served}
    draggable onDragStart={event => { event.dataTransfer.setData("application/x-ryoni-pool", member.id); event.dataTransfer.effectAllowed = "move"; }}
    onDragOver={event => { if (dragging(event)) { event.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
    onDrop={event => { setOver(false); const from = event.dataTransfer.getData("application/x-ryoni-pool"); if (from) { event.preventDefault(); drop(from); } }}>
    <div className="pool-card-row">
      <DotsSixVerticalIcon className="pool-grip" size={16} aria-hidden="true" />
      <Initial id={member.id} />
      <button type="button" className="pool-card-name" aria-expanded={open} onClick={toggle}>
        <strong>{provider.name}</strong>
        <small>{member.state === "cooling" && member.until ? `Resting ${until(member.until)}: ${member.reason ?? "busy"}`
          : member.state === "rejected" ? member.reason ?? "The provider refused this key."
          : usable && member.models.length ? member.models.map(id => modelName(member.id, id)).join(" → ") : provider.allowance ?? ""}</small>
      </button>
      {paid && <span className="pool-badges">
        <span className="provider-badge">{member.subscription ? "Plan" : member.id === "ember" ? "Account" : provider.keyless ? "No key" : "Key"}</span>
        <span className="provider-badge" data-direct={member.direct || undefined} title={member.direct ? "Ryoni calls it with its own client" : "Goes through Ryoni's local gateway"}>{member.direct ? "Direct" : "Gateway"}</span>
      </span>}
      <Meter member={member} provider={provider} />
      {member.latency !== undefined && member.state === "ready" && <span className="pool-latency">{whole.format(member.latency)} ms</span>}
      <span className="pool-state" data-state={member.state}><span className="pool-dot" aria-hidden="true" />{paid && member.state === "off" ? "Not in the pool" : (paid && paidWords[member.state]) || stateWords[member.state]}</span>
      {usable && <Switch size="compact" checked={member.on} aria-label={paid ? `Back the pool with ${provider.name}` : `Use ${provider.name}`} onCheckedChange={on => void change({ on })} />}
      <Button size="icon-xs" variant="ghost-muted" aria-label={open ? "Close" : "Open"} onClick={toggle}><CaretDownIcon className="pool-caret" /></Button>
    </div>
    {open && <div className="pool-card-body">
      {provider.keyless && !paid && <p className="pool-note">{provider.name} needs no key. Your requests go to {new URL(provider.signup ?? provider.baseUrl).hostname} and share a limit with others on your network.
        {provider.signup && <> <button type="button" className="pool-link" onClick={() => void window.ryoni?.openDocumentLink(provider.signup!)}>Sign in there</button> for a higher limit.</>}</p>}
      {provider.keyless && paid && <p className="pool-note">{provider.name} needs no API key. Ryoni calls it through the gateway.</p>}
      {!paid && !provider.keyless && <form className="pool-key" onSubmit={saveKey}>
        <label><span>{provider.name} API key</span>
          <input name="key" type="password" autoComplete="off" spellCheck={false} minLength={6} maxLength={8192} required
            placeholder={member.keyed ? "Saved. Enter a new key to replace it" : "Paste a key"} disabled={saving} /></label>
        <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving…" : member.keyed ? "Replace" : "Save and test"}</Button>
        {provider.signup && <Button size="sm" variant="ghost-muted" onClick={() => void window.ryoni?.openDocumentLink(provider.signup!)}>Get a free key <ArrowSquareOutIcon /></Button>}
      </form>}
      {paid && <div className="pool-route">
        {member.gateway && !member.subscription ? <label><Switch size="compact" checked={!member.direct} onCheckedChange={on => void change({ direct: !on })} />
          <span><strong>Pass through the gateway</strong>Lets other tools on this computer use {provider.name} through the pool. Off: only Ryoni calls it, directly.</span></label>
          : <p className="pool-note"><strong>Direct only.</strong> {member.subscription ? `${provider.name} plans may only be used by their own client, so Ryoni calls it directly and never passes it to other tools.`
            : `${provider.name} has no OpenAI-compatible endpoint, so Ryoni calls it with its own client.`}</p>}
      </div>}
      <div className="pool-models" role="group" aria-label="Models to try, in order">
        <span>Models, tried in this order</span>
        <div>{offeredHere.slice(0, 16).map(model => {
          const at = member.models.indexOf(model.id);
          return <button type="button" key={model.id} aria-pressed={at >= 0} onClick={() => chooseModel(model.id)} title={`${whole.format(model.context)} tokens of context`}>
            {at >= 0 ? <b>{at + 1}</b> : null}{model.name}
          </button>;
        })}</div>
      </div>
      {member.left && member.left.length > 1 && <ul className="pool-left">{member.left.map(item => <li key={item.label}>
        {item.label.startsWith("%") ? `${item.remaining}${item.label} left` : `${whole.format(item.remaining)}${item.limit ? ` of ${whole.format(item.limit)}` : ""} ${item.label}`}{item.resetAt ? `, refills in ${until(item.resetAt)}` : ""}</li>)}</ul>}
      <p className="pool-today">Today: {whole.format(member.today.served)} answered, {whole.format(member.today.failures)} passed on, {number.format(member.today.input + member.today.output)} tokens.</p>
      <div className="pool-card-actions">
        <Button size="sm" variant="outline" disabled={!usable || result === "running"} onClick={test}><LightningIcon />{result === "running" ? "Testing…" : "Test"}</Button>
        <Button size="sm" variant="ghost-muted" disabled={first} onClick={up} aria-label="Move up"><ArrowUpIcon /></Button>
        <Button size="sm" variant="ghost-muted" disabled={last} onClick={down} aria-label="Move down"><ArrowDownIcon /></Button>
        {!paid && member.keyed && <Button size="sm" variant="ghost-destructive" onClick={() => void change({ forget: true })}>Remove key</Button>}
        {remove && <Button size="sm" variant="ghost-destructive" onClick={remove}>{member.subscription ? "Sign out" : "Remove"}</Button>}
      </div>
      {result && result !== "running" && <TestResult result={result} />}
    </div>}
  </li>;
}

function TestResult({ result }: { result: NonNullable<PoolReply["poolTest"]> }) {
  return <div className="pool-test" data-ok={result.ok || undefined} role="status">
    {result.ok ? <CheckIcon weight="bold" /> : <XIcon weight="bold" />}
    <span>{result.ok ? <><strong>{nameOf(result.provider!)} · {modelName(result.provider!, result.model)}</strong> answered in {whole.format(result.ms)} ms
      {result.attempts.length > 1 && ` after skipping ${result.attempts.length - 1}`}: <q>{result.text}</q></> : <>{result.text}</>}</span>
  </div>;
}

function PoolLogRow({ entry }: { entry: PoolLogEntry }) {
  return <li className="pool-log-row" data-ok={entry.ok || undefined}>
    <time dateTime={new Date(entry.at).toISOString()}>{ago(entry.at)}</time>
    <span className="pool-log-model">{poolModels[entry.model]?.name ?? entry.model}</span>
    <span className="pool-chain">{entry.attempts.map((item, index) => {
      const ok = typeof item.status === "number" && item.status < 300;
      return <Fragment key={index}>{index > 0 && <span className="pool-arrow" aria-hidden="true">→</span>}<span className="pool-hop-chip" data-ok={ok || undefined} title={item.error ? `${item.status}: ${item.error}` : `${item.ms} ms`}>
        {nameOf(item.provider)}<small>{ok ? `${whole.format(item.ms)} ms` : item.status === "timeout" ? "slow" : item.status === "network" ? "offline" : item.status}</small>
      </span></Fragment>;
    })}</span>
    <span className="pool-log-tokens">{!entry.ok ? "no provider could answer" : (entry.input ?? 0) + (entry.output ?? 0) ? `${number.format((entry.input ?? 0) + (entry.output ?? 0))} tokens` : ""}</span>
  </li>;
}

function Elsewhere({ pool }: { pool: PoolStatus }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState("");
  const copy = (what: string, text: string) => void navigator.clipboard.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(""), 1500); });
  if (!pool.url) return null;
  const pi = JSON.stringify({ providers: { "ryoni-pool": { baseUrl: pool.url, api: "openai-completions", apiKey: pool.token,
    models: Object.entries(poolModels).map(([id, item]) => ({ id, name: item.name })) } } }, null, 2);
  // Claude Code adds /v1/messages itself; any Claude model name it asks for lands on Ryoni Free
  const claude = `ANTHROPIC_BASE_URL=${pool.url.replace(/\/v1\/?$/, "")} ANTHROPIC_AUTH_TOKEN=${pool.token} claude`;
  return <section className="pool-lane" aria-label="Use the pool in other tools">
    <div className="settings-section-heading"><h2>Use it in other tools</h2>
      <p>The pool speaks the OpenAI and Anthropic APIs on this computer while Ryoni runs. Claude Code, Pi, OpenCode and any OpenAI-compatible app can use it.</p></div>
    <dl className="pool-endpoint">
      <div><dt>Base URL</dt><dd><code>{pool.url}</code><Button size="icon-xs" variant="ghost-muted" aria-label="Copy base URL" onClick={() => copy("url", pool.url!)}>{copied === "url" ? <CheckIcon /> : <CopyIcon />}</Button></dd></div>
      <div><dt>API key</dt><dd><code>{shown ? pool.token : "ryoni-pool-••••••••"}</code>
        <Button size="sm" variant="ghost-muted" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</Button>
        <Button size="icon-xs" variant="ghost-muted" aria-label="Copy API key" onClick={() => copy("key", pool.token!)}>{copied === "key" ? <CheckIcon /> : <CopyIcon />}</Button></dd></div>
      <div><dt>Models</dt><dd><code>free</code> <code>auto</code> <code>paid</code></dd></div>
      <div><dt>Claude Code</dt><dd><Button size="sm" variant="ghost-muted" onClick={() => copy("claude", claude)}>{copied === "claude" ? <><CheckIcon /> Copied</> : <><CopyIcon /> Copy the command to start it on free models</>}</Button></dd></div>
      <div><dt>Pi</dt><dd><Button size="sm" variant="ghost-muted" onClick={() => copy("pi", pi)}>{copied === "pi" ? <><CheckIcon /> Copied</> : <><CopyIcon /> Copy for ~/.pi/agent/models.json</>}</Button></dd></div>
    </dl>
  </section>;
}
