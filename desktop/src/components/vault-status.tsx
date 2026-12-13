import { CheckCircleIcon, ClockIcon, LockKeyIcon, ShieldCheckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { VaultSource } from "../agent-vault-api";
import { Button } from "../ui/button";
import { ProjectReview } from "./vault-project-form";

export function VaultTimer({ until, lock }: { until: number; lock: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.min(15, Math.max(1, Math.ceil((until - now) / 60000)));
  return <div className="vault-row vault-bar">
    <span className="vault-unlocked"><ShieldCheckIcon size={22} weight="duotone" /><strong>Unlocked</strong></span>
    <span className="vault-clock"><ClockIcon size={14} />Locks in {minutes} min</span>
    <Button variant="outline" size="sm" onClick={lock}><LockKeyIcon />Lock</Button>
  </div>;
}

const dateLabel = (date: number) => new Date(date).toLocaleString(undefined, {
  year: new Date(date).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

export function checkLabel(source: VaultSource) {
  return source.project ? source.project.mcpTool ? "Check tool" : "Test command" :
    source.storage === "infisical" ? "Verify session" : "Check connection";
}

export function VaultHealth({ source, check, expired }: { source: VaultSource; check: () => void; expired: boolean }) {
  const managed = source.storage === "infisical";
  const post = !managed && !source.project && source.method === "POST";
  const note = expired ? "Session ended · renew to restore access" :
    source.verifiedAt ? (managed ? "Session verified" : source.project ? source.project.mcpTool ? "Tool found" : "Command exited successfully" : "Connected") + " · " + dateLabel(source.verifiedAt) :
    post ? "Checked on approved use only" : source.project?.mcpTool ? "Check the tool to enable it" : managed ? "Session awaiting verification" :
    source.project ? "Ready for approval" : "Connection unchecked";
  const Icon = expired ? WarningCircleIcon : source.verifiedAt ? CheckCircleIcon : ClockIcon;
  return <div className="vault-row vault-health" data-state={expired ? "expired" : source.verifiedAt ? "verified" : undefined}>
    <Icon size={15} /><span><small>{note}</small>
      {managed && !expired && <small>{source.sessionExpiresAt ? "Local cutoff · " + dateLabel(source.sessionExpiresAt) : "Expiry managed by Infisical"}</small>}</span>
    {!expired && !post && <Button size="sm" variant="ghost-muted" onClick={check}>{checkLabel(source)}</Button>}
  </div>;
}

export function CheckPreview({ source }: { source: VaultSource }) {
  const { project } = source;
  const managed = source.storage === "infisical";
  return <div className="vault-check">
    <strong>{source.name}</strong>
    {project && <ProjectReview tool={project} />}
    <code>{managed ? source.proxy : source.kind === "composio" ? "GET backend.composio.dev · toolkits" : source.method + " " + source.endpoint}</code>
    <p className="vault-help">{managed ? "Verify the session and certificate through the Infisical proxy. This leaves the connected service untouched." :
      project ? (project.mcpTool ? "Start the server and read its tool list. The selected tool won’t run." :
        "Run this command once with a temporary proxy. It can change files and contact services.") +
        " Only run trusted code. Ryoni saves the outcome and discards command output." :
      "Send a read request to check the credential. The response stays out of chats and the activity log."}</p>
  </div>;
}
