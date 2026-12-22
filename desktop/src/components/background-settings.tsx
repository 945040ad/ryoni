import { useEffect, useState } from "react";
import { SettingsGroup } from "../ui/settings-group";
import { SettingsSkeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";

type RuntimeStatus = { available: boolean; enabled: boolean; running: boolean };

export function BackgroundSettings() {
  const [status, setStatus] = useState<RuntimeStatus>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let open = true;
    void window.ryoni?.backgroundRuntime("status").then(value => { if (open) setStatus(value); })
      .catch(() => { if (open) setError("Could not read the background service status."); });
    return () => { open = false; };
  }, []);

  async function change(enabled: boolean) {
    setPending(true);
    setError("");
    try { setStatus(await window.ryoni?.backgroundRuntime(enabled ? "enable" : "disable")); }
    catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : "Could not change the background service.");
    } finally { setPending(false); }
  }

  if (window.ryoni && !status && !error) return <SettingsGroup><SettingsSkeleton /></SettingsGroup>;
  return <SettingsGroup title="Background service">
    <div className="settings-row field" data-setting="start-at-sign-in"><span>Start at sign-in<small>Keeps chats, routines, and connectors available with the window closed.</small></span>
      <Switch aria-label="Start Ryoni at sign-in" checked={!!status?.enabled} disabled={!status?.available || pending}
        pending={pending ? "saving" : undefined} onCheckedChange={value => void change(value)} />
    </div>
    <div className="settings-row field" data-setting="service-status"><span>Service status</span><small role="status">{error || (!status?.available ? "User service unavailable" : status.running ? "Running" : status.enabled ? "Starts at your next sign-in" : "Not started at sign-in")}</small></div>
  </SettingsGroup>;
}
