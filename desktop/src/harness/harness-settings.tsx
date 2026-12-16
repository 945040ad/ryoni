import { ArrowsClockwiseIcon, CheckIcon, CopyIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { ModelFields } from "../components/model-fields";
import type { EngineCall } from "../engine-api";
import type { ModelSelection } from "../model";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { HarnessMark } from "../ui/harness-mark";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import { harnessIds, harnessNames, ryoniProviders, type HarnessId, type HarnessStatus } from "./harness-api";
import { RyoniConnections } from "./ryoni-connections";
import { useHarnesses } from "./use-harnesses";
import "./harness-settings.css";

const about: Record<HarnessId, string> = {
  omp: "Comes with Ryoni. Works with any provider and is the only one with goals.",
  ryoni: "Built in. Bring your own API key or use a local model.",
  claude: "Anthropic’s coding agent, with your Claude account.",
  codex: "OpenAI’s coding agent, with your ChatGPT account.",
  opencode: "Open source, works with any provider.",
  pi: "Small, open source, and works with any provider.",
  "little-coder": "Pi set up for small models that run on this computer.",
};

function Command({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return <span className="harness-command"><code>{children}</code>
    <Button size="icon-micro" variant="ghost-muted" aria-label={`Copy ${children}`} title="Copy command" onClick={() => {
      void navigator.clipboard.writeText(children).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); });
    }}>{copied ? <CheckIcon /> : <CopyIcon />}</Button></span>;
}

function facts(row: HarnessStatus) {
  if (!row.installed) return "Not installed";
  const models = row.models.length;
  const account = row.id === "ryoni" ? row.connections?.map(id => ryoniProviders[id]).join(", ")
    : row.account ?? (row.signedIn && (row.id === "claude" || row.id === "codex") ? "Signed in" : undefined);
  return [row.version, account, models ? `${models} ${models === 1 ? "model" : "models"}` : undefined].filter(Boolean).join(" · ");
}

export function HarnessSettings({ call, shared, changeShared, openAccounts, openOmp, openPool }: {
  call: EngineCall; shared: ModelSelection; changeShared: (patch: Partial<ModelSelection>) => void; openAccounts: () => void; openOmp: () => void; openPool?: () => void;
}) {
  const { harnesses, defaultHarness, request } = useHarnesses(call);
  const [busy, setBusy] = useState<HarnessId | "refresh" | "default" | "providers">();
  const [providersOpen, setProvidersOpen] = useState(false);
  const [error, setError] = useState("");
  // Someone who just installed or signed in to one elsewhere comes here to see it.
  useEffect(() => { void request({ op: "harnesses", refresh: true }); }, [request]);
  async function run(what: NonNullable<typeof busy>, action: Parameters<typeof request>[0], failed: string) {
    setBusy(what);
    setError("");
    const ok = await request(action).catch(() => false);
    if (!ok) setError(failed);
    setBusy(undefined);
    return ok;
  }
  const usable = harnesses.filter(row => row.installed && row.enabled);

  return <>
    <SettingsGroup>
      <div className="field settings-row"><span>New chats use<small>You can switch in the middle of a chat. The new one reads what was said so far.</small></span>
        <ChoiceSelect aria-label="New chats use" value={defaultHarness} disabled={!harnesses.length || !!busy}
          onValueChange={id => void run("default", { op: "harness-default", id: id as HarnessId }, "Could not change what new chats use.")}>
          {usable.map(row => {
            const needsSetup = row.id === "ryoni" && !row.models.length;
            return <option key={row.id} value={row.id} disabled={needsSetup}
              data-detail={needsSetup ? "Add a provider first" : undefined}>{harnessNames[row.id]}</option>;
          })}
        </ChoiceSelect></div>
    </SettingsGroup>
    <div className="harness-list-head"><h2>On this computer</h2>
      <Button size="icon-sm" variant="ghost-muted" aria-label="Check again" title="Check again" disabled={!!busy}
        onClick={() => void run("refresh", { op: "harnesses", refresh: true }, "Could not check the harnesses.")}><ArrowsClockwiseIcon className={busy === "refresh" ? "animate-spin motion-reduce:animate-none" : undefined} /></Button></div>
    {error && <p className="harness-error" role="alert">{error}</p>}
    <SettingsGroup className="harness-list">
      {!harnesses.length && harnessIds.map(id => <div className="harness-row" key={id} data-off><span className="harness-mark"><HarnessMark harness={id} size={20} /></span>
        <div><strong>{harnessNames[id]}</strong><small>Checking…</small></div></div>)}
      {harnesses.map(row => <div className="harness-row" key={row.id} data-off={!row.installed || !row.enabled || undefined}>
        <span className="harness-mark"><HarnessMark harness={row.id} size={20} /></span>
        <div>
          <strong>{harnessNames[row.id]}</strong><small className="harness-facts">{facts(row)}</small>
          <p>{about[row.id]}</p>
          {row.problem && row.enabled && <p role="status">{row.problem}</p>}
          {row.installed && row.enabled && !row.problem && row.signIn && row.signedIn === false && <p className="harness-next">To sign in, run <Command>{row.signIn}</Command></p>}
          {row.id === "little-coder" && row.installed && row.enabled && <p className="harness-next">Add your models in <code>~/.config/little-coder/models.json</code></p>}
        </div>
        <span className="harness-actions">
          {row.id === "ryoni" && <Button size="sm" variant="outline" aria-expanded={providersOpen}
            disabled={!!busy} onClick={() => setProvidersOpen(!providersOpen)}>Providers</Button>}
          {row.id === "omp" ? <><Button size="sm" variant="ghost-muted" onClick={openAccounts}>Accounts</Button><Button size="sm" variant="ghost-muted" onClick={openOmp}>Settings</Button></>
            : !row.installed && row.id !== "ryoni" ? <Button size="sm" variant="outline" disabled={!!busy} title={row.install}
              onClick={() => void run(row.id, { op: "harness-install", id: row.id }, `${harnessNames[row.id]} did not install.`)}>
              <DownloadSimpleIcon /> {busy === row.id ? "Installing…" : "Install"}</Button>
            : <Switch aria-label={`Use ${harnessNames[row.id]}`} checked={row.enabled} pending={busy === row.id ? "saving" : undefined} aria-disabled={!!busy}
              onCheckedChange={enabled => { if (!busy) void run(row.id, { op: "harness-enable", id: row.id, enabled }, `Could not change ${harnessNames[row.id]}.`); }} />}
        </span>
        {row.id === "ryoni" && providersOpen && <RyoniConnections row={row} busy={!!busy} call={call} openPool={openPool}
          refresh={() => void request({ op: "harnesses" })}
          change={action => run("providers", action, `Could not ${action.op === "harness-connect" ? "save" : "remove"} this Ryoni provider.`)} />}
      </div>)}
    </SettingsGroup>
    <section className="settings-subsection" aria-labelledby="shared-model-heading">
      <div className="settings-section-heading"><h2 id="shared-model-heading">Default for bots</h2><p>Bots without a model of their own use this one.</p></div>
      <ModelFields call={call} value={shared} change={changeShared} />
    </section>
  </>;
}
