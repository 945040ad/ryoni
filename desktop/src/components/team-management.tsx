import { useEffect, useState } from "react";
import { ClockCountdownIcon, DotsThreeIcon, PencilSimpleIcon, PushPinIcon, TrashIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { DropdownMenu as Menu } from "radix-ui";
import type { EngineCall } from "../engine-api";
import type { Workspace } from "../model";
import { cleanupLabel, teamInUse, type WorkerTeam } from "../team-api";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";
import { TeamEditor } from "./team-members";
import "./team-management.css";

export function TeamCountdown({ team }: { team: WorkerTeam }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const deadline = team.deleteAt;
    if (!deadline) return;
    let timer: number | undefined;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      const remaining = deadline - time;
      // The navigation and goal views can mount at different points in the same second.
      if (remaining > 0) timer = window.setTimeout(tick, remaining % 1000 || 1000);
    };
    tick();
    return () => clearTimeout(timer);
  }, [team.deleteAt]);
  if (!team.deleteAt) return null;
  const seconds = Math.max(0, Math.ceil((team.deleteAt - now) / 1000));
  const clock = [Math.floor(seconds / 3600) || undefined, Math.floor(seconds / 60) % 60, seconds % 60]
    .filter(n => n !== undefined).map(n => String(n).padStart(2, "0")).join(":");
  return <time className="team-countdown" dateTime={new Date(team.deleteAt).toISOString()} role="timer">
    <ClockCountdownIcon />{seconds ? "Deletes in " + clock : team.current || team.replies.length ? "Waiting for replies" : "Closing team…"}
  </time>;
}

export function TeamLifetime({ team, call }: { team: WorkerTeam; call: EngineCall }) {
  const [error, setError] = useState("");
  if (!team.cleanupMinutes && !team.deleteAt) return null;
  return <div className="team-lifetime" data-due={!!team.deleteAt || undefined}>
    {team.deleteAt ? <TeamCountdown team={team} /> : <span>Deletes {cleanupLabel(team.cleanupMinutes!)} after the last goal</span>}
    <Button variant="outline" size="xs" onClick={async () => {
      const reply = await call({ op: "team-keep", teamId: team.id });
      if (!reply?.teamId) setError(reply?.teamError || "Could not keep this team.");
    }}>Keep team</Button>
    {error && <small role="alert">{error}</small>}
  </div>;
}

export function TeamManagement({ workspace, call, team, onCreate, onDelete, direct }: {
  workspace: Workspace; call: EngineCall; team?: WorkerTeam; onCreate?: () => void; onDelete?: () => void; direct?: boolean;
}) {
  const [panel, setPanel] = useState<"edit" | "delete" | "keep">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const close = () => { setPanel(undefined); setError(""); };
  const blocked = team && (teamInUse(workspace, team.id) ? "Finish or cancel the open goals that use this team first."
    : team.current || team.replies.length ? "Wait for the current team replies to finish." : "");
  const history = team && workspace.goals?.some(g => g.teamId === team.id || g.researchTeamId === team.id);
  async function change() {
    if (!team || pending) return;
    setPending(true);
    const result = await call({ op: panel === "delete" ? "team-delete" : "team-keep", teamId: team.id });
    setPending(false);
    if (!result?.teamId) { setError(result?.teamError || "Unable to update this team."); return; }
    close();
    if (panel === "delete") onDelete?.();
  }
  return <>
    {!team ? <Button size="sm" variant="outline" onClick={() => setPanel("edit")}><UsersThreeIcon />New team</Button>
      : direct ? <Button size="compact" variant="ghost-destructive" onClick={() => setPanel("delete")}><TrashIcon />Delete team</Button>
      : <Menu.Root modal={false}>
        <Menu.Trigger asChild><Button size="icon-xs" variant="ghost-muted" aria-label={"Manage " + team.name} title="Manage team"><DotsThreeIcon weight="bold" /></Button></Menu.Trigger>
        <Menu.Portal><Menu.Content className="omp-thread-menu team-action-menu" align="end" sideOffset={6} collisionPadding={8}>
          <Menu.Item onSelect={() => setPanel("edit")}><PencilSimpleIcon />Edit team</Menu.Item>
          {!!team.cleanupMinutes && <Menu.Item onSelect={() => setPanel("keep")}><PushPinIcon />Keep team</Menu.Item>}
          <Menu.Separator />
          <Menu.Item className="delete-team" onSelect={() => setPanel("delete")}><TrashIcon />Delete team</Menu.Item>
        </Menu.Content></Menu.Portal>
      </Menu.Root>}
    {panel === "edit" && <TeamEditor close={close} saved={() => { close(); if (!team) onCreate?.(); }} team={team} bots={workspace.bots} call={call} />}
    {team && panel === "delete" && <Overlay open title={"Delete " + team.name + "?"} close={close}
      description={blocked || ("All workers and their personal chats stay. " + (history ? "You can still read this team’s chat from its goals." : "This removes the shared team chat."))}
      footer={<><Button variant="outline" onClick={close}>{blocked ? "Close" : "Cancel"}</Button>
        {!blocked && <Button variant="destructive" disabled={pending} onClick={change}>Delete team</Button>}</>}>
      {error && <p role="alert">{error}</p>}
    </Overlay>}
    {team && panel === "keep" && <Overlay open title={"Keep " + team.name + "?"} close={close}
      description="Turn off automatic deletion for this team." footer={<><Button variant="outline" onClick={close}>Cancel</Button>
        <Button disabled={pending} onClick={change}>Keep team</Button></>}>{error && <p role="alert">{error}</p>}</Overlay>}
  </>;
}
