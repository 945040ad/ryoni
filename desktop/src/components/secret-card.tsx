// The secret card follows T3 Code's, MIT. See licenses/t3code-MIT.txt.
import { ArrowUpRightIcon, EyeIcon, EyeSlashIcon, KeyIcon } from "@phosphor-icons/react";
import { useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ConversationApproval, SecretField } from "../conversation-tools-api";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import { useSettled } from "./conversation-approval";

// Password managers save what they see in password fields. These values are for one turn only.
const unmanaged = { autoComplete: "off", autoCorrect: "off", autoCapitalize: "off", spellCheck: false, "data-1p-ignore": "", "data-lpignore": "true", "data-bwignore": "", "data-form-type": "other" };

function SecretInput({ field, label, describedBy, disabled }: { field: SecretField; label?: string; describedBy: string; disabled: boolean }) {
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const name = label ?? field.label;
  function toggle() {
    const { selectionStart, selectionEnd } = input.current!;
    flushSync(() => setShown(value => !value));
    input.current!.focus();
    input.current!.setSelectionRange(selectionStart, selectionEnd);
  }
  return <label className="secret-field">
    {!label && <span>{field.label}</span>}
    <span className="secret-input">
      <input ref={input} name={field.name} type={field.secret && !shown ? "password" : "text"} placeholder={field.placeholder} maxLength={8192}
        aria-label={name} aria-describedby={describedBy} readOnly={disabled} required {...unmanaged} />
      {field.secret && <Button variant="ghost-muted" size="icon-xs" aria-label={`${shown ? "Hide" : "Show"} ${name}`} aria-pressed={shown}
        onClick={toggle}>{shown ? <EyeSlashIcon /> : <EyeIcon />}</Button>}
    </span>
  </label>;
}

/** What is typed here lives in the inputs alone: never in React state, storage or an error message. */
export function SecretCard({ approval, count, placement, call }: {
  approval: ConversationApproval; count: number; placement: "chat" | "inbox" | "floating"; call: EngineCall;
}) {
  const noteId = useId();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mayAnswer = useSettled(approval.id);
  const { url, fields, unseen } = approval.secret!;

  async function send(request: () => ReturnType<EngineCall>, failed: () => void = () => undefined) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    const reply = await request().catch(() => undefined);
    sending.current = false;
    setBusy(false);
    if (reply) return;
    failed();
    setError("This did not reach the agent. Try again.");
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const inputs = fields.map(field => event.currentTarget.elements.namedItem(field.name) as HTMLInputElement);
    const values = Object.fromEntries(inputs.map(input => [input.name, input.value]));
    const empty = inputs.find(input => !input.value);
    if (empty) { setError(`Enter a value for ${fields.find(field => field.name === empty.name)!.label}.`); empty.focus(); return; }
    // A password field that leaves the page with text in it can make a browser offer to save it.
    for (const input of inputs) input.value = "";
    void send(() => call({ op: "secret-answer", approvalId: approval.id, values }), () => { for (const input of inputs) input.value = values[input.name]; });
  }

  return <section className="conversation-approval secret-card" data-inline={placement !== "floating" || undefined} data-placement={placement} aria-label={`${approval.target} requested`}>
    <header><KeyIcon size={15} /><strong>{approval.target}</strong>{count > 1 && <small>{count} pending</small>}</header>
    <form onSubmit={save} autoComplete="off" noValidate>
      <div className="conversation-approval-body">
        {approval.detail && <p>{approval.detail}</p>}
        {placement !== "chat" && <small>Asked by {approval.origin.title}</small>}
        {url && <button type="button" className="secret-link" title={url} onClick={() => void window.ryoni?.openDocumentLink(url)}>Open {new URL(url).host}<ArrowUpRightIcon size={12} /></button>}
        <div className="secret-fields">
          {fields.map(field => <SecretInput key={field.name} field={field} label={fields.length === 1 ? approval.target : undefined} describedBy={noteId} disabled={busy} />)}
        </div>
        <small id={noteId}>{unseen ? "Goes straight to the repair. The agent never sees it, and it is not saved." : "Kept in a temporary file the agent can read until this turn ends."}</small>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer><Button type="button" size="compact" variant="ghost-muted" disabled={busy}
        onClick={event => { if (mayAnswer(event)) void send(() => call({ op: "conversation-approval", approvalId: approval.id, allow: false })); }}>Decline</Button>
        <Button type="submit" size="compact" disabled={busy}>{unseen ? "Continue" : "Save"}</Button></footer>
    </form>
  </section>;
}
