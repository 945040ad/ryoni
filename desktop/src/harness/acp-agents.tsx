import { MagnifyingGlassIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import type { AcpAgent, AcpRegistryEntry, HarnessReply } from "./harness-api";

// Like T3 Code's "Add provider": an agent from the public ACP registry, or any command that speaks ACP.
export function AcpAgents({ call, changed }: { call: EngineCall; changed: () => void }) {
  const [agents, setAgents] = useState<AcpAgent[]>();
  const [known, setKnown] = useState<AcpRegistryEntry[]>([]);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState("");
  useEffect(() => { void call({ op: "acp-agents", id: "acp" }).then(reply => { setAgents(reply?.acpAgents ?? []); setKnown(reply?.acpRegistry ?? []); }, () => setAgents([])); }, [call]);

  async function act(what: string, action: Parameters<EngineCall>[0], done: string) {
    setBusy(what); setNotice("");
    try {
      const reply = await call(action) as HarnessReply;
      setAgents(reply.acpAgents ?? []); changed(); setNotice(done);
      return true;
    } catch (error) { setNotice(error instanceof Error ? error.message : "That did not work."); return false; }
    finally { setBusy(undefined); }
  }
  async function custom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, fields = new FormData(form), lines = (name: string) => String(fields.get(name) ?? "").split("\n").map(line => line.trim()).filter(Boolean);
    const name = String(fields.get("name") ?? "").trim();
    const env = Object.fromEntries(lines("env").map(line => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1)]).filter(([key]) => key));
    if (await act("custom", { op: "acp-add", id: "acp", agent: { name, command: String(fields.get("command") ?? "").trim(), args: lines("args"), env } }, `${name} added.`)) form.reset();
  }
  const mine = new Set(agents?.map(agent => agent.registry ?? agent.id));
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return known.filter(entry => !words || `${entry.name} ${entry.id} ${entry.description ?? ""}`.toLowerCase().includes(words));
  }, [known, query]);

  return <section className="settings-subsection acp-agents" aria-labelledby="acp-heading">
    <div className="settings-section-heading"><h2 id="acp-heading">Add another agent</h2>
      <p>Click Add agent to choose a listed agent or add your own command. In chat, find it under ACP agents. Ryoni asks before it runs commands or changes files.</p></div>
    {agents?.length ? <ul className="acp-list">{agents.map(agent => <li key={agent.id}>
      <span className="pool-initial" aria-hidden="true">{agent.name.slice(0, 1)}</span>
      <span><strong>{agent.name}</strong><code>{[agent.command.split("/").at(-1), ...agent.args].join(" ")}{agent.models?.length ? ` · ${agent.models.length} models` : ""}</code></span>
      <Button size="icon-sm" variant="ghost-muted" aria-label={`Remove ${agent.name}`} disabled={!!busy}
        onClick={() => void act(agent.id, { op: "acp-remove", id: "acp", agent: agent.id }, `${agent.name} removed.`)}><TrashIcon /></Button>
    </li>)}</ul> : agents && <p className="acp-empty">No extra agents added.</p>}
    {!adding ? <Button size="sm" variant="outline" onClick={() => setAdding(true)}><PlusIcon /> Add agent</Button> : <div className="acp-add">
      <label className="acp-search"><MagnifyingGlassIcon aria-hidden="true" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={known.length ? `Search ${known.length} agents in the ACP registry` : "Reading the ACP registry…"}
          aria-label="Search ACP agents" spellCheck={false} /></label>
      <ul className="acp-registry">{shown.map(entry => <li key={entry.id}>
        <span><strong>{entry.name}</strong><small>{entry.description}</small></span>
        <Button size="sm" variant={mine.has(entry.id) ? "ghost-muted" : "outline"} disabled={!!busy || mine.has(entry.id)}
          title={entry.launch ? [entry.launch.command, ...entry.launch.args].join(" ") : "Downloads a checked copy first"}
          onClick={() => void act(entry.id, { op: "acp-add", id: "acp", registry: entry.id }, `${entry.name} added.`)}>
          {mine.has(entry.id) ? "Added" : busy === entry.id ? entry.download ? "Downloading…" : "Starting…" : entry.download ? "Download" : "Add"}</Button>
      </li>)}</ul>
      <form className="acp-custom" onSubmit={custom} aria-label="Add your own ACP agent">
        <strong>Your own command</strong>
        <label className="field"><span>Name</span><input name="name" required maxLength={60} placeholder="My agent" disabled={!!busy} /></label>
        <label className="field"><span>Program</span><input name="command" required maxLength={1024} placeholder="gemini" spellCheck={false} disabled={!!busy} /></label>
        <label className="field"><span>Arguments, one per line</span><textarea name="args" rows={2} placeholder="--acp" spellCheck={false} disabled={!!busy} /></label>
        <label className="field"><span>Environment, NAME=value per line</span><textarea name="env" rows={2} spellCheck={false} disabled={!!busy} /></label>
        <div><Button type="submit" size="sm" disabled={!!busy}>{busy === "custom" ? "Starting…" : "Add"}</Button>
          <Button size="sm" variant="ghost-muted" onClick={() => setAdding(false)}>Done</Button></div>
      </form>
    </div>}
    {notice && <p role="status" className="acp-notice">{notice}</p>}
  </section>;
}
