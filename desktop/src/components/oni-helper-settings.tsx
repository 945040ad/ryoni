import { ArrowUpRightIcon, ArrowsClockwiseIcon, ChatTeardropTextIcon, CheckIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { OniConnections } from "./oni-connections";
import type { OniAction, OniChange, OniPreferences, OniReply } from "../../electron/oni-helper.mjs";
import type { EngineCall } from "../engine-api";
import { harnessNames } from "../harness/harness-api";
import { modelLabel } from "../harness/pool-api";
import { providerName } from "../model";
import { Button } from "../ui/button";
import { HarnessMark } from "../ui/harness-mark";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import { ModelPicker } from "./chat/model-picker";
import { oniChoice, type OniCatalog } from "./oni-helper-catalog";
import "./oni-helper-settings.css";

const oniHarnesses = ["ryoni", "pi", "omp"] as const;

export function OniHelperSettings({ call, navigate }: { call: EngineCall; navigate: (section: string) => void }) {
  const [remote] = useState(() => !!window.ryoni?.currentEnvironment());
  const [prefs, setPrefs] = useState<OniPreferences>();
  const [pending, setPending] = useState<"enabled" | "browser" | "model" | "summon">();
  const [error, setError] = useState("");
  const [catalog, setCatalog] = useState<OniCatalog>();
  const [refresh, setRefresh] = useState(0);
  const [open, setOpen] = useState<string>();
  // what is wrong when there are no preferences: not installed, stopped or too old
  const [setup, setSetup] = useState<"missing" | "stopped" | "outdated">();
  const [installing, setInstalling] = useState(false);
  const [notice, setNotice] = useState("");
  const [integration, setIntegration] = useState<OniReply>();
  const [checking, setChecking] = useState(false);
  const revision = useRef(0);
  const check = useCallback(async (action: OniAction = "integrations", browser?: string) => {
    const checkId = ++revision.current;
    setChecking(true);
    const reply = await window.ryoni?.oniHelper(action, browser).catch(() => undefined);
    if (revision.current !== checkId) return;
    setChecking(false);
    setIntegration(reply);
    if (action !== "integrations") setNotice(reply?.notice || "");
  }, []);

  useEffect(() => {
    if (remote || !prefs) return;
    void check();
    const refresh = () => { if (document.hasFocus()) void check(); };
    window.addEventListener("focus", refresh);
    return () => { revision.current++; window.removeEventListener("focus", refresh); };
  }, [remote, prefs, check]);

  useEffect(() => {
    let live = true;
    async function load() {
      const result = await window.ryoni?.oniHelper("preferences").catch(() => undefined);
      if (!live) return;
      if (!result?.preferences) {
        setPrefs(undefined);
        setSetup(result?.missing ? "missing" : result?.stopped ? "stopped" : result?.outdated ? "outdated" : undefined);
        setError(result?.error || "Open the Ryoni desktop app to manage Oni Helper.");
        return;
      }
      setSetup(undefined);
      setPrefs(result.preferences);
      if (remote) return;
      const { harnesses } = await call({ op: "harnesses", refresh: refresh > 0 }) ?? {};
      if (!live) return;
      setCatalog({ harnesses });
      if (!harnesses?.some(row => row.id === "omp" && row.installed && row.enabled && !row.problem)) return;
      const accounts = await call({ op: "providers" });
      if (live) setCatalog({ harnesses, providers: accounts?.providers ?? null });
    }
    void load();
    return () => { live = false; };
  }, [call, refresh, remote]);

  async function update(patch?: OniChange) {
    if (pending || installing) return false;
    if (integration?.outdated && patch && (("enabled" in patch && patch.enabled) || ("browser" in patch && patch.browser))) {
      if (!await install("install")) return false;
    }
    if (patch && "harness" in patch && !oniChoice(catalog, patch.harness).accepts?.(patch.provider, patch.model)) {
      setOpen(undefined);
      setError("This model is unavailable. Refresh the list and choose another.");
      return false;
    }
    setError("");
    setPending(!patch ? "summon" : "enabled" in patch ? "enabled" : "browser" in patch ? "browser" : "model");
    const reply = await window.ryoni?.oniHelper(patch ? "configure" : "summon", patch).catch(() => undefined);
    setPending(undefined);
    setOpen(undefined);
    if (!reply || reply.error) {
      setError(reply?.error || "Oni Helper didn’t respond. Try again.");
      return false;
    }
    if (reply.preferences) setPrefs(reply.preferences);
    return true;
  }

  function retry() {
    setError("");
    setCatalog(undefined);
    setRefresh(value => value + 1);
  }

  async function install(action: "install" | "start") {
    if (installing) return;
    setInstalling(true);
    setError("");
    setNotice("");
    const reply = await window.ryoni?.oniHelper(action).catch(() => undefined);
    setInstalling(false);
    if (reply?.preferences) { setSetup(undefined); setPrefs(reply.preferences); setNotice(reply.notice ?? ""); retry(); return true; }
    else { setError(reply?.error || "Oni Helper did not start. Try again."); setNotice(reply?.notice ?? ""); }
  }

  if (!prefs) return setup ? <section className="oni-setup" aria-labelledby="oni-setup-title">
    <span className="oni-setup-mark" aria-hidden="true"><ChatTeardropTextIcon size={26} weight="duotone" /></span>
    <div>
      <h2 id="oni-setup-title">{setup === "stopped" ? "Oni Helper is installed" : setup === "outdated" ? "Update Oni Helper" : "Add Oni Helper to this computer"}</h2>
      <p>{setup === "stopped" ? "Start it to ask about any text you select, in any app."
        : setup === "outdated" ? "This copy is older than Ryoni. Ryoni carries a newer one."
        : "Select text in any app or browser and ask about it, translate it or rewrite it in place. Press Super + Alt + Space to open it."}</p>
      {error && !installing && setup && <p className="oni-setup-note" role="status">{error}</p>}
      {notice && !installing && <p className="oni-setup-note" role="status">{notice}</p>}
    </div>
    <Button disabled={installing} onClick={() => void install(setup === "stopped" ? "start" : "install")}>
      {installing ? <ArrowsClockwiseIcon className="animate-spin motion-reduce:animate-none" /> : <DownloadSimpleIcon />}
      {installing ? (setup === "stopped" ? "Starting…" : "Installing…") : setup === "stopped" ? "Start Oni Helper" : setup === "outdated" ? "Update" : "Install Oni Helper"}</Button>
  </section> : <SettingsGroup><div className="field settings-row">
    <span role="status" className="inline-flex items-center gap-2">
      {!error && <ArrowsClockwiseIcon aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {error || "Checking Oni Helper…"}
    </span>
    {error && <Button variant="outline" size="sm" onClick={retry}>Try again</Button>}
  </div></SettingsGroup>;

  const shortcut = integration?.shortcut;
  const chord = (shortcut?.keys || "Super + Alt + Space").split(/\s*\+\s*/).map(key => key.length > 1 ? key[0] + key.slice(1).toLowerCase() : key);
  const busy = !!pending || installing || checking;
  const choices = oniHarnesses.filter(id => oniChoice(catalog, id).accepts);
  const current = prefs.configured ? { harness: prefs.harness, provider: prefs.provider, id: prefs.model } : undefined;
  return <>
    <section className="oni-setup oni-shortcut" aria-label="Try Oni Helper">
      <span className="oni-setup-mark" aria-hidden="true"><ChatTeardropTextIcon size={26} weight="duotone" /></span>
      <div>
        <h2>{!prefs.enabled ? "Oni Helper is off" : integration?.outdated ? "Update Oni Helper" : shortcut && !shortcut.ready ? "Shortcut unavailable" : "Select text and press"}
          {prefs.enabled && !integration?.outdated && <span aria-label={chord.join(" plus ")}>{chord.map((key, index) =>
            <span key={index}>{index > 0 && " + "}<kbd>{key}</kbd></span>)}</span>}</h2>
        <p>{prefs.enabled ? "Translate, explain or rewrite text. Inside a Ryoni chat, highlight a passage in a reply and choose Oni to ask about just that excerpt."
          : "Turn it on to work with a selection without switching apps."}</p>
      </div>
      <Button size="sm" variant="outline" disabled={!prefs.enabled || !!pending} onClick={() => void update()}>
        {pending === "summon" ? "Opening…" : "Open Helper"} <ArrowUpRightIcon />
      </Button>
    </section>
    <SettingsGroup>
      <div className="field settings-row">
        <label htmlFor="oni-enabled">Enable Oni Helper<small>{prefs.enabled
          ? "Works across apps on this computer." : "Your model and browser preferences are saved while Oni is off."}</small></label>
        <Switch id="oni-enabled" checked={prefs.enabled} aria-disabled={!!pending} pending={pending === "enabled" ? "saving" : undefined}
          onCheckedChange={enabled => void update({ enabled })} />
      </div>
      <div className="field settings-row">
        <label htmlFor="oni-browser">Show on browser selections<small>Highlight text to open Oni. Turning this on sets up Ryoku in your default browser.</small></label>
        <Switch id="oni-browser" checked={prefs.browser} disabled={!prefs.enabled} aria-disabled={!!pending || !prefs.enabled}
          pending={pending === "browser" ? "saving" : undefined} onCheckedChange={browser => void update({ browser })} />
      </div>
    </SettingsGroup>
    {integration?.outdated ? <SettingsGroup><div className="field settings-row">
      <span>New desktop integrations<small>Update to use Super + Alt + Space and the combined Ryoku extension.</small></span>
      <Button size="sm" disabled={busy} onClick={() => void install("install")}>{installing ? "Updating…" : "Update Helper"}</Button>
    </div></SettingsGroup> : prefs.enabled && shortcut && !shortcut.ready && <SettingsGroup><div className="field settings-row">
      <span>Repair shortcut<small>{shortcut.available ? "If another action uses these keys, free them in Ryoku Settings first." : "The desktop shortcut service is unavailable. Try again when it’s running."}</small></span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void check("repair")}>Repair</Button>
    </div></SettingsGroup>}
    {integration?.error && !integration.outdated && <p role="alert" className="harness-error">{integration.error}</p>}
    {error && <p role="alert" className="harness-error">{error}</p>}
    {notice && <p role="status" className="oni-setup-note">{notice}</p>}
    {integration?.browsers && !integration.outdated && <OniConnections browsers={integration.browsers} pending={busy} run={check} />}
    <section className="settings-subsection" aria-labelledby="oni-default">
      <div className="settings-section-heading oni-heading">
        <div><h2 id="oni-default">Default harness and model</h2>
          <p>Only Oni uses this default. When you send, the provider receives your question and any text or screenshots you include.</p>
        </div>
        {!remote && <Button size="icon-sm" variant="ghost-muted" disabled={!catalog || !!pending}
          aria-label="Refresh harnesses and models" title="Refresh harnesses and models" onClick={retry}>
          <ArrowsClockwiseIcon className={!catalog ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>}
      </div>
      {remote ? <SettingsGroup><div className="field settings-row"><span>Oni runs locally.<small>Open This computer to choose a model.</small></span>
        <Button size="sm" variant="outline" onClick={() => navigate("environments")}>Environments</Button>
      </div></SettingsGroup> :
      <SettingsGroup className="harness-list">
        {!current && oniChoice(catalog, "ryoni").accepts?.("pool", "auto") && <div className="field settings-row">
          <span>Start with Ryoni Auto<small>Use your connected providers in order. Only Oni Helper’s model changes.</small></span>
          <Button size="sm" disabled={!!pending} onClick={() => void update({ harness: "ryoni", provider: "pool", model: "auto" })}>Use Ryoni Auto</Button>
        </div>}
        {oniHarnesses.map(id => {
          const { problem, destination, accepts } = oniChoice(catalog, id);
          const model = current?.harness === id ? current : undefined;
          const selected = !!model;
          const missing = model && accepts && !accepts(model.provider, model.id);
          return <div key={id} className="harness-row oni-choice" data-off={!!problem || undefined} data-selected={selected || undefined}>
            <span className="harness-mark"><HarnessMark harness={id} size={20} /></span>
            <div>
              <strong>{harnessNames[id]}</strong>
              {id === "ryoni" && <small className="harness-facts">Recommended</small>}
              {selected && <small className="oni-current"><CheckIcon size={13} weight="bold" />Default</small>}
              {model && <p>{model.provider === "ember" ? "Ryoku Ember, included with your plan" : model.provider === "pool" ? modelLabel(model.provider, model.id) : `${providerName(model.provider)} · ${model.id}`}</p>}
              {(problem || missing) && <p role="status">{problem || "This model is unavailable. Choose another."}</p>}
            </div>
            <div className="harness-actions">
              {problem ? destination && <Button size="sm" variant="outline" onClick={() => navigate(destination)}>
                {destination === "credentials" ? "OMP accounts" : "All harnesses"}</Button> :
                <ModelPicker call={call} settingsMenu={{ initial: id, choices }} model={current} modelLocked={!!pending}
                  open={open === id} setOpen={show => setOpen(show ? id : undefined)} triggerText={selected ? "Change model" : "Choose model"}
                  manage={() => navigate("harnesses")} credentials={() => navigate("credentials")}
                  onPick={async ({ harness, provider, id }) => {
                    if (harness !== "ryoni" && harness !== "pi" && harness !== "omp") return false;
                    return update({ harness, provider, model: id });
                  }} />}
            </div>
          </div>;
        })}
      </SettingsGroup>}
    </section>
  </>;
}
