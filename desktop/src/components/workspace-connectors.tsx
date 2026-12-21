import { ArrowLeftIcon, ArrowsClockwiseIcon, CaretRightIcon, FileCodeIcon, MagnifyingGlassIcon, PlugsIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { parseConnectorManifest, type BotAppConnection, type BotAppsRequest, type ConnectorManifest, type ConnectorToolInfo } from "../connector-app-api";
import type { EngineCall } from "../engine-api";
import { controllerBotId, type Bot } from "../model";
import { Button } from "../ui/button";
import { SettingsDialog } from "../ui/settings-dialog";
import { SettingsGroup } from "../ui/settings-group";
import { SettingsSkeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";
import { ConnectorAppSetup } from "./connector-app-setup";
import { catalogConnector, ConnectorCatalog, ConnectorMark, type CatalogApp } from "./connector-catalog";
import "./bot-connectors.css";
import "./workspace-connectors.css";

const example = JSON.stringify({ schemaVersion: 1, id: "team-wiki", name: "Team Wiki",
  url: "https://example.com/mcp", tools: ["search"] }, null, 2);

function ImportManifest({ close, choose }: { close: () => void; choose: (manifest: ConnectorManifest) => void }) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState("");
  return <SettingsDialog open title="Import connector manifest" close={close}>
    <form className="connector-form" onSubmit={event => {
      event.preventDefault();
      try {
        const manifest = parseConnectorManifest(JSON.parse(raw));
        if (!manifest) throw new Error();
        choose(manifest);
      } catch { setError("Use a version 1 manifest with an ID, name, and MCP URL."); }
    }}>
      <label>Manifest JSON<textarea value={raw} onChange={event => { setRaw(event.target.value); setError(""); }}
        maxLength={24000} rows={7} placeholder={example} spellCheck={false} /></label>
      <label>Open a JSON file<input type="file" accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (file.size > 24000) { setError("Choose a manifest up to 24 KB."); return; }
        void file.text().then(text => { setRaw(text); setError(""); }).catch(() => setError("This file could not be read."));
      }} /></label>
      {error && <p className="connector-error" role="alert">{error}</p>}
      <div className="connector-form-actions"><Button size="sm" variant="ghost-muted" type="button" onClick={close}>Cancel</Button>
        <Button size="sm" type="submit" disabled={!raw.trim()}>Review connector</Button></div>
    </form>
  </SettingsDialog>;
}

export function WorkspaceConnectors({ call, bots, openVault }: { call: EngineCall; bots: Bot[]; openVault: () => void }) {
  const [accounts, setAccounts] = useState<BotAppConnection[]>();
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState(false);
  const [importing, setImporting] = useState<{ replaceId?: string }>();
  const [setup, setSetup] = useState<{ app: CatalogApp; manifest?: ConnectorManifest; replaceId?: string }>();
  const [remove, setRemove] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [tools, setTools] = useState<{ id: string; rows: ConnectorToolInfo[] }>();
  const account = accounts?.find(item => item.id === selected);
  const needle = query.trim().toLowerCase();
  const matching = accounts?.filter(item => `${item.name} ${item.host} ${item.app}`.toLowerCase().includes(needle)) ?? [];
  const refresh = useCallback(async () => {
    const result = await call({ op: "bot-apps-list" });
    if (result?.botApps) setAccounts(result.botApps);
    else setError("Could not load the connector catalog.");
  }, [call]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function change(request: BotAppsRequest) {
    setPending(true);
    setError("");
    setStatus("");
    try {
      const result = await call(request);
      if (!result?.botApps) { setError(result?.botAppError ?? "Could not update this connector."); return; }
      setAccounts(result.botApps);
      if (request.op === "bot-apps-tools" && result.connectorTools) {
        setTools({ id: request.connectionId, rows: result.connectorTools });
        setStatus("Connection verified");
      }
      if (request.op === "bot-apps-disconnect") {
        setRemove(false);
        setSelected(undefined);
        setStatus("Connector removed");
      }
    } finally { setPending(false); }
  }

  const connected = useCallback((value: BotAppConnection[], id?: string) => {
    setAccounts(value); setSetup(undefined); setSelected(id); setStatus("Connector installed");
  }, []);
  const route = account && ({ vault: "Agent Vault", vendor: "Direct app", google: "Google Workspace", composio: "Composio",
    custom: "MCP server", manifest: "Installed manifest" } as const)[account.route];
  const assignedCount = (app: BotAppConnection) => app.botIds.filter(id => bots.some(bot => bot.id === id)).length;

  return <div className="workspace-connectors">
    {error && <p role="alert" className="connector-error">{error}</p>}
    {status && <p className="workspace-connector-status" role="status">{status}</p>}
    {account ? <>
      <div className="workspace-connector-header">
        <Button size="icon-sm" variant="ghost-muted" aria-label="Back to connectors" onClick={() => { setSelected(undefined); setError(""); setStatus(""); }}><ArrowLeftIcon /></Button>
        <ConnectorMark id={account.app} composio={account.route === "composio"} />
        <span><strong>{account.name}</strong><small>{account.host} · {route}</small></span>
        <span className="workspace-connector-state" data-enabled={account.enabled}><i />{account.reconnect ? "Reconnect required" : account.enabled ? "Connected" : "Paused"}</span>
      </div>
      {account.manifest?.description && <p className="workspace-connector-summary">{account.manifest.description}</p>}
      {account.reconnect ? <p className="connector-note">Reconnect through Agent Vault to verify this account. Choose its grants again after signing in.</p> : <>
      <h3>Connection</h3><SettingsGroup>
        <div className="settings-row field"><label htmlFor="workspace-connector-enabled">Enabled<small>Pausing stops access for every chat and bot.</small></label>
          <Switch id="workspace-connector-enabled" checked={account.enabled} disabled={pending} onCheckedChange={enabled =>
            void change({ op: "bot-apps-enabled", connectionId: account.id, enabled })} /></div>
        {account.route !== "vault" && <div className="settings-row field"><span>Available tools<small>{account.toolCount} {account.toolCount === 1 ? "tool" : "tools"}
          {account.checkedAt ? ` · Checked ${new Date(account.checkedAt).toLocaleString()}` : ""}</small></span>
          <Button size="sm" variant="outline" disabled={pending || !account.enabled} onClick={() =>
            void change({ op: "bot-apps-tools", connectionId: account.id })}><ArrowsClockwiseIcon />Check connection</Button></div>}
        {account.lastUsedAt && <div className="settings-row field"><span>Last used<small>{new Date(account.lastUsedAt).toLocaleString()}</small></span></div>}
        {tools?.id === account.id && <div className="workspace-connector-tool-list" aria-label="Connector tools">
          {tools.rows.length ? tools.rows.map(tool => <div key={tool.name}><code>{tool.title || tool.name}</code>{tool.description && <p>{tool.description}</p>}</div>)
            : <p>No tools were returned by the connector.</p>}
        </div>}
        {account.manifest?.tools && <div className="settings-row field"><span>Manifest tool permissions<small>{account.manifest.tools.join(", ")}</small></span></div>}
      </SettingsGroup>
      <h3>Access</h3><SettingsGroup>
        <div className="settings-row field"><label htmlFor="workspace-connector-projects">{account.projectPath ? "Chats in this project" : "All project chats"}<small>{account.projectPath || (account.vaultId ? "Manage individual chat grants in Agent Vault." : "Allow this connector in OMP project conversations.")}</small></label>
          <Switch id="workspace-connector-projects" checked={account.projectAccess} disabled={pending} onCheckedChange={enabled =>
            void change({ op: "bot-apps-access", connectionId: account.id, target: { kind: "project" }, enabled })} /></div>
        {bots.filter(bot => !account.vaultId || bot.id !== controllerBotId).map(bot => <div className="settings-row field" key={bot.id}><label htmlFor={`connector-access-${bot.id}`}>{bot.name}</label>
          <Switch id={`connector-access-${bot.id}`} checked={account.botIds.includes(bot.id)} disabled={pending} onCheckedChange={enabled =>
            void change({ op: "bot-apps-access", connectionId: account.id, target: { kind: "bot", id: bot.id }, enabled })} /></div>)}
      </SettingsGroup>
      </>}
      <div className="workspace-actions">
        {account.route === "vault" ? <Button size="sm" variant="outline" onClick={openVault}>Manage in Agent Vault</Button> : <>
        <Button variant="outline" size="sm" disabled={pending} onClick={() => {
          if (account.route === "manifest") { setImporting({ replaceId: account.id }); return; }
          const app = catalogConnector(account.app, account.route) ??
            { id: account.app, name: account.name, line: account.host, route: account.route, group: "Custom" };
          setSetup({ app, replaceId: account.id });
        }}>{account.route === "manifest" ? "Update manifest" : "Reconnect"}</Button>
        <Button variant="destructive-outline" size="sm" disabled={pending} onClick={() => setRemove(true)}><TrashIcon />Remove connector</Button></>}
      </div>
    </> : <>
      <div className="workspace-connectors-toolbar">
        <label className="connector-search"><MagnifyingGlassIcon size={15} /><input type="search" aria-label="Search installed connectors"
          placeholder="Find an installed connector" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <Button size="sm" variant="outline" onClick={openVault}>Agent Vault</Button>
        <Button size="sm" variant="outline" onClick={() => setImporting({})}><FileCodeIcon />Import manifest</Button>
        <Button size="sm" variant="outline" onClick={() => setCatalog(true)}><PlusIcon />Browse connectors</Button>
      </div>
      <h3>Installed {accounts && <small>{accounts.length}</small>}</h3><SettingsGroup>
        {!accounts ? (error ? null : <SettingsSkeleton />)
          : !matching.length ? <div className="workspace-connectors-empty"><PlugsIcon size={19} />
            <p>{needle ? "No matching connectors." : "Add an app, then choose which chats and bots can use it."}</p></div>
          : matching.map(app => <button type="button" className="workspace-connector-header workspace-connector-row" key={app.id} onClick={() => {
            setSelected(app.id); setStatus(""); setError("");
          }}>
            <ConnectorMark id={app.app} composio={app.route === "composio"} />
            <span><strong>{app.name}</strong><small>{app.host} · {app.toolCount} {app.toolCount === 1 ? "tool" : "tools"} · {assignedCount(app)} {assignedCount(app) === 1 ? "bot" : "bots"}
              {app.projectAccess ? (app.projectPath ? " + project chats" : " + all chats") : app.chatIds?.length ? " + " + app.chatIds.length + " chats" : ""}</small></span>
            <span className="workspace-connector-state" data-enabled={app.enabled}><i />{app.reconnect ? "Reconnect required" : app.enabled ? "Connected" : "Paused"}</span><CaretRightIcon size={14} />
          </button>)}
      </SettingsGroup>
    </>}
    {catalog && <ConnectorCatalog includeEvents={false} close={() => setCatalog(false)} select={app => { setCatalog(false); setSetup({ app }); }} />}
    {importing && <ImportManifest close={() => setImporting(undefined)} choose={manifest => {
      setImporting(undefined);
      setSetup({ app: { id: manifest.id, name: manifest.name, route: "manifest", group: "Custom",
        line: manifest.tools ? `${manifest.tools.length} declared tools · ${manifest.url}` : manifest.url }, manifest, replaceId: importing.replaceId });
    }} />}
    {setup && <ConnectorAppSetup call={call} app={setup.app} manifest={setup.manifest} replaceId={setup.replaceId} vaultId={setup.replaceId ? account?.vaultId : undefined} connected={connected} close={() => setSetup(undefined)}
      back={() => {
        setSetup(undefined);
        if (setup.manifest) setImporting({ replaceId: setup.replaceId });
        else if (!setup.replaceId) setCatalog(true);
      }} />}
    {remove && account && <SettingsDialog open title={`Remove ${account.name}?`} description={account.vaultId ? "Removes this connection and its grants from Ryoni. To revoke the account in Composio, disconnect it there too." : "This removes the saved connection and its grants."}
      close={() => { if (!pending) setRemove(false); }} footer={<>
        <Button size="sm" variant="ghost-muted" disabled={pending} onClick={() => setRemove(false)}>Cancel</Button>
        <Button size="sm" variant="destructive-outline" disabled={pending} onClick={() =>
          void change({ op: "bot-apps-disconnect", connectionId: account.id })}>Remove connector</Button>
      </>}>{null}</SettingsDialog>}
  </div>;
}
