import { useEffect, useState, type FormEvent } from "react";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { emberPlanPage, ryoniProviders, signInProviders, type HarnessRequest, type HarnessStatus, type RyoniProvider, type SignIn } from "./harness-api";

export function RyoniConnections({ row, busy, change, call, refresh, openPool }: {
  row: HarnessStatus; openPool?: () => void; busy: boolean; change: (action: Extract<HarnessRequest, { id: "ryoni" }>) => Promise<boolean>;
  call: EngineCall; refresh: () => void;
}) {
  const [provider, setProvider] = useState<RyoniProvider>(row.connections?.[0] ?? "pool");
  const [notice, setNotice] = useState("");
  const saved = row.connections?.includes(provider);
  const local = provider === "local";
  const localModel = row.models.find(item => item.provider === "local");
  const [host] = useState(() => window.ryoni?.currentEnvironment() ? "the SSH host" : "this computer");
  // a subscription signs in through the browser; ChatGPT (Codex) only comes from pi
  const signInLabel = signInProviders[provider];
  const keyless = provider === "openai-codex";
  // Ember's key comes from the desktop's Ryoku Account, never from the person
  const ember = provider === "ember";
  // the pool has a page of its own: many keys, an order and what each one has left
  const pool = provider === "pool";
  const [signin, setSignin] = useState<SignIn>();
  const waiting = signin?.provider === provider && signin.state === "waiting";

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void call({ op: "harness-signin-status", id: "ryoni", provider }).then(reply => {
      if (!reply?.signin) return;
      setSignin(reply.signin);
      if (reply.signin.state === "done") { setNotice(`Signed in to ${ryoniProviders[provider]}.`); refresh(); }
      if (reply.signin.state === "failed") setNotice(reply.signin.message ?? "Sign-in did not finish.");
    }).catch(() => undefined), 1500);
    return () => clearInterval(timer);
  }, [waiting, provider, call, refresh]);

  async function beginSignIn() {
    setNotice("");
    const reply = await call({ op: "harness-signin", id: "ryoni", provider }).catch(() => undefined);
    if (reply?.signin) setSignin(reply.signin);
    else setNotice("Sign-in did not start. Try again.");
  }

  const [code, setCode] = useState("");
  async function sendCode() {
    const reply = await call({ op: "harness-signin-code", id: "ryoni", provider, code: code.trim() }).catch(() => undefined);
    if (reply?.signin) setSignin(reply.signin);
    setCode("");
  }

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
    </> : pool ? <p>{saved ? "The model pool is on. Pick Ryoni Free in a chat." : "Free providers like Groq, Cerebras and Google AI Studio behind one model, Ryoni Free. When one is busy or out of quota, the next one answers."}</p>
    : ember ? <p>{saved ? "Ember is connected through your Ryoku Account." : "Ember comes with Ryoku Ember: chat, voice commands and the computer agent, no API keys, nothing to run on this computer. Sign in to your Ryoku Account in Ryoku Settings first."}</p>
    : keyless ? <p>{saved ? "Signed in with the account the pi TUI used." : "This sign-in comes over from the pi TUI. Use Sign in with ChatGPT under OpenAI instead."}</p>
    : <label className="field" key={provider + !!saved}><span>{ryoniProviders[provider]} API key</span>
      <input name="apiKey" type="password" autoComplete="off" spellCheck={false} required={!signInLabel} minLength={6} maxLength={8192}
        placeholder={saved ? "Enter a replacement key" : "Enter API key"} disabled={busy} /></label>}
    <div className="harness-actions">
      {pool && <Button size="sm" onClick={openPool}>{saved ? "Open Model pool" : "Set up free models"}</Button>}
      {signInLabel && <Button size="sm" disabled={busy || waiting} onClick={beginSignIn}>{signInLabel}</Button>}
      {ember && !saved && <Button type="submit" size="sm" disabled={busy}>Use my Ryoku Account</Button>}
      {ember && !saved && <Button size="sm" variant="ghost" onClick={() => void window.ryoni?.openDocumentLink(emberPlanPage)}>What Ryoku Ember gives you</Button>}
      {!keyless && !ember && !pool && <Button type="submit" size="sm" variant={signInLabel ? "ghost" : undefined} disabled={busy}>{saved ? "Replace key" : "Save key"}</Button>}
      {saved && !pool && <Button size="sm" variant="ghost-destructive" disabled={busy} onClick={disconnect}>Remove</Button>}
    </div>
    {waiting && <div className="ryoni-signin" role="status">
      <p>Finish signing in in your browser. If it did not open, copy this link: <code>{signin.url}</code></p>
      {signin.needsCode && <label className="field"><span>Or paste the code the browser shows</span>
        <input value={code} onChange={event => setCode(event.target.value)} autoComplete="off" spellCheck={false} maxLength={4096}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void sendCode(); } }} /></label>}
      {signin.needsCode && <Button size="sm" disabled={code.trim().length < 4} onClick={() => void sendCode()}>Finish</Button>}
    </div>}
    {!ember && !pool && <p>{local ? `Use an OpenAI-compatible server running on ${host} at localhost, 127.0.0.1 or [::1]. Match the context window configured on that server.`
      : `Ryoni saves the key in a private, unencrypted file under your account on ${host}.`}</p>}
    {notice && <p role="status">{notice}</p>}
  </form>;
}
