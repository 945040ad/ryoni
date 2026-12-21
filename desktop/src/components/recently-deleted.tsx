import { useCallback, useEffect, useState } from "react";
import type { DeletedChat } from "../chat/chat-api";
import type { EngineCall } from "../engine-api";
import { chatTrashDays } from "../chat/thread-state";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";

const day = 86_400_000;

function remaining(deletedAt: number) {
  const left = Math.max(0, chatTrashDays - Math.floor((Date.now() - deletedAt) / day));
  return `${left} ${left === 1 ? "day" : "days"} left`;
}

/** The row and the short list under Settings › Chat. Ryoni holds a deleted chat for a month. */
export function RecentlyDeleted({ call }: { call: EngineCall }) {
  const [rows, setRows] = useState<DeletedChat[]>();
  const [open, setOpen] = useState(false);
  const read = useCallback(() => {
    void call({ op: "omp-chat-trash" }).then(reply => setRows(reply?.ompTrash ?? []), () => setRows([]));
  }, [call]);
  useEffect(read, [read]);

  async function restore(id: string) {
    await call({ op: "omp-chat-restore", chatIds: [id] });
    read();
  }

  async function remove(id: string) {
    await call({ op: "omp-chat-purge", chatId: id });
    read();
  }

  return <>
    <div className="field settings-row" data-setting="recently-deleted">
      <span>Recently deleted<small>Ryoni keeps a deleted chat for {chatTrashDays} days.</small></span>
      <Button size="sm" variant="outline" onClick={() => { read(); setOpen(true); }}>{rows?.length ? `${rows.length} ${rows.length === 1 ? "chat" : "chats"}` : "Open"}</Button>
    </div>
    {open && <Overlay open close={() => setOpen(false)} title="Recently deleted"
      description="Restore puts a chat back in your list. Delete now removes what Ryoni kept for it.">
      {rows?.length ? <ul className="omp-trash">{rows.map(row => <li key={row.id}>
        <span><strong>{row.title}</strong><small>{remaining(row.deletedAt)}</small></span>
        <span className="row-actions">
          <Button size="compact" variant="ghost-muted" onClick={() => void restore(row.id)}>Restore</Button>
          <Button size="compact" variant="destructive-outline" onClick={() => void remove(row.id)}>Delete now</Button>
        </span>
      </li>)}</ul> : <p>Nothing was deleted in the last {chatTrashDays} days.</p>}
    </Overlay>}
  </>;
}
