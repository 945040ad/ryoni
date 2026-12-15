import { useState, type FormEvent } from "react";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { ryoniProviders, type HarnessRequest, type HarnessStatus, type RyoniProvider } from "./harness-api";

export function RyoniConnections({ row, busy, change }: {
  row: HarnessStatus; busy: boolean; change: (action: Extract<HarnessRequest, { id: "ryoni" }>) => Promise<boolean>;
}) {
  const [provider, setProvider] = useState<RyoniProvider>(row.connections?.[0] ?? "openai");
  const [notice, setNotice] = useState("");
  const saved = row.connections?.includes(provider);
  const local = provider === "local";
  const localModel = row.models.find(item => item.provider === "local");
  const [host] = useState(() => window.ryoni?.currentEnvironment() ? "the SSH host" : "this computer");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? "").trim();
    if (!local) event.currentTarget.reset();
    setNotice("");
    const ok = await change({ op: "harness-connect", id: "ryoni", provider,
      ...(local ? { baseUrl: value("baseUrl"), model: value("model"), contextWindow: Number(value("contextWindow")) } : { apiKey: value("apiKey") }) });
    if (ok) setNotice(`${ryoniProviders[provider]} saved.`);
  }

  async function disconnect() {
    setNotice("");
    if (await change({ op: "harness-disconnect", id: "ryoni", provider })) setNotice(`${ryoniProviders[provider]} removed.`);
  }

  return <form className="ryoni-connections" aria-label="Ryoni providers" onSubmit={save}>
    <div className="field"><span>Provider</span>
      <ChoiceSelect aria-label="Ryoni provider" value={provider} disabled={busy}
        onValueChange={next => { setProvider(next as RyoniProvider); setNotice(""); }}>
        {Object.entries(ryoniProviders).map(([id, name]) => <option key={id} value={id}
          data-detail={row.connections?.includes(id as RyoniProvider) ? "Saved" : undefined}>{name}</option>)}
      </ChoiceSelect>
    </div>
    {local ? <>
      <label className="field"><span>Base URL</span>
        <input type="url" name="baseUrl" defaultValue={saved ? "" : "http://127.0.0.1:11434/v1"} placeholder="http://localhost:1234/v1"
          required maxLength={2048} disabled={busy} spellCheck={false} /></label>
      <label className="field"><span>Model ID</span>
        <input name="model" defaultValue={localModel?.id} maxLength={240}
          required pattern="\S+" disabled={busy} spellCheck={false} /></label>
      <label className="field"><span>Context window (tokens)</span>
        <input type="number" name="contextWindow" defaultValue={localModel?.context ?? 32768}
          required min={4096} max={1048576} disabled={busy} /></label>
    </> : <label className="field" key={provider + !!saved}><span>{ryoniProviders[provider]} API key</span>
      <input name="apiKey" type="password" autoComplete="off" spellCheck={false} required minLength={6} maxLength={8192}
        placeholder={saved ? "Enter a replacement key" : "Enter API key"} disabled={busy} /></label>}
    <div className="harness-actions">
      <Button type="submit" size="sm" disabled={busy}>{saved ? "Replace" : "Save"}</Button>
      {saved && <Button size="sm" variant="ghost-destructive" disabled={busy} onClick={disconnect}>Remove</Button>}
    </div>
    <p>{local ? `Use an OpenAI-compatible server running on ${host} at localhost, 127.0.0.1 or [::1]. Match the context window configured on that server.`
      : `Ryoni saves the key in a private, unencrypted file under your account on ${host}.`}</p>
    {notice && <p role="status">{notice}</p>}
  </form>;
}
