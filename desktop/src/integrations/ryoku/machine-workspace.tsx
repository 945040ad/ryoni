import { ArrowSquareOutIcon, CheckCircleIcon, CircleNotchIcon, ComputerTowerIcon, CubeIcon, DiscIcon, DownloadSimpleIcon, GlobeIcon, HardDrivesIcon, KeyboardIcon, WarningCircleIcon,
  PlayIcon, PlusIcon, SquareIcon, TerminalWindowIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { RyoportConsole, RyoportInput, RyoportInstaller, RyoportJob, RyoportOperation, RyoportReply } from "./ryoku-native-api";
import { ChoiceSelect } from "../../ui/choice-select";
import { Button } from "../../ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs";
import { MachineTargets } from "./machine-targets";
import { request, errorText } from "./machine-requests";
import { InstallerFields, MachineSettings } from "./machine-management";
import "../../ui/transfer-progress.css";
import "./machine-workspace.css";

type Fleet = NonNullable<RyoportReply["ryoportFleet"]>;
type Form = "instant" | "install" | "import" | "build";
const validName = /^[a-z0-9][a-z0-9_.-]{0,62}$/i;
const modes: Record<Form, string> = { instant: "Instant machine", install: "OS installer", import: "Import boot ISO", build: "Build Ryoku ISO" };
const keyAliases: Record<string, string> = {
  Enter: "ret", Escape: "esc", Backspace: "backspace", Delete: "delete", " ": "spc", Home: "home", End: "end",
  PageUp: "pgup", PageDown: "pgdn", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  "-": "minus", "=": "equal", ".": "dot", "/": "slash", ",": "comma", ";": "semicolon", "'": "apostrophe",
  "\\": "backslash", "[": "bracket_left", "]": "bracket_right", "`": "grave_accent",
};

const jobStages: Record<string, string> = {
  resolve: "Finding image", download: "Downloading image", config: "Preparing disks and first boot",
  boot: "Starting machine", done: "Finalizing", cancelled: "Cancelling", error: "Checking result",
};

function transferSize(bytes: number) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GiB`
    : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${Math.round(bytes / 1024)} KiB`;
}

function MachineProgress({ job }: { job: RyoportJob }) {
  const stage = jobStages[job.stage ?? ""] ?? "Starting";
  const transfer = job.transfer;
  return <div className="machine-progress">
    <CircleNotchIcon size={17} className="animate-spin" aria-hidden="true" />
    <div>
      <span><strong>{job.title}</strong><small>{stage}</small></span>
      <progress className="transfer-progress" max={100} value={job.progress} aria-label={`${job.title}, ${stage}`} />
      {transfer && <small>{transferSize(transfer.received)}{transfer.total ? ` / ${transferSize(transfer.total)}` : ""}
        {transfer.rate ? ` · ${transferSize(transfer.rate)}/s` : ""}</small>}
    </div>
    {job.progress !== undefined && <strong>{job.progress}%</strong>}
  </div>;
}

function MachineResult({ job }: { job: RyoportJob }) {
  const failed = job.state === "error";
  return <div className="machine-progress machine-result" data-state={job.state} role={failed ? "alert" : "status"}>
    {failed ? <WarningCircleIcon size={17} /> : <CheckCircleIcon size={17} />}
    <div><span><strong>{job.title}</strong><small>{failed ? "Failed" : "Complete"}</small></span>
      {failed && <small>{job.failure || "Open the job below for details."}</small>}</div>
  </div>;
}

function GuestScreen({ name, running }: { name: string; running: boolean }) {
  const [frame, setFrame] = useState<RyoportConsole>();
  const [displayError, setDisplayError] = useState("");
  const [inputError, setInputError] = useState("");
  const [focused, setFocused] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const queued = useRef(Promise.resolve());
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    let timer: number | undefined;
    let stop: (() => void) | undefined;
    function watch() {
      if (!running || document.hidden) return;
      stop = window.ryoni?.watchMachine(name, result => {
        if (!result) {
          stop?.();
          setFrame(undefined);
          setDisplayError("The display connection was interrupted. Reconnecting…");
          timer = window.setTimeout(watch, 850);
          return;
        }
        setFrame(result.screen);
        setDisplayError(result.error ?? "");
      });
    }
    function visibility() { stop?.(); window.clearTimeout(timer); watch(); }
    watch();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active.current = false;
      stop?.();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [name, running]);

  function send(input: RyoportInput) {
    queued.current = queued.current.then(async () => {
      if (!active.current) return;
      try { await request({ op: "ryoport-input", name, ...input }); if (active.current) setInputError(""); }
      catch (error) { if (active.current) setInputError(errorText(error)); }
    });
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab" || event.key === "Escape" && event.shiftKey) return;
    const lower = event.key.toLowerCase();
    const code = keyAliases[event.key] ?? (/^(?:[a-z0-9]|f[1-9]|f1[0-2])$/.test(lower) ? lower : undefined);
    if (!code) return;
    event.preventDefault();
    const combo = [event.ctrlKey && "ctrl", event.altKey && "alt", event.shiftKey && "shift", event.metaKey && "meta_l", code].filter(Boolean).join("-");
    send({ key: combo });
  }
  return <>
    <div className="visual-stage machine-stage">
      {running && frame
        ? <div ref={viewport} className="visual-frame machine-frame" data-pointer={frame.pointer || undefined} role="application"
            aria-label={`Guest console for ${name}`} tabIndex={0} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onKeyDown={key} onClick={event => {
              viewport.current?.focus();
              if (!frame.pointer) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              send({ x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height });
            }}>
          <img src={`data:image/png;base64,${frame.image}`} alt={`Live display of ${name}`} draggable={false} />
        </div>
        : <div className="visual-idle" data-error={running && !!displayError || undefined} role="status">
          {running && displayError ? <WarningCircleIcon size={24} /> : running ? <CircleNotchIcon className="animate-spin" size={24} /> : <ComputerTowerIcon weight="duotone" size={24} />}
          <strong>{!running ? "Machine is stopped" : displayError ? "Guest display unavailable" : "Connecting to the guest console…"}</strong>
          {running && displayError && <small>{displayError}</small>}
        </div>}
    </div>
    {running && frame && <div className="machine-console-strip"><span><KeyboardIcon size={14} />{focused ? "Keyboard is in the guest" : "Console ready · Click to focus"}</span>
      <small>{frame.width} × {frame.height}</small></div>}
    {running && inputError && <p className="visual-error" role="alert">{inputError}</p>}
  </>;
}

export function MachineWorkspace({ browse, selection, select }: {
  browse: (port: number) => Promise<void>; selection?: string; select: (name: string) => void;
}) {
  const [view, setView] = useState("vms");
  const showingVMs = view === "vms";
  const [fleet, setFleet] = useState<Fleet>();
  const [form, setForm] = useState<Form>();
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [disposable, setDisposable] = useState(false);
  const [installer, setInstaller] = useState<RyoportInstaller>();
  const [disk, setDisk] = useState("");
  const [variant, setVariant] = useState<"plain" | "cachyos">("plain");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [ports, setPorts] = useState<{ name: string; rows: NonNullable<RyoportReply["ryoportPorts"]> }>();
  const activeJobs = fleet?.jobs.filter(job => job.state === "running") ?? [];
  const selectionPending = selection && activeJobs.some(job => job.name === selection);
  const fallbackMachine = selectionPending ? undefined : fleet?.machines.find(row => row.running) ?? fleet?.machines[0];
  const machine = fleet?.machines.find(row => row.name === selection) ?? fallbackMachine;
  useEffect(() => { if (selection) setView("vms"); }, [selection]);
  const refresh = async () => {
    const { ryoportFleet } = await request({ op: "ryoport-fleet" });
    setFleet(ryoportFleet);
  };
  useEffect(() => {
    if (!showingVMs) return;
    let alive = true, timer: number | undefined;
    async function poll() {
      if (!document.hidden) try {
        const response = await request({ op: "ryoport-fleet" });
        if (alive) setFleet(response.ryoportFleet);
      } catch (cause) { if (alive) setError(errorText(cause)); }
      if (alive) timer = window.setTimeout(() => void poll(), 1600);
    }
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [showingVMs]);
  useEffect(() => {
    if (!showingVMs || !machine?.running) return;
    let alive = true;
    void request({ op: "ryoport-ports", name: machine.name }).then(reply => {
      if (alive) setPorts({ name: machine.name, rows: reply.ryoportPorts ?? [] });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [showingVMs, machine?.name, machine?.running]);

  function choose(mode?: Form, iso = "") {
    setForm(mode);
    setError("");
    setDisk(iso);
    setName(iso ? iso.split("/").at(-1)!.replace(/\.iso$/i, "").replace(/[^a-z0-9_.-]+/gi, "-").slice(0, 57) : "");
    setImage(fleet?.images[0]?.os ?? "");
    setDisposable(false);
    setInstaller(undefined);
  }

  async function run(operation: RyoportOperation) {
    if (sending) return;
    setError("");
    setSending(true);
    try {
      const reply = await request({ op: "ryoport-run", ...operation });
      const job = reply.ryoportJob;
      if (job) setFleet(current => current && { ...current, jobs: [job, ...current.jobs.filter(row => row.id !== job.id)].slice(0, 10) });
      if (operation.action === "rename") select(operation.newName);
      else if (reply.ryoportJob?.name) select(reply.ryoportJob.name);
      if (["instant", "install", "import", "build"].includes(operation.action)) choose();
      await refresh();
    } catch (cause) { setError(errorText(cause)); }
    finally { setSending(false); }
  }

  const busy = sending || !!fleet?.jobs.some(job => job.state === "running" && job.name === machine?.name);
  const building = fleet?.jobs.some(job => job.state === "running" && !job.name);
  const selectedJob = activeJobs.length ? undefined : fleet?.jobs[0];
  const availablePorts = machine?.running && ports?.name === machine.name ? ports.rows : [];
  return <Tabs className="machine-workspace" value={view} onValueChange={setView}>
    <TabsList size="segmented" aria-label="Ryoport">
      <TabsTrigger value="vms" aria-label="Virtual machines"><ComputerTowerIcon />VMs</TabsTrigger>
      <TabsTrigger value="servers" aria-label="Servers"><HardDrivesIcon />Servers</TabsTrigger>
      <TabsTrigger value="containers" aria-label="Containers"><CubeIcon />Containers</TabsTrigger>
    </TabsList>
    {!showingVMs && <MachineTargets kind={view === "servers" ? "servers" : "containers"} />}
    <TabsContent value="vms" aria-label="Ryoport machines">
    <div className="machine-toolbar">
      <Button size="compact" variant={form === "instant" ? "secondary" : "ghost-muted"} onClick={() => choose("instant")} disabled={!fleet?.ready}><PlusIcon /> Instant</Button>
      <Button size="compact" variant={form === "install" ? "secondary" : "ghost-muted"} onClick={() => choose("install")} disabled={!fleet?.ready}><DownloadSimpleIcon /> Install</Button>
      <Button size="compact" variant={form === "import" ? "secondary" : "ghost-muted"} onClick={() => choose("import")} disabled={!fleet?.ready}><DiscIcon /> ISO</Button>
      <Button size="compact" variant={form === "build" ? "secondary" : "ghost-muted"} onClick={() => choose("build")}><TerminalWindowIcon /> Build</Button>
      <Button className="ml-auto" size="icon-xs" variant="ghost-muted" aria-label="Open Ryoport" title="Open Ryoport" onClick={() => {
        void request({ op: "ryoport-open", name: machine?.name }).catch(cause => setError(errorText(cause)));
      }}><ArrowSquareOutIcon /></Button>
    </div>
    {form && <form className="machine-create" onSubmit={event => {
      event.preventDefault();
      if (form === "build") void run({ action: "build", variant });
      else if (form === "install" && installer) void run({ action: "install", os: installer.os, release: installer.release, edition: installer.edition });
      else if (validName.test(name) && form === "instant") void run({ action: "instant", name, os: image, disposable });
      else if (validName.test(name) && form === "import") void run({ action: "import", name, path: disk });
    }}>
      <header><strong>{modes[form]}</strong><Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Close machine form" onClick={() => choose()}><XIcon /></Button></header>
      {(form === "instant" || form === "import") && <label className="machine-field">
        <span>Machine name</span><input placeholder="e.g. alpine-dev" maxLength={63} value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {form === "install" && <InstallerFields select={setInstaller} />}
      {form === "instant" && <><label className="machine-field">
        <span>Guest image</span>
        <ChoiceSelect aria-label="Guest image" value={image} disabled={!fleet?.images.length} onValueChange={setImage}>
          {!fleet?.images.length && <option value="" disabled>No images available</option>}
          {fleet?.images.map(entry => <option key={entry.os} value={entry.os} data-detail={entry.size}>{entry.name}</option>)}
        </ChoiceSelect>
      </label>
      <label className="machine-field"><span>Disk changes</span>
        <ChoiceSelect aria-label="Disk changes" value={disposable ? "discard" : "keep"} onValueChange={next => setDisposable(next === "discard")}>
          <option value="keep">Keep across restarts</option><option value="discard" data-detail="First boot only">Discard on shutdown</option>
        </ChoiceSelect>
      </label></>}
      {form === "import" && <Button type="button" variant="outline" size="compact" onClick={async () => {
        try { const path = await window.ryoni?.selectIso(); if (path) choose("import", path); }
        catch (cause) { setError(errorText(cause)); }
      }} title={disk}>{disk.split("/").at(-1) || "Choose ISO"}<DiscIcon /></Button>}
      {form === "build" && <ChoiceSelect aria-label="ISO edition" value={variant} onValueChange={selectedValue => setVariant(selectedValue === "cachyos" ? "cachyos" : "plain")}>
        <option value="plain">Arch</option><option value="cachyos">CachyOS</option></ChoiceSelect>}
      {form === "build" && (!fleet?.build.available || building) && <p>{building ? "An ISO build is running." : fleet?.build.reason ?? "Checking host prerequisites…"}</p>}
      <Button type="submit" size="compact" disabled={sending || (form === "build" ? !fleet?.build.available || building : form === "install" ? !installer
        : !validName.test(name) || !(form === "instant" ? image : disk))}>{form === "build" ? "Build ISO" : form === "install" ? "Prepare installer"
        : form === "instant" ? "Create machine" : "Import ISO"}</Button>
    </form>}
    {error && <p className="visual-error" role="alert">{error}</p>}
    {fleet?.reason && <p className="visual-error">{fleet.reason}</p>}
    {(!!activeJobs.length || selectedJob && selectedJob.state !== "running") && <div className="machine-progress-list" aria-label="Machine job status">
      {activeJobs.map(job => <MachineProgress key={job.id} job={job} />)}
      {selectedJob && selectedJob.state !== "running" && <MachineResult job={selectedJob} />}
    </div>}
    {machine ? <>
      <div className="machine-picker">
        <ComputerTowerIcon size={16} /><ChoiceSelect compact aria-label="Ryoport machine" value={machine.name} onValueChange={selectedValue => { select(selectedValue); setError(""); }}>
          {fleet?.machines.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
        </ChoiceSelect>
        <small data-live={machine.running || undefined}><i />{machine.running ? "Running" : "Stopped"}</small>
        <Button size="compact" disabled={!fleet?.ready || busy} variant={machine.running ? "outline" : "secondary"} onClick={() => {
          void run({ action: machine.running ? "stop" : "start", name: machine.name });
        }}>{busy ? <CircleNotchIcon className="animate-spin" /> : machine.running ? <SquareIcon /> : <PlayIcon />}{machine.running ? "Stop" : "Start"}</Button>
        {machine.running && <Button size="icon-xs" disabled={!machine.spice} variant="ghost-muted" title="Open native SPICE viewer" aria-label="Open native SPICE viewer"
          onClick={() => void run({ action: "console", name: machine.name })}><ArrowSquareOutIcon /></Button>}
      </div>
      <MachineSettings key={`settings:${machine.name}`} machine={machine} busy={busy} run={run} />
      <GuestScreen key={`screen:${machine.name}:${machine.running}`} name={machine.name} running={machine.running} />
    </> : !form && !activeJobs.length && <div className="visual-stage"><div className="visual-idle"><HardDrivesIcon weight="duotone" size={27} />
      <strong>{fleet ? "No local machines" : "Connecting to Ryoport…"}</strong></div></div>}
    {!!availablePorts.length && <div className="machine-ports" aria-label="Forwarded ports">
      {availablePorts.map(port => <Button size="compact" variant="outline" key={port.host} onClick={() => void browse(port.host).catch(cause => setError(errorText(cause)))}>
        <GlobeIcon /> Browser · {port.host}</Button>)}
    </div>}
    {!!fleet?.jobs.length && <details className="machine-job-history"><summary>Job details</summary><section className="machine-jobs" aria-label="Machine jobs">
      {fleet.jobs.map(job => <details key={job.id}>
        <summary><strong>{job.title}</strong><span data-state={job.state}>{job.state === "running" ? jobStages[job.stage ?? ""] ?? "Running"
          : job.state === "done" ? "Done" : "Failed"}</span></summary>
        {job.iso && <Button size="compact" variant="outline" onClick={() => choose("import", job.iso)}><DiscIcon /> Prepare boot test</Button>}
        {job.log && <pre>{job.log}</pre>}
      </details>)}
    </section></details>}
  </TabsContent>
  </Tabs>;
}
