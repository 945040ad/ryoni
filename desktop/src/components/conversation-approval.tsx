import { FolderOpenIcon, GlobeIcon, KeyIcon, ShieldCheckIcon as ShieldCheck, TerminalWindowIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { ConversationApproval } from "../conversation-tools-api";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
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
};

export const approvalTitle = (approval: ConversationApproval) => approval.projectTool ? "Run this project tool?" : actions[approval.action];

/** True once the question on screen has been there long enough to read. The next one takes the same place, so a double click must not answer it. */
export function useSettled(question: string): RefObject<boolean> {
  const settled = useRef(false);
  useEffect(() => {
    settled.current = false;
    const timer = window.setTimeout(() => { settled.current = true; }, 450);
    return () => window.clearTimeout(timer);
  }, [question]);
  return settled;
}

export function ConversationApprovalNotice({ approval, count, inline, call, onApproved }: {
  approval: ConversationApproval; count: number; inline?: boolean; call: EngineCall; onApproved: (approval: ConversationApproval) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const settled = useSettled(approval.id);
  async function decide(allow: boolean) {
    if (!settled.current) return;
    setPending(true);
    const reply = await call({ op: "conversation-approval", approvalId: approval.id, allow });
    if (!reply) setError(true);
    else if (allow) onApproved(approval);
    setPending(false);
  }

  const tool = approval.projectTool;
  return <section className="conversation-approval" data-tool={!!tool || undefined} data-inline={inline || undefined} aria-label="Conversation approval">
    <header><ShieldCheck size={15} /><strong>{approvalTitle(approval)}</strong>{count > 1 && <small>{count} pending</small>}</header>
    <div className="conversation-approval-body">
      {!inline && <><p><strong>{approval.target}</strong></p>
      <small>Requested by {approval.origin.title}</small></>}
      {tool ? <>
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
    <footer><Button type="button" size="compact" variant="ghost-muted" disabled={pending} onClick={() => void decide(false)}>Deny</Button>
      <Button type="button" size="compact" disabled={pending} onClick={() => void decide(true)}>{approval.action.startsWith("ryoport") || approval.action === "ryoku-desktop" ? "Approve once" : "Allow once"}</Button></footer>
  </section>;
}
