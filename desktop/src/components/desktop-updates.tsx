import { Popover } from "@base-ui/react/popover";
import {
  ArrowCircleDownIcon, ArrowClockwiseIcon, ArrowRightIcon, ArrowSquareOutIcon, ArrowsClockwiseIcon,
  CheckCircleIcon, ClockIcon, DownloadSimpleIcon, ShieldCheckIcon, XIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { UpdateAction, UpdateState } from "../../electron/desktop-updates.mjs";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import "../ui/transfer-progress.css";
import "./desktop-updates.css";

function useUpdates() {
  const [state, setState] = useState<UpdateState>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const api = window.ryoni;
    if (!api?.desktopUpdate) return;
    let mounted = true;
    const unsubscribe = api.onDesktopUpdate(value => { setFailed(false); setState(value); });
    void api.desktopUpdate("read").then(value => { if (mounted) setState(previous => previous || value); }, () => setFailed(true));
    return () => { mounted = false; unsubscribe(); };
  }, []);
  function request(action: UpdateAction) {
    setFailed(false);
    void window.ryoni?.desktopUpdate(action).then(setState, () => setFailed(true));
  }
  return { state, failed, request };
}

type Request = (action: UpdateAction) => void;
const percentage = (s: UpdateState) => Math.floor(s.received / Math.max(1, s.size) * 100);
const size = (bytes: number) => Math.round(bytes / 1e6) + " MB";
const hasUpdate = (s: UpdateState) => s.phase !== "idle" && s.phase !== "checking";
const working = (s: UpdateState) => s.phase === "installing" || s.phase === "restarting" || s.phase === "checking";

function summary(s: UpdateState) {
  if (s.phase === "checking") return "Checking for updates…";
  if (s.phase === "downloading") return "Downloading Ryoni";
  if (s.phase === "ready") return "Ready to install";
  if (s.phase === "restart") return "Restart to finish";
  if (s.phase === "installing") return "Installing Ryoni…";
  if (s.phase === "restarting") return "Restarting Ryoni…";
  if (s.phase === "available") return "Update available";
  if (s.kind === "development") return "Runs from source";
  if (s.error || !s.lastCheck) return "Ryoni updates";
  return "Ryoni is up to date";
}

function detail(s: UpdateState) {
  if (s.phase === "checking") return "Looking for a release on GitHub.";
  if (s.phase === "downloading") return size(s.received) + " of " + size(s.size);
  if (s.phase === "ready") return "Verified. Install when chats are idle.";
  if (s.phase === "installing") {
    switch (s.stage) {
      case "preflight": return "Checking for active chats and tasks…";
      case "authorization": return "Approve the Ryoku prompt if it appears.";
      case "package": return "Ryoku Hub is downloading and checking the package.";
      case "verifying": return "Checking the installed version…";
      default: return "Applying the update. Ryoni will restart automatically.";
    }
  }
  if (s.phase === "restart" || s.phase === "restarting") return "Ryoni v" + s.latest + " installed.";
  if (s.phase === "available") {
    if (s.kind === "hub") return "Ryoku will ask for authorization and restart Ryoni.";
    if (s.kind === "package") return "Update Ryoni using your system package manager.";
    if (s.kind === "manual") return "Download the new bundle from GitHub.";
    return size(s.size) + " · You choose when to restart.";
  }
  if (s.kind === "development") return (s.latest ? "Newest published build: v" + s.latest + ". " : "") + "This copy changes when its source folder is pulled and built.";
  return s.lastCheck ? "Last checked " + new Date(s.lastCheck).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Check for releases on GitHub.";
}

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  useEffect(() => {
    // Align both views to the same second, even if the popover was hidden.
    const timer = setTimeout(() => setNow(Date.now()), 1000 - (now - startedAt) % 1000);
    return () => clearTimeout(timer);
  }, [now, startedAt]);
  return <span className="ry-update-elapsed" role="timer"><ClockIcon aria-hidden="true" />
    {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} elapsed</span>;
}

function Actions({ state: s, request }: { state: UpdateState; request: Request }) {
  if (working(s)) return s.startedAt ? <Elapsed key={s.startedAt} startedAt={s.startedAt} /> : null;
  if (!hasUpdate(s)) return <Button variant="outline" size="sm" onClick={() => request("check")}><ArrowClockwiseIcon /> Check for updates</Button>;
  if (s.phase === "downloading") return <Button variant="outline" size="sm" onClick={() => request("cancel")}>Cancel download</Button>;
  if ((s.kind === "package" || s.kind === "manual") && s.phase !== "restart") return <Button variant="outline" size="sm" onClick={() => request("notes")}>View release <ArrowSquareOutIcon /></Button>;
  if (s.phase === "available" && s.kind === "user") return <Button size="sm" onClick={() => request("download")}>
    <DownloadSimpleIcon weight="bold" /> {s.error ? "Retry download" : "Download"}</Button>;
  return <Button size="sm" onClick={() => request("install")}><ArrowClockwiseIcon weight="bold" />
    {s.phase === "restart" ? "Restart Ryoni" : s.kind === "hub" ? "Update and restart" : "Install and restart"}</Button>;
}

function ReleaseInfo({ state: s, request }: { state: UpdateState; request: Request }) {
  return <div className="ry-update-info">
    <span className="ry-update-heading" role="status">{summary(s)}</span>
    {hasUpdate(s) && <button type="button" className="ry-update-versions" onClick={() => request("notes")} aria-label={"View Ryoni v" + s.latest + " on GitHub"}>
      v{s.current}<ArrowRightIcon /><strong>v{s.latest}</strong><ArrowSquareOutIcon />
    </button>}
    {working(s) && <progress className="transfer-progress" aria-label={summary(s)} />}
    {s.phase === "downloading" && <progress className="transfer-progress" aria-label="Ryoni download" max={s.size} value={s.received} />}
    {s.error ? <small role="alert">{s.error}</small> : <small role={working(s) ? "status" : undefined}>{detail(s)}{s.phase === "downloading" && <b>{percentage(s)}%</b>}</small>}
  </div>;
}

export function RailUpdate() {
  const { state: s, request, failed } = useUpdates();
  if (!s || !hasUpdate(s)) return null;
  const ready = s.phase === "ready" || s.phase === "restart";
  const pulling = s.phase === "downloading";
  const Icon = working(s) ? ArrowsClockwiseIcon : ready ? CheckCircleIcon : ArrowCircleDownIcon;
  return <Popover.Root>
    <Popover.Trigger render={<Button className="rail-action rail-update" variant="ghost-muted" size="icon"
      aria-label={"Ryoni · " + summary(s)} />}>
      <Icon weight="fill" className={working(s) ? "animate-spin" : undefined} />
      <span>{pulling ? percentage(s) + "%" : working(s) ? "Updating" : ready ? "Restart" : "Update"}</span>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner side="right" align="end" sideOffset={10} collisionPadding={10} className="ry-update-position">
        <Popover.Popup className="ry-update-popup" aria-label="Ryoni update">
          <header><span className="rail-mark" />Ryoni
            <Popover.Close render={<Button variant="ghost-muted" size="icon-sm" aria-label="Close update" />}><XIcon /></Popover.Close>
          </header>
          <ReleaseInfo state={s} request={request} />
          {failed && <small role="alert">Couldn’t reach the updater. Retry in Settings.</small>}
          <footer>
            <Popover.Close render={<Button variant="ghost-muted" size="sm" />}>{working(s) || pulling ? "Hide" : "Later"}</Popover.Close>
            <Actions state={s} request={request} />
          </footer>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}

export function DesktopUpdateSettings() {
  const { state: s, request, failed } = useUpdates();
  if (!s) return failed ? <p role="alert">Ryoni updates are unavailable. Reopen Settings to try again.</p> : null;
  return <SettingsGroup title="Ryoni updates">
    <div className="field settings-row ry-update-row">
      {s.phase === "ready" && <ShieldCheckIcon className="ry-update-verified" weight="duotone" />}
      <ReleaseInfo state={s} request={request} />
      {s.phase === "available" && <Button variant="outline" size="sm" onClick={() => request("check")}>
        <ArrowClockwiseIcon /> Check again</Button>}
      <Actions state={s} request={request} />
    </div>
    {failed && <p role="alert">Couldn’t reach the updater. Try again.</p>}
    {s.kind !== "development" && <div className="field settings-row">
      <label htmlFor="ryoni-update-checks">Check for Ryoni updates automatically
        <small>Check {s.unstable ? "hourly" : "daily"} and show an icon above Settings. You choose when to install.</small></label>
      <Switch id="ryoni-update-checks" checked={s.automatic} disabled={working(s) || s.phase === "downloading"}
        onCheckedChange={value => request(value ? "enable" : "disable")} />
    </div>}
  </SettingsGroup>;
}
