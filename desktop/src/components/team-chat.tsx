import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpIcon, ChatTeardropTextIcon, PencilSimpleIcon, SquareIcon } from "@phosphor-icons/react";
import type { EngineCall } from "../engine-api";
import type { OmpLiveState } from "../chat/chat-api";
import { controllerBotId, type Bot, type Workspace } from "../model";
import { ControllerAnswer } from "./controller-answer";
import { useResolvedBotModel } from "./model-fields";
import { teamBot, type TeamPost, type TeamTurn, type WorkerTeam } from "../team-api";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { TeamFace } from "./team-members";
import { dateTime } from "./goal-form";
import { OmpAnswerBody } from "./chat/transcript";

const labels: Record<TeamPost["kind"], string> = {
  chat: "", owner: "", report: "Research report", work: "Submitted for review", plan: "Plan", revision: "Changes requested", accepted: "Accepted", notice: "Needs attention",
};
export const progressLabels: Record<TeamTurn["kind"], string> = {
  chat: "Replying", research: "Researching", work: "Working", plan: "Planning", review: "Reviewing",
};
const tools: Record<string, string> = {
  ryoni_teams: "Managing the team", web_search: "Searching the web", read: "Reading a file", grep: "Searching files",
  glob: "Finding files", edit: "Editing a file", write: "Writing a file", bash: "Running a command",
};

export function teamStatus(live: OmpLiveState | undefined, turn: TeamTurn) {
  const tool = live?.streamActivity?.slice().reverse().find(row => row.kind !== "reasoning" && row.state === "running");
  if (tool) return tools[tool.name] ?? tool.name;
  return live?.status || progressLabels[turn.kind];
}

export function useTeamStream(id?: string) {
  const [live, set] = useState<{ id: string; value: OmpLiveState }>();
  useEffect(() => {
    if (!id) return;
    return window.ryoni?.watchOmpChat(id, value => { if (value) set({ id, value }); }, "bot");
  }, [id]);
  return id && live?.id === id ? live.value : undefined;
}

export function TeamChat({ team, workspace, call, edit, openGoal, archived, openWorker }: {
  team: WorkerTeam; workspace: Workspace; call: EngineCall; edit: () => void; openGoal: (id: string) => void;
  archived: boolean; openWorker: (bot: Bot) => void;
}) {
  const [message, setMessage] = useState("");
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const current = team.current;
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const live = useTeamStream(current?.id);
  const shared = workspace.preferences.sharedModel;
  const { model } = useResolvedBotModel(call, shared, undefined, undefined,
    team.posts.some(post => post.kind === "chat" && post.botId === controllerBotId) && workspace.bots.some(b => b.provider === "auto"));
  const member = (id?: string) => teamBot(workspace.bots, id);
  const worker = member(current?.botId);
  const chosen = team.members.some(m => m.botId === to) || to === controllerBotId ? to : "";
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const follow = () => { if (stick.current) node.scrollTop = node.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [team.id]);
  useLayoutEffect(() => {
    const node = list.current;
    if (node && stick.current) node.scrollTop = node.scrollHeight;
  }, [team.posts.length, current?.id, live?.stream]);
  async function send() {
    if (!message.trim() || sending || team.replies.length) return;
    setSending(true);
    setError("");
    const result = await call({ op: "team-send", teamId: team.id, text: message, to: chosen || undefined });
    setSending(false);
    if (result?.teamId) { stick.current = true; setMessage(""); }
    else setError(result?.teamError || "Unable to send your message.");
  }
  return <section className="worker-room" aria-label="Team conversation">
    <header><ChatTeardropTextIcon size={17} /><strong>{team.name}</strong><small>{team.members.length} workers</small>
      {archived ? <small>Archived</small> : <Button size="icon-xs" variant="ghost-muted" title="Edit team" aria-label="Edit team" onClick={edit}><PencilSimpleIcon /></Button>}</header>
    <div className="room-scroll" ref={list} onScroll={e => {
      const el = e.currentTarget;
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
    }}>
      <div className="room-thread">
        {!team.posts.length && <div className="room-start">
          <div>{team.members.map(m => <TeamFace key={m.botId} bot={member(m.botId)} />)}</div>
          <strong>Talk to {team.name}</strong><p>Ask one person or the whole team. Each reply includes the discussion so far.</p>
        </div>}
        {team.posts.map((post, index) => {
          const bot = member(post.botId);
          const task = workspace.tasks.find(t => t.id === post.taskId);
          const goal = workspace.goals?.find(g => g.id === post.goalId);
          return <div key={post.id}>
            {goal && team.posts[index - 1]?.goalId !== post.goalId && <button className="room-topic" onClick={() => openGoal(goal.id)}>{goal.title}</button>}
            <article data-kind={post.kind}>
              {bot && <TeamFace bot={bot} />}
              <div><header><b>{bot?.name ?? (post.kind === "owner" ? "You" : "Ryoni")}</b>
                {labels[post.kind] && <span>{labels[post.kind]}</span>}<time>{dateTime(post.at)}</time></header>
                {task && <small>{task.title}</small>}
                {post.kind === "owner" ? <p>{post.text}</p> : post.kind === "chat" && post.botId === controllerBotId
                  ? <ControllerAnswer text={post.text} workerIds={post.workerIds} roster={workspace.bots}
                      defaultModel={model?.name || model?.id || shared.model} open={openWorker} /> : <OmpAnswerBody text={post.text} />}
              </div>
            </article>
          </div>;
        })}
        {current && <article className="room-live"><TeamFace bot={worker} working /><div>
          <header><b>{worker?.name}</b><span className="work-wave">{progressLabels[current.kind]}</span></header>
          {live?.stream && current.kind !== "plan" && current.kind !== "review"
            ? <OmpAnswerBody text={live.stream} /> : <small>{teamStatus(live, current)}</small>}
        </div></article>}
      </div>
    </div>
    {!archived && <form className="room-composer" onSubmit={e => { e.preventDefault(); void send(); }}>
      {error && <p role="alert">{error}</p>}
      <textarea aria-label="Message team" value={message} disabled={sending} maxLength={8000} rows={2} placeholder={"Message " + (member(chosen)?.name ?? team.name) + "…"}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
        onChange={e => setMessage(e.target.value)} />
      <div>
        <ChoiceSelect compact aria-label="Reply from" value={chosen} onValueChange={setTo}>
          <option value="">All workers</option><option value={controllerBotId}>Controller</option>
          {team.members.map(m => <option key={m.botId} value={m.botId}>{member(m.botId)?.name}</option>)}
        </ChoiceSelect>
        <small>{team.replies.length === 1 ? "1 reply left" : team.replies.length ? team.replies.length + " replies left" : "Outside goal budget"}</small>
        {current?.kind === "chat" ? <Button size="icon-sm" type="button" aria-label="Stop team replies" onClick={() => void call({ op: "bot-cancel", threadId: current.id })}><SquareIcon /></Button>
          : <Button size="icon-sm" aria-label="Send to team" type="submit" disabled={!message.trim() || sending || !!team.replies.length}><ArrowUpIcon /></Button>}
      </div>
    </form>}
  </section>;
}
