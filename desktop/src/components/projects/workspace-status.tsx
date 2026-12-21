import { Popover } from "@base-ui/react/popover";
import {
  ArrowUpRightIcon as ArrowUpRight, FileCodeIcon as FileDiff, FolderOpenIcon as FolderOpen,
  GitBranchIcon as GitBranch, GitForkIcon as GitFork, MonitorIcon as Monitor, BroadcastIcon as RadioTower,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { OmpWorkspaceStatus } from "../../projects/workspace-api";
import { Tooltip } from "../../ui/tooltip";
import "./workspace-status.css";

function StatusPopover({ label, trigger, children, className = "" }: { label: string; trigger: ReactNode; children: ReactNode; className?: string }) {
  return <Popover.Root>
    <Tooltip label={label} target={<Popover.Trigger className={`omp-workspace-item ${className}`} aria-label={label}>{trigger}</Popover.Trigger>} />
    <Popover.Portal>
      <Popover.Positioner className="omp-workspace-positioner" side="top" align="end" sideOffset={6} collisionPadding={8}>
        <Popover.Popup className="omp-workspace-popover" aria-label={label}>
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}

export function DiffNumbers({ added, removed }: { added: number; removed: number }) {
  return <span className="omp-workspace-counts">
    <span className="omp-workspace-added">+{added.toLocaleString()}</span>
    <span className="omp-workspace-removed">−{removed.toLocaleString()}</span>
  </span>;
}

export function OmpWorkspaceStatusStrip({ status, onReveal, onOpenPort, lineage, onLineage, home }: {
  status?: OmpWorkspaceStatus;
  onReveal?: (cwd: string) => void;
  onOpenPort?: (port: number) => void;
  lineage?: string;
  onLineage?: () => void;
  /** Set for a chat of no project: its own folder sits under home and reads shorter there. */
  home?: string;
}) {
  if (!status) return null;
  const { cwd, hostname, git, ports } = status;
  const changes = git?.changes;
  const branch = git?.branch ?? "Git";
  // A chat folder is the same long prefix on every line, so fold home and keep the whole path as the title.
  const folder = home && cwd.startsWith(home + "/") ? "~/" + cwd.slice(home.length + 1) : cwd;

  return <div className="omp-workspace-strip" role="group" aria-label="Workspace status">
    <span className="omp-workspace-item omp-workspace-host">
      <Monitor aria-hidden="true" size={13} /><span>{hostname}</span>
    </span>
    {onReveal ? <Tooltip label={folder === cwd ? "Open project folder" : cwd} target={<button type="button" className="omp-workspace-item omp-workspace-folder"
      aria-label="Open workspace folder in the file manager" title={cwd} onClick={() => onReveal(cwd)}>
      <FolderOpen size={13} /><span>{folder}</span>
    </button>} /> : <Tooltip label={cwd} target={<span className="omp-workspace-item omp-workspace-folder" title={cwd}><FolderOpen size={13} /><span>{folder}</span></span>} />}
    {git && <StatusPopover label="Git workspace" className="omp-workspace-branch" trigger={<>
      <GitBranch size={13} /><span className="omp-workspace-branch-name">{branch}</span>
      {git.commit && <code className="omp-workspace-hash">{git.commit.hash}</code>}
    </>}>
      <h2>Git workspace</h2>
      <dl className="omp-workspace-git-details">
        {git.branch && <><dt>Branch</dt><dd>{git.branch}</dd></>}
        <dt>Upstream</dt><dd>{git.upstream || "None configured"}</dd>
        {git.worktrees !== undefined && <><dt>Worktrees</dt><dd>{git.worktrees.toLocaleString()}</dd></>}
        {git.commit && <><dt>Latest commit</dt><dd><code>{git.commit.hash}</code>{git.commit.subject && ` ${git.commit.subject}`}</dd></>}
      </dl>
    </StatusPopover>}
    {changes && <StatusPopover label="Changes" className="omp-workspace-diff" trigger={<>
      <FileDiff size={13} /><span>{changes.count.toLocaleString()} {changes.count === 1 ? "file" : "files"}</span>
      {changes.count > 0 && <DiffNumbers added={changes.added} removed={changes.removed} />}
    </>}>
      <h2>Changes {changes.count > 0 && <DiffNumbers added={changes.added} removed={changes.removed} />}</h2>
      {changes.count ? <ul className="omp-workspace-files">
        {changes.files.map((file, index) => <li key={`${file.path}-${index}`}>
          <Tooltip label={file.previousPath ? `${file.previousPath} → ${file.path}` : file.path} target={<span>{file.path}</span>} />
          {file.binary ? <small>Binary</small> : file.previousPath && !file.added && !file.removed ? <small>Renamed</small>
            : <DiffNumbers added={file.added} removed={file.removed} />}
        </li>)}
        {changes.files.length < changes.count && <li className="omp-workspace-file-limit">{(changes.count - changes.files.length).toLocaleString()} more files</li>}
      </ul> : <p>No changes.</p>}
    </StatusPopover>}
    {!!ports.length && <StatusPopover label="Local project ports" trigger={<>
      <RadioTower size={13} /><span>{ports.length === 1 ? `:${ports[0].port}` : `${ports.length} ports`}</span>
    </>}>
      <h2>Local project ports</h2>
      <ul className="omp-workspace-ports">{ports.map(port => <li key={port.port}>
        {onOpenPort ? <button type="button" aria-label={`Open local port ${port.port} in the browser`} onClick={() => onOpenPort(port.port)}>
          <code>:{port.port}</code><span>{port.name}</span><ArrowUpRight size={13} />
        </button> : <span><code>:{port.port}</code>{port.name && ` ${port.name}`}</span>}
      </li>)}</ul>
    </StatusPopover>}
    {lineage && onLineage && <Tooltip label="Open parent conversation" target={<button type="button" className="omp-workspace-item omp-workspace-lineage"
      aria-label={`Open parent conversation ${lineage}`} onClick={onLineage}><GitFork size={13} /><span>{lineage}</span></button>} />}
  </div>;
}
