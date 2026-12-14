import {
  GaugeIcon, CaretDownIcon, CaretRightIcon, CheckSquareIcon, CpuIcon, FileCodeIcon, FolderOpenIcon, GitBranchIcon, GitCommitIcon,
  GitPullRequestIcon, LightningIcon, MonitorIcon, PlayIcon,
} from "@phosphor-icons/react";
import type { OmpWorkspaceStatus } from "../../projects/workspace-api";
import { lazy, Suspense, useEffect, useState } from "react";
import type { EngineCall } from "../../engine-api";
import type { ChatUsage, UsageAllowance } from "../../usage-api";
import { DiffNumbers } from "./workspace-status";

export function ProjectDetails({ status, draft, pulls }: {
  status: OmpWorkspaceStatus; draft: (text: string) => void; pulls: () => void;
}) {
  const { cwd, git, hostname, scripts } = status;
  const [editors, setEditors] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => { void window.ryoni?.workspaceEditors().then(setEditors).catch(() => undefined); }, []);
  async function openFolder(editor?: string) {
    const ok = editor ? await window.ryoni?.editWorkspace(editor, cwd) : await window.ryoni?.revealWorkspace(cwd);
    setError(ok ? "" : "Could not open this folder in " + (editor ?? "Files") + ".");
  }
  const changes = git?.changes;
  return <section className="omp-detail-section" aria-label="Workspace">
    <button className="omp-detail-link" title={"Open in Files · " + cwd} onClick={() => void openFolder()}>
      <MonitorIcon size={14} /><span>{hostname} · {cwd.split("/").at(-1) || cwd}</span><FolderOpenIcon size={14} />
    </button>
    {!!editors.length && <details className="omp-lineage">
      <summary><FileCodeIcon size={14} /><span>Open in editor</span><CaretDownIcon size={12} /></summary>
      {editors.map(editor => <button key={editor} className="omp-detail-link" onClick={() => void openFolder(editor)}>
        <span>{editor}</span><CaretRightIcon size={12} /></button>)}
    </details>}
    {error && <small role="alert">{error}</small>}
    {!!scripts?.length && <details className="omp-lineage">
      <summary><PlayIcon size={14} /><span>Project scripts</span><small>{scripts.length}</small><CaretDownIcon size={12} /></summary>
      <div className="omp-detail-agent-list">{scripts.map(script => <button type="button" className="omp-detail-link" key={script}
        title="Ask the agent to run this script" onClick={() => draft(`Review the local package script "${script}" and run it using this project's package manager. Report any failures.`)}>
        <span>{script}</span><small>Ask in chat</small></button>)}</div>
    </details>}
    {git && <details className="omp-lineage">
      <summary><GitBranchIcon size={14} /><span>{git.branch || git.commit?.hash || "Repository"}</span>
        {!!changes?.count && <DiffNumbers {...changes} />}<CaretDownIcon size={12} /></summary>
      <div className="omp-detail-git">
        {git.origin && <span title={git.origin}>{git.origin}</span>}
        {git.upstream && <span>Tracking {git.upstream}</span>}
        {!!git.worktrees && <span>{git.worktrees} {git.worktrees === 1 ? "worktree" : "worktrees"}</span>}
        {git.commit && <span title={git.commit.subject}>{git.commit.hash} · {git.commit.subject}</span>}
      </div>
      <button className="omp-detail-link" onClick={pulls}><GitPullRequestIcon size={14} /><span>Pull requests</span><CaretRightIcon size={12} /></button>
      {!!changes?.count && <>
        <button className="omp-detail-link" onClick={() => draft("Review the current Git diff. Flag regressions, missed edge cases and missing tests with file references.")}>
          <CheckSquareIcon size={14} /><span>Review changes</span><small>Ask in chat</small></button>
        <button className="omp-detail-link" onClick={() => draft("Inspect the current changes and propose a commit message. Show the files and wait for my approval before staging or committing.")}>
          <GitCommitIcon size={14} /><span>Prepare commit</span><small>Ask in chat</small></button>
        <div className="omp-detail-agent-list">{changes.files.map(file => <div className="omp-detail-link" key={file.path} title={file.path}>
          <FileCodeIcon size={12} /><span>{file.path}</span>{file.binary ? <small>Binary</small> : <DiffNumbers {...file} />}
        </div>)}
        {changes.files.length < changes.count && <small>{changes.count - changes.files.length} more tracked files</small>}</div>
      </>}
    </details>}
  </section>;
}

export function UsageDetails({ usage }: { usage: ChatUsage }) {
  const { totals, contextLimit, contextTokens, beforeCompaction } = usage;
  return <details className="omp-lineage omp-detail-section">
    <summary><LightningIcon size={14} /><span>{totals.tokens.toLocaleString()} tokens</span>
      {!!contextLimit && contextTokens !== undefined && <small>{Math.round(contextTokens / contextLimit * 100)}% context</small>}<CaretDownIcon size={12} /></summary>
    <div className="omp-detail-git">
      <span>{totals.input.toLocaleString()} input · {totals.output.toLocaleString()} output</span>
      <span>{totals.cacheRead.toLocaleString()} cache read · {totals.cacheWrite.toLocaleString()} written</span>
      {!!contextLimit && contextTokens !== undefined && <span>{contextTokens.toLocaleString()} / {contextLimit.toLocaleString()} in context</span>}
      {beforeCompaction !== undefined && <span>{beforeCompaction.toLocaleString()} before compaction</span>}
    </div>
  </details>;
}

export function MachineLoad({ load }: { load: NonNullable<OmpWorkspaceStatus["load"]> }) {
  return <section className="omp-detail-section" aria-label="Machine load">
    <header className="omp-detail-heading"><CpuIcon size={15} /><h3>Machine load</h3><small>{load.cores} cores</small></header>
    <div className="omp-detail-link"><span>1 min load</span><small>{load.load1.toFixed(2)}</small></div>
    {([["Memory", load.memory], ["Disk", load.disk]] as const).map(([key, value]) => value !== undefined &&
      <div key={key} className="omp-detail-link"><span>{key}</span><progress aria-label={key} value={value} max={100} /><small>{value}%</small></div>)}
  </section>;
}

const Quota = lazy(() => import("../usage-dashboard").then(module => ({ default: module.Quota })));

export function ProviderLimits({ call, provider }: { call: EngineCall; provider?: string }) {
  const [rows, setRows] = useState<UsageAllowance[]>();
  useEffect(() => {
    let active = true;
    async function read() {
      if (document.hidden) return;
      const reply = await call({ op: "usage-allowance" });
      if (active) setRows(reply?.usageAllowances ?? []);
    }
    void read();
    const timer = window.setInterval(read, 90_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [call]);
  const available = rows?.filter(row => !provider || provider === row.provider);
  if (!available?.length) return null;
  return <section className="omp-detail-section">
    <header className="omp-detail-heading"><GaugeIcon size={14} /><h3>Provider limits</h3></header>
    <ul className="omp-detail-agent-list omp-detail-limits"><Suspense>
      {available.map((row, index) => <Quota key={index} allowance={row} />)}
    </Suspense></ul>
  </section>;
}
