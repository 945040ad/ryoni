import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { AcpAgent, AcpRegistryEntry } from "../../../../desktop/src/harness/harness-api";
import { engineHome } from "../../paths";
import { OmpError } from "../omp/client";
import { list, record, string, text, type HarnessAdapter, type HarnessEvents, type HarnessProbe, type HarnessStart } from "../adapter";
import { harnessEnvironment, jsonProcess, pendingReplies, readableFailure } from "../process";

// Any agent that speaks the Agent Client Protocol (agentclientprotocol.com), added the way T3 Code
// and Zed add them: Ryoni runs its command and they talk JSON-RPC over stdin and stdout.
const file = () => join(engineHome, "acp-agents.json");
const registryFile = () => join(engineHome, "acp-registry.json");
const registryUrl = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";

export function readAgents(): AcpAgent[] {
  try { return (JSON.parse(readFileSync(file(), "utf8")) as AcpAgent[]).filter(agent => agent?.id && agent.command && Array.isArray(agent.args)); } catch { return []; }
}
async function writeAgents(agents: AcpAgent[]) {
  await mkdir(engineHome, { recursive: true });
  const tmp = `${file()}.new`;
  await writeFile(tmp, JSON.stringify(agents, null, 2), { mode: 0o600 });
  await rename(tmp, file());
}

// --- the public list of ACP agents, read once a day

type RawAgent = { id: string; name: string; description?: string; version?: string; distribution?: Record<string, any> };
const onPath = (command: string) => (process.env.PATH ?? "").split(":").concat(join(process.env.HOME ?? "", ".local/bin")).some(dir => dir && existsSync(join(dir, command)));

/** How to start a registry agent on this computer, or what to download first. */
export function launchOf(agent: RawAgent): Pick<AcpRegistryEntry, "launch" | "download"> {
  const { npx, uvx, binary } = agent.distribution ?? {};
  const bin = binary?.[`linux-${process.arch === "arm64" ? "aarch64" : "x86_64"}`];
  const own = bin && String(bin.cmd).split("/").at(-1);
  // a program already installed wins over a download
  if (own && onPath(own)) return { launch: { command: own, args: list(bin.args).map(String), env: record(bin.env) as Record<string, string> } };
  if (npx?.package) return { launch: { command: "npx", args: ["-y", String(npx.package), ...list(npx.args).map(String)], env: record(npx.env) as Record<string, string> } };
  if (uvx?.package) return { launch: { command: "uvx", args: [String(uvx.package), ...list(uvx.args).map(String)], env: record(uvx.env) as Record<string, string> } };
  if (bin?.archive && bin.sha256 && /\.(tar\.gz|tgz|tar\.bz2|tar\.xz)$/.test(bin.archive))
    return { download: { archive: String(bin.archive), sha256: String(bin.sha256), cmd: String(bin.cmd), args: list(bin.args).map(String), env: record(bin.env) as Record<string, string> } };
  return {};
}

let registry: { at: number; agents: RawAgent[] } | undefined;
export async function acpRegistry(): Promise<AcpRegistryEntry[]> {
  if (!registry) try { registry = JSON.parse(await readFile(registryFile(), "utf8")); } catch { registry = { at: 0, agents: [] }; }
  if (Date.now() - registry!.at > 24 * 3600_000) {
    try {
      const response = await fetch(registryUrl, { signal: AbortSignal.timeout(15_000) });
      const agents = list(record(await response.json()).agents).map(record).filter(row => typeof row.id === "string" && typeof row.name === "string") as RawAgent[];
      if (agents.length) { registry = { at: Date.now(), agents }; await writeFile(registryFile(), JSON.stringify(registry), { mode: 0o600 }).catch(() => undefined); }
    } catch { /* offline: the saved copy, or none */ }
  }
  return registry!.agents.map(agent => ({ id: agent.id, name: agent.name, description: agent.description?.slice(0, 200), version: agent.version, ...launchOf(agent) }))
    .filter(entry => entry.launch || entry.download);
}

const exec = promisify(execFile);
async function download(id: string, version: string, item: NonNullable<AcpRegistryEntry["download"]>) {
  const dir = join(engineHome, "acp", id.replace(/[^\w.-]/g, "_"), version.replace(/[^\w.-]/g, "_"));
  const command = join(dir, item.cmd);
  if (existsSync(command)) return command;
  const response = await fetch(item.archive, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!response.ok) throw new OmpError(`The download failed (${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(data).digest("hex") !== item.sha256.toLowerCase()) throw new OmpError("The download did not match its checksum, so Ryoni did not use it.");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const archive = join(dir, "download.archive");
  await writeFile(archive, data);
  await exec("tar", ["-xf", archive, "-C", dir], { timeout: 120_000 });
  await rm(archive, { force: true });
  if (!existsSync(command)) throw new OmpError("The download did not contain the agent.");
  return command;
}

// Agents list models one of two ways: a "model" config option (OpenCode) or the models field.
type Offered = { models: { id: string; name: string }[]; current?: string; set?: { configId: string } | "set_model" };
export function modelsOf(session: Record<string, unknown>): Offered {
  const option = list(session.configOptions).map(record).find(item => item.category === "model" && item.type === "select");
  if (option) {
    // a choice may be a group of choices
    const flat = list(option.options).map(record).flatMap(item => item.options ? list(item.options).map(record) : [item]);
    return { models: flat.filter(item => typeof item.value === "string").map(item => ({ id: String(item.value), name: String(item.name ?? item.value) })).slice(0, 300),
      current: string(option.currentValue), set: { configId: String(option.id) } };
  }
  const models = record(session.models);
  return { models: list(models.availableModels).map(record).filter(item => typeof item.modelId === "string").map(item => ({ id: String(item.modelId), name: String(item.name ?? item.modelId) })).slice(0, 300),
    current: string(models.currentModelId), set: "set_model" };
}

/** Adds an agent from the registry, or a command of the person's own, once it answers. */
export async function addAgent(request: { registry?: string; agent?: Partial<AcpAgent> }): Promise<AcpAgent[]> {
  let agent: AcpAgent;
  if (request.registry) {
    const entry = (await acpRegistry()).find(item => item.id === request.registry);
    if (!entry) throw new OmpError("That agent is no longer in the ACP registry.");
    const launch = entry.launch ?? { command: await download(entry.id, entry.version ?? "latest", entry.download!), args: entry.download!.args, env: entry.download!.env };
    agent = { id: entry.id, name: entry.name, command: launch.command, args: launch.args, env: launch.env, registry: entry.id };
  } else {
    const given = request.agent ?? {};
    const name = String(given.name ?? "").trim().slice(0, 60), command = String(given.command ?? "").trim();
    if (!name || !command || /\s/.test(command) && !isAbsolute(command)) throw new OmpError("Give the agent a name and the program to run. Put each argument in its own row.");
    agent = { id: `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent"}`, name, command,
      args: list(given.args).map(String).filter(Boolean).slice(0, 40), env: Object.fromEntries(Object.entries(record(given.env)).filter(([key]) => /^[A-Z_][A-Z0-9_]*$/i.test(key)).map(([key, value]) => [key, String(value)])) };
  }
  // it has to answer before it is listed; a first session shows its models, when it opens one without a sign-in
  const scratch = await mkdtemp(join(tmpdir(), "ryoni-acp-"));
  const client = await connect(agent, scratch, () => undefined, async () => undefined, 180_000).catch(async error => { await rm(scratch, { recursive: true, force: true }); throw error; });
  const offered = await client.request("session/new", { cwd: scratch, mcpServers: [] }, 60_000).then(modelsOf, () => undefined);
  await client.close();
  await rm(scratch, { recursive: true, force: true });
  if (offered?.models.length) Object.assign(agent, { models: offered.models, current: offered.current });
  const agents = [...readAgents().filter(item => item.id !== agent.id), agent];
  await writeAgents(agents);
  return agents;
}
async function rememberModels(id: string, offered: Offered) {
  const agents = readAgents(), agent = agents.find(item => item.id === id);
  if (!agent || !offered.models.length || JSON.stringify([agent.models, agent.current]) === JSON.stringify([offered.models, offered.current])) return;
  Object.assign(agent, { models: offered.models, current: offered.current });
  await writeAgents(agents).catch(() => undefined);
}
export async function removeAgent(id: string) {
  const agents = readAgents().filter(item => item.id !== id);
  await writeAgents(agents);
  return agents;
}

// --- one running agent

async function connect(agent: AcpAgent, cwd: string, notify: (method: string, params: Record<string, unknown>) => void,
  answer: (method: string, params: Record<string, unknown>) => Promise<unknown>, timeout = 60_000, closed: (reason?: string) => void = () => undefined, files = false) {
  const replies = pendingReplies(agent.name);
  const proc = jsonProcess(agent.command, agent.args, { cwd, env: harnessEnvironment(cwd, agent.env), name: agent.name }, message => {
    if (message.method === undefined) return void replies.settle(message.id, record(message.result), message.error ? string(record(message.error).message) ?? "error" : undefined);
    const params = record(message.params);
    if (message.id === undefined) return notify(String(message.method), params);
    answer(String(message.method), params).then(result => proc.send({ jsonrpc: "2.0", id: message.id, result: result ?? {} }),
      (error: Error) => proc.send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: error.message } }));
  }, reason => { replies.fail(reason ?? `${agent.name} closed.`); closed(reason); });
  const request = async (method: string, params: unknown, wait = 60_000) => {
    const id = replies.id();
    proc.send({ jsonrpc: "2.0", id, method, params });
    return replies.wait(id, wait);
  };
  const hello = await request("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: files, writeTextFile: files }, terminal: false },
    clientInfo: { name: "ryoni", title: "Ryoni", version: "1" } }, timeout).catch(async error => { await proc.close(); throw error; });
  return { hello, request, pid: proc.pid, send: (method: string, params: unknown) => proc.send({ jsonrpc: "2.0", method, params }), close: proc.close };
}

// ACP says what kind of tool ran; Ryoni's transcript uses OMP's names for them
const toolNames: Record<string, string> = { read: "read", edit: "edit", delete: "edit", move: "edit", search: "grep", execute: "bash", fetch: "fetch", think: "think" };
const said = (content: unknown) => list(content).map(record).map(item => item.type === "content" ? record(item.content) : item)
  .flatMap(item => item.type === "text" ? [String(item.text)] : item.type === "diff" ? [`${item.path}\n${String(item.newText ?? "").slice(0, 4000)}`] : []).join("\n");

async function start(options: HarnessStart, events: HarnessEvents) {
  const agents = readAgents(), selected = options.model ? agents.find(item => item.id === options.model?.provider) : agents[0];
  if (!selected) throw new OmpError(options.model ? "The selected ACP agent is unavailable. Choose another agent."
    : "Add an ACP agent in Settings › All harnesses first.");
  const agent = selected, files = options.builtins === "all";
  let session = "", loading = false, turn = 0, open: { kind: "text" | "thinking"; id: string; text: string } | undefined;
  const flush = () => { if (open) events.block(open.kind, open.id, open.text); open = undefined; };
  const stream = (kind: "text" | "thinking", chunk: string) => {
    if (open?.kind !== kind) { flush(); open = { kind, id: `${turn}-${Math.random().toString(36).slice(2, 8)}`, text: "" }; }
    open.text += chunk;
    events.delta(kind, open.id, chunk);
  };

  function update(params: Record<string, unknown>) {
    const change = record(params.update);
    if (loading || params.sessionId !== session) return;
    switch (change.sessionUpdate) {
      case "agent_message_chunk": case "agent_thought_chunk": {
        const content = record(change.content);
        if (content.type === "text") stream(change.sessionUpdate === "agent_message_chunk" ? "text" : "thinking", String(content.text));
        return;
      }
      case "tool_call": flush(); events.toolStart({ id: String(change.toolCallId), name: toolNames[String(change.kind)] ?? String(change.title ?? "tool"),
        args: { ...record(change.rawInput), title: change.title, ...(list(change.locations).length ? { path: record(list(change.locations)[0]).path } : {}) } });
      // falls through: a call can arrive already finished
      case "tool_call_update": {
        const output = said(change.content);
        if (change.status === "completed" || change.status === "failed") events.toolEnd(String(change.toolCallId), { content: text(output || String(change.rawOutput ?? "")), isError: change.status === "failed" });
        else if (output) events.toolUpdate(String(change.toolCallId), output);
        return;
      }
      case "plan": events.todos([{ name: "", tasks: list(change.entries).map(record).map(row => ({ content: String(row.content),
        status: row.status === "in_progress" || row.status === "completed" ? row.status : "pending" as const })) }]); return;
      case "available_commands_update": events.commands(list(change.availableCommands).map(record).map(row => ({ name: String(row.name), description: string(row.description)?.slice(0, 250), source: agent.name }))); return;
      case "usage_update": events.usage({ context: Number(change.used) || undefined, window: Number(change.size) || undefined, cost: Number(record(change.cost).amount) || undefined }); return;
    }
  }

  async function answer(method: string, params: Record<string, unknown>) {
    if (method === "session/request_permission") {
      const choices = list(params.options).map(record), call = record(params.toolCall), input = record(call.rawInput);
      const pick = (...kinds: string[]) => choices.find(item => kinds.includes(String(item.kind)));
      // bots and side questions run with Ryoni's tools only, so the agent's own are refused
      const decision = options.builtins !== "all" ? "deny" : options.access === "full" ? "once"
        : await events.approve({ title: String(call.title ?? "Tool"), detail: string(input.command) ?? string(input.path) ?? string(input.file_path) ?? undefined, lasting: !!pick("allow_always") });
      const chosen = decision === "always" ? pick("allow_always", "allow_once") : decision === "once" ? pick("allow_once", "allow_always") : pick("reject_once", "reject_always");
      return { outcome: chosen ? { outcome: "selected", optionId: chosen.optionId } : { outcome: "cancelled" } };
    }
    if ((method === "fs/read_text_file" || method === "fs/write_text_file") && (!files || !session || params.sessionId !== session))
      throw new Error("File access is unavailable in this session.");
    if (method === "fs/read_text_file") {
      const path = String(params.path);
      if (!isAbsolute(path)) throw new Error("The path must be absolute.");
      const lines = (await readFile(path, "utf8")).split("\n"), from = Math.max(0, (Number(params.line) || 1) - 1);
      return { content: lines.slice(from, params.limit ? from + Number(params.limit) : undefined).join("\n") };
    }
    if (method === "fs/write_text_file") {
      const path = String(params.path);
      if (!isAbsolute(path)) throw new Error("The path must be absolute.");
      if (typeof params.content !== "string") throw new Error("Choose text to write.");
      if (options.access !== "full" && await events.approve({ title: "Write file", detail: path }) === "deny")
        throw new Error("The user declined this file change.");
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, params.content);
      return {};
    }
    throw new Error(`Ryoni does not offer ${method}.`);
  }

  const client = await connect(agent, options.cwd, (method, params) => { if (method === "session/update") update(params); }, answer, 180_000, events.closed, files);
  const can = record(client.hello.agentCapabilities), prompts = record(can.promptCapabilities);
  const mcpServers = record(can.mcpCapabilities).http ? [{ type: "http", name: "ryoni", url: options.tools.url, headers: [{ name: "Authorization", value: `Bearer ${options.tools.token}` }] }] : [];
  const methods = list(client.hello.authMethods).map(record);
  // an agent that wants a sign-in first gets its own: Gemini opens the browser, for one
  const opened = (method: string, params: unknown) => client.request(method, params, 120_000).catch(async (error: Error) => {
    if (!methods.length || !/auth/i.test(error.message)) throw error;
    await client.request("authenticate", { methodId: methods[0].id }, 5 * 60_000);
    return client.request(method, params, 120_000);
  });
  let offered: Offered;
  try {
    if (options.resume && can.loadSession) {
      session = options.resume;
      loading = true;
      offered = modelsOf(await opened("session/load", { sessionId: session, cwd: options.cwd, mcpServers }).finally(() => { loading = false; }));
    } else {
      const opening = await opened("session/new", { cwd: options.cwd, mcpServers });
      session = String(opening.sessionId);
      offered = modelsOf(opening);
    }
    events.native(session);
  } catch (error) { await client.close(); throw new OmpError(readableFailure(agent.name, (error as Error).message)); }
  void rememberModels(agent.id, offered);
  const wanted = options.model?.id;
  if (wanted && wanted !== "default" && wanted !== offered.current) {
    try {
      if (!offered.set || !offered.models.some(model => model.id === wanted)) throw new Error();
      if (offered.set === "set_model") await client.request("session/set_model", { sessionId: session, modelId: wanted });
      else await client.request("session/set_config_option", { sessionId: session, configId: offered.set.configId, value: wanted });
    } catch {
      await client.close();
      throw new OmpError("The selected ACP model is unavailable. Choose another model.");
    }
  }

  let first = !options.resume || !can.loadSession;
  return {
    pid: client.pid,
    async send(message: string, images: { mimeType: string; data: string }[]) {
      turn++;
      events.step();
      // ACP has no system prompt; a bot's own instructions lead its first message
      const lead = first && (options.persona || options.builtins !== "all") && options.instructions ? [{ type: "text", text: options.instructions }] : [];
      first = false;
      const prompt = [...lead, ...(message ? [{ type: "text", text: message }] : []), ...(prompts.image ? images.map(image => ({ type: "image", mimeType: image.mimeType, data: image.data })) : [])];
      void client.request("session/prompt", { sessionId: session, prompt }, 12 * 3600_000).then(result => {
        flush();
        events.end(result.stopReason === "cancelled" ? { aborted: true } : result.stopReason === "refusal" ? { error: `${agent.name} declined to answer.` } : {});
      }, (error: Error) => { flush(); events.end({ error: readableFailure(agent.name, error.message) }); });
    },
    async interrupt() { client.send("session/cancel", { sessionId: session }); },
    close: client.close,
  };
}

async function probe(): Promise<HarnessProbe> {
  return { installed: true, models: readAgents().flatMap(agent => agent.models?.length
    ? agent.models.map(model => ({ provider: agent.id, id: model.id, name: model.name, ...(model.id === agent.current ? { default: true } : {}) }))
    : [{ provider: agent.id, id: "default", name: agent.name }]) };
}

export const acp: HarnessAdapter = { id: "acp", install: [], probe, start };
