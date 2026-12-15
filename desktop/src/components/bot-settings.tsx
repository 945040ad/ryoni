import {
  RobotIcon as BotIcon, BrainIcon as Brain, CpuIcon as Cpu, CopyIcon as Copy,
  FileTextIcon as FileText, PaletteIcon, TerminalWindowIcon, ShieldCheckIcon as ShieldCheck, CalendarDotsIcon, PlusIcon, PlugIcon,
} from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import type { EngineCall } from "../engine-api";
import { botAccess, controllerBotId, capabilityLabels, icons, permissionLabels, routineLabel, type Bot, type Capability, type ModelSelection, type Routine, type Task } from "../model";
import { iconSet } from "../ui/avatar";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { TabsContent } from "../ui/tabs";
import { SettingsPage, type SettingsDestination } from "./settings-page";
import { Textarea } from "../ui/textarea";
import { ModelFields, PermissionField } from "./model-fields";
import { ConfirmBotRemoval } from "./confirm-bot-removal";
import type { UserTimer } from "../bot-automation-api";
import { BotConnectors } from "./bot-connectors";
import { BotTimerRow } from "./bot-timer";
import { BotInstructionPane } from "./bot-instruction-pane";
import { BotPortrait, CharacterPicker, characterOf } from "../ui/bot-portrait";
import "./bot-editor.css";

const sections: SettingsDestination[] = [
  { id: "profile", label: "Profile", icon: BotIcon, heading: "Bot profile", keywords: "name purpose icon duplicate delete" },
  { id: "appearance", label: "Appearance", icon: PaletteIcon, keywords: "pet yokai ghost portrait character icon" },
  { id: "instructions", label: "Instructions", icon: FileText, group: "Context", keywords: "soul effective prompt role" },
  { id: "system", label: "System prompt", icon: TerminalWindowIcon, group: "Context", keywords: "system runtime prompt" },
  { id: "memory", label: "Memory", icon: Brain, group: "Context" },
  { id: "model", label: "Model", icon: Cpu, group: "Agent", keywords: "runtime provider harness" },
  { id: "access", label: "Access", icon: ShieldCheck, group: "Agent", keywords: "permission capabilities system knowledge" },
  { id: "connectors", label: "Connectors", icon: PlugIcon, group: "Agent", keywords: "webhook slack linear github events" },
  { id: "automations", label: "Automations", icon: CalendarDotsIcon, group: "Agent", heading: "Automations", keywords: "schedule calendar cron timer" },
];

export function BotSettingsPanel({ bot, initialTab = "profile", close, save, duplicate, remove, call, openThread, automations, inherited, credentials, workspaceConnectors }: {
  bot: Bot;
  initialTab?: string;
  close: () => void;
  save: (bot: Bot) => void;
  duplicate: () => void;
  remove: () => void;
  inherited: ModelSelection;
  credentials: () => void;
  workspaceConnectors: () => void;
  call: EngineCall;
  openThread: (id: string) => void;
  automations?: { routines: Routine[]; tasks: Task[]; timer?: UserTimer; pending: boolean; changeTimer: (active: boolean) => void;
    add: () => void; edit: (routine: Routine) => void };
}) {
  const [draft, setDraft] = useState(bot);
  const [tab, setTab] = useState(initialTab);
  const [nameError, setNameError] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(bot);
  const update = (patch: Partial<Bot>) => setDraft(value => ({ ...value, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    if (!draft.name.trim()) {
      setNameError(true);
      setTab("profile");
      return;
    }
    save({
      ...draft, name: draft.name.trim(), jobTitle: draft.jobTitle?.trim(), purpose: draft.purpose.trim(), model: draft.model.trim(),
    });
  }

  function toggleCapability(capability: Capability) {
    update({ capabilities: draft.capabilities.includes(capability)
      ? draft.capabilities.filter(item => item !== capability) : [...draft.capabilities, capability] });
  }

  return (
    <SettingsPage title="Bot settings" bot scope={tab === "profile" ? undefined : bot.name} sections={sections} selected={tab} change={setTab} close={close} formId="bot-settings-form" submit={submit} actions={
        dirty && <Button type="submit" form="bot-settings-form" size="sm">Save changes</Button>
      }>
      <TabsContent value="profile" className="settings-fields">
        <div className="bot-profile-overview"><BotPortrait character={characterOf(draft)} icon={draft.icon} animate />
          <span><strong>{draft.name || bot.name}</strong><small>{draft.id === controllerBotId ? "Manager · reports to you" : draft.jobTitle || "Worker · reports to Controller"}</small></span>
          <Button type="button" variant="ghost-muted" size="xs" onClick={() => setTab("appearance")}><PaletteIcon /> Appearance</Button>
        </div>
        <div className="bot-profile-grid">
          <label className="field"><span>Name</span>
            <input value={draft.name} aria-invalid={nameError} maxLength={80}
              onChange={event => { update({ name: event.target.value }); setNameError(false); }} />
            {nameError && <small role="alert">Enter a bot name.</small>}
          </label>
          {bot.id !== controllerBotId && <label className="field"><span>Job title</span>
            <input value={draft.jobTitle ?? ""} maxLength={60} placeholder="Storage specialist" onChange={event => update({ jobTitle: event.target.value })} />
          </label>}
        </div>
        <label className="field"><span>Purpose</span>
          <Textarea rows={3} maxLength={600} aria-label="Purpose" value={draft.purpose}
            onChange={event => update({ purpose: event.target.value })} />
        </label>
        <div className="settings-row profile-controls">
          <Button type="button" variant="outline" size="sm" onClick={() => setTab("access")}><ShieldCheck />{permissionLabels[botAccess(draft)]}</Button>
          <Button type="button" variant="outline" size="sm" onClick={duplicate}><Copy /> Duplicate bot</Button>
          {bot.id !== controllerBotId && <ConfirmBotRemoval remove={remove} />}
        </div>
      </TabsContent>
      <TabsContent value="appearance" className="settings-fields">
        <div className="bot-profile-appearance">
          <div className="bot-profile-overview"><BotPortrait character={characterOf(draft)} icon={draft.icon} animate /><strong>{draft.name || bot.name}</strong></div>
          <CharacterPicker value={characterOf(draft)} choose={character => update({ character })} />
          <fieldset className="field"><legend>Icon badge</legend>
            <div className="icon-grid">{icons.map(icon => {
              const Glyph = iconSet[icon];
              return <Button key={icon} variant={draft.icon === icon ? "secondary" : "ghost-muted"} size="icon-sm"
                title={icon} aria-label={`Icon: ${icon}`} aria-pressed={draft.icon === icon} onClick={() => update({ icon })}><Glyph /></Button>;
            })}</div>
          </fieldset>
        </div>
      </TabsContent>
      <TabsContent value="connectors" className="settings-fields">
        <BotConnectors botId={bot.id} call={call} openThread={openThread} workspaceConnectors={workspaceConnectors} />
      </TabsContent>
      {automations && <TabsContent value="automations" className="settings-fields">
        {!!(automations.timer || automations.routines.length) && <SettingsGroup>
          {automations.timer && <BotTimerRow timer={automations.timer} pending={automations.pending} change={automations.changeTimer} />}
          {automations.routines.map(routine => <div className="settings-row field" key={routine.id}>
            <span>{automations.tasks.find(task => task.id === routine.taskId)?.title ?? "Automation"}<small>{routineLabel(routine)}{routine.paused ? " · Paused" : ""}</small></span>
            <Button type="button" variant="ghost-muted" size="compact" onClick={() => automations.edit(routine)}>{routine.goalId ? "Open goal" : "Edit"}</Button>
          </div>)}
        </SettingsGroup>}
        <div><Button type="button" variant="outline" size="compact" onClick={automations.add}><PlusIcon /> New automation</Button></div>
      </TabsContent>}
      <TabsContent value="instructions" className="settings-fields" forceMount hidden={tab !== "instructions"}>
        <BotInstructionPane botId={bot.id} document="SOUL.md" title="Bot instructions" call={call} effective visible={tab === "instructions"} />
      </TabsContent>
      <TabsContent value="system" className="settings-fields" forceMount hidden={tab !== "system"}>
        <BotInstructionPane botId={bot.id} document="SYSTEM.md" title="Custom system prompt" call={call} />
      </TabsContent>
      <TabsContent value="model" className="settings-fields">
        <ModelFields value={draft} change={update} call={call} inherited={inherited} credentials={credentials} inline botId={bot.id} />
      </TabsContent>
      <TabsContent value="access" className="settings-fields">
        <PermissionField manager={bot.id === controllerBotId} permission={botAccess(draft)} change={permission => update({ permission })} />
        {bot.id !== controllerBotId && <fieldset className="field">
          <legend>System capabilities</legend>
          <div className="settings-list">
            {(Object.entries(capabilityLabels) as [Capability, string][]).map(([key,label]) =>
              <label key={key}><span>{label}</span><input type="checkbox" checked={draft.capabilities.includes(key)} onChange={() => toggleCapability(key)} /></label>)}
          </div>
        </fieldset>}
      </TabsContent>
      <TabsContent value="memory" className="settings-fields" forceMount hidden={tab !== "memory"}>
        <BotInstructionPane botId={bot.id} document="MEMORY.md" title="Bot memory" call={call} />
      </TabsContent>
    </SettingsPage>
  );
}
