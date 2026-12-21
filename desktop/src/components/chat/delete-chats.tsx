import { Button } from "../../ui/button";
import { Overlay } from "../../ui/overlay";
import { harnessNames } from "../../harness/harness-api";
import { displayOmpTitle, type OmpChat } from "../../chat/chat-api";

/** A chat Ryoni wrote is Ryoni's data. One another agent wrote keeps its file. */
export const chatIsRyoniOwn = (chat: OmpChat) => !!chat.harness && chat.harness !== "omp";

const keptBy = (chat: OmpChat) => harnessNames[chat.harness ?? "omp"];

function note(chats: OmpChat[]) {
  const foreign = chats.filter(chat => !chatIsRyoniOwn(chat));
  const kept = foreign.length ? ` ${keptBy(foreign[0])} wrote ${foreign.length === 1 ? "1 of them" : foreign.length}; Ryoni keeps those files.` : "";
  if (chats.length === 1) {
    const chat = chats[0];
    return chatIsRyoniOwn(chat)
      ? "Ryoni moves this chat to Recently deleted. You can restore it for 30 days."
      : `${keptBy(chat)} wrote this chat. Ryoni removes it from your list and keeps the file.`;
  }
  return `Ryoni moves ${chats.length} chats to Recently deleted. You can restore them for 30 days.${kept}`;
}

export function DeleteChats({ chats, busy, close, confirm }: { chats: OmpChat[]; busy: boolean; close: () => void; confirm: () => void }) {
  const one = chats.length === 1 ? chats[0] : undefined;
  return <Overlay open close={close}
    title={one ? `Delete "${displayOmpTitle(one.title)}"?` : `Delete ${chats.length} chats?`}
    description={note(chats)}
    footer={<>
      <Button size="sm" variant="outline" data-initial-focus="" onClick={close}>Cancel</Button>
      <Button size="sm" variant="destructive" disabled={busy} onClick={confirm}>Delete</Button>
    </>}>
    {!one && <ul className="omp-delete-chats">{chats.map(chat => <li key={chat.id}>
      <span>{displayOmpTitle(chat.title)}</span>
      {!chatIsRyoniOwn(chat) && <small>{keptBy(chat)} keeps its file</small>}
    </li>)}</ul>}
  </Overlay>;
}
