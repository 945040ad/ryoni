import { KeyIcon, LockKeyIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { VaultInput, VaultRequest, VaultSource, VaultState } from "../agent-vault-api";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import "./bot-connectors.css";
import "./agent-vault.css";

type Submit = (request: VaultRequest) => Promise<boolean>;

export function VaultGate({ state, submit }: { state: VaultState; submit: Submit }) {
  const create = state.status === "new";
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return <form className="vault-gate connector-form" onSubmit={async event => {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const passphrase = String(fields.get("passphrase"));
    if (create && fields.get("confirm") !== passphrase) { setError("The passphrases don’t match."); return; }
    setPending(true);
    setError("");
    form.reset();
    try { await submit({ action: create ? "create" : "unlock", passphrase }); } finally { setPending(false); }
  }}>
    <div className="vault-lead">
      <span className="vault-seal"><LockKeyIcon weight="duotone" size={24} /></span>
      <div><strong>{create ? "Give agents access without sharing keys" : "Your credentials are locked"}</strong>
        <p>{create ? "Choose which chats and workers can use your accounts, APIs and project tools. You approve each request."
          : "Unlock for this workspace. Every action still needs your approval."}</p></div>
    </div>
    {!!window.ryoni?.currentEnvironment() && <p className="connector-note">You’re connected over SSH. The remote engine receives your passphrase and stores the vault. Use a unique passphrase on a trusted host.</p>}
    <div className="vault-fields">
      <label>Passphrase<input type="password" name="passphrase" minLength={12} maxLength={512} required autoComplete={create ? "new-password" : "current-password"}
        placeholder={create ? "At least 12 characters" : "Enter your vault passphrase"} /></label>
      {create && <label>Confirm passphrase<input type="password" name="confirm" required maxLength={512} autoComplete="new-password" /></label>}
    </div>
    {error && <p className="connector-error" role="alert">{error}</p>}
    <div className="vault-row"><small>{create ? "Keep this passphrase safe. Ryoni can’t recover it." : "Locks after 15 minutes of inactivity."}</small>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Opening…" : create ? "Create vault" : "Unlock vault"}</Button></div>
  </form>;
}

export function VaultRoute() {
  return <>
    <label>HTTPS endpoint<input name="endpoint" required type="url" placeholder="https://api.example.com/releases" autoComplete="off" /></label>
    <div className="vault-fields">
      <label>Request<ChoiceSelect name="method" aria-label="Request method"><option value="GET">GET</option><option value="POST">POST · JSON body</option></ChoiceSelect></label>
      <label>Authentication<ChoiceSelect name="auth" aria-label="Authentication"><option value="bearer">Bearer token</option><option value="x-api-key">X-API-Key</option></ChoiceSelect></label>
    </div>
  </>;
}

export function VaultForm({ kind, source, submit, cancel }: {
  kind: VaultInput["kind"]; source?: VaultSource; submit: Submit; cancel: () => void;
}) {
  const [storage, setStorage] = useState<VaultInput["storage"]>(source?.storage ?? "local");
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState(false);
  const [name, setName] = useState("");
  const proxy = storage === "infisical";
  const project = kind === "composio";
  const next = proxy && !source && !session;
  return <form className="connector-form vault-form" onSubmit={async event => {
    event.preventDefault();
    if (pending) return;
    if (next) { setSession(true); return; }
    const form = event.currentTarget;
    const fields = new FormData(form);
    const field = (key: string) => String(fields.get(key) ?? "").trim();
    const secret = field("secret");
    const password = form.elements.namedItem("secret") as HTMLInputElement;
    const sessionExpiresAt = field("expiry") ? new Date(field("expiry")).getTime() : undefined;
    password.value = "";
    setPending(true);
    try {
      await submit(source ? { action: "rotate", id: source.id, secret, sessionExpiresAt } : { action: "save", input: {
        name, kind, storage, secret, proxy: field("proxy"), ca: field("ca"), endpoint: field("endpoint"), sessionExpiresAt,
        method: field("method") === "POST" ? "POST" : "GET", auth: field("auth") === "x-api-key" ? "x-api-key" : "bearer",
      } });
    } finally { setPending(false); }
  }}>
    {!source && <div hidden={session} className="connector-form">
      <div className="vault-methods" role="group" aria-label="Credential source">
        <button type="button" aria-pressed={!proxy} onClick={() => setStorage("local")}><KeyIcon />Encrypted key</button>
        <button type="button" aria-pressed={proxy} onClick={() => setStorage("infisical")}><ShieldCheckIcon />Infisical</button>
      </div>
      <p className="connector-note">{proxy ? "Use a managed session. Infisical keeps the service key and can revoke access."
        : "Keep this key encrypted on the workspace machine. Only selected chats and workers can request access."}</p>
      <label>{project ? "Project name" : "Service name"}<input name="name" value={name} onChange={e => setName(e.target.value)} required maxLength={72} placeholder={project ? "Work accounts" : "Release status"} autoComplete="off" /></label>
      {!project && <><VaultRoute />
        <p className="connector-note">Choose a trusted service that returns JSON. Calls are limited to this method and URL.</p></>}
    </div>}
    {session && <>
      <div className="vault-review"><div><ShieldCheckIcon /><strong>{name}</strong><small>Infisical Agent Vault</small></div></div>
      <label>Infisical Agent Vault proxy<input name="proxy" required type="url" placeholder="http://127.0.0.1:17323" autoComplete="off" /></label>
      <label>Proxy CA certificate<textarea name="ca" className="vault-mono" required rows={3} maxLength={16384} placeholder="-----BEGIN CERTIFICATE-----" spellCheck={false} /></label>
      <p className="connector-note">Set the proxy to replace <code>agent-vault</code> in {project ? "X-API-Key for backend.composio.dev" : "the selected header"}.</p>
    </>}
    {!next && <>
      {source && <p className="connector-note">{source.name} keeps its existing assignments. Pending requests are cancelled.{proxy && " Issue a new token in Infisical and paste it here."}</p>}
      <label>{source ? "New " : ""}{proxy ? "Infisical session token" : project ? "Composio project API key" : "API token"}
        <input key={storage} type="password" name="secret" required maxLength={8000} autoComplete="new-password" /></label>
      {proxy && <label>Stop access in Ryoni · optional<input name="expiry" type="datetime-local" />
        <small>Local time. Infisical can expire or revoke this session earlier.</small></label>}
    </>}
    <div className="connector-form-actions">
      <Button type="button" variant="ghost-muted" size="sm" disabled={pending} onClick={() => session ? setSession(false) : cancel()}>{session ? "Back" : "Cancel"}</Button>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : next ? "Set up session" : source ? proxy ? "Renew session" : "Replace credential" : project ? "Save project" : "Save service"}</Button>
    </div>
  </form>;
}
