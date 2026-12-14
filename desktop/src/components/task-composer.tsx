import { ArrowUpIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { controllerBotId, type Workspace } from "../model";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";

// Kept while the app is open, so a look at another page does not lose a half-written task.
const draft = { text: "", botId: "", project: "" };
/** Fills the next composer that opens. */
export function draftTask(text: string, botId = "") { draft.text = text; draft.botId = botId; }

export function TaskComposer({ workspace, call, made, focus, botId: chosen }: {
  workspace: Workspace; call: EngineCall; made: (taskId: string) => void; focus?: boolean;
  /** The bot the owner has selected on the page around it. */
  botId?: string;
}) {
  const [value, setValue] = useState(() => ({ ...draft, ...(chosen !== undefined && { botId: chosen }) }));
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const bots = workspace.bots.filter(bot => bot.id !== controllerBotId);
  const projects = workspace.ompProjects?.filter(path => !workspace.hiddenOmpProjects?.includes(path)) ?? [];
  const botId = bots.some(bot => bot.id === value.botId) ? value.botId : "";
  const set = (change: Partial<typeof draft>) => setValue(old => Object.assign(draft, { ...old, ...change }));
  useEffect(() => { if (focus) input.current?.focus(); }, [focus]);

  async function submit() {
    if (!value.text.trim() || pending) return;
    setPending(true);
    const reply = await call({ op: "task-create", text: value.text, botId: botId || undefined, project: value.project || undefined });
    setPending(false);
    if (!reply?.taskId) return;
    setValue({ ...Object.assign(draft, { text: "" }) });
    made(reply.taskId);
  }

  return <form className="task-composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <textarea ref={input} rows={1} aria-label="New task" placeholder="Describe a task" maxLength={24_000} value={value.text} onChange={event => set({ text: event.target.value })}
      onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
    <div>
      <ChoiceSelect compact aria-label="Who does it" value={botId} onValueChange={id => set({ botId: id })}>
        <option value="">Controller decides</option>
        {bots.map(bot => <option key={bot.id} value={bot.id} data-detail={bot.paused ? "Paused" : bot.jobTitle}>{bot.name}</option>)}
      </ChoiceSelect>
      {!!projects.length && <ChoiceSelect compact aria-label="Project" value={value.project} onValueChange={project => set({ project })}>
        <option value="">No project</option>
        {projects.map(path => <option key={path} value={path}>{path.split("/").at(-1)}</option>)}
      </ChoiceSelect>}
      <Button type="submit" size="icon-sm-pill" aria-label="Hand over" title="Hand over" disabled={pending || !value.text.trim()}>{pending ? <CircleNotchIcon className="animate-spin" /> : <ArrowUpIcon weight="bold" />}</Button>
    </div>
  </form>;
}
