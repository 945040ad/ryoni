import { ArrowRightIcon, ArrowClockwiseIcon, ArrowsClockwiseIcon, ChatTeardropTextIcon, RobotIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { BotPortrait } from "../ui/bot-portrait";
import { Switch } from "../ui/switch";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { AboutCredits } from "./about-credits";
import { DesktopUpdateSettings } from "./desktop-updates";
import "./release-settings.css";
import { useRyokuHost } from "../integrations/ryoku/use-ryoku-native";

export type RuntimeInfo = {
  version: string; source?: string; omp?: string; prowl?: string; automatic: boolean; pending: boolean;
  rtk?: string; rtkDisabled?: boolean; usage?: { commands: number; saved: number };
  lastCheck: number; message: string;
};
const key = "ryoni.welcome.v1";
export function showWelcome() {
  if (!window.ryoni?.isFirstLaunch) return false;
  try { return !localStorage.getItem(key); }
  catch { return true; }
}

export function rememberWelcome() {
  try { localStorage.setItem(key, "done"); }
  catch { /* The first-launch marker is optional. */ }
}

function UpdateSwitch({ value, set, busy }: { value: boolean; set: (value: boolean) => void; busy: boolean }) {
  return <div className="field settings-row">
    <label htmlFor="omp-auto">Update OMP automatically<small>{value
      ? "Check daily while Ryoni is open. Running chats keep their version."
      : "Check manually in Settings → About."}</small></label>
    <Switch id="omp-auto" checked={value} disabled={busy} onCheckedChange={set} />
  </div>;
}

// First run is one ordered path, not a menu of equals. Each step opens a settings
// page that already exists; nothing here starts a new flow.
const steps = [
  { id: "providers", title: "Pick how you pay for AI", detail: "Connect an API key, a local server or a subscription." },
  { id: "harnesses", title: "Choose a default model", detail: "Set what new chats and bots run on." },
  { id: "chat", title: "Start a chat", detail: "Ask a question or work in a project folder." },
] as const;
const startingPoints = [
  { id: "bot", title: "Create a bot", icon: RobotIcon },
  { id: "controller", title: "Meet Controller", icon: UsersThreeIcon },
  { id: "oni-helper", title: "Set up Oni Helper", icon: ChatTeardropTextIcon },
] as const;
type WelcomePath = typeof steps[number]["id"] | typeof startingPoints[number]["id"] | "skip";

export function Welcome({ finish, replay }: { finish: (path: WelcomePath) => void; replay: boolean }) {
  const { status } = useRyokuHost();
  function enter(path: WelcomePath) {
    rememberWelcome();
    finish(path);
  }
  return <main className="ry-welcome">
    <section aria-labelledby="welcome-title">
      <div className="welcome-orbit" aria-hidden="true">
        <div className="orbit-label"><span className="rail-mark" />Ryoni</div>
        <div className="orbit-track"><i /><i /><i /></div>
        <BotPortrait character="crown" animate />
        <BotPortrait character="book" /><BotPortrait character="rocket" /><BotPortrait character="sprout" />
      </div>
      <div className="welcome-copy">
        <h1 id="welcome-title">Welcome to Ryoni</h1>
        <p>Set up in three steps.</p>
        <div className="welcome-paths">
          {steps.map(({ id, title, detail }, index) =>
            <button key={id} type="button" data-next={index === 0 || undefined} onClick={() => enter(id)}>
              <span className="step-num">{index + 1}</span>
              <span><strong>{title}</strong><small>{detail}</small></span><ArrowRightIcon aria-hidden="true" />
            </button>)}
        </div>
        <footer>
          <div className="welcome-other"><span>Other starting points</span>
            {startingPoints.filter(({ id }) => id !== "oni-helper" || status?.shell).map(({ id, title, icon: Icon }) =>
              <Button key={id} variant="ghost-muted" size="sm" onClick={() => enter(id)}><Icon aria-hidden="true" />{title}</Button>)}
          </div>
          <div className="welcome-skip">
            <Button variant="ghost-muted" onClick={() => enter("skip")}>{replay ? "Back to settings" : "Explore first"}</Button>
            {!replay && <small>You can skip these steps. A chat needs one model only: a free provider, a local server, or Ryoku Ember when you are signed in.</small>}
          </div>
        </footer>
      </div>
    </section>
  </main>;
}

// OMP's version and updates, shown on its own settings page
export function OmpRuntime() {
  const [info, report] = useState<RuntimeInfo>();
  const [busy, waiting] = useState(false);
  const [error, warn] = useState(false);
  async function request(action: "read" | "set" | "check", value?: boolean) {
    waiting(true);
    warn(false);
    try { report(await window.ryoni!.runtime(action, value)); }
    catch { warn(true); }
    finally { waiting(false); }
  }
  useEffect(() => { void request("read"); }, []);
  useEffect(() => {
    if (!info?.pending || busy) return;
    const timer = setTimeout(() => void request("read"), 2200);
    return () => clearTimeout(timer);
  }, [info, busy]);
  return <SettingsGroup title="Version">
    <div className="field settings-row"><span>OMP {info?.omp && "v" + info.omp}
      <small>{info?.pending ? "Checking for an update…" : info?.message ||
        (info?.lastCheck ? "Last checked " + new Date(info.lastCheck).toLocaleString() : "Comes with Ryoni")}</small></span>
      <Button variant="outline" size="sm" disabled={busy || info?.pending} onClick={() => void request("check")}>
        {busy || info?.pending ? <ArrowsClockwiseIcon className="animate-spin motion-reduce:animate-none" /> : <ArrowClockwiseIcon />} Check now
      </Button>
    </div>
    <UpdateSwitch value={!!info?.automatic} busy={!info || busy || !!info.pending} set={value => void request("set", value)} />
    {error && <p role="alert">OMP’s version is unavailable. Try again in a moment.</p>}
  </SettingsGroup>;
}

export function About({ welcome, preferRtk, setRtk }: { welcome: () => void; preferRtk: boolean; setRtk: (enabled: boolean) => void }) {
  const [info, report] = useState<RuntimeInfo>();
  const [busy, waiting] = useState(false);
  const [error, warn] = useState(false);
  async function request(action: "read" | "set" | "check", value?: boolean) {
    waiting(true);
    warn(false);
    try { report(await window.ryoni!.runtime(action, value)); }
    catch { warn(true); }
    finally { waiting(false); }
  }
  useEffect(() => { void request("read"); }, []);
  useEffect(() => {
    if (!info?.pending || busy) return;
    const timer = setTimeout(() => void request("read"), 2200);
    return () => clearTimeout(timer);
  }, [info, busy]);
  return <>
    <div className="ry-about">
      <span className="rail-mark" />
      <div><h2>Ryoni {info && <span>{info.source ?? `v${info.version}`}</span>}</h2><p>Chat and work with agents on Linux x86-64</p></div>
      <Button variant="outline" size="sm" onClick={welcome}>Show welcome</Button>
    </div>
    <DesktopUpdateSettings />
    <SettingsGroup title="Runtime on this device">
      <div className="field settings-row"><span>Prowl {info?.prowl && "v" + info.prowl}<small>Code search for agents. Updates with Ryoni.</small></span></div>
      {info?.rtk && <div className="field settings-row">
        <label htmlFor="prefer-rtk">Prefer RTK v{info.rtk}
          <small>{info.rtkDisabled ? "Disabled by RTK_DISABLED on this device." : "Ryoni shortens supported Git and test output automatically. Other agents get a suggestion."}</small>
          {info.usage && <small>{info.usage.commands.toLocaleString()} {info.usage.commands === 1 ? "command" : "commands"} · Estimated {info.usage.saved.toLocaleString()} tokens saved locally</small>}
        </label>
        <Switch id="prefer-rtk" checked={preferRtk && !info.rtkDisabled} disabled={info.rtkDisabled} onCheckedChange={setRtk} />
      </div>}
    </SettingsGroup>
    {error && <p role="alert">Runtime settings are unavailable. Try again in a moment.</p>}
    <AboutCredits />
  </>;
}
