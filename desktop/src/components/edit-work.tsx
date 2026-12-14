import { useState, type FormEvent } from "react";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { cadences, weekdays, type Bot, type Cadence, type Routine, type Task } from "../model";
import { scheduleError } from "../lib/automation-timing";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { Textarea } from "../ui/textarea";

export function TaskEditor({ task, bots, close, save }: { task: Task; bots: Bot[]; close: () => void; save: (task: Task, start: boolean) => void }) {
  const [draft, setDraft] = useState(task);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.botId) return;
    save({ ...draft, title: draft.title.trim(), detail: draft.detail.trim() }, (event.nativeEvent as SubmitEvent).submitter?.dataset.start === "true");
  }

  return (
    <Overlay title="New task" open close={close} footer={
      <>
        <Button form="task-editor" type="submit" variant="outline" disabled={!draft.title.trim()}>Add to Planned</Button>
        <Button form="task-editor" type="submit" data-start="true" disabled={!draft.title.trim() || bots.find(bot => bot.id === draft.botId)?.paused}>Create and run</Button>
      </>
    }>
      <form id="task-editor" className="settings-fields" onSubmit={submit}>
        <label className="field"><span>Title</span>
          <input autoFocus required maxLength={100} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
        </label>
        <label className="field"><span>Instructions</span>
          <Textarea rows={4} aria-label="Instructions" placeholder="What should the bot do? Say what a good result looks like." value={draft.detail} onChange={event => setDraft({ ...draft, detail: event.target.value })} />
        </label>
        <label className="field"><span>Assign to</span>
          <ChoiceSelect aria-label="Assign to" value={draft.botId} onValueChange={botId => setDraft({ ...draft, botId, threadId: undefined, messageId: undefined })}>
            {bots.map(bot => <option value={bot.id} key={bot.id}>{bot.name}{bot.paused ? " (paused)" : ""}</option>)}
          </ChoiceSelect>
        </label>
      </form>
    </Overlay>
  );
}

export function RoutineEditor({ routine, tasks, owners, existing, close, save, remove }: {
  routine: Routine; tasks: Task[]; owners?: Bot[]; existing: boolean; close: () => void;
  save: (routine: Routine, title?: string, prompt?: string) => Promise<boolean>; remove: () => void;
}) {
  const [draft, setDraft] = useState(routine);
  const [title, setTitle] = useState(() => tasks.find(task => task.id === routine.taskId)?.title ?? "");
  const [prompt, setPrompt] = useState(() => tasks.find(task => task.id === routine.taskId)?.detail ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ownerTasks = owners ? tasks.filter(task => task.botId === draft.botId) : tasks;
  const selected = ownerTasks.find(task => task.id === draft.taskId);
  const editablePrompt = !selected || selected.action !== "storage-review";
  const expression = draft.cadence === "Cron" || draft.cadence === "RRULE";
  const update = (patch: Partial<Routine>) => setDraft(value => ({ ...value, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.botId) { setError("Choose a bot for this automation."); return; }
    const invalid = scheduleError(draft);
    if (invalid) { setError(invalid); return; }
    setSaving(true);
    setError("");
    try {
      if (!await save(draft, editablePrompt ? title : undefined, editablePrompt ? prompt : undefined)) setError("Could not save this automation.");
    } finally { setSaving(false); }
  }

  return (
    <Overlay title={existing ? "Edit automation" : "New automation"} open close={close} footer={
      <>
        <Button variant="ghost-muted" className="mr-auto" onClick={close}><ArrowLeftIcon /> Back</Button>
        {existing && <Button variant="ghost-destructive" onClick={remove}>Delete automation</Button>}
        <Button form="routine-editor" type="submit" disabled={saving || !draft.botId || (editablePrompt && (!title.trim() || !prompt.trim()))}>Save automation</Button>
      </>
    }>
      <form id="routine-editor" className="settings-fields" onSubmit={submit}>
        {owners && <label className="field"><span>Assigned bot</span>
          <ChoiceSelect aria-label="Assigned bot" value={draft.botId} onValueChange={botId => {
            update({ botId, taskId: "" });
            if (selected) { setTitle(""); setPrompt(""); }
          }}>
            <option value="" disabled>Choose a bot</option>
            {owners.map(owner => <option value={owner.id} key={owner.id}>{owner.name}</option>)}
          </ChoiceSelect>
        </label>}
        {!!ownerTasks.length && <label className="field"><span>Task</span>
          <ChoiceSelect aria-label="Task" value={draft.taskId} onValueChange={selectedValue => {
            const task = ownerTasks.find(item => item.id === selectedValue);
            update({ taskId: task?.id ?? "" }); setTitle(task?.title ?? ""); setPrompt(task?.detail ?? "");
          }}>
            <option value="">New bot prompt</option>
            {ownerTasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
          </ChoiceSelect>
        </label>}
        {editablePrompt && <>
          <label className="field"><span>Name</span><input autoFocus required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <label className="field"><span>Prompt</span><Textarea required rows={3} maxLength={12000} value={prompt} onChange={event => setPrompt(event.target.value)} /></label>
        </>}
        <div className="field-pair">
          <label className="field"><span>Repeat</span>
            <ChoiceSelect aria-label="Repeat" value={draft.cadence} onValueChange={selectedValue => update({ cadence: selectedValue as Cadence })}>
              {cadences.map(cadence => <option key={cadence}>{cadence}</option>)}
            </ChoiceSelect>
          </label>
          {draft.cadence !== "Hourly" && !expression && <label className="field"><span>Time</span>
            <input type="time" required value={draft.time} onChange={event => update({ time: event.target.value })} />
          </label>}
        </div>
        {expression && <label className="field"><span>{draft.cadence === "Cron" ? "Cron expression" : "Recurrence rule"}</span>
          <input required maxLength={240} spellCheck={false} placeholder={draft.cadence === "Cron" ? "0 9 * * 1-5" : "FREQ=DAILY;BYHOUR=9;BYMINUTE=0"}
            value={draft.expression ?? ""} onChange={event => update({ expression: event.target.value })} />
        </label>}
        {draft.cadence === "Weekly" && <label className="field"><span>Day</span>
          <ChoiceSelect aria-label="Day" value={draft.day} onValueChange={selectedValue => update({ day: selectedValue })}>
            {weekdays.map(day => <option key={day}>{day}</option>)}
          </ChoiceSelect>
        </label>}
        <div className="field-pair">
          <label className="field"><span>Start date</span>
            <input type="date" required={draft.cadence === "Once" || draft.cadence === "RRULE"} value={draft.startsOn ?? ""} onChange={event => update({ startsOn: event.target.value || undefined })} />
          </label>
          <label className="field"><span>Results</span><ChoiceSelect aria-label="Results" value={draft.destination ?? "thread"}
            onValueChange={selectedValue => update({ destination: selectedValue === "new" ? "new" : "thread" })}>
            <option value="thread">Task conversation or bot Home Chat</option><option value="new">New conversation for each run</option>
          </ChoiceSelect></label>
        </div>
        <label className="check-field"><input type="checkbox" checked={draft.paused} onChange={event => update({ paused: event.target.checked })} /> Save as paused</label>
        {error && <small role="alert">{error}</small>}
      </form>
    </Overlay>
  );
}
