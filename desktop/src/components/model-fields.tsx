import { CpuIcon, EyeIcon, KeyIcon, ShieldCheckIcon, ShieldWarningIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import { permissionLabels, providerName, type ModelSelection, type Permission } from "../model";
import type { OmpChatModel } from "../chat/chat-api";
import { Button } from "../ui/button";
import { ProviderMark } from "../ui/provider-mark";
import { OmpModelPicker } from "./chat/model-picker";
import "./bot-model-access.css";

export function useResolvedBotModel(call: EngineCall, value: ModelSelection, inherited?: ModelSelection, botId?: string, enabled = true) {
  const choice = value.provider === "auto" && inherited ? inherited : value;
  const { provider, model } = choice;
  const key = JSON.stringify([provider, model]);
  const [result, setResult] = useState<{ key: string; model?: OmpChatModel }>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void call({ op: "bot-model-preview", selection: { provider, model }, botId }).then(reply => {
      if (live) setResult({ key, model: reply?.botModel });
    });
    return () => { live = false; };
  }, [botId, call, enabled, key, model, provider]);
  return { model: result?.key === key ? result.model : undefined, loading: result?.key !== key };
}

export function ModelFields({ value, inherited, change, call, credentials, inline = false, botId }: {
  value: ModelSelection; inherited?: ModelSelection; inline?: boolean; botId?: string;
  change: (patch: Partial<ModelSelection>) => void; call: EngineCall; credentials?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const resolved = useResolvedBotModel(call, value, inherited, botId);
  const automatic = value.provider === "auto";
  const defaultName = inherited ? "Default for bots" : "OMP default";
  const source = automatic ? defaultName : value.model ? inherited ? "Set for this bot" : "Set in Ryoni" : "Provider default";
  const effort = value.thinkingLevel ?? (automatic ? inherited?.thinkingLevel : undefined);
  const displayModel = resolved.model?.name ?? resolved.model?.id ?? (value.model || (automatic ? inherited?.model : undefined)) ?? "";
  const displayProvider = resolved.model?.provider ?? (!automatic ? value.provider : inherited?.provider);
  const picker = <OmpModelPicker call={call} placement="bottom" inline={inline} open={inline || open} setOpen={setOpen} triggerText="Change model"
          model={!automatic ? { provider: value.provider, id: value.model, name: value.model || "Provider default" } : undefined}
          onPick={async ({ provider, id }) => { change({ provider, model: id, thinkingLevel: undefined }); return true; }}
          modelEffort={{ value: value.thinkingLevel, change: async thinkingLevel => { change({ thinkingLevel }); return true; } }}
          defaultLabel={defaultName} defaultAction={`Use ${inherited ? "default for bots" : "OMP default"}`}
          useProviderDefault={provider => change({ provider, model: "", thinkingLevel: undefined })}
          useDefault={() => change({ provider: "auto", model: "", thinkingLevel: undefined })} />;
  return <section className="bot-model-settings" aria-label="Model configuration" data-inline={inline || undefined}>
    <div className="bot-model-card">
      <div className="bot-model-current">
        <span className="bot-model-mark">{displayProvider && displayProvider !== "auto" ? <ProviderMark provider={displayProvider} size={20} /> : <CpuIcon size={20} />}</span>
        <span className="bot-model-now">
          <small>Effective model</small>
          <strong>{displayModel || (resolved.loading ? "Checking available model…" : "Choose a model")}</strong>
          {displayProvider && displayProvider !== "auto" && <span>{providerName(displayProvider)}{resolved.model?.name && resolved.model.name !== resolved.model.id ? ` / ${resolved.model.id}` : ""}</span>}
        </span>
        {!inline && picker}
      </div>
      <dl className="bot-model-facts">
        <div><dt>Selection</dt><dd>{source}</dd></div>
        <div><dt>Reasoning effort</dt><dd>{effort ? effort.charAt(0).toUpperCase() + effort.slice(1) : "Model default"}</dd></div>
      </dl>
    </div>
    <div className="bot-model-context">
      <p>{automatic ? inherited
        ? "This bot follows the default in Settings › Agent credentials. Choose a model here to give this bot its own."
        : "Bots using this default follow the current OMP default model."
        : inherited
          ? "New chats and runs for this bot use this model. You can return to the default from the model picker."
          : "Bots that follow the default use this provider and model for new turns."}</p>
      {credentials && <Button size="xs" variant="ghost-muted" onClick={credentials}><KeyIcon /> Agent credentials</Button>}
    </div>
    {inline && picker}
    {!resolved.loading && !resolved.model && <p className="bot-model-unavailable" role="status">Choose an available model or connect a provider in Agent credentials.</p>}
  </section>;
}

const modes = [
  { id: "read-only", icon: EyeIcon, detail: "Uses Ryoni’s read-only tools, such as storage summaries." },
  { id: "ask", icon: ShieldCheckIcon, detail: "Reads files and prompts before changes or shell commands in bot chats." },
  { id: "full", icon: ShieldWarningIcon, detail: "Use local files, shell commands and authorized connectors and manage schedules without asking each time." },
] as const;

const managerModes = [
  { id: "ask", icon: ShieldCheckIcon, detail: "Review changes to workers, teams, schedules and conversations before they happen." },
  { id: "full", icon: ShieldWarningIcon, detail: "Let Controller hire workers, change their models and access, manage teams, and coordinate chats and schedules without asking each time." },
] as const;

export function PermissionField({ permission, change, manager }: { permission: Permission; change: (permission: Permission) => void; manager?: boolean }) {
  return <fieldset className="bot-access-modes">
    <legend>{manager ? "Controller access" : "Worker access"}</legend>
    {(manager ? managerModes : modes).map(({ id, icon: Icon, detail }) => <label key={id} className="bot-access-mode" data-mode={id}>
      <input type="radio" name="bot-permission" value={id} checked={permission === id} onChange={() => change(id)} />
      <Icon size={18} className="bot-access-icon" /><span><strong>{permissionLabels[id]}</strong><small>{detail}</small></span>
    </label>)}
    <p className="bot-access-note">{manager
      ? "Applies to requests you send to Controller. Workers perform local tasks with their own permissions. Connector grants require approval."
      : "Applies to direct chats and assigned work. Scheduled runs, bot handoffs and connector deliveries use limited tools."}</p>
  </fieldset>;
}
