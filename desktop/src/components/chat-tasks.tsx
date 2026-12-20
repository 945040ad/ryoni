import { ArrowSquareOutIcon, QuotesIcon, XIcon } from "@phosphor-icons/react";
import type { ConversationApproval } from "../conversation-tools-api";
import type { EngineCall } from "../engine-api";
import type { Bot, Task } from "../model";
import { isFlow, stageLabels } from "../task-flow-api";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { Button } from "../ui/button";
import { quoted, quoteLimit } from "./chat-reading";

/** Reports stay out of the model's context until the owner quotes and sends one. */
export function ChatTasks({ sourceChat, tasks, roster, approvals, call, open, draft, quote }: {
  sourceChat: string; call: EngineCall; tasks: Task[]; roster: Bot[]; approvals: ConversationApproval[];
  open: (task: Task) => void; draft: string; quote: (text: string) => void;
}) {
  const linked = tasks.filter(isFlow).filter(task => task.flow.sourceChat === sourceChat && !task.flow.hiddenFromChat);
  if (!linked.length) return null;
  return <section className="chat-tasks" aria-label="Assigned work">
    {linked.reverse().map(task => {
      const bot = roster.find(row => row.id === task.botId);
      const waiting = task.running && approvals.some(row => row.origin.kind === "bot" && row.origin.id === task.running?.threadId);
      const stage = waiting ? "ask" : task.flow.stage;
      const report = stage === "done" && task.flow.report?.trim();
      const excerpt = report && quoted(report);
      const included = !!excerpt && draft.includes(excerpt);
      return <div className="chat-task" key={task.id} data-stage={stage}>
        <button type="button" aria-label={`Open task ${task.title}`} title={`Open task · ${task.title}`} onClick={() => open(task)}>
          {bot && <BotPortrait character={characterOf(bot)} working={stage === "work"} />}
          <span><strong>{task.title}</strong>
            <small role="status">{bot?.name ?? "Former bot"} · {stageLabels[stage]}</small></span>
          <ArrowSquareOutIcon size={14} />
        </button>
        {excerpt && <Button type="button" size="xs" variant="outline" aria-label="Quote task result" disabled={included}
          title={report.length > quoteLimit ? "Add the first 4,000 characters to the draft" : "Add the report to the draft"}
          onClick={() => quote(excerpt)}><QuotesIcon />{included ? "In draft" : report.length > quoteLimit ? "Quote excerpt" : "Quote result"}</Button>}
        {stage === "done" && <Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Dismiss task result"
          title="Dismiss here and keep the report in Tasks" onClick={() => void call({ op: "task-seen", taskId: task.id, hideFromChat: true })}><XIcon /></Button>}
      </div>;
    })}
  </section>;
}
