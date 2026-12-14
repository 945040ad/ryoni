import { CircleNotchIcon, HandPalmIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { OmpLiveState } from "../omp-chat-api";
import type { OmpActivity } from "../omp-transcript-api";
import "./live-turn-status.css";

function elapsed(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}

function activeRows(rows: readonly OmpActivity[]): OmpActivity[] {
  return rows.flatMap(row => {
    const children = activeRows(row.children ?? []);
    return row.state === "running" ? [row, ...children] : children;
  });
}

function describe(output: OmpLiveState, quiet: number) {
  const rows = activeRows(output.streamActivity ?? []);
  const agents = rows.filter(row => row.kind === "subagent");
  if (agents.length) return `${agents.length} ${agents.length === 1 ? "subagent" : "subagents"} running`;
  const tool = rows.filter(row => row.kind === "tool").at(-1);
  if (tool) {
    if (tool.name === "ryoni_ryoport") return "Using Ryoport";
    if (tool.name === "ryoni_ryoku") return "Using Ryoku desktop controls";
    if (tool.visual === "browser") return "Using the browser";
    if (tool.visual === "computer") return "Using the desktop";
    if (tool.name === "ryoni_prowl") return "Using Prowl";
    if (tool.name === "web_search") return "Searching the web";
    if (tool.name === "web_fetch") return "Reading a web page";
    if (tool.name === "bash") return "Running a command";
    if (tool.name === "read") return "Reading a file";
    if (tool.name === "edit" || tool.name === "write") return "Editing files";
    if (tool.name === "grep" || tool.name === "find") return "Searching files";
    return `Tool · ${tool.name.replaceAll("_", " ")}`;
  }
  if (rows.some(row => row.kind === "reasoning")) return "Thinking";
  if (output.writing && quiet < 3) return "Streaming a reply";
  if (quiet >= 15) return "Waiting for the next update";
  if (output.status) return output.status;
  if (!output.stream && !output.streamThinking && !output.streamActivity?.length) return "Waiting for model output";
  return "Between updates";
}

export function LiveTurnStatus({ output, waiting }: { output: OmpLiveState; waiting?: "approval" | "input" }) {
  const [firstSeen] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const startedAt = output.startedAt ?? firstSeen;
  const quiet = Math.max(0, Math.floor((now - (output.updatedAt ?? startedAt)) / 1000));
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const label = waiting === "approval" ? "Waiting for approval" : waiting === "input" ? "Waiting for your input" : "Working";
  const detail = waiting ? "" : describe(output, quiet);
  const Icon = waiting ? HandPalmIcon : CircleNotchIcon;
  return <div className="live-turn-status" data-waiting={!!waiting || undefined}>
    <Icon size={14} aria-hidden="true" />
    <div role="status" aria-live="polite" className="live-turn-copy">
      <strong className={waiting ? undefined : "text-live"}>{label}</strong>
      {detail && <span>{detail}</span>}
    </div>
    <div className="live-turn-times">
      {quiet >= 15 && !waiting && <span className="live-turn-idle">No new output for {elapsed(quiet)}</span>}
      <span className="live-turn-clock" aria-label={`Elapsed time ${elapsed(seconds)}`}>{elapsed(seconds)}</span>
    </div>
  </div>;
}
