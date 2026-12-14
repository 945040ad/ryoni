import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "../../../../desktop/src/harness/harness-api";
import { harnessNames } from "../../../../desktop/src/harness/harness-api";
import { chatImageBlock, maxToolImageBytes } from "../../chat-images";
import { engineHome } from "../../paths";
import { OmpError } from "../omp/client";
import { count, list, record, string, text, type HarnessAdapter, type HarnessEvents, type HarnessProbe, type HarnessStart, type ToolContent } from "../adapter";
import { instructionsFile } from "../instructions";
import { harnessEnvironment, jsonProcess, missing, pendingReplies, readableFailure, retrying, run } from "../process";
import { toolsExtension } from "./tools-extension";

// Pi's RPC mode. little-coder is Pi with its own tools and prompts for small local models, so it speaks the same.
// https://github.com/earendil-works/pi-mono and https://github.com/itayinbarr/little-coder
const thinking = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export function piAdapter({ id, command, install, environment = {}, flags = [], folder }: { id: Extract<HarnessId, "pi" | "little-coder">; command: string; install: string[];
  environment?: NodeJS.ProcessEnv; flags?: string[]; folder?: string }): HarnessAdapter {
  const name = harnessNames[id];
  const env = (cwd: string, extra: NodeJS.ProcessEnv = {}) => harnessEnvironment(cwd, { ...environment, ...(folder ? { PI_CODING_AGENT_DIR: folder } : {}), ...extra });

  function connect(cwd: string, args: string[], extra: NodeJS.ProcessEnv, receive: (message: Record<string, unknown>) => void, closed: (reason?: string) => void) {
    const replies = pendingReplies(name);
    const child = jsonProcess(command, [...flags, "--mode", "rpc", ...args], { cwd, env: env(cwd, extra), name }, message => {
      if (message.type === "response") replies.settle(message.id, record(message.data), message.success === false ? string(message.error) ?? "" : undefined);
      else receive(message);
    }, reason => { replies.fail(reason ?? `${name} closed unexpectedly.`); closed(reason); });
    const request = (type: string, fields: Record<string, unknown> = {}, timeout?: number) => {
      const number = replies.id(), answer = replies.wait(number, timeout);
      child.send({ id: number, type, ...fields });
      return answer;
    };
    return { ...child, request };
  }

  /** little-coder answers --version with the version of the Pi inside it. */
  async function ownVersion() {
    if (id !== "little-coder") return;
    for (const path of env(homedir()).PATH!.split(":")) {
      const program = await realpath(join(path, command)).catch(() => undefined);
      const version = program && await readFile(join(dirname(program), "../package.json"), "utf8").then(data => string(JSON.parse(data).version)).catch(() => undefined);
      if (version) return version;
    }
  }

  async function probe(): Promise<HarnessProbe> {
    let version: string;
    try { version = await ownVersion() ?? await run(command, ["--version"], 12_000, env(homedir())); }
    catch (error) { return { installed: !missing(error), models: [], problem: missing(error) ? undefined : `${name} did not start.` }; }
    const client = connect(homedir(), ["--no-session"], {}, () => undefined, () => undefined);
    try {
      const { models } = await client.request("get_available_models", {}, 40_000);
      const state = record((await client.request("get_state")).model);
      const rows = list(models).map(record).flatMap(row => string(row.id) && string(row.provider) ? [{ provider: String(row.provider), id: String(row.id), name: string(row.name), context: count(row.contextWindow),
        default: row.id === state.id && row.provider === state.provider, efforts: row.reasoning === false ? [] : thinking.filter(level => {
          const map = record(row.thinkingLevelMap);
          return map[level] !== null && (map[level] !== undefined || !["xhigh", "max"].includes(level));
        }) }] : []);
      return { installed: true, version, signedIn: rows.length > 0, models: rows };
    } catch { return { installed: true, version, models: [], problem: `${name} did not answer.` }; }
    finally { await client.close(); }
  }

  async function start(options: HarnessStart, events: HarnessEvents) {
    const extension = join(engineHome, "harness/pi-tools.mjs");
    await mkdir(dirname(extension), { recursive: true, mode: 0o700 });
    await writeFile(extension, toolsExtension, { mode: 0o600 });
    const sessions = join(engineHome, "harness", id, "sessions"), bare = options.builtins !== "all";
    const args = ["--session-dir", sessions, ...(options.resume ? ["--session", options.resume] : []), "--extension", extension,
      options.persona ? "--system-prompt" : "--append-system-prompt", await instructionsFile(options.instructions),
      ...(options.model ? ["--provider", options.model.provider, "--model", options.model.id] : []), ...(options.effort ? ["--thinking", options.effort] : []),
      ...(bare ? ["--no-builtin-tools", "--no-extensions", "--no-skills", "--no-context-files"] : options.skills.flatMap(path => ["--skill", path]))];
    let spoke = 0, block = "", failed: string | undefined, aborted = false;

    async function asked(frame: Record<string, unknown>) {
      const method = frame.method, title = string(frame.title) ?? "", choices = list(frame.options).flatMap(option => string(option) ?? []);
      const answer = (fields: Record<string, unknown>) => client.send({ type: "extension_ui_response", id: frame.id, ...fields });
      const tool = /^Allow tool: ([\w.-]+)\n?([\s\S]*)$/.exec(title);
      if (method === "select" && tool) {
        const decision = await events.approve({ title: tool[1], detail: tool[2] || undefined });
        return answer({ value: decision === "always" ? "Approve for This Chat" : decision === "once" ? "Approve Once" : "Deny" });
      }
      if (method === "notify" || method === "setStatus") { const said = string(frame.message ?? frame.statusText); if (said && frame.notifyType !== "info") events.status(said); return; }
      if (method !== "select" && method !== "confirm" && method !== "input" && method !== "editor") return;
      const reply = await events.ask(`${name} needs your input`, [{ id: "answer", question: [title, string(frame.message)].filter(Boolean).join("\n"),
        options: method === "confirm" ? [{ label: "Yes" }, { label: "No" }] : choices.map(label => ({ label })) }]);
      const value = reply?.[0] && (reply[0].selectedOptions[0] ?? reply[0].customInput);
      answer(value === undefined ? { cancelled: true } : method === "confirm" ? { confirmed: value === "Yes" } : { value });
    }

    const output = (value: unknown): ToolContent[] => list(record(value).content).map(record).flatMap(part => {
      if (part.type === "text") return text(String(part.text));
      const image = chatImageBlock(part, maxToolImageBytes);
      return image ? [image] : [];
    });

    function receive(frame: Record<string, unknown>) {
      const message = record(frame.message);
      switch (frame.type) {
        case "extension_ui_request": void asked(frame); return;
        case "message_start": if (message.role === "assistant") { block = `m${++spoke}`; events.step(); } return;
        case "message_update": {
          const event = record(frame.assistantMessageEvent), key = `${block}:${event.contentIndex}`;
          if (event.type === "text_delta") events.delta("text", key, String(event.delta));
          if (event.type === "thinking_delta") events.delta("thinking", key, String(event.delta));
          return;
        }
        case "message_end": {
          if (message.role !== "assistant") return;
          list(message.content).map(record).forEach((part, index) => {
            if (part.type === "text") events.block("text", `${block}:${index}`, String(part.text));
            if (part.type === "thinking") events.block("thinking", `${block}:${index}`, String(part.thinking));
          });
          const used = record(message.usage);
          events.usage({ input: count(used.input), output: count(used.output), cacheRead: count(used.cacheRead), cacheWrite: count(used.cacheWrite), cost: count(record(used.cost).total), context: count(used.totalTokens) });
          failed = message.stopReason === "error" ? string(message.errorMessage) ?? "" : undefined;
          aborted = message.stopReason === "aborted";
          return;
        }
        case "tool_execution_start": events.toolStart({ id: String(frame.toolCallId), name: String(frame.toolName), args: record(frame.args) }); return;
        case "tool_execution_update": events.toolUpdate(String(frame.toolCallId), output(frame.partialResult).flatMap(part => part.type === "text" ? [part.text] : []).join("\n")); return;
        case "tool_execution_end": events.toolEnd(String(frame.toolCallId), { content: output(frame.result), isError: frame.isError === true, details: record(record(frame.result).details) }); return;
        case "auto_retry_start": events.status(retrying(name, string(frame.errorMessage))); return;
        case "compaction_end": if (frame.result) events.status(`${name} shortened its memory of this chat.`); return;
        case "agent_settled": events.status(undefined); events.end(aborted ? { aborted: true } : failed !== undefined ? { error: failed } : {}); failed = undefined; aborted = false;
      }
    }

    const client = connect(options.cwd, args, { RYONI_TOOLS_URL: options.tools.url, RYONI_TOOLS_TOKEN: options.tools.token, RYONI_ACCESS: options.access ?? "", ...(bare ? { RYONI_ONLY: "1" } : {}) }, receive, events.closed);
    try {
      const state = await client.request("get_state", {}, 45_000);
      if (typeof state.sessionId === "string") events.native(state.sessionId, string(state.sessionFile));
      void client.request("get_commands").then(({ commands }) => events.commands(list(commands).map(record).flatMap(row => string(row.name) ? [{ name: String(row.name), source: string(row.source), description: string(row.description)?.slice(0, 250) }] : [])))
        .catch(() => undefined);
    } catch (error) { await client.close(); throw new OmpError(readableFailure(name, error instanceof Error ? error.message : "")); }
    return {
      pid: client.pid,
      async send(said: string, images: ToolContent[]) { await client.request("prompt", { message: said, ...(images.length ? { images } : {}) }, 60_000); },
      async steer(said: string) { await client.request("steer", { message: said }); },
      async interrupt() { await client.request("abort"); },
      close: () => client.close(),
    };
  }

  return { id, command, install, signIn: id === "pi" ? "pi" : undefined, probe, start };
}

export const pi = piAdapter({ id: "pi", command: "pi", install: ["@earendil-works/pi-coding-agent"] });

// Its launcher edits the settings in Pi's folder every time it starts, so it gets a folder of its own and the user's Pi stays as it is.
export const littleCoder = piAdapter({ id: "little-coder", command: "little-coder", install: ["little-coder"], flags: ["--no-update-check"], folder: join(engineHome, "harness/little-coder/agent") });
