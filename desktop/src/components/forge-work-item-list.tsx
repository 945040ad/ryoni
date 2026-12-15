import { ArrowRightIcon, ArrowSquareOutIcon, CaretDownIcon, CheckCircleIcon, DotsThreeVerticalIcon, GitMergeIcon, ListChecksIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import type { ForgeChange, ForgeItem, ForgeKind, ForgeTab } from "../source-control-api";
import { Button } from "../ui/button";
import { ForgeStateIcon, ForgeStateLabel, forgeDate } from "./source-control-detail";

export type WorkItemView = ForgeTab | "merge" | "reviewers" | "assignees";
export type WorkItemSource = Pick<ForgeItem, "number" | "title" | "url" | "project" | "repository">;

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function updated(value: string) {
  const seconds = (Date.parse(value) - Date.now()) / 1000;
  if (!Number.isFinite(seconds)) return "";
  if (Math.abs(seconds) < 45) return "Just now";
  if (Math.abs(seconds) < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (Math.abs(seconds) < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  if (Math.abs(seconds) < 604800) return relative.format(Math.round(seconds / 86400), "day");
  return forgeDate(value);
}

function Person({ name, src }: { name: string; src?: string }) {
  const [blocked, setBlocked] = useState(false);
  return src && !blocked ? <img src={src} alt={name} onError={() => setBlocked(true)} loading="lazy" /> :
    <span aria-label={name}>{name.slice(0, 1).toUpperCase()}</span>;
}

function ForgePeople({ names, avatars }: { names: string[]; avatars?: ForgeItem["avatars"] }) {
  return names.length ? <span className="forge-people-stack" title={names.join(", ")}>
    {names.slice(0, 3).map(name => <Person key={name} name={name} src={avatars?.[name]} />)}
    {names.length > 3 && <small>+{names.length - 3}</small>}
  </span> : <span className="forge-empty-cell">–</span>;
}

function IssueState({ item, change }: { item: ForgeItem; change: (change: ForgeChange) => void }) {
  const isOpen = item.state === "open";
  return <Popover.Root>
    <Popover.Trigger render={<button type="button" className="forge-status-button" aria-label={`Change status for #${item.number}`} />}>
      <ForgeStateLabel item={item} caret={<CaretDownIcon size={10} />} />
    </Popover.Trigger>
    <Popover.Portal><Popover.Positioner align="start" sideOffset={5} className="forge-popover-position"><Popover.Popup className="forge-popover forge-action-menu">
      {!isOpen && <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => change({ action: "state", state: "open" })}>Reopen issue</Popover.Close>}
      {isOpen && <>
        <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => change({ action: "state", state: "closed", reason: "completed" })}>Close as completed</Popover.Close>
        <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => change({ action: "state", state: "closed", reason: "not_planned" })}>Close as not planned</Popover.Close>
      </>}
    </Popover.Popup></Popover.Positioner></Popover.Portal>
  </Popover.Root>;
}

export function ForgeWorkItemList({ items, kind, open, start, change }: {
  items: ForgeItem[]; kind: ForgeKind; open: (item: ForgeItem, view?: WorkItemView) => void;
  start: (item: WorkItemSource) => void; change: (item: ForgeItem, change: ForgeChange) => void;
}) {
  const pull = kind === "pulls";
  return <table className="forge-table" data-kind={kind} aria-label={pull ? "Pull request list" : "Issue list"}>
    <thead><tr><th scope="col" className="forge-id-column">ID</th><th scope="col">Title / Context</th>
      <th scope="col" className="forge-people-column">{pull ? "Reviewers" : "Assignees"}</th>
      {pull ? <><th scope="col" className="forge-checks-column">Checks</th><th scope="col" className="forge-merge-column">Merge</th></> :
        <th scope="col" className="forge-status-column">Status</th>}
      <th scope="col" className="forge-date-column">Updated</th><th scope="col" className="forge-row-actions-column"><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{items.map(item => {
      const location = item.repository ? item.repository.owner + "/" + item.repository.name : item.project?.split("/").filter(Boolean).at(-1);
      const pullOpen = item.state === "open";
      const check = item.checks;
      const Check = check?.state === "passing" ? CheckCircleIcon : check?.state === "failing" ? WarningCircleIcon : ListChecksIcon;
      const mergeText = item.state === "merged" ? "Merged" : item.state === "closed" ? "Closed" : item.draft ? "Draft" : "Merge";
      return <tr key={item.url} className="forge-list-row" onClick={() => open(item)}>
        <td className="forge-id-column"><span className="forge-row-id"><ForgeStateIcon item={item} kind={kind} /><code>#{item.number}</code></span></td>
        <th scope="row"><button type="button" className="forge-row-open" aria-label={`${item.title} #${item.number}`} onClick={event => { event.stopPropagation(); open(item); }}>
          <strong>{item.title}</strong>
          <span className="forge-row-context"><small>{item.author}</small>{location && <small>{location}</small>}
            {item.labels.slice(0, 4).map(label => <span className="forge-label" key={label.name}>{label.name}</span>)}
          </span>
        </button></th>
        <td className="forge-people-column" onClick={event => event.stopPropagation()}>
          <Button size="xs" variant="ghost-muted" aria-label={pull ? `Reviewers for #${item.number}` : `Assignees for #${item.number}`}
            onClick={() => open(item, !pull ? "assignees" : pullOpen ? "reviewers" : "conversation")}>
            <ForgePeople names={pull ? item.reviewers ?? [] : item.assignees} avatars={item.avatars} />{(!pull || pullOpen) && <CaretDownIcon />}
          </Button>
        </td>
        {pull ? <>
          <td className="forge-checks-column" onClick={event => event.stopPropagation()}><Button className="forge-cell-control" size="xs" variant="outline" data-checks={check?.state}
            aria-label={`Checks for #${item.number}`} title={check?.total ? `${check.total} checks, ${check.state}` : "View checks"} onClick={() => open(item, "checks")}>
            <Check />{check?.total || "Checks"}
          </Button></td>
          <td className="forge-merge-column" onClick={event => event.stopPropagation()}><Button className="forge-cell-control" size="xs" variant="outline" aria-label={`${mergeText} #${item.number}`}
            title={item.mergeState ?? mergeText} onClick={() => open(item, pullOpen && !item.draft ? "merge" : "conversation")}>
            <GitMergeIcon />{mergeText}{pullOpen && !item.draft && <CaretDownIcon />}
          </Button></td>
        </> : <td className="forge-status-column" onClick={event => event.stopPropagation()}><IssueState item={item} change={value => change(item, value)} /></td>}
        <td className="forge-date-column"><time dateTime={item.updated} title={forgeDate(item.updated)}>{updated(item.updated)}</time></td>
        <td className="forge-row-actions-column" onClick={event => event.stopPropagation()}><div>
          <Button size="xs" variant="outline" onClick={() => start(item)} aria-label={`Start #${item.number}`}>Start <ArrowRightIcon /></Button>
          <Popover.Root>
            <Popover.Trigger render={<Button size="icon-xs" variant="ghost-muted" aria-label={`Actions for #${item.number}`} />}><DotsThreeVerticalIcon /></Popover.Trigger>
            <Popover.Portal><Popover.Positioner align="end" sideOffset={5} className="forge-popover-position"><Popover.Popup className="forge-popover forge-action-menu">
              <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => open(item)}>Open details</Popover.Close>
              <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => void window.ryoni?.openGitHubPage(item.url)}><ArrowSquareOutIcon /> Open on GitHub</Popover.Close>
              {pull && pullOpen && <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => change(item, { action: "state", state: "closed" })}>Close pull request</Popover.Close>}
              {pull && item.state === "closed" && <Popover.Close render={<Button size="xs" variant="ghost-muted" />} onClick={() => change(item, { action: "state", state: "open" })}>Reopen pull request</Popover.Close>}
            </Popover.Popup></Popover.Positioner></Popover.Portal>
          </Popover.Root>
        </div></td>
      </tr>;
    })}</tbody>
  </table>;
}
