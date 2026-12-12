import type { ProwlSnapshot } from "../prowl-api";
import type { UsageOverview } from "../usage-api";
import { Button } from "../ui/button";
import "./prowl.css";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat();
const duration = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function headroom(tokens: number, input: number, activeDays: number) {
  if (!input || !activeDays) return;
  const hours = tokens / (input / activeDays) * 24;
  if (!Number.isFinite(hours)) return;
  if (!tokens) return "0 min";
  if (hours < 1 / 60) return "<1 min";
  if (hours < 1) return `≈${duration.format(hours * 60)} min`;
  if (hours < 24) return `≈${duration.format(hours)} h`;
  return `≈${duration.format(hours / 24)} days`;
}

export function ProwlDashboardCard({ snapshot, failed, enabled, usage, open }: {
  snapshot?: ProwlSnapshot; failed: boolean; enabled: boolean; usage?: UsageOverview; open: () => void;
}) {
  const projects = snapshot?.projects ?? [];
  const saved = projects.reduce((sum, item) => sum + item.savedTokens, 0);
  const queries = projects.reduce((sum, item) => sum + item.queries, 0);
  const activeDays = usage?.daily.filter(row => row.tokens > 0).length ?? 0;
  const estimate = headroom(saved, usage?.totals.input ?? 0, activeDays);
  return <section className="prowl-dashboard-card" aria-labelledby="prowl-savings-title">
    <header>
      <div><h2 id="prowl-savings-title">Prowl savings</h2><small>{snapshot?.version ? `${projects.length} registered ${projects.length === 1 ? "project" : "projects"}` : "Lifetime project totals"}</small></div>
      <Button type="button" variant="outline" size="compact" onClick={open}>Prowl settings</Button>
    </header>
    {!snapshot ? <p className="prowl-empty">{failed ? "Could not load Prowl savings." : "Reading project savings…"}</p>
      : !snapshot.version ? <p className="prowl-empty">Prowl is unavailable on this device.</p> : <>
      <dl className="prowl-metrics">
        <div><dt>Estimated tokens saved</dt><dd title={exact.format(saved)}>{compact.format(saved)}</dd><small>{compact.format(queries)} measured answers, lifetime</small></div>
        <div title="Lifetime estimated savings divided by recorded OMP input per active day"><dt>Estimated subscription extension</dt><dd>{estimate ?? "—"}</dd>
          <small>{estimate ? `Equivalent at your input rate across ${activeDays} active ${activeDays === 1 ? "day" : "days"}` : "Available after OMP records input usage"}</small></div>
      </dl>
      <footer><span>Estimate compares Prowl context with reading the cited files.</span>
        <span>{snapshot.incomplete ? "Some project counters unavailable" : enabled ? "Prowl on" : "Prowl off"}</span></footer>
      {!!projects.length && <details className="prowl-dashboard-projects">
        <summary>Project breakdown</summary>
        <ul>{projects.map(row => <li key={row.path} title={row.path}>
          <span>{row.name}</span><small>{row.countersUnavailable ? "Unavailable" : row.indexed || row.queries ? `${compact.format(row.queries)} answers` : "Index pending"}</small>
          <strong>{row.countersUnavailable ? "—" : `${compact.format(row.savedTokens)} tokens`}</strong>
        </li>)}</ul>
      </details>}
    </>}
  </section>;
}
