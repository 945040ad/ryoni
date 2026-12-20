import { ArrowLeftIcon, CalendarDotsIcon, CaretRightIcon, ChatTeardropTextIcon, CpuIcon, PlusIcon } from "@phosphor-icons/react";
import { useRef, useState, type FormEvent } from "react";
import type { EngineCall } from "../engine-api";
import { permissionLabels, type Bot, type ModelSelection, type Permission } from "../model";
import { ChoiceSelect } from "../ui/choice-select";
import { BotPortrait, CharacterPicker, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { BotMemoryScope } from "./bot-memory";
import { nextCharacters } from "../bot-characters";
import { modelLabel } from "../harness/pool-api";
import { ModelFields, OfferRyoniAuto, useResolvedBotModel } from "./model-fields";
import "./bot-editor.css";

type Starter = Pick<Bot, "name" | "character" | "jobTitle" | "purpose" | "instructions"> & { first: string };
const starters: Starter[] = [
  { name: "Sora", character: "rocket", jobTitle: "Code reviewer",
    purpose: "Catch regressions and suggest focused tests for a change.",
    instructions: "Ask for the diff or relevant code. Start with reproducible problems, cite the file and line when known and give a regression test. Distinguish review from tests you actually ran.",
    first: "Review a change with me. Ask for the diff and what I expect it to do." },
  { name: "Kiko", character: "sprout", jobTitle: "Daily planner",
    purpose: "Turn a busy day into a short, realistic plan.",
    instructions: "Ask about hard deadlines, time available and energy. Pick three priorities, make room for breaks and call out what can wait. Confirm before scheduling anything.",
    first: "Help me plan today. Ask me about my priorities and how much time I have." },
  { name: "Haru", character: "magnifier", jobTitle: "Research partner",
    purpose: "Compare options and trace claims back to their sources.",
    instructions: "Clarify the decision and criteria. Use sources supplied or available tools, attribute claims, flag gaps and give a recommendation with tradeoffs. Never invent citations.",
    first: "I need to compare two options. Ask me what they are and what matters most." },
  { name: "Momo", character: "chat", jobTitle: "Writing editor",
    purpose: "Polish a draft while keeping it in your voice.",
    instructions: "Ask for the audience, intent and draft. Preserve the author’s tone and facts. Return one clean revision and briefly explain the most important edit.",
    first: "Help me rewrite a message. Ask who it’s for and what I want them to do." },
  { name: "Ren", character: "book", jobTitle: "Learning coach",
    purpose: "Explain a tricky subject and check what clicked.",
    instructions: "Start from the learner’s current knowledge. Use one worked example and one short exercise at a time. Wait for their attempt before explaining the solution.",
    first: "Let’s learn something together. Ask what I’m studying and what’s confusing me." },
  { name: "Yuki", character: "shield", jobTitle: "Release tester",
    purpose: "Build a test plan around the paths users care about.",
    instructions: "Ask for the release scope and supported environments. Prioritize common journeys and risky changes. Give steps, expected results and stop conditions. Label untested cases.",
    first: "Help me plan a release check. Ask about the biggest change and who it affects." },
];

type Setup = { profile: Bot; first: string };
type Props = { bot: Bot; roster: Bot[]; inherited: ModelSelection; call: EngineCall; firstDraft?: string; scheduling?: boolean; close: () => void; save: (bot: Bot, first: string) => void };

export function NewBotDialog({ bot, roster, inherited, call, firstDraft, scheduling, close, save }: Props) {
  const [roles] = useState(() => {
    const used = new Set(roster.map(characterOf));
    const reserved = new Set(starters.map(role => role.character));
    const available = nextCharacters(roster, Infinity).filter(id => !reserved.has(id));
    return starters.map(role => role.character && used.has(role.character) ? { ...role, character: available.shift() ?? role.character } : role);
  });
  const [selected, setSelected] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Setup>>({});
  const edited = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const leave = () => edited.current ? setConfirm(true) : close();
  const [showModel, setShowModel] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const setup = drafts[selected];
  const draft = setup?.profile ?? bot;
  const character = characterOf(draft);
  const resolved = useResolvedBotModel(call, draft, inherited, undefined, !!setup && !showModel);
  function choose({ first, ...role }: Starter) {
    const key = role.jobTitle || "custom";
    const names = new Set(roster.map(item => item.name.trim().toLowerCase()));
    let name = role.name;
    for (let n = 2; name && names.has(name.toLowerCase()); n++) name = role.name + " " + n;
    if (!drafts[key]) setDrafts({ ...drafts, [key]: { profile: { ...bot, ...role, name }, first: firstDraft ?? first } });
    setSelected(key);
    setShowModel(false);
  }

  function patch(value: Partial<Bot>, first = setup.first) {
    edited.current = true;
    setDrafts({ ...drafts, [selected]: { profile: { ...draft, ...value }, first } });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) { name.current?.focus(); return; }
    save({ ...draft, name: draft.name.trim(), jobTitle: draft.jobTitle?.trim(), purpose: draft.purpose.trim(),
      instructions: draft.instructions.trim(), character }, setup.first.trim());
  }

  if (confirm) return <Overlay open title="Discard this bot setup?" close={() => setConfirm(false)}
    footer={<>
      <Button variant="outline" autoFocus onClick={() => setConfirm(false)}>Keep editing</Button>
      <Button variant="destructive" onClick={close}>Discard changes</Button>
    </>}>
    <p>Closing now will clear the changes you made to these roles.</p>
  </Overlay>;

  if (!setup) return <Overlay open title={scheduling ? "Create a bot for this schedule" : "What could a bot do for you?"} close={leave}
    description={scheduling ? "Choose a role for this task. You’ll review the prompt and timing before anything runs." : firstDraft ? "Choose a role for this discussion. Your excerpt will open as an editable draft." :
      "Start with a role or create your own. Each bot gets its own workspace and memory."}>
    <div className="bot-starters">
      {roles.map(starter => <button type="button" key={starter.name} onClick={() => choose(starter)} aria-label={starter.jobTitle}>
        <BotPortrait character={starter.character!} />
        <span><strong>{starter.jobTitle}</strong><small>{starter.purpose}</small></span><CaretRightIcon />
      </button>)}
      <button className="bot-blank" type="button" onClick={() => choose({ ...bot, first: "" })}><PlusIcon /> Start from scratch</button>
    </div>
  </Overlay>;

  return <Overlay open title="Make this bot yours" close={leave}
    description="You can change these settings at any time." footer={<>
      <Button size="sm" variant="ghost-muted" onClick={() => setSelected("")}><ArrowLeftIcon /> Roles</Button>
      <Button size="sm" type="submit" form="new-worker-form" disabled={!draft.name.trim()}>
        {scheduling ? <><CalendarDotsIcon /> Create bot and continue</> : <><ChatTeardropTextIcon /> Create and open chat</>}
      </Button>
    </>}>
    <form id="new-worker-form" className="create-bot-form" onSubmit={submit}>
      <div className="create-bot-layout">
        <div className="create-bot-details">
          <div className="field-pair">
            <label className="field"><span>Name</span><input ref={name} name="name" autoFocus required maxLength={80}
              value={draft.name} onChange={event => patch({ name: event.target.value })} placeholder="Rin" /></label>
            <label className="field"><span>Role</span><input name="jobTitle" maxLength={60}
              value={draft.jobTitle ?? ""} onChange={event => patch({ jobTitle: event.target.value })} placeholder="Release reviewer" /></label>
          </div>
          <label className="field"><span>Purpose</span><textarea name="purpose" rows={2} maxLength={600}
            value={draft.purpose} onChange={event => patch({ purpose: event.target.value })} placeholder="What should this bot help with?" /></label>
          <label className="field"><span>Instructions</span><textarea name="instructions" rows={4} maxLength={12000}
            value={draft.instructions} onChange={event => patch({ instructions: event.target.value })} placeholder="How should this bot approach its work?" /></label>
          <div className="field"><span>Access</span>
            <ChoiceSelect compact aria-label="Worker access" value={draft.permission} onValueChange={permission => patch({ permission: permission as Permission })}>
              {Object.entries(permissionLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </ChoiceSelect>
            <small data-warning={draft.permission === "full" || undefined}>{draft.permission === "full" ? "Can change files and run commands without asking."
              : draft.permission === "ask" ? "Asks before changing files or running commands." : "Starts with read-only tools. No shell commands or file changes."}</small>
          </div>
        </div>
        <div className="create-bot-look">
          <div className="create-bot-preview"><BotPortrait character={character} animate /><span>{draft.name || "New bot"}</span></div>
          <CharacterPicker value={character} choose={choice => patch({ character: choice })} />
        </div>
      </div>
      {!scheduling && <label className="field"><span>First message <small>Optional</small></span><textarea name="first" rows={firstDraft ? 4 : 2} maxLength={12000}
        value={setup.first} onChange={event => patch({}, event.target.value)} placeholder="What would you like to do first?" />
        <small>Opens as a draft. You decide when to send it.</small></label>}
      <div className="create-bot-model">
        <div><CpuIcon size={15} /><span>Model</span><small>{resolved.model?.name || modelLabel(draft.provider, resolved.model?.id ?? draft.model) ||
          (resolved.loading ? "Checking available models…" : "Choose a model before sending")}</small>
          <Button size="xs" variant="ghost-muted" aria-expanded={showModel} onClick={() => setShowModel(value => !value)}>{showModel ? "Done" : "Change"}</Button></div>
        <BotMemoryScope value={draft.memoryUse} change={memoryUse => patch({ memoryUse })} />
        {!showModel && draft.provider === "auto" && !resolved.loading && !resolved.model && <OfferRyoniAuto call={call} choose={patch} />}
        {showModel && <ModelFields value={draft} change={patch} call={call} inherited={inherited} />}
      </div>
    </form>
  </Overlay>;
}
