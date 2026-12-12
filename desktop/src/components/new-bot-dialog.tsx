import { CpuIcon } from "@phosphor-icons/react";
import { useRef, useState, type FormEvent } from "react";
import type { EngineCall } from "../engine-api";
import { newBot, permissionLabels, type Bot, type ModelSelection, type Permission } from "../model";
import { ChoiceSelect } from "../ui/choice-select";
import { BotPortrait, CharacterPicker, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { ModelFields } from "./model-fields";
import "./bot-editor.css";

export function NewBotDialog({ bot, inherited, call, close, save }: { bot: Bot; inherited: ModelSelection; call: EngineCall; close: () => void; save: (bot: Bot) => void }) {
  const [draft, setDraft] = useState(() => ({ ...newBot(), ...bot }));
  const [showModel, setShowModel] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const patch = (value: Partial<Bot>) => setDraft(previous => ({ ...previous, ...value }));
  const character = characterOf(draft);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) { name.current?.focus(); return; }
    save({ ...draft, name: draft.name.trim(), jobTitle: draft.jobTitle?.trim(), purpose: draft.purpose.trim(),
      instructions: draft.instructions.trim(), character });
  }
  return <Overlay open title="Create a worker" close={close} footer={<>
    <Button size="sm" variant="ghost-muted" onClick={close}>Cancel</Button>
    <Button size="sm" type="submit" form="new-worker-form" disabled={!draft.name.trim()}>Create worker</Button>
  </>}>
    <form id="new-worker-form" className="create-bot-form" onSubmit={submit}>
      <div className="create-bot-layout">
        <div className="create-bot-details">
          <label className="field"><span>Name</span><input ref={name} name="name" autoFocus required maxLength={80}
            value={draft.name} onChange={event => patch({ name: event.target.value })} placeholder="Release scout" /></label>
          <label className="field"><span>Job title <small>Optional</small></span><input name="jobTitle" maxLength={60}
            value={draft.jobTitle ?? ""} onChange={event => patch({ jobTitle: event.target.value })} placeholder="Release reviewer" /></label>
          <label className="field"><span>Purpose</span><textarea name="purpose" rows={3} maxLength={600}
            value={draft.purpose} onChange={event => patch({ purpose: event.target.value })} placeholder="Review release notes and point out missing changes." /></label>
          <div className="field"><span>Worker access</span>
            <ChoiceSelect compact aria-label="Worker access" value={draft.permission} onValueChange={permission => patch({ permission: permission as Permission })}>
              {Object.entries(permissionLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </ChoiceSelect>
            {draft.permission === "full" && <small>Can change files and run commands without asking.</small>}
          </div>
          <details className="create-bot-instructions">
            <summary>Initial instructions</summary>
            <label className="field"><span className="sr-only">Initial instructions</span><textarea rows={3} maxLength={12000}
              value={draft.instructions} onChange={event => patch({ instructions: event.target.value })} placeholder="Write Markdown instructions for the worker." /></label>
          </details>
        </div>
        <div className="create-bot-look">
          <div className="create-bot-preview"><BotPortrait character={character} animate /><span>{draft.name || "New worker"}</span></div>
          <CharacterPicker value={character} choose={choice => patch({ character: choice })} />
        </div>
      </div>
      <div className="create-bot-model">
        <div><CpuIcon size={15} /><span>Model</span><small>{draft.provider === "auto" ? inherited.model || "Default for bots" : draft.model || draft.provider}</small>
          <Button size="xs" variant="ghost-muted" aria-expanded={showModel} onClick={() => setShowModel(value => !value)}>{showModel ? "Done" : "Change"}</Button></div>
        {showModel && <ModelFields value={draft} change={patch} call={call} inherited={inherited} />}
      </div>
    </form>
  </Overlay>;
}
