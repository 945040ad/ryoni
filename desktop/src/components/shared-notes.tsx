import { useCallback, useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import { sharedMemoryLimit, type SharedMemoryRequest, type SharedNotes as Notes } from "../shared-memory-api";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { SettingsSkeleton } from "../ui/skeleton";
import "../harness/harness-settings.css";

const nameOf = (cwd?: string) => cwd ? cwd.split("/").filter(Boolean).at(-1) ?? cwd : "Everywhere";

export function SharedNotes({ call, project }: { call: EngineCall; project?: string }) {
  const [notes, setNotes] = useState<Notes[]>();
  const [scope, setScope] = useState<string | undefined>();
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const request = useCallback(async (action: SharedMemoryRequest) => {
    const reply = await call(action).catch(() => undefined);
    if (reply?.sharedMemory) setNotes(reply.sharedMemory);
    return !!reply?.sharedMemory;
  }, [call]);
  useEffect(() => { void request({ op: "shared-memory" }).then(ok => { if (!ok) setError("Could not read the shared notes."); }); }, [request]);

  const scopes = [undefined, ...new Set([...(project ? [project] : []), ...(notes ?? []).flatMap(note => note.cwd ?? [])])];
  const saved = notes?.find(note => note.cwd === scope)?.text ?? "", value = draft ?? saved, dirty = value.trim() !== saved;
  async function save() {
    setError("");
    if (await request({ op: "shared-memory-save", cwd: scope, text: value })) setDraft(undefined);
    else setError("These notes were not saved. They cannot hold passwords, tokens or keys.");
  }
  if (!notes && !error) return <SettingsGroup><SettingsSkeleton /></SettingsGroup>;
  return <section className="shared-notes" aria-label="Shared notes">
      {scopes.length > 1 && <div className="shared-notes-scope" role="group" aria-label="Notes for">
        {scopes.map(cwd => <Button key={cwd ?? ""} size="sm" variant={cwd === scope ? "secondary" : "ghost-muted"} aria-pressed={cwd === scope} title={cwd} disabled={dirty && cwd !== scope}
          onClick={() => { setScope(cwd); setDraft(undefined); if (notes) setError(""); }}>{nameOf(cwd)}</Button>)}
      </div>}
    <SettingsGroup divided={false}>
      <textarea aria-label={`Shared notes, ${nameOf(scope)}`} value={value} disabled={!notes} maxLength={sharedMemoryLimit} spellCheck
        placeholder={scope ? "- Run the tests with npm test" : "- Keep answers short"} onChange={event => setDraft(event.target.value)} />
      <div className="shared-notes-foot"><span role={error ? "alert" : "status"}>{error || (scope ? `Only for chats in ${nameOf(scope)}` : "For every chat")}</span>
        <span>{dirty && <><Button size="xs" variant="ghost-muted" onClick={() => { setDraft(undefined); setError(""); }}>Discard</Button><Button size="xs" onClick={() => void save()}>Save</Button></>}</span></div>
    </SettingsGroup>
  </section>;
}
