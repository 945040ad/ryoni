import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent } from "react";
import type { BotAppConnection, BotAppFlow, ConnectorManifest } from "../connector-app-api";
import { composioApps, connectorApps } from "../connector-app-catalog";
import type { VaultRequest, VaultState } from "../agent-vault-api";
import { VaultForm, VaultGate } from "./vault-forms";
import type { EngineCall } from "../engine-api";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { SettingsDialog } from "../ui/settings-dialog";
import { ConnectorMark, type CatalogApp } from "./connector-catalog";

export function ConnectorAppSetup({ app, botId, manifest, replaceId, vaultId, call, close, back, connected }: {
  app: CatalogApp; botId?: string; manifest?: ConnectorManifest; replaceId?: string; vaultId?: string; call: EngineCall; close: () => void; back: () => void;
  connected: (apps: BotAppConnection[], connectionId?: string) => void;
}) {
  const [flow, setFlow] = useState<BotAppFlow>();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [vault, setVault] = useState<VaultState>();
  const [project, setProject] = useState(vaultId ?? "");
  const [adding, setAdding] = useState(false);
  const projects = vault?.sources.filter(item => item.kind === "composio" && (!item.sessionExpiresAt || item.sessionExpiresAt > Date.now())) ?? [];
  const selected = projects.find(item => item.id === project) ?? projects[0];
  async function manage(request: VaultRequest) {
    const reply = await call({ op: "agent-vault", request });
    if (!reply?.vault) { setError(reply?.botAppError ?? "Could not open Agent Vault."); return false; }
    setError("");
    setVault(reply.vault);
    if (request.action === "save") setProject(reply.vault.sources.at(-1)?.id ?? "");
    return true;
  }
  useEffect(() => {
    if (app.route === "composio") void manage({ action: "status" });
  }, [app.route]);
  const [advanced, setAdvanced] = useState(false);
  const [toolkit, setToolkit] = useState("");
  const [toolkitName, setToolkitName] = useState("");
  const [toolkits, setToolkits] = useState<{ slug: string; name: string }[]>();
  const [searching, setSearching] = useState(false);
  const preset = connectorApps.find(item => item.id === app.id);
  const variable = preset?.variable;
  const connecting = flow?.stage === "connecting" || flow?.stage === "browser";

  useEffect(() => {
    if (!flow?.id || !connecting) return;
    const flowId = flow.id;
    let open = true;
    const timer = window.setInterval(() => {
      void call({ op: "bot-apps-status", botId, flowId }).then(reply => {
        if (!open) return;
        if (reply?.botAppFlow) setFlow(reply.botAppFlow);
        if (reply?.botApps && reply.botAppFlow?.stage === "connected") connected(reply.botApps, reply.botAppFlow.connectionId);
        if (reply?.botAppError) { setError(reply.botAppError); setFlow(undefined); }
      });
    }, 750);
    return () => { open = false; window.clearInterval(timer); };
  }, [botId, call, connected, connecting, flow?.id]);

  function cancel() {
    if (submitting) return;
    if (flow && connecting) void call({ op: "bot-apps-cancel", botId, flowId: flow.id });
    close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || connecting || app.route === "event") return;
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "");
    setSubmitting(true);
    setError("");
    try {
      const reply = await call({ op: "bot-apps-connect", botId, setup: { route: app.route, vaultId: selected?.id,
        app: app.id === "composio" ? toolkit.trim().toLowerCase() : app.id, name: field("name") || toolkitName,
        url: field("url"), site: field("site"), token: field("token"), clientId: field("clientId"), clientSecret: field("clientSecret"), manifest, replaceId } });
      if (reply?.botAppFlow?.error) setError(reply.botAppFlow.error);
      if (reply?.botAppFlow) setFlow(reply.botAppFlow);
      else setError(reply?.botAppError ?? "Could not start the connection.");
    } finally { setSubmitting(false); }
  }

  if (app.route === "composio" && (vault?.status !== "open" || !selected || adding)) {
    return <SettingsDialog title="Composio · Agent Vault" open close={cancel}>
      {error && <p className="connector-error" role="alert">{error}</p>}
      {!vault ? <p className="connector-note">Opening Agent Vault…</p> : vault.status !== "open" ?
        <VaultGate state={vault} submit={manage} /> :
        <VaultForm kind="composio" submit={async request => { const ok = await manage(request); if (ok) setAdding(false); return ok; }} cancel={() => { if (adding) setAdding(false); else back(); }} />}
      {vault?.status === "open" && vault.previousKeys > 0 && <Button size="sm" variant="outline" onClick={() => void manage({ action: "import" })}>Import previous Composio keys</Button>}
      {vault?.status !== "open" && <Button size="sm" variant="ghost-muted" onClick={back}>Back</Button>}
    </SettingsDialog>;
  }

  return <SettingsDialog title={`${replaceId ? "Reconnect" : "Connect"} ${app.name}`} open close={cancel}>
    <div className="connector-setup-label"><ConnectorMark id={app.id} /><span>{app.line}</span></div>
    {connecting && <div className="connector-form">
      <p className="connector-note" role="status">{flow!.stage === "browser" ? "Finish signing in in your browser." : "Verifying the connection and available tools…"}</p>
      <div className="connector-form-actions">
        <Button variant="ghost-muted" size="sm" onClick={cancel}>Cancel</Button>
        {flow!.stage === "browser" && <Button size="sm" onClick={async () => {
          if (!await window.ryoni?.openConnectorLink(botId, flow!.id)) setError("Could not open the sign-in page. Try again.");
        }}><ArrowSquareOutIcon /> Continue in browser</Button>}
      </div>
      {error && <p className="connector-error" role="alert">{error}</p>}
    </div>}
    <form className="connector-form" hidden={connecting} onSubmit={submit}>
      {app.route === "custom" && <>
        <label>Name<input name="name" maxLength={80} required placeholder="Team knowledge base" defaultValue={replaceId ? app.name : undefined} /></label>
        <label>MCP URL<input name="url" type="url" required placeholder="https://example.com/mcp" autoComplete="off" /></label>
      </>}
      {variable && <label>{variable.label}{variable.choices ? <ChoiceSelect aria-label={variable.label} name="site" defaultValue={variable.default}>{variable.choices.map(choice =>
        <option value={choice.value} key={choice.value}>{choice.name} · {choice.place}</option>)}</ChoiceSelect> :
        <input name="site" placeholder={variable.placeholder} autoComplete="off" />}{variable.hint && <small>{variable.hint}</small>}</label>}
      {app.route === "composio" && <>
        <label>Agent Vault project<ChoiceSelect aria-label="Agent Vault project" value={selected?.id} onValueChange={id => {
          if (id === "add") { setAdding(true); return; }
          setProject(id); setToolkits(undefined);
        }}>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="add">Add another project…</option></ChoiceSelect></label>
        <label>Account label (optional)<input name="name" maxLength={60} placeholder="Work account" autoComplete="off" /></label>
        {replaceId && <p className="connector-note">After reconnecting, choose who can use this account again.</p>}
        {app.id === "composio" && <>
          <label>App or toolkit slug<input value={toolkit} placeholder="outlook" required onChange={event => { setToolkit(event.target.value); setToolkitName(""); }} /></label>
          {!toolkits && !toolkit && <div className="connector-categories">{composioApps.slice(0, 5).map(item =>
            <button type="button" key={item.slug} onClick={() => { setToolkit(item.slug); setToolkitName(item.name); }}>{item.name}</button>)}</div>}
          <Button type="button" variant="outline" size="sm" className="connector-advanced" disabled={searching} onClick={async () => {
            if (!selected) return;
            setSearching(true);
            setError("");
            try {
              const reply = await call({ op: "bot-apps-search", botId, vaultId: selected.id, query: toolkit });
              setToolkits(reply?.connectorSearch);
              if (!reply?.connectorSearch) setError(reply?.botAppError ?? "Could not search Composio.");
            } finally { setSearching(false); }
          }}>{searching ? "Searching…" : "Search Composio"}</Button>
          {toolkits && <div className="connector-toolkit-results" aria-label="Matching Composio toolkits">
            {!toolkits.length && <p className="connector-note">No matching toolkits.</p>}
            {toolkits.map(item => <button type="button" className="connector-picker-option" key={item.slug} onClick={() => {
              setToolkit(item.slug); setToolkitName(item.name); setToolkits(undefined);
            }}><ConnectorMark id={item.slug} composio /><span><strong>{item.name}</strong><small>{item.slug}</small></span></button>)}
          </div>}
        </>}
      </>}
      {app.route === "google" && <p className="connector-note">Use a Google Cloud Desktop app OAuth client with AI agent access and this service’s APIs enabled. <button type="button" className="text-link" onClick={() => void window.ryoni?.openDocumentLink("https://developers.google.com/workspace/guides/configure-mcp-servers")}>Google setup guide</button></p>}
      {app.route !== "google" && app.route !== "composio" && <>
        {preset?.signIn === "browser" && <p className="connector-note">This app can ask you to sign in in your browser.</p>}
        <Button type="button" variant="ghost-muted" size="xs" className="connector-advanced" aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}>Connection credentials</Button>
        {advanced && <label>Bearer token (optional)<input name="token" type="password" autoComplete="off" /></label>}
      </>}
      {(app.route === "google" || advanced) && <>
        <label>OAuth client ID{app.route !== "google" && " (optional)"}<input name="clientId" required={app.route === "google"} autoComplete="off" /></label>
        <label>OAuth client secret{app.route !== "google" && " (optional)"}<input name="clientSecret" required={app.route === "google"} type="password" autoComplete="off" /></label>
      </>}
      {(error || flow?.error) && <p className="connector-error" role="alert">{error || flow?.error}</p>}
      <div className="connector-form-actions">
        <Button type="button" variant="ghost-muted" size="sm" disabled={submitting} onClick={back}>Back</Button>
        <Button type="submit" size="sm" disabled={submitting}>{submitting ? "Connecting…" : replaceId ? "Reconnect" : "Connect"}</Button>
      </div>
    </form>
  </SettingsDialog>;
}
