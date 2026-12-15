import { FolderOpenIcon, GlobeIcon, KeyIcon, ShieldCheckIcon as ShieldCheck, TerminalWindowIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { ConversationApproval } from "../conversation-tools-api";
import type { EngineCall } from "../engine-api";
import { justTyped, mayAnswer } from "../lib/typing-guard";
import { Button } from "../ui/button";
import { SecretCard } from "./secret-card";
import "./conversation-approval.css";

const actions: Record<ConversationApproval["action"], string> = {
  team: "Change this worker team", configure: "Update this worker", read: "Read this conversation", create: "Create a conversation", rename: "Rename this conversation",
  draft: "Save a draft in this conversation", send: "Send a message to this conversation",
  settle: "Settle this conversation", snooze: "Snooze this conversation", wake: "Wake this conversation",
  schedule: "Change this bot’s automation", hire: "Create this worker", assign: "Assign this task", tool: "Allow this action?",
  vault: "Use a saved credential?",
  "connector-access": "Change connector access",
  ryoport: "Approve a Ryoport action?",
  "ryoport-view": "Open the guest view?",
  "ryoku-desktop": "Approve a desktop action?",
  doctor: "Repair this?",
  show: "Show this file?", secret: "A secret is needed",
};

export const approvalTitle = (approval: ConversationApproval) => approval.ryoportCommand ? "Review RyoSSH command" : approval.projectTool ? "Run this project tool?"
  : approval.action === "doctor" ? `Repair ${approval.target}?` : actions[approval.action];

/** True for a click made after the question on screen has been there long enough to read. */
export function useSettled(question: string) {
  const shown = useRef({ at: Infinity, typing: false });
  useEffect(() => { shown.current = { at: Date.now(), typing: justTyped() }; }, [question]);
  return (event: { detail: number }) => mayAnswer(shown.current, event);
}

type NoticeProps = { approval: ConversationApproval; count: number; inline?: boolean; call: EngineCall; onApproved: (approval: ConversationApproval) => void };

export function ConversationApprovalNotice(props: NoticeProps) {
  return props.approval.secret ? <SecretCard {...props} placement={props.inline ? "chat" : "floating"} /> : <ApprovalNotice {...props} />;
}

function ApprovalNotice({ approval, count, inline, call, onApproved }: NoticeProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const settled = useSettled(approval.id);
  async function decide(allow: boolean, event: { detail: number }) {
    if (!settled(event)) return;
    setPending(true);
    const reply = await call({ op: "conversation-approval", approvalId: approval.id, allow });
    if (!reply) setError(true);
    else if (allow) onApproved(approval);
    setPending(false);
  }

  const tool = approval.projectTool;
  return <section className="conversation-approval" data-tool={!!tool || !!approval.ryoportCommand || undefined} data-inline={inline || undefined} aria-label="Conversation approval">
    <header><ShieldCheck size={15} /><strong>{approvalTitle(approval)}</strong>{count > 1 && <small>{count} pending</small>}</header>
    <div className="conversation-approval-body">
      {!inline && <><p><strong>{approval.target}</strong></p>
      <small>Requested by {approval.origin.title}</small></>}
      {approval.ryoportCommand ? <>
        {inline && <strong>{approval.target}</strong>}
        <p>{approval.detail}</p>
        <div className="approval-tool"><span><TerminalWindowIcon /><code dir="ltr">{approval.ryoportCommand}</code></span></div>
      </> : tool ? <>
        <div className="approval-tool">
          <span><FolderOpenIcon /><code>{tool.directory}</code></span>
          <span><TerminalWindowIcon /><code>{tool.command}</code></span>
          <span><GlobeIcon /><code>{tool.method} {tool.endpoint}</code></span>
          <span><KeyIcon /><code>{tool.variable} → {tool.header}</code></span>
          {tool.mcpTool && <code>{tool.mcpTool} {tool.arguments || "{}"}</code>}
        </div>
        <small>Runs with your file permissions on {window.ryoni?.currentEnvironment() ? "the SSH host" : "this machine"}. Only allow trusted code.</small>
      </> : approval.detail && <div className="conversation-approval-detail">{approval.detail}</div>}
      {error && <p role="alert">Could not save this decision. Try again.</p>}
    </div>
    <footer><Button type="button" size="compact" variant="ghost-muted" disabled={pending} onClick={event => void decide(false, event)}>Deny</Button>
      <Button type="button" size="compact" disabled={pending} onClick={event => void decide(true, event)}>{approval.action.startsWith("ryoport") || approval.action === "ryoku-desktop" ? "Approve once" : "Allow once"}</Button></footer>
  </section>;
}
