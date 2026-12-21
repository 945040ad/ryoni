import { useCallback, useEffect, useState } from "react";
import { displayOmpTitle, type DeletedChat } from "../chat/chat-api";
import type { EngineCall } from "../engine-api";
import { chatTrashDays } from "../chat/thread-state";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";

const day = 86_400_000;
const name = (row: DeletedChat) => displayOmpTitle(row.title, row.draftPreview);

function remaining(deletedAt: number) {
  const left = Math.max(0, chatTrashDays - Math.floor((Date.now() - deletedAt) / day));
  return `${left} ${left === 1 ? "day" : "days"} left`;
}

export function RecentlyDeleted({ call }: { call: EngineCall }) {
  const [rows, setRows] = useState<DeletedChat[]>();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<DeletedChat>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const read = useCallback(async () => {
    try {
      const reply = await call({ op: "omp-chat-trash" });
      if (!reply?.ompTrash) throw new Error();
      setRows(reply.ompTrash);
      setPicked(current => current.filter(id => reply.ompTrash!.some(row => row.id === id)));
    } catch { setError("Could not read Recently deleted."); }
  }, [call]);
  useEffect(() => { void read(); }, [read]);

  async function restore(ids: string[]) {
    setBusy(true);
    setError("");
    setNotice("");
    let restored = 0, failure = "";
    for (let offset = 0; offset < ids.length; offset += 60) {
      try {
        const reply = await call({ op: "omp-chat-restore", chatIds: ids.slice(offset, offset + 60) });
        if (!reply) throw new Error();
        restored += reply.ompRestored?.length ?? 0;
        failure ||= reply.ompRestoreFailures?.[0]?.reason ?? "";
      } catch { failure ||= "Could not restore every selected chat."; }
    }
    await read();
    if (restored) setNotice(restored === 1 ? "Restored 1 chat." : `Restored ${restored} chats.`);
    if (restored !== ids.length) setError(failure || "Could not restore the selected chats.");
    setBusy(false);
  }

  async function remove(id: string) {
    setBusy(true);
    setError("");
    try {
      const reply = await call({ op: "omp-chat-purge", chatId: id });
      if (!reply || reply.ompTrashError) throw new Error(reply?.ompTrashError || "Could not permanently remove this chat.");
      await read();
      setConfirm(undefined);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not permanently remove this chat."); }
    finally { setBusy(false); }
  }

  function close() {
    if (busy) return;
    setError("");
    if (confirm) setConfirm(undefined);
    else { setOpen(false); setPicked([]); setNotice(""); }
  }

  return <>
    <div className="field settings-row" data-setting="recently-deleted">
      <span>Recently deleted<small>Ryoni keeps a deleted chat for {chatTrashDays} days.</small></span>
      <Button size="sm" variant="outline" onClick={() => { setError(""); void read(); setOpen(true); }}>{rows?.length ? `${rows.length} ${rows.length === 1 ? "chat" : "chats"}` : "Open"}</Button>
    </div>
    {open && <Overlay open aboveSettings close={close} title={confirm ? `${confirm.own ? "Delete" : "Remove"} "${name(confirm)}" for good?` : "Recently deleted"}
      description={confirm ? confirm.own ? "This cannot be undone." : "Ryoni removes its own records. The original file stays. This cannot be undone."
        : "Restore returns chats to your list."}
      footer={confirm ? <>
        <Button key="cancel-purge" size="sm" variant="ghost-muted" autoFocus disabled={busy} onClick={close}>Cancel</Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove(confirm.id)}>
          {busy ? "Working…" : confirm.own ? "Delete now" : "Remove record"}
        </Button>
      </> : rows && rows.length > 1 ? <>
        <Button size="sm" variant="outline" disabled={busy || !picked.length} onClick={() => void restore(picked)}>Restore selected</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void restore(rows.map(row => row.id))}>Restore all</Button>
      </> : undefined}>
      {error && <p role="alert">{error}</p>}
      {!confirm && <>
        <div role="status">{busy ? "Restoring…" : notice}</div>
        {rows?.length ? <ul className="omp-trash">{rows.map(row => <li key={row.id}>
          <label className="omp-trash-label">
            {rows.length > 1 && <input type="checkbox" disabled={busy} checked={picked.includes(row.id)} aria-label={`Select ${name(row)}`}
              onChange={event => setPicked(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))} />}
            <span><strong>{name(row)}</strong><small>{[row.cwd.split("/").filter(Boolean).at(-1),
              row.attention ? "Needs attention" : remaining(row.deletedAt)].filter(Boolean).join(" · ")}</small></span>
          </label>
          <span className="row-actions">
            <Button size="compact" variant="ghost-muted" disabled={busy} onClick={() => void restore([row.id])}>Restore</Button>
            {!row.attention && <Button size="compact" variant="destructive-outline" disabled={busy} onClick={() => { setError(""); setConfirm(row); }}>
              {row.own ? "Delete now" : "Remove record"}
            </Button>}
          </span>
        </li>)}</ul> : !error && <p>{rows ? `Nothing was deleted in the last ${chatTrashDays} days.` : "Reading Recently deleted…"}</p>}
      </>}
    </Overlay>}
  </>;
}
