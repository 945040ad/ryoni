import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, readdir, readlink } from "node:fs/promises";
import { basename } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { promisify } from "node:util";
import type { TerminalFrame, TerminalInfo } from "../../desktop/src/workspace-tools-api";
import { OmpError } from "./harness/omp/client";
import { projectDirectory } from "./projects/projects";

const exec = promisify(execFile);
const scrollback = 400_000;
const limit = 16;

interface Terminal extends TerminalInfo {
  child: ChildProcess;
  output: string;
  tty?: Promise<string | undefined>;
  watchers: Set<(frame: TerminalFrame) => void>;
  code?: number | null;
}
const terminals = new Map<string, Terminal>();

const describe = ({ id, cwd, title, exited }: Terminal): TerminalInfo => ({ id, cwd, title, exited });
const size = (value: unknown, fallback: number, max: number) =>
  Number.isSafeInteger(value) ? Math.max(2, Math.min(max, value as number)) : fallback;

function find(id: string) {
  const terminal = terminals.get(id);
  if (!terminal) throw new OmpError("This terminal has closed.");
  return terminal;
}

async function childrenOf(pid: number | string) {
  const tasks = await readdir(`/proc/${pid}/task`).catch(() => []);
  const rows = await Promise.all(tasks.map(task => readFile(`/proc/${pid}/task/${task}/children`, "utf8").catch(() => "")));
  return rows.join(" ").split(" ").filter(Boolean);
}

/** A shell waiting at its prompt is idle. One that runs a program is not. */
export async function terminalsBusy() {
  for (const { child, exited } of terminals.values()) {
    if (exited) continue;
    for (const shell of await childrenOf(child.pid!)) if ((await childrenOf(shell)).length) return true;
  }
  return false;
}

/** The pseudo-terminal `script` opened, read from its shell's standard input. */
async function ttyOf(pid: number) {
  for (let attempt = 0; attempt < 40; attempt++) {
    for (const child of await childrenOf(pid)) {
      const path = await readlink(`/proc/${child}/fd/0`).catch(() => "");
      if (path.startsWith("/dev/pts/")) return path;
    }
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}

async function resize(terminal: Terminal, cols: number, rows: number) {
  const tty = await (terminal.tty ??= ttyOf(terminal.child.pid!));
  if (tty && !terminal.exited) await exec("stty", ["-F", tty, "cols", String(cols), "rows", String(rows)], { timeout: 1500 }).catch(() => undefined);
}

// ponytail: util-linux `script` provides the pseudo-terminal, so no native module is built per Electron
// and Node release. Move to a small helper of our own if a target system ships without it.
export async function openTerminal(path: string, cols: unknown, rows: unknown): Promise<TerminalInfo> {
  const cwd = await projectDirectory(path);
  for (const [id, terminal] of terminals) if (terminal.exited && !terminal.watchers.size) terminals.delete(id);
  if ([...terminals.values()].filter(terminal => !terminal.exited).length >= limit) throw new OmpError("Close a terminal before opening another.");
  const shell = process.env.SHELL || "/bin/sh";
  const width = size(cols, 80, 500), height = size(rows, 24, 300);
  const env: NodeJS.ProcessEnv = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", RYONI_TERMINAL_SHELL: shell };
  for (const key of Object.keys(env)) if (/^(RYONI_(?!TERMINAL_SHELL)|ELECTRON_|NODE_PATH$|NODE_OPTIONS$)/.test(key)) delete env[key];
  // The size is set before the shell draws its first prompt.
  const child = spawn("script", ["-qfec", `stty cols ${width} rows ${height}; s="$RYONI_TERMINAL_SHELL"; unset RYONI_TERMINAL_SHELL; export SHELL="$s"; exec "$s" -i`, "/dev/null"],
    { cwd, env: { ...env, SHELL: "/bin/sh" }, stdio: ["pipe", "pipe", "ignore"], detached: true });
  await new Promise<void>((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", () => reject(new OmpError("Install util-linux’s “script” command to use the terminal.")));
  });
  const terminal: Terminal = { id: randomUUID(), cwd, title: basename(shell), child, output: "", watchers: new Set() };
  terminals.set(terminal.id, terminal);
  const decoder = new StringDecoder("utf8");
  child.stdin!.on("error", () => undefined);
  child.stdout!.on("data", (chunk: Buffer) => {
    const data = decoder.write(chunk);
    if (!data) return;
    terminal.output = (terminal.output + data).slice(-scrollback);
    for (const send of terminal.watchers) send({ data });
  });
  child.once("close", code => {
    terminal.exited = true;
    terminal.code = code;
    for (const send of terminal.watchers) send({ exited: true, code });
  });
  return describe(terminal);
}

export function writeTerminal(id: string, data: unknown) {
  const terminal = find(id);
  if (typeof data !== "string" || data.length > 1_000_000) throw new OmpError("This terminal input is too large.");
  if (!terminal.exited) terminal.child.stdin!.write(data);
}

export async function resizeTerminal(id: string, cols: unknown, rows: unknown) {
  await resize(find(id), size(cols, 80, 500), size(rows, 24, 300));
}

export function closeTerminal(id: string) {
  const terminal = terminals.get(id);
  if (!terminal) return;
  terminals.delete(id);
  // Older `script` versions ignore SIGHUP. Killing it hangs up the terminal, which ends the shell and its program.
  if (!terminal.exited) terminal.child.kill("SIGKILL");
}

export function closeTerminals() { for (const id of [...terminals.keys()]) closeTerminal(id); }

/** Holds the program back while a viewer catches up, so its output is never collected in memory. */
export function holdTerminal(id: string, held: boolean) {
  const output = terminals.get(id)?.child.stdout;
  if (held) output?.pause(); else output?.resume();
}

export function watchTerminal(id: string, send: (frame: TerminalFrame) => void) {
  const terminal = terminals.get(id);
  if (!terminal) { send({ exited: true }); return () => {}; }
  send({ replay: terminal.output, ...(terminal.exited && { exited: true, code: terminal.code }) });
  terminal.watchers.add(send);
  return () => { terminal.watchers.delete(send); };
}
