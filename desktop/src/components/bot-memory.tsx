import { BrainIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { appendBotNote, botMemoryLimit, type BotFileDocument } from "../bot-files-api";
import type { EngineCall } from "../engine-api";
import type { Bot } from "../model";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { ChoiceSelect } from "../ui/choice-select";

export function BotMemoryScope({ value, change, immediate }: {
  immediate?: boolean; value: Bot["memoryUse"]; change: (scope: NonNullable<Bot["memoryUse"]>) => void;
}) {
  return <div className="field settings-row bot-memory-scope">
    <span>Include notes in prompts<small>{value === "off" ? "Save notes here without adding them to new prompts."
      : value === "chat" ? "The model receives notes only when you message this bot directly."
      : "The model also receives notes on tasks and scheduled runs."}{immediate && " Changes apply immediately."}</small></span>
    <ChoiceSelect aria-label="Include notes in prompts" value={value ?? "all"}
      onValueChange={value => change(value === "all" || value === "chat" ? value : "off")}>
      <option value="chat">Direct chats only</option>
      <option value="all">Chats and tasks</option>
      <option value="off">Off</option>
    </ChoiceSelect>
  </div>;
}

export function RememberNote({ bot, text, call, close, saved }: {
  bot: Bot; text: string; call: EngineCall; close: () => void; saved: () => void;
}) {
  const [note, setNote] = useState(text.trim());
  const [file, setFile] = useState<BotFileDocument>();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    setError("");
    setFile(undefined);
    void call({ op: "bot-file-read", botId: bot.id, path: "MEMORY.md" }).then(reply => {
      if (!live) return;
      if (reply?.botFile) setFile(reply.botFile);
      else setError(reply?.botFileError ?? "Could not load the current notes.");
    });
    return () => { live = false; };
  }, [bot.id, call, reload]);

  const current = file?.text ?? "";
  const { next, duplicate, over } = appendBotNote(current, note);

  async function save() {
    if (saving || !file || !note.trim() || over || duplicate) return;
    setSaving(true);
    setError("");
    try {
      const reply = await call({ op: "bot-document-save", botId: bot.id, path: "MEMORY.md", revision: file.revision, text: next, expectedMemoryUse: bot.memoryUse ?? "all" });
      if (reply?.botFile) saved();
      else setError(reply?.botFileError ?? "Could not save this note.");
    } finally { setSaving(false); }
  }

  return <Overlay title="Save to bot memory" open close={() => { if (!saving) close(); }} footer={<>
    <Button variant="ghost-muted" size="sm" disabled={saving} onClick={close}>Cancel</Button>
    <Button size="sm" disabled={saving || !file || !note.trim() || over || duplicate} onClick={() => void save()}>
      <BrainIcon />{saving ? "Saving…" : "Save note"}
    </Button>
  </>}>
    <div className="remember-note">
      <div className="remember-owner"><BotPortrait character={characterOf(bot)} /><strong>{bot.name}</strong></div>
      <p>Saved in this bot’s workspace. {bot.memoryUse === "off" ? "Automatic use is off. You can turn it on in Bot settings."
        : bot.memoryUse === "chat" ? "Ryoni includes notes only when you message this bot directly in chat."
        : "Its model receives these notes in future chats and tasks."} Leave out secrets.</p>
      <label className="field"><span>What should {bot.name} remember?</span>
        <textarea aria-label="Memory note" rows={5} autoFocus value={note} readOnly={saving}
          onChange={event => setNote(event.target.value)} placeholder="I prefer a short summary before the details." />
      </label>
      {file && <small role="status" data-warning={over || undefined}>{duplicate ? "Already in memory" : over
        ? `Shorten this note by ${(next.length - botMemoryLimit).toLocaleString()} characters or edit existing notes first.`
        : `${next.length.toLocaleString()} of ${botMemoryLimit.toLocaleString()} characters in memory`}</small>}
      {current.trim() && <details><summary>Existing notes</summary><pre>{current}</pre></details>}
      {error ? <div role="alert">{error} <Button size="xs" variant="outline" onClick={() => setReload(value => value + 1)}>Reload notes</Button></div>
        : !file && <small role="status">Opening memory…</small>}
    </div>
  </Overlay>;
}
