import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import type { HarnessModel } from "../../../../desktop/src/harness/harness-api";
import { OmpError } from "../omp/client";
import { count, list, record, string, text, type HarnessAdapter, type HarnessEvents, type HarnessProbe, type HarnessStart } from "../adapter";
import { harnessEnvironment, jsonProcess, missing, pendingReplies, readableFailure, retrying, run } from "../process";

// https://developers.openai.com/codex/app-server — Codex's own protocol for apps, one JSON value per line.
const name = "Codex";

function connect(cwd: string, args: string[], env: NodeJS.ProcessEnv, receive: (message: Record<string, unknown>) => void, closed: (reason?: string) => void, signal?: AbortSignal) {
  const replies = pendingReplies(name);
  const child = jsonProcess("codex", ["app-server", ...args], { cwd, env, name, signal }, message => {
    if (message.method === undefined) replies.settle(message.id, record(message.result), message.error ? string(record(message.error).message) ?? "" : undefined);
    else receive(message);
  }, reason => { replies.fail(reason ?? `${name} closed unexpectedly.`); closed(reason); });
  const request = (method: string, params: unknown, timeout?: number) => {
    const id = replies.id(), answer = replies.wait(id, timeout);
    child.send({ id, method, params });
    return answer;
  };
  const ready = request("initialize", { clientInfo: { name: "ryoni", title: "Ryoni", version: "1" }, capabilities: { experimentalApi: true } })
    .then(() => child.send({ method: "initialized" }));
  return { ...child, request, ready, reply: (id: unknown, result: unknown) => child.send({ id, result }) };
}

function model(row: Record<string, unknown>): HarnessModel[] {
  const id = string(row.model) ?? string(row.id);
  return id && row.hidden !== true ? [{ provider: "openai", id, name: string(row.displayName), default: row.isDefault === true, effort: string(row.defaultReasoningEffort),
    efforts: list(row.supportedReasoningEfforts).flatMap(item => string(record(item).reasoningEffort) ?? []) }] : [];
}

/** A provider written into Codex's own config has models Codex cannot list, only the one that is set. */
async function configured(): Promise<HarnessModel[]> {
  const config = await readFile(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "utf8").catch(() => "");
  const top = config.split(/^\s*\[/m)[0], value = (key: string) => new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, "m").exec(top)?.[1];
  const id = value("model"), provider = value("model_provider");
  return id && provider && provider !== "openai" ? [{ provider, id, default: true }] : [];
}

async function probe(signal?: AbortSignal): Promise<HarnessProbe> {
  let version: string;
  try { version = (await run("codex", ["--version"], undefined, undefined, signal)).replace(/^\D*/, ""); }
  catch (error) { return { installed: !missing(error), models: [], problem: missing(error) ? undefined : "Codex did not start." }; }
  const client = connect(homedir(), [], harnessEnvironment(homedir()), () => undefined, () => undefined, signal);
  try {
    await client.ready;
    const [account, models, own] = await Promise.all([client.request("account/read", {}), client.request("model/list", { limit: 100 }).catch(() => ({})), configured()]);
    const who = record(account.account);
    return { installed: true, version, signedIn: !!who.type || account.requiresOpenaiAuth === false, account: string(who.email) ?? (who.type === "apiKey" ? "API key" : undefined),
      models: own.length ? own : list(record(models).data).flatMap(row => model(record(row))) };
  } catch { return { installed: true, version, models: [], problem: "Codex did not answer." }; }
  finally { await client.close(); }
}

const commandOf = (value: unknown) => (string(value) ?? "").replace(/^(?:\/usr)?(?:\/bin\/)?(?:ba|z|da)?sh -l?c (['"])([\s\S]*)\1$/, "$2");

function tool(item: Record<string, unknown>): { name: string; args: Record<string, unknown> } | undefined {
  switch (item.type) {
    case "commandExecution": return { name: "bash", args: { command: commandOf(item.command) } };
    case "fileChange": {
      const changes = list(item.changes).map(record), path = string(changes[0]?.path);
      const added = changes.length === 1 && record(changes[0].kind).type === "add";
      return { name: added ? "write" : "edit", args: { path: changes.length > 1 ? `${path} and ${changes.length - 1} more` : path, diff: changes.map(change => change.diff).join("\n") } };
    }
    case "mcpToolCall": return { name: item.server === "ryoni" ? String(item.tool) : `${item.server}_${item.tool}`, args: record(item.arguments) };
    case "webSearch": return { name: "web_search", args: { query: string(item.query) } };
    case "imageView": return { name: "read", args: { path: string(item.path) } };
    case "dynamicToolCall": return { name: String(item.tool), args: record(item.arguments) };
    case "collabAgentToolCall": case "collabToolCall": return { name: "task", args: { task: string(item.prompt) } };
  }
}

function result(item: Record<string, unknown>) {
  const isError = record(item.result).isError === true || item.status === "failed" || item.status === "declined" || !!item.error || (typeof item.exitCode === "number" && item.exitCode !== 0);
  if (item.type === "commandExecution") return { content: text(string(item.aggregatedOutput) ?? ""), isError };
  if (item.type === "fileChange") return { content: text(list(item.changes).map(change => `${string(record(record(change).kind).type) ?? "update"} ${record(change).path}`).join("\n")), isError };
  const output = list(record(item.result).content).map(record).flatMap(block => block.type === "text" ? text(String(block.text)) : []);
  return { content: output.length ? output : text(string(record(item.error).message) ?? ""), isError, details: record(record(item.result).structuredContent) };
}

async function start(options: HarnessStart, events: HarnessEvents) {
  const env = harnessEnvironment(options.cwd, { RYONI_TOOLS_TOKEN: options.tools.token });
  const bare = options.builtins !== "all";
  const config: Record<string, unknown> = {
    "mcp_servers.ryoni.url": options.tools.url, "mcp_servers.ryoni.bearer_token_env_var": "RYONI_TOOLS_TOKEN", "mcp_servers.ryoni.tool_timeout_sec": 3600,
    ...(bare ? { "features.shell_tool": false, "features.apply_patch_freeform": false, "features.apps": false, "features.plugins": false, "features.multi_agent": false, "features.goals": false, "features.view_image": false, "web_search": options.builtins === "web" ? "live" : "disabled" } : {}),
    // Oni Helper loads none of the user's skills. ponytail: the global AGENTS.md still loads,
    // since only Codex's experimental isolated threads leave it out.
    ...(options.strict ? { "skills.include_instructions": false, "skills.bundled.enabled": false } : {}),
  };
  let turnId: string | undefined, threadId = "";
  const plans = new Map<string, string>();

  async function asked(message: Record<string, unknown>) {
    const params = record(message.params), item = string(params.itemId);
    const answer = (value: unknown) => client.reply(message.id, value);
    switch (message.method) {
      case "item/commandExecution/requestApproval": case "item/fileChange/requestApproval": {
        const command = message.method === "item/commandExecution/requestApproval";
        const decision = await events.approve({ title: command ? "bash" : "edit", detail: [command ? commandOf(params.command) : plans.get(item ?? ""), string(params.reason)].filter(Boolean).join("\n") || undefined });
        return answer({ decision: decision === "always" ? "acceptForSession" : decision === "once" ? "accept" : "decline" });
      }
      case "item/permissions/requestApproval": {
        const decision = await events.approve({ title: "More access", detail: string(params.reason) ?? JSON.stringify(params.permissions) });
        return answer({ permissions: decision === "deny" ? {} : params.permissions, scope: decision === "always" ? "session" : "turn" });
      }
      case "mcpServer/elicitation/request": {
        const about = record(params._meta), properties = record(record(params.requestedSchema).properties);
        if (Object.keys(properties).length) return answer({ action: "decline", content: null, _meta: null });
        const called = string(about.tool_name) ?? string(about.toolName) ?? /tool ["“`]?([\w.-]+)["”`]?/.exec(string(params.message) ?? "")?.[1];
        const decision = await events.approve({ title: called ?? String(params.serverName), detail: about.tool_params ? JSON.stringify(about.tool_params) : string(params.message) });
        return answer(decision === "deny" ? { action: "decline", content: null, _meta: null } : { action: "accept", content: {}, _meta: decision === "always" ? { persist: "session" } : null });
      }
      case "item/tool/requestUserInput": {
        const questions = list(params.questions).map(record).map(row => ({ id: String(row.id), question: String(row.question),
          options: list(row.options).map(option => ({ label: String(record(option).label), description: string(record(option).description) })) }));
        const answers = await events.ask("Codex has a question", questions);
        return answer({ answers: Object.fromEntries((answers ?? []).map(row => [row.id, { answers: [...row.selectedOptions, ...(row.customInput ? [row.customInput] : [])] }])) });
      }
      default: client.send({ id: message.id, error: { code: -32601, message: "Not supported" } });
    }
  }

  function receive(message: Record<string, unknown>) {
    if (message.id !== undefined) { void asked(message); return; }
    const params = record(message.params), item = record(params.item);
    // Helpers Codex starts have threads of their own. Their work shows as one step of this one.
    if (params.threadId !== undefined && threadId && params.threadId !== threadId) return;
    switch (message.method) {
      case "turn/started": turnId = string(record(params.turn).id); return;
      case "item/agentMessage/delta": events.delta("text", String(params.itemId), String(params.delta)); return;
      case "item/reasoning/summaryTextDelta": case "item/reasoning/textDelta": events.delta("thinking", String(params.itemId), String(params.delta)); return;
      case "item/reasoning/summaryPartAdded": if (Number(params.summaryIndex) > 0) events.delta("thinking", String(params.itemId), "\n\n"); return;
      case "item/started": {
        if (item.type === "userMessage") events.step();
        const started = tool(item);
        if (item.type === "fileChange") plans.set(String(item.id), list(item.changes).map(change => `${record(change).path}`).join("\n"));
        if (started) events.toolStart({ id: String(item.id), ...started });
        return;
      }
      case "item/commandExecution/outputDelta": { const id = String(params.itemId), seen = (plans.get(`out:${id}`) ?? "") + String(params.delta); plans.set(`out:${id}`, seen.slice(-30_000)); events.toolUpdate(id, seen); return; }
      case "item/completed": {
        if (item.type === "agentMessage") events.block("text", String(item.id), String(item.text ?? ""));
        else if (item.type === "reasoning") events.block("thinking", String(item.id), [...list(item.summary), ...list(item.content)].join("\n\n"));
        else { const ended = tool(item); if (ended) { events.toolStart({ id: String(item.id), ...ended }); events.toolEnd(String(item.id), result(item)); } }
        return;
      }
      case "turn/plan/updated":
        events.todos([{ name: string(params.explanation) ?? "", tasks: list(params.plan).map(record).map(step => ({ content: String(step.step),
          status: step.status === "inProgress" ? "in_progress" : step.status === "completed" ? "completed" : "pending" })) }]);
        return;
      case "thread/tokenUsage/updated": {
        // Opening an old thread repeats its last numbers. Only a running turn adds new ones.
        const usage = record(params.tokenUsage), now = record(usage.last), read = count(now.cachedInputTokens) ?? 0, live = !!turnId;
        events.usage({ ...(live ? { input: Math.max(0, (count(now.inputTokens) ?? 0) - read), output: count(now.outputTokens), cacheRead: read } : {}),
          context: count(now.totalTokens), window: count(usage.modelContextWindow) });
        return;
      }
      case "thread/compacted": events.status("Codex shortened its memory of this chat."); return;
      case "error": if (params.willRetry === true) events.status(retrying(name, string(record(params.error).message))); return;
      case "turn/completed": {
        const turn = record(params.turn), error = record(turn.error);
        turnId = undefined;
        events.end(turn.status === "interrupted" ? { aborted: true } : turn.status === "failed" ? { error: string(error.message) ?? "" } : {});
      }
    }
  }

  const client = connect(options.cwd, [], env, receive, events.closed, options.signal);
  const params = { cwd: options.cwd, ephemeral: options.ephemeral, model: options.model?.id, ...(options.model && options.model.provider !== "openai" ? { modelProvider: options.model.provider } : {}), config,
    developerInstructions: options.instructions, ...(options.persona ? { baseInstructions: options.instructions, developerInstructions: null } : {}),
    ...(bare ? { sandbox: "read-only", approvalPolicy: "never" }
      : options.access === "full" ? { sandbox: "danger-full-access", approvalPolicy: "never" } : options.access ? { sandbox: "workspace-write", approvalPolicy: "untrusted" } : {}) };
  try {
    await client.ready;
    // The user's own connections stay out of a bot that only gets Ryoni's tools. Not knowing them is a reason not to start.
    if (bare) for (const server of Object.keys(record(record((await client.request("config/read", { cwd: options.cwd })).config).mcp_servers))) config[`mcp_servers.${/^[\w-]+$/.test(server) ? server : JSON.stringify(server)}.enabled`] = false;
    if (options.skills.length) await client.request("skills/extraRoots/set", { extraRoots: options.skills }).catch(() => undefined);
    const opened = await (options.resume ? client.request("thread/resume", { ...params, threadId: options.resume, excludeTurns: true }, 60_000) : client.request("thread/start", params, 60_000));
    const thread = record(opened.thread);
    threadId = string(thread.id) ?? "";
    if (!threadId) throw new OmpError("Codex did not open a thread.");
    // A Codex older than ephemeral threads ignores the flag and saves the thread. Only those have a path.
    if (options.strict && (thread.path || thread.ephemeral === false)) throw new OmpError("Codex did not open a thread without a session.");
    if (!options.ephemeral) events.native(threadId, string(thread.path));
  } catch (error) {
    await client.close();
    if (options.strict) throw error;
    throw new OmpError(readableFailure(name, error instanceof Error ? error.message : ""));
  }

  const input = (said: string, images: { mimeType: string; data: string }[] = []) => [...(said ? [{ type: "text", text: said, text_elements: [] }] : []),
    ...images.map(image => ({ type: "image", url: `data:${image.mimeType};base64,${image.data}` }))];
  return {
    pid: client.pid,
    async send(said: string, images: { mimeType: string; data: string }[]) {
      const turn = record((await client.request("turn/start", { threadId, input: input(said, images), model: options.model?.id, effort: options.effort }, 60_000)).turn);
      turnId = string(turn.id);
    },
    async steer(said: string) { if (!turnId) throw new OmpError("Codex is between turns."); await client.request("turn/steer", { threadId, expectedTurnId: turnId, input: input(said) }); },
    async interrupt() { if (turnId) await client.request("turn/interrupt", { threadId, turnId }); },
    close: () => client.close(),
  };
}

export const codex: HarnessAdapter = { id: "codex", command: "codex", install: ["@openai/codex"], signIn: "codex login", probe, start };
