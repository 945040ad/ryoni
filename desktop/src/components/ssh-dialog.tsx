import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react";
import { useRef, useState, type ReactNode } from "react";
import type { SshPrompt } from "../ssh-environment-api";
import { Button } from "../ui/button";

export function SshDialog({ title, children, close, challenge = false, busy = false }: {
  title: string; children: ReactNode; close: () => void; challenge?: boolean; busy?: boolean;
}) {
  return <Dialog.Root open disablePointerDismissal onOpenChange={(open, details) => {
    if (open) return;
    details.cancel();
    if (!busy) close();
  }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="ssh-dialog-backdrop" data-challenge={challenge || undefined} />
      <Dialog.Popup className="ssh-dialog" data-challenge={challenge || undefined}>
        <div className="ssh-dialog-heading"><Dialog.Title>{title}</Dialog.Title>
          <Button size="icon-sm" variant="ghost-muted" aria-label="Close" disabled={busy} onClick={close}><XIcon /></Button>
        </div>
        {children}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function SshPromptDialog({ prompt, respond }: { prompt: SshPrompt; respond(answer: string | null): void }) {
  const [answer, setAnswer] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return <SshDialog title={prompt.confirm ? "Verify SSH host" : "SSH authentication"} challenge close={() => respond(null)}>
    <form className="ssh-prompt-form" onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      respond(prompt.confirm ? "yes" : answer);
      setAnswer("");
    }}>
      <p className="ssh-prompt-text">{prompt.confirm ? prompt.text.split(/Are you sure/i)[0].trim() : prompt.text}</p>
      {prompt.confirm ? <p className="environment-note">Compare the fingerprint with one you obtained from the host before trusting it.</p> :
        <label className="field">SSH response<input ref={input} autoFocus type="password" value={answer} autoComplete="off"
          onChange={event => setAnswer(event.target.value)} maxLength={4096} required /></label>}
      <div className="environment-form-actions">
        <Button size="sm" variant="ghost-muted" onClick={() => respond(null)}>Cancel</Button>
        <Button size="sm" type="submit" disabled={!prompt.confirm && !answer}>{prompt.confirm ? "Trust host" : "Continue"}</Button>
      </div>
    </form>
  </SshDialog>;
}
