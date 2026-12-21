import { CheckIcon, DesktopTowerIcon, ListMagnifyingGlassIcon, FolderSimpleIcon, HardDrivesIcon, PencilSimpleIcon, PlusIcon, ShieldCheckIcon, TrashIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { EnvironmentCatalog, SshDraft, SshPrompt } from "../ssh-environment-api";
import { Button } from "../ui/button";
import { SshDialog, SshPromptDialog } from "./ssh-dialog";
import { Switch } from "../ui/switch";
import { SettingsGroup } from "../ui/settings-group";
import { SettingsSkeleton } from "../ui/skeleton";
import "./environment-settings.css";

const empty = { name: "", target: "" };
const message = (cause: unknown) => cause instanceof Error
  ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "")
  : "The SSH operation failed.";

export function EnvironmentSettings() {
  const desktop = window.ryoni;
  const [catalog, setCatalog] = useState<EnvironmentCatalog>();
  const [draft, setDraft] = useState<SshDraft>();
  const [port, setPort] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [aliases, setAliases] = useState<string[]>();
  const [aliasQuery, setAliasQuery] = useState("");
  const [prompt, setPrompt] = useState<SshPrompt>();

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    const refresh = () => void desktop.environment("list").then(value => {
      if (active) setCatalog(value);
    }, cause => { if (active) setError(message(cause)); });
    refresh();
    const timer = window.setInterval(refresh, 4000);
    let pendingId: string | undefined;
    const unlisten = desktop.onSshPrompt(value => { pendingId = value.id; setPrompt(value); });
    return () => {
      active = false;
      window.clearInterval(timer);
      unlisten();
      if (pendingId) desktop.sshAnswer(pendingId, null);
    };
  }, [desktop]);

  function edit(value?: SshDraft) {
    setDraft(value);
    setAliases(undefined); setAliasQuery("");
    setPort(value?.port?.toString() ?? "");
    setError(""); setNotice("");
  }

  async function perform(label: string, job: () => Promise<void>) {
    setBusy(label); setError(""); setNotice("");
    try { await job(); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(""); setPrompt(undefined); }
  }

  if (!desktop) return <p>Launch Ryoni on the desktop to use SSH environments.</p>;
  const value = draft && { ...draft, port: port ? Number(port) : undefined };
  const feedback = <>
    {busy && <p role="status" className="environment-feedback"><span className="environment-spinner" />{busy}</p>}
    {notice && <p role="status" className="environment-feedback"><CheckIcon size={15} />{notice}</p>}
    {error && <p role="alert" className="environment-error">{error}</p>}
  </>;
  function update(change: Partial<SshDraft>) {
    setDraft(current => current && { ...current, ...change });
    setNotice(""); setError("");
  }

  return <div className="environment-settings">
    <section aria-labelledby="environment-devices">
      <div className="environment-heading"><h2 id="environment-devices">Devices</h2>
        <Button size="sm" variant="outline" onClick={() => edit(empty)} disabled={!!busy}><PlusIcon /> Add SSH</Button></div>
      <SettingsGroup>{!catalog && !error ? <SettingsSkeleton rows={1} /> : <>
        <div className="settings-row field">
          <div><DesktopTowerIcon className="settings-inline-icon" /><strong>This computer</strong><small>Local projects and providers</small></div>
          {!catalog?.active ? <span className="environment-current"><CheckIcon size={13} /> Current</span> :
            <Button size="compact" variant="outline" disabled={!!busy} onClick={() => void perform("Switching…", async () => setCatalog(await desktop.environment("local")))}>Open</Button>}
        </div>
        {catalog?.hosts.map(host => <div className="settings-row field" key={host.id}>
          <div><HardDrivesIcon className="settings-inline-icon" /><strong>{host.name}</strong><small>{host.target}{host.port ? ` · Port ${host.port}` : ""}</small></div>
          <div className="environment-device-actions">
            {catalog.active === host.id && catalog.connected ? <span className="environment-current"><CheckIcon size={13} /> Current</span> :
              <Button size="compact" variant="outline" disabled={!!busy} onClick={() => void perform(`Connecting to ${host.name}…`, async () => {
                setCatalog(await desktop.environment("connect", host.id));
              })}>{catalog.active === host.id ? "Reconnect" : "Open"}</Button>}
            {catalog.active !== host.id && <>
              <Button size="icon-xs" aria-label={`Edit ${host.name}`} variant="ghost-muted" disabled={!!busy} onClick={() => edit(host)}><PencilSimpleIcon /></Button>
              <Button size="icon-xs" aria-label={`Remove ${host.name}`} variant="ghost-muted" disabled={!!busy}
                onClick={() => void perform("Removing device…", async () => {
                  setCatalog(await desktop.environment("remove", host.id));
                  if (draft?.id === host.id) edit();
                })}><TrashIcon /></Button>
            </>}
          </div>
        </div>)}
      </>}</SettingsGroup>
    </section>
    {draft && value && <SshDialog title={draft.id ? "Edit SSH environment" : "New SSH environment"} busy={!!busy} close={() => edit()}>
    <form className="environment-form" onSubmit={event => {
      event.preventDefault();
      void perform("Saving…", async () => { setCatalog(await desktop.environment("save", value)); edit(); });
    }}>
      <div className="environment-form-header">
        <p className="environment-note">Use a host address or an alias from OpenSSH.</p>
        <Button size="compact" type="button" variant="outline" disabled={!!busy}
          aria-expanded={!!aliases} onClick={() => {
            if (aliases) setAliases(undefined);
            else void perform("Reading OpenSSH config…", async () => { setAliasQuery(""); setAliases(await desktop.environment("aliases")); });
          }}><ListMagnifyingGlassIcon /> SSH config</Button>
      </div>
      {aliases && <div className="environment-alias-picker">
        <input type="search" aria-label="Search SSH aliases" placeholder="Search SSH aliases" value={aliasQuery}
          onChange={event => setAliasQuery(event.target.value)} />
        <div className="environment-aliases">
          {aliases.filter(alias => alias.toLocaleLowerCase().includes(aliasQuery.toLocaleLowerCase())).map(alias => {
            const saved = catalog?.hosts.some(host => host.id !== draft.id && host.target.toLowerCase() === alias.toLowerCase() && !host.port && !host.identity && !host.jump);
            return <Button key={alias} type="button" size="compact" variant="ghost-muted" disabled={saved} onClick={() => {
              update({ ...empty, name: alias, target: alias, identity: undefined, jump: undefined }); setPort(""); setAliases(undefined);
            }}><HardDrivesIcon />{alias}{saved && <small>Added</small>}</Button>;
          })}
          {!aliases.some(alias => alias.toLocaleLowerCase().includes(aliasQuery.toLocaleLowerCase())) &&
            <p>{aliases.length ? "No matching aliases" : "No concrete hosts in OpenSSH config"}</p>}
        </div>
      </div>}
      <div className="environment-fields">
        <label className="field">Display name<input value={draft.name} onChange={event => update({ name: event.target.value })} placeholder="Build server" maxLength={64} /></label>
        <label className="field">SSH host<input autoFocus required value={draft.target} onChange={event => update({ target: event.target.value })} placeholder="user@server or SSH alias" /></label>
        <label className="field">Port<input type="number" value={port} onChange={event => { setPort(event.target.value); update({}); }} placeholder="Default" min={1} max={65535} /></label>
      </div>
      <div className="environment-key">
        <div><strong>SSH identity</strong><small>{draft.identity || "OpenSSH configuration and SSH agent"}</small></div>
        {draft.identity && <Button size="compact" variant="ghost-muted" type="button" onClick={() => update({ identity: undefined })}>Clear</Button>}
        <Button size="compact" type="button" variant="outline" onClick={() => void desktop.sshIdentity().then(path => { if (path) update({ identity: path }); })}><FolderSimpleIcon /> Choose key</Button>
      </div>
      <details className="ssh-advanced">
        <summary>Advanced connection</summary>
        <label className="field">Jump host<input value={draft.jump ?? ""} onChange={event => update({ jump: event.target.value.trim() })}
          placeholder="From SSH config" maxLength={250} /></label>
        <div className="environment-key">
          <div><strong><label htmlFor="ssh-reconnect">Reconnect on launch</label></strong>
            <small>Open this environment again if it was active when Ryoni closed.</small></div>
          <Switch id="ssh-reconnect" checked={draft.reconnect !== false} onCheckedChange={reconnect => update({ reconnect })} />
        </div>
      </details>
      <div className="environment-form-actions">
        <Button type="button" size="compact" variant="ghost-muted" onClick={() => edit()} disabled={!!busy}>Cancel</Button>
        <Button type="button" size="compact" variant="outline" disabled={!!busy || !draft.target.trim()} onClick={() => void perform("Testing SSH…", async () => {
          const result = await desktop.environment("test", value);
          const missing = [!result.omp && "OMP", !result.git && "Git"].filter(Boolean);
          const status = missing.length ? `Install ${missing.join(" and ")} on the host to use all project tools.` : "OMP and Git are available.";
          setNotice(`SSH ready. ${result.node ? "" : "Ryoni will install its runtime on first open. "}${status}`);
        })}>Test SSH</Button>
        <Button type="submit" size="compact" disabled={!!busy || !draft.target.trim()}>Save environment</Button>
      </div>
      {feedback}
      {prompt && <SshPromptDialog key={prompt.id} prompt={prompt} respond={answer => {
        desktop.sshAnswer(prompt.id, answer); setPrompt(undefined);
      }} />}
    </form></SshDialog>}
    {!draft && feedback}
    {!draft && prompt && <SshPromptDialog key={prompt.id} prompt={prompt} respond={answer => {
      desktop.sshAnswer(prompt.id, answer); setPrompt(undefined);
    }} />}
    <p className="environment-note"><ShieldCheckIcon size={15} /> The first connection uploads a user-scoped Ryoni runtime. Projects and model credentials stay on the host.</p>
  </div>;
}
