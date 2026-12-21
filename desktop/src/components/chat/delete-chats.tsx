import { Button } from "../../ui/button";
import { Overlay } from "../../ui/overlay";
import { displayOmpTitle, type OmpChat } from "../../chat/chat-api";
import { chatTrashDays } from "../../chat/thread-state";

export const chatIsRyoniOwn = (chat: OmpChat) => chat.own === true;

export function DeleteChats({ chats, busy, close, confirm, returnFocus }: {
  chats: OmpChat[]; busy: boolean; close: () => void; confirm: () => void; returnFocus: () => HTMLElement | undefined;
}) {
  const one = chats.length === 1 ? chats[0] : undefined;
  const title = one && displayOmpTitle(one.title);
  const own = chats.filter(chatIsRyoniOwn).length, foreign = chats.length - own;
  const count = `${own} ${own === 1 ? "chat" : "chats"}`;
  const heading = one ? own ? `Delete “${title}”?` : `Remove “${title}” from Ryoni?`
    : own ? `Delete ${count}${foreign ? ` and remove ${foreign} from Ryoni` : ""}?` : `Remove ${foreign} chats from Ryoni?`;
  const kept = one && (!one.harness || one.harness === "omp") ? "Its file stays where OMP keeps it."
    : one ? "Its file stays where it is." : foreign === 1 ? "The removed chat keeps its file." : "The removed chats keep their files.";
  const notice = `Ryoni keeps ${one ? "it" : "them"} in Recently deleted for ${chatTrashDays} days.`;
  return <Overlay open close={close} title={heading} returnFocus={returnFocus}
    description={[notice, foreign ? kept : ""].filter(Boolean).join(" ")}
    footer={<>
      <Button size="sm" variant="ghost-muted" data-initial-focus="" disabled={busy} onClick={close}>Cancel</Button>
      <Button size="sm" variant={own ? "destructive" : "outline"} disabled={busy} onClick={confirm}>
        {busy ? own ? foreign ? "Deleting and removing…" : "Deleting…" : "Removing…" : own ? foreign ? "Delete and remove" : "Delete" : "Remove"}
      </Button>
    </>}>
    {!one && <ul className="omp-delete-chats">{chats.map(chat => <li key={chat.id}>
      <span>{displayOmpTitle(chat.title)}</span>
      {!chatIsRyoniOwn(chat) && <small>File stays</small>}
    </li>)}</ul>}
  </Overlay>;
}
