import { ArrowSquareOutIcon, ArrowsClockwiseIcon, CheckCircleIcon, CheckIcon, CubeIcon, HardDrivesIcon, KeyIcon, LinkBreakIcon,
  MagnifyingGlassIcon, MonitorIcon, PulseIcon, PushPinIcon, StackIcon, TerminalWindowIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { RyoportContainer, RyoportInventory, RyoportPreview, RyoportResult, RyoportServer, RyoportTargetAction } from "./ryoku-native-api";
import { Button } from "../../ui/button";
import { Overlay } from "../../ui/overlay";
import { TabsContent } from "../../ui/tabs";
import { errorText, request } from "./machine-requests";
import "./machine-targets.css";

type Kind = "servers" | "containers";
const targetName = (target: RyoportServer | RyoportContainer) => "alias" in target ? target.alias : target.name;

function TargetActions({ kind, name }: { kind: Kind; name?: string }) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<RyoportPreview>();
  const [result, setResult] = useState<RyoportResult>();
  const [error, setError] = useState("");

  async function review(action: RyoportTargetAction) {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const { ryoportPreview: next } = await request({ op: "ryoport-preview", action, name });
      if (!next || action !== next.action || (name && next.name !== name)) throw new Error("Refresh the inventory and choose the target again.");
      setPreview(next);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (busy || !preview) return;
    setBusy(true);
    try {
      const { ryoportResult } = await request({ op: "ryoport-confirm", id: preview.id });
      if (!ryoportResult) throw new Error("Ryoport did not return a result.");
      setResult(ryoportResult);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); setPreview(undefined); }
  }

  const server = kind === "servers";
  const open = name ? (server ? "server" : "container") : kind;
  return <>
    <div className="target-actions">
      {server && name && <>
        <Button size="compact" disabled={busy} onClick={() => void review("connect")}><TerminalWindowIcon />Connect…</Button>
        <Button size="compact" variant="outline" disabled={busy} onClick={() => void review("ping")}><PulseIcon />Check SSH…</Button>
      </>}
      <Button size="compact" variant={server && name ? "ghost-muted" : "secondary"} disabled={busy} onClick={() => void review(open)}>
        <ArrowSquareOutIcon />Open in Ryoport…
      </Button>
    </div>
    {!busy && !result && !error && <small>Review the command before it runs.</small>}
    {busy && !preview && <p role="status">Preparing command…</p>}
    {error && <p className="visual-error" role="alert">{error}</p>}
    {result && <p className="target-outcome" role="status" data-warning={result.sshUp === false || undefined}>
      {result.sshUp === false ? <LinkBreakIcon /> : <CheckCircleIcon />}{result.message}
    </p>}
    {preview && <Overlay open title="Review command" description={preview.description} close={() => { if (!busy) setPreview(undefined); }}
      footer={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setPreview(undefined)}>Cancel</Button>
        <Button size="sm" disabled={busy} onClick={() => void confirm()}>{busy ? "Sending…" : preview.action === "ping" ? "Check SSH"
          : preview.action === "connect" ? "Connect" : "Open in Ryoport"}</Button></>}>
      <div className="target-command">
        <span>{name ? server ? "Server" : "Container" : "Page"} <strong>{preview.name}</strong></span>
        <pre><TerminalWindowIcon size={17} /><code dir="ltr">{preview.command}</code></pre>
      </div>
    </Overlay>}
  </>;
}

function TargetDetails({ target }: { target: RyoportServer | RyoportContainer }) {
  const server = "alias" in target;
  const name = targetName(target);
  return <section className="target-detail" aria-label={"Details for " + name}>
    <div className="target-route" aria-hidden="true">
      <span><MonitorIcon weight="duotone" />This device</span>
      {server ? <span><KeyIcon weight="duotone" />RyoSSH</span> : <span><StackIcon weight="duotone" />{target.project || "Ryoport"}</span>}
      {server ? <span><HardDrivesIcon weight="duotone" />Port {target.port}</span> : <span><CubeIcon weight="duotone" />Container</span>}
    </div>
    <div className="target-inspector">
      <h3>{name}</h3>
      {server ? <dl>
        {target.group && <><dt>Group</dt><dd>{target.group}</dd></>}
        <dt>SSH port</dt><dd>{target.port}</dd>
        {!!target.tags.length && <><dt>Tags</dt><dd>{target.tags.join(" · ")}</dd></>}
      </dl> : <dl>
        <dt>Image</dt><dd>{target.image}</dd>
        {target.project && <><dt>Project</dt><dd>{target.project}</dd></>}
        <dt>Status</dt><dd>{target.state}{target.health && " · " + target.health}</dd>
        <dt>Restarts</dt><dd>{target.restarts}</dd>
        {!!target.ports.length && <><dt>Ports</dt><dd>{target.ports.join(", ")}</dd></>}
      </dl>}
      <TargetActions name={name} kind={server ? "servers" : "containers"} />
    </div>
  </section>;
}

function TargetList({ kind, inventory }: { kind: Kind; inventory: RyoportInventory }) {
  const [filter, setFilter] = useState("");
  const [choice, select] = useState("");
  const needle = filter.trim().toLowerCase();
  const rows = inventory[kind].filter(row => ("alias" in row ? [row.alias, row.group, ...row.tags]
    : [row.name, row.project, row.image, row.state]).join(" ").toLowerCase().includes(needle));
  const selected = rows.find(row => targetName(row) === choice) ?? rows[0];
  if (!inventory[kind].length) return <div className="visual-idle">
    {kind === "servers" ? <HardDrivesIcon size={30} weight="duotone" /> : <CubeIcon size={30} weight="duotone" />}
    <strong>{kind === "servers" ? "No saved servers" : "No containers"}</strong>
    <span>{kind === "servers" ? "Add a server in Ryoport, then refresh." : "Start a container locally, then refresh."}</span>
    <TargetActions kind={kind} />
  </div>;
  return <div className="target-browser">
    <div className="target-list">
      <label className="settings-search-field"><MagnifyingGlassIcon size={16} />
        <input type="search" aria-label={"Search " + kind} value={filter} placeholder={"Search " + kind + "…"} onChange={e => setFilter(e.target.value)} />
      </label>
      <div className="target-rows">
        {rows.map(row => {
          const name = targetName(row);
          return <button type="button" key={name} aria-label={"Select " + name} aria-pressed={row === selected} onClick={() => select(name)}>
            {"alias" in row ? <HardDrivesIcon weight="duotone" /> : <CubeIcon weight="duotone" />}
            <span><strong>{name}</strong><small>{"alias" in row ? [row.group, "SSH " + row.port].filter(Boolean).join(" · ") : row.image}</small></span>
            {"alias" in row ? row.pinned && <PushPinIcon aria-label="Pinned" weight="fill" />
              : <small data-running={row.state === "running" || undefined}>{row.state}</small>}
            {row === selected && <CheckIcon weight="bold" />}
          </button>;
        })}
        {!rows.length && <p role="status">No matching {kind}.</p>}
      </div>
    </div>
    {selected && <TargetDetails key={targetName(selected)} target={selected} />}
  </div>;
}

export function MachineTargets({ kind }: { kind: Kind }) {
  const [inventory, setInventory] = useState<RyoportInventory>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    setInventory(undefined);
    void request({ op: "ryoport-inventory" }).then(({ ryoportInventory }) => {
      if (!current) return;
      if (ryoportInventory) setInventory(ryoportInventory);
      else setError("Could not read the Ryoport inventory.");
    }, cause => { if (current) setError(errorText(cause)); });
    return () => { current = false; };
  }, [revision]);
  const servers = kind === "servers";
  const problem = error || (servers ? inventory?.serverError : inventory?.containerError);
  const busy = !inventory && !error;
  return <TabsContent value={kind} className="machine-targets">
    <header>
      {busy ? <span role="status">Reading Ryoport…</span> : problem ? <span><WarningCircleIcon />{servers ? "RyoSSH" : "Containers"} unavailable</span>
        : <><span data-ready><CheckCircleIcon weight="fill" />{servers ? "RyoSSH available" : "Local containers"}</span>
          <small>{servers ? inventory?.servers.length + " saved" : inventory?.containers.filter(c => c.state === "running").length + " running"}</small></>}
      <Button size="icon-sm" variant="ghost-muted" disabled={busy} aria-label="Refresh inventory" title="Refresh inventory"
        onClick={() => refresh(n => n + 1)}><ArrowsClockwiseIcon /></Button>
    </header>
    {problem ? <p role="alert" className="visual-error">{problem}</p> : inventory && <TargetList key={kind} inventory={inventory} kind={kind} />}
  </TabsContent>;
}
