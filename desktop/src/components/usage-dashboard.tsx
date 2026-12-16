import {
  ChartBarIcon, CaretDownIcon as ChevronDown, CaretRightIcon as ChevronRight,
  WarningCircleIcon as CircleAlert, ArrowsClockwiseIcon as RotateCw,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { EngineCall } from "../engine-api";
import { providerName, routineLabel, taskStatusLabels, type Routine, type Task, type Workspace } from "../model";
import type { UsageAllowance, UsageOverview } from "../usage-api";
import type { ProwlSnapshot } from "../prowl-api";
import { ProwlDashboardCard } from "./prowl-dashboard";
import { Button } from "../ui/button";
import { ProviderMark } from "../ui/provider-mark";
import { sampleUsage } from "./sample-usage";
import "./usage-dashboard.css";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const dateWithTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function cost(value: number) {
  return value > 0 && value < .01 ? "< $0.01" : currency.format(value);
}

function formatStamp(value: number) {
  const milliseconds = value > 0 && value < 100_000_000_000 ? value * 1000 : value;
  return Number.isFinite(milliseconds) ? dateWithTime.format(milliseconds) : "";
}

type Metric = "tokens" | "cost";

function chartLimit(peak: number) {
  if (peak <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  return ([1, 2, 2.5, 5, 10].find(step => step * magnitude >= peak) ?? 10) * magnitude;
}

function UsageChart({ overview, metric }: { overview: UsageOverview; metric: Metric }) {
  const days = overview.daily;
  const limit = chartLimit(Math.max(0, ...days.map(day => day[metric])));
  const [picked, setPicked] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const inspected = days.find(day => day.date === (hovered ?? picked));
  const cursor = days.some(day => day.date === picked) ? picked : days.filter(day => day[metric] > 0).at(-1)?.date;
  const scale = metric === "tokens" ? (value: number) => compact.format(value) : cost;

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case "ArrowLeft": index -= 1; break;
      case "ArrowRight": index += 1; break;
      case "Home": index = 0; break;
      case "End": index = days.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const day = days[Math.max(0, Math.min(index, days.length - 1))];
    setPicked(day.date);
    buttons.current.get(day.date)?.focus();
  }

  if (!limit) return <div className="usage-plot-empty">
    <ChartBarIcon size={18} aria-hidden="true" />
    <p>{metric === "cost" ? "No model costs recorded in this period." : "No model tokens recorded in this period."}</p>
  </div>;
  const ticks = [days[0], ...(days.length > 12 ? [days[Math.floor(days.length / 2)]] : []), ...(days.length > 1 ? [days.at(-1)!] : [])];
  return <div className="usage-chart" data-metric={metric}>
    <div className="usage-chart-caption">
      <span><i aria-hidden="true" />{metric === "tokens" ? "Daily tokens" : "Daily estimated cost"}</span>
      {inspected && <span className="usage-chart-inspection">
        <time dateTime={inspected.date}>{shortDate.format(new Date(`${inspected.date}T12:00:00`))}</time>
        <strong>{metric === "tokens" ? `${inspected.tokens.toLocaleString()} tokens` : cost(inspected.cost)}</strong>
      </span>}
    </div>
    <div className="usage-chart-plot">
      <div className="usage-chart-scale" aria-hidden="true"><span>{scale(limit)}</span><span>{scale(limit / 2)}</span><span>{scale(0)}</span></div>
      <div className="usage-chart-body">
        <ol className="usage-chart-bars" aria-label={metric === "tokens" ? "Daily tokens used" : "Daily estimated cost"} onPointerLeave={() => setHovered(undefined)}>
          {days.map((day, index) => {
            const date = shortDate.format(new Date(`${day.date}T12:00:00`));
            return <li key={day.date}>
              <button type="button" ref={node => {
                if (node) buttons.current.set(day.date, node);
                else buttons.current.delete(day.date);
              }} tabIndex={cursor === day.date ? 0 : -1} data-inspected={inspected?.date === day.date || undefined}
                aria-label={`${date}, ${day.tokens.toLocaleString()} tokens, ${cost(day.cost)}`}
                onPointerEnter={() => setHovered(day.date)} onFocus={() => setPicked(day.date)} onClick={() => setPicked(day.date)}
                onKeyDown={event => move(event, index)}>
                <span className="usage-chart-bar" data-populated={day[metric] > 0 || undefined}
                  style={{ height: `${100 * day[metric] / limit}%` }} aria-hidden="true" />
              </button>
            </li>;
          })}
        </ol>
        <div className="usage-chart-dates" aria-hidden="true">{ticks.map(day =>
          <span key={day.date}>{shortDate.format(new Date(`${day.date}T12:00:00`))}</span>)}</div>
      </div>
    </div>
  </div>;
}

export function Quota({ allowance }: { allowance: UsageAllowance }) {
  const { provider, label, account, usedPercent, used, limit, remaining, resetsAt, unit } = allowance;
  const raw = usedPercent ?? (used !== undefined && limit ? 100 * used / limit : undefined);
  const percent = raw !== undefined && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : undefined;
  const left = percent === undefined ? undefined : 100 - percent;
  const quantity = unit !== "percent" && used !== undefined && limit !== undefined ? `${decimal.format(used)} / ${decimal.format(limit)}${unit ? ` ${unit}` : ""}` : "";
  const balance = remaining !== undefined && (unit !== "percent" || percent === undefined) ? `${decimal.format(remaining)}${unit ? ` ${unit}` : ""} left` : "";
  return <li className="usage-quota" data-depleted={left === 0 || undefined}>
    <div className="usage-provider-row"><span className="usage-provider-icon"><ProviderMark provider={provider} size={14} /></span><div><strong>{label}</strong>
      <small>{providerName(provider)}{account ? ` · ${account}` : ""}</small></div>
      <span className="usage-quota-value">{left === undefined ? balance || quantity : <><strong>{decimal.format(left)}%</strong> left</>}</span>
    </div>
    {left !== undefined && <div className="usage-meter"><progress max={100} value={left} aria-label={`${label} remaining`} /></div>}
    {(resetsAt || ((balance || quantity) && percent !== undefined)) && <div className="usage-quota-meta">
      {!!(balance || quantity) && percent !== undefined && <span>{balance || quantity}</span>}
      {!!resetsAt && <span>Resets {formatStamp(resetsAt)}</span>}
    </div>}
  </li>;
}

function UsageIssue({ children }: { children: string }) {
  return <p className="usage-empty usage-error" role="status"><CircleAlert size={14} />{children}</p>;
}

export function UsageDashboard({ call, workspace, openTask, openRoutine, navigate, openProwl }: {
  call: EngineCall; workspace: Workspace; openTask: (task: Task) => void;
  openRoutine: (routine: Routine) => void; navigate: (view: "tasks" | "routines") => void; openProwl: () => void;
}) {
  const [actualOverview, setOverview] = useState<UsageOverview>();
  const [actualProwl, setProwl] = useState<ProwlSnapshot>();
  const [prowlError, setProwlError] = useState(false);
  const [metric, setMetric] = useState<Metric>("tokens");
  const [showProviders, setShowProviders] = useState(false);
  const [actualAllowances, setAllowances] = useState<UsageAllowance[]>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [overviewError, setOverviewError] = useState(false);
  const [allowanceError, setAllowanceError] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    const requests = [
      call({ op: "prowl-overview", refresh: refresh > 0 }).then(reply => {
        if (!mounted) return;
        if (reply?.prowlOverview) setProwl(reply.prowlOverview);
        setProwlError(!reply?.prowlOverview);
      }),
      call({ op: "usage-overview" }).then(reply => {
        if (!mounted) return;
        setOverviewError(!reply?.usageOverview);
        if (reply?.usageOverview) setOverview(reply.usageOverview);
      }),
      call({ op: "usage-allowance", refresh: refresh > 0 }).then(reply => {
        if (!mounted) return;
        setAllowanceError(!Array.isArray(reply?.usageAllowances));
        if (Array.isArray(reply?.usageAllowances)) setAllowances(reply.usageAllowances);
      }),
    ];
    void Promise.allSettled(requests).then(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [call, refresh]);

  const [preview, setPreview] = useState(false);
  const empty = actualOverview?.totals.calls === 0 && !actualAllowances?.length && !actualProwl?.projects.length;
  const sample = preview && empty ? sampleUsage() : undefined;
  const overview = sample?.overview ?? actualOverview;
  const allowances = sample?.allowances ?? actualAllowances;
  const prowl = sample?.prowl ?? actualProwl;
  const taskMap = new Map(workspace.tasks.map(task => [task.id, task]));
  const botNames = new Map(workspace.bots.map(bot => [bot.id, bot.name]));
  const threadMap = new Map(workspace.threads.map(thread => [thread.id, thread]));
  const lastRun = new Map<string, number>();
  for (const run of workspace.runs) lastRun.set(run.taskId, Math.max(lastRun.get(run.taskId) ?? 0, run.at));
  const tasks = workspace.tasks.map((task, index) => {
    const thread = task.threadId ? threadMap.get(task.threadId) : undefined;
    const message = task.messageId ? thread?.messages.find(item => item.id === task.messageId) : undefined;
    return { task, index, at: Math.max(lastRun.get(task.id) ?? 0, message?.at ?? 0) };
  }).sort((left, right) => right.at - left.at || right.index - left.index).slice(0, 5);
  const upcoming = workspace.routines.filter(routine => !routine.paused && taskMap.has(routine.taskId))
    .sort((left, right) => (left.nextAt ?? Infinity) - (right.nextAt ?? Infinity)).slice(0, 5);

  return <main className="usage-dashboard" aria-label="Dashboard">
    <header className="usage-dashboard-bar">
      <h1 style={{marginRight: "auto"}}>Dashboard{sample && " · Sample usage"}</h1>
      {empty && !loading && <Button size="sm" variant="outline" aria-pressed={!!sample} onClick={() => setPreview(!preview)}>
        {sample ? "Show my usage" : "Preview sample usage"}
      </Button>}
      <Button size="icon-sm" variant="ghost-muted" aria-label="Refresh dashboard" title="Refresh dashboard" disabled={loading}
        onClick={() => setRefresh(current => current + 1)}><RotateCw /></Button>
    </header>
    <div className="usage-dashboard-scroll"><div className="usage-dashboard-grid">
      <div className="usage-overview">
        <section className="usage-model-card" aria-labelledby="usage-model-title" data-metric={metric}>
          <header className="usage-model-header">
            <div><h2 id="usage-model-title">Model usage</h2>{overview && <p>Last {overview.days} days</p>}</div>
            {overview && <div className="usage-metric-toggle" role="group" aria-label="Usage chart metric">
              <button type="button" aria-pressed={metric === "tokens"} onClick={() => setMetric("tokens")}>Tokens</button>
              <button type="button" aria-pressed={metric === "cost"} onClick={() => setMetric("cost")}>Cost</button>
            </div>}
          </header>
          {overviewError && <UsageIssue>Could not refresh usage history.</UsageIssue>}
          {!overview && !overviewError && <p className="usage-empty" role="status">Loading model usage…</p>}
          {overview && <>
            <dl className="usage-totals">
              <div data-metric-active={metric === "tokens" || undefined}>
                <dt>Tokens</dt><dd title={overview.totals.tokens.toLocaleString()}>{compact.format(overview.totals.tokens)}</dd>
              </div>
              <div><dt>Model calls</dt><dd>{compact.format(overview.totals.calls)}</dd></div>
              <div data-metric-active={metric === "cost" || undefined}><dt>Estimated cost</dt><dd>{cost(overview.totals.cost)}</dd></div>
            </dl>
            <UsageChart overview={overview} metric={metric} />
            {overview.limited && <p className="usage-caption">Usage history is partial.</p>}
          </>}
        </section>
        <ProwlDashboardCard snapshot={prowl} failed={prowlError} usage={overview}
          enabled={workspace.preferences.prowlEnabled !== false} open={openProwl} />
      </div>
      <div className="usage-dashboard-columns">
        <div className="usage-dashboard-column">
          {!!overview?.providers.length && <section className="usage-card usage-breakdown-card" aria-labelledby="usage-breakdown-title">
            <header><h2 id="usage-breakdown-title">Usage by provider</h2></header>
            <ul className="usage-provider-list" id="usage-provider-breakdown" aria-labelledby="usage-breakdown-title">
              {overview.providers.slice(0, showProviders ? undefined : 4).map(({ provider, totals }) => <li key={provider} className="usage-provider-row">
                <span className="usage-provider-icon"><ProviderMark provider={provider} size={13} /></span><strong>{providerName(provider)}</strong>
                <span title={totals.tokens.toLocaleString()}>{compact.format(totals.tokens)} tokens</span>
                {/* Ember is shown as its share of the month in Ryoku Settings, never in dollars */}
                <span className="usage-provider-cost">{provider === "ember" ? "Included" : cost(totals.cost)}</span>
              </li>)}
            </ul>
            {overview.providers.length > 4 && <Button className="usage-show-providers" size="compact" variant="ghost-muted"
              aria-expanded={showProviders} aria-controls="usage-provider-breakdown" onClick={() => setShowProviders(value => !value)}>
              {showProviders ? "Show fewer providers" : `Show all ${overview.providers.length} providers`}<ChevronDown />
            </Button>}
          </section>}
          <section className="usage-card usage-tasks-card" aria-labelledby="usage-tasks-title">
            <header><h2 id="usage-tasks-title">Recent tasks</h2>
              <Button variant="ghost-muted" size="compact" onClick={() => navigate("tasks")}>All tasks</Button></header>
            {tasks.length ? <ul className="usage-work-list">{tasks.map(({ task, at }) => <li key={task.id}>
              <button type="button" onClick={() => openTask(task)}>
                <span><strong>{task.title}</strong><small>{botNames.get(task.botId)}{at ? ` · ${shortDate.format(at)}` : ""}</small></span>
                <small className="usage-task-status" data-state={task.status}>{taskStatusLabels[task.status]}</small><ChevronRight size={13} />
              </button>
            </li>)}</ul> : <p className="usage-empty">No tasks yet.</p>}
          </section>
        </div>
        <div className="usage-dashboard-column">
          <section className="usage-card usage-allowance-card" aria-labelledby="usage-allowance-title">
            <header><h2 id="usage-allowance-title">Provider allowances</h2></header>
            {allowanceError && <UsageIssue>Could not refresh provider allowances.</UsageIssue>}
            {!allowances && !allowanceError && <p className="usage-empty" role="status">Loading provider allowances…</p>}
            {allowances && (allowances.length ? <ul className="usage-quotas">{allowances.map((item, index) =>
              <Quota key={`${item.provider}-${item.label}-${item.account}-${index}`} allowance={item} />)}</ul>
              : <p className="usage-empty">Connected providers have not reported allowances.</p>)}
          </section>
          <section className="usage-card usage-routines-card" aria-labelledby="usage-routines-title">
            <header><h2 id="usage-routines-title">Upcoming automations</h2>
              <Button variant="ghost-muted" size="compact" onClick={() => navigate("routines")}>All automations</Button></header>
            {upcoming.length ? <ul className="usage-work-list">{upcoming.map(routine => {
              const task = taskMap.get(routine.taskId)!;
              return <li key={routine.id}><button type="button" onClick={() => openRoutine(routine)}>
                <span><strong>{task.title}</strong><small>{botNames.get(routine.botId) ?? routineLabel(routine)}</small></span>
                <small>{routine.nextAt ? formatStamp(routine.nextAt) : routineLabel(routine)}</small><ChevronRight size={13} />
              </button></li>;
            })}</ul> : <p className="usage-empty">No automations scheduled.</p>}
          </section>
        </div>
      </div>
    </div></div>
  </main>;
}
