import { ArrowUpIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { chatMessageLimit, controllerBotId, type Workspace } from "../model";
import { environmentStorageKey } from "../ssh-environment-api";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { Overlay } from "../ui/overlay";
import { DraftWarning } from "./composer-comfort";

// Keep the board, each worker on the map and each message separate while Ryoni is open.
type Draft = { text: string; botId: string; project: string };
const drafts = new Map<string, Draft>();

export function TaskComposer({ workspace, call, made, focus, botId: chosen, source }: {
  workspace: Workspace; call: EngineCall; made: (taskId: string) => void; focus?: boolean;
  botId?: string;
  source?: { chat: string; id: string; text: string; close: () => void };
}) {
  const key = environmentStorageKey(source ? `message:${source.chat}:${source.id}` : chosen === undefined ? "board" : `map:${chosen}`);
  const [value, setValue] = useState(() => drafts.get(key) ?? {
    text: source?.text ?? "", botId: chosen && chosen !== controllerBotId ? chosen : "", project: "",
  });
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const bots = workspace.bots.filter(bot => bot.id !== controllerBotId);
  const projects = workspace.ompProjects?.filter(path => !workspace.hiddenOmpProjects?.includes(path)) ?? [];
  const owner = bots.find(bot => bot.id === value.botId);
  const missingBot = !!value.botId && !owner;
  const missingProject = !!value.project && !projects.includes(value.project);
  const ready = !!value.text.trim() && value.text.length <= chatMessageLimit && !pending && !missingBot && !missingProject;
  function set(change: Partial<Draft>) {
    const next = { ...value, ...change };
    drafts.set(key, next);
    setValue(next);
  }
  useEffect(() => { if (focus) input.current?.focus(); }, [focus]);

  async function submit() {
    if (!ready) return;
    setPending(true);
    try {
      const reply = await call({ op: "task-create", text: value.text, botId: value.botId || undefined,
        project: value.project || undefined, sourceChat: source?.chat });
      if (!reply?.taskId) return;
      if (drafts.get(key) === value) drafts.delete(key);
      setValue({ ...value, text: "" });
      made(reply.taskId);
    } finally { setPending(false); }
  }

  const form = <form className="task-composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <textarea ref={input} rows={source ? 4 : 1} aria-label="New task" disabled={pending} placeholder="Describe a task" value={value.text} onChange={event => set({ text: event.target.value })}
      onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
    <DraftWarning text={value.text} />
    {missingBot && <p role="alert">This bot is unavailable. Choose who should take the task.</p>}
    {owner?.paused && <p role="status">This task will wait until you resume {owner.name}.</p>}
    {missingProject && <p role="alert">Choose another project or select No project.</p>}
    <div>
      <ChoiceSelect compact disabled={pending} aria-label="Who does it" value={value.botId} onValueChange={id => set({ botId: id })}>
        {missingBot && <option value={value.botId} disabled>Unavailable bot</option>}
        <option value="">Controller decides</option>
        {bots.map(bot => <option key={bot.id} value={bot.id} data-detail={bot.paused ? "Paused" : bot.jobTitle}>{bot.name}</option>)}
      </ChoiceSelect>
      {(!!projects.length || missingProject) && <ChoiceSelect compact disabled={pending} aria-label="Project" value={value.project} onValueChange={project => set({ project })}>
        {missingProject && <option value={value.project} disabled>Unavailable project</option>}
        <option value="">No project</option>
        {projects.map(path => <option key={path} value={path}>{path.split("/").at(-1)}</option>)}
      </ChoiceSelect>}
      {source ? <Button type="submit" size="sm" disabled={!ready}>{pending ? "Assigning…" : "Assign task"}</Button>
        : <Button type="submit" size="icon-sm-pill" aria-label="Hand over" title="Hand over" disabled={!ready}>{pending ? <CircleNotchIcon className="animate-spin" /> : <ArrowUpIcon weight="bold" />}</Button>}
    </div>
  </form>;
  if (!source) return form;
  return <Overlay title="Create task from message" open close={() => { if (!pending) source.close(); }}
    description="Review the brief and choose who will do it. Attachments stay in this chat. Controller checks the result.">
    {form}
  </Overlay>;
}
