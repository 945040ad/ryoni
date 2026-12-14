import { ArrowCounterClockwiseIcon, ArrowLeftIcon } from "@phosphor-icons/react";
import { diffLines } from "diff";
import { useEffect, useMemo, useState } from "react";
import type { EngineCall } from "../../engine-api";
import type { OmpSkillComparison, OmpSkillRevision } from "./library-api";
import { Button } from "../../ui/button";

const changes: Record<OmpSkillRevision["change"], string> = {
  original: "First recorded version", edited: "Edited in Ryoni", external: "Changed on disk", restored: "Restored",
};

function Comparison({ compare }: { compare: OmpSkillComparison }) {
  const diff = useMemo(() => diffLines(compare.before, compare.after, { timeout: 150 }), [compare]);
  if (!diff) return <div className="omp-skill-large-diff">
    <section><h3>Previous</h3><pre>{compare.before}</pre></section>
    <section><h3>Saved version</h3><pre>{compare.after}</pre></section>
  </div>;
  return <pre className="omp-skill-diff" aria-label="Line changes">{diff.map((part, index) => {
    const sign = part.added ? "+" : part.removed ? "−" : " ";
    return <span key={index} data-change={part.added ? "added" : part.removed ? "removed" : undefined}>
      {part.value.replace(/\n$/, "").split("\n").map((line, number) =>
        <span key={number}><i aria-hidden="true">{sign}</i>{line}</span>)}
    </span>;
  })}</pre>;
}

export function SkillHistory({ call, cwd, skillId, history, file, editable, busy, restore, openFile, close }: {
  call: EngineCall; cwd?: string; skillId: string; history: OmpSkillRevision[]; file?: string; editable?: boolean; busy: boolean;
  restore: (revision: OmpSkillRevision) => Promise<boolean>; openFile: (file: string) => void; close: () => void;
}) {
  const [selected, setSelected] = useState(history[0]?.id);
  const [compare, setCompare] = useState<OmpSkillComparison>();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    setCompare(undefined);
    setError("");
    void call({ op: "omp-skill-change", cwd, id: skillId, version: selected }).then(result => {
      if (!live) return;
      if (result?.ompSkillComparison) setCompare(result.ompSkillComparison);
      else setError(result?.ompSkillError ?? "This revision could not be read.");
    });
    return () => { live = false; };
  }, [call, cwd, selected, skillId]);

  const version = compare?.revision;
  const sameFile = version?.path === file;
  const current = version && history.find(row => row.path === version.path)?.id === version.id;
  return <section className="omp-skill-history" aria-label="Version history">
    <header>
      <Button size="xs" variant="ghost-muted" disabled={busy} onClick={close}><ArrowLeftIcon />Back to file</Button>
      <h3>Version history</h3>
    </header>
    <div className="omp-skill-history-grid">
      <nav aria-label="Saved revisions">
        {history.map(row => <button type="button" key={row.id} disabled={busy} onClick={() => { setSelected(row.id); setConfirm(false); }}
          aria-current={selected === row.id ? "true" : undefined}>
          <span><strong>v{row.version}</strong><small>{row.path}</small></span>
          <small>{row.restoredFrom ? `Restored v${row.restoredFrom}` : changes[row.change]}</small>
          <time dateTime={new Date(row.time).toISOString()}>{new Date(row.time).toLocaleString()}</time>
        </button>)}
        {!history.length && <p>Open an editable file to record its first version.</p>}
      </nav>
      <section className="omp-skill-history-compare" aria-label="Revision comparison">
        {error ? <p role="alert">{error}</p> : !compare || !version ? <p role="status">{selected ? "Reading revision…" : "Choose a revision"}</p> :
          <>
            <header><span><strong>{version.path}</strong><small>{current ? "Current version" : `v${version.version}`}</small></span>
              {!sameFile && <Button size="xs" variant="outline" disabled={busy} onClick={() => openFile(version.path)}>Open file</Button>}
              {sameFile && !current && editable && !confirm && <Button size="xs" variant="outline" disabled={busy}
                onClick={() => setConfirm(true)}><ArrowCounterClockwiseIcon />Restore</Button>}
            </header>
            {confirm && <div className="omp-skill-restore">
              <span>Restore v{version.version} as a new version?</span>
              <Button size="xs" variant="ghost-muted" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
              <Button size="xs" disabled={busy} onClick={async () => {
                if (await restore(version)) { setConfirm(false); close(); }
                else setError("The file could not be restored. Close history to see the current file.");
              }}>Restore version</Button>
            </div>}
            <Comparison compare={compare} />
          </>}
      </section>
    </div>
  </section>;
}
