import { constants } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { relative, sep } from "node:path";
import type { AgentSession, ResourceLoader, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { maskSecrets, parseMasked } from "../../secret-mask";
import { list, record, text, type HarnessEvents } from "../adapter";
import { OmpError } from "../omp/client";
import { limitToolText, sessionSettings, setupContext } from "./context";
import { agentDir, loadSdk, type selectedModel } from "./providers";

type Options = Awaited<ReturnType<typeof selectedModel>> & { cwd: string; resources: ResourceLoader; events: HarnessEvents; prowl?: ToolDefinition };
const maxWorkers = 3;
const restricted = /^(?:\.|auth\.json$|providers\.json$|credentials?\b|secrets?\b|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12)$)/i;

// Resolve links before checking the project boundary. Only the parent can offer a read-only Prowl tool.
async function reviewerTools(sdk: Awaited<ReturnType<typeof loadSdk>>, cwd: string) {
  const root = await realpath(cwd);
  async function allowed(path: string) {
    const target = await realpath(path);
    if (relative(root, target).split(sep).some(part => restricted.test(part))) throw new Error("Only project source files are available.");
    return target;
  }
  const read = sdk.createReadToolDefinition(cwd, { operations: {
    access: async path => { await allowed(path); },
    async readFile(path) {
      const file = await open(await allowed(path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const info = await file.stat();
        if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error("Choose a regular text file under 2 MB.");
        const data = await file.readFile();
        if (data.includes(0)) throw new Error("Choose a text file.");
        return data;
      } finally { await file.close(); }
    },
  } });
  const ls = sdk.createLsToolDefinition(cwd, { operations: {
    exists: path => allowed(path).then(() => true, () => false),
    stat: async path => stat(await allowed(path)),
    readdir: async path => (await readdir(await allowed(path))).filter(name => !restricted.test(name)),
  } });
  return [read, ls] as ToolDefinition[];
}

export function createSubagents({ cwd, resources, modelRuntime, model, thinkingLevel, events, prowl }: Options) {
  type Child = {
    id: string; parentToolCallId: string; assignment: string; status: "running" | "completed" | "failed" | "cancelled";
    progress: { resolvedModelIdentity: string; tokens: number; toolCount: number };
  };
  type Worker = { row: Child; messages: unknown[]; controller: AbortController; session?: AgentSession };
  const workers = new Map<string, Worker>();
  let sequence = 0;
  const running = (id: string) => {
    const worker = workers.get(id);
    if (worker?.row.status !== "running" || worker.controller.signal.aborted) throw new OmpError("This subagent has already stopped.");
    return worker;
  };
  const loader: ResourceLoader = {
    ...resources,
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getSystemPrompt: () => "You are a read-only Ryoni reviewer. Follow project instructions. Focus on the assignment. Use ryoni_prowl first when available, then read and ls. Give concise evidence with file paths and line numbers. Flag uncertainty. Never request credentials.",
    getAppendSystemPrompt: () => [],
  };
  async function review(parentToolCallId: string, task: Record<string, unknown>, parent?: AbortSignal) {
    const id = (maskSecrets(String(task.description)).trim().replace(/\s+/g, " ").slice(0, 48) || "Reviewer") + "-" + ++sequence;
    const row: Child = { id, parentToolCallId, assignment: maskSecrets(String(task.assignment)), status: "running",
      progress: { resolvedModelIdentity: model.provider + "/" + model.id, tokens: 0, toolCount: 0 } };
    const worker: Worker = { row, messages: [], controller: new AbortController() };
    workers.set(id, worker);
    const signal = AbortSignal.any([worker.controller.signal, AbortSignal.timeout(120_000), ...(parent ? [parent] : [])]);
    const announce = (event: "subagent_lifecycle" | "subagent_progress", status: string = row.status) =>
      events.subagent(event, { ...row, status, progress: { ...row.progress } });
    announce("subagent_lifecycle", "started");
    let answer = "", turns = 0, failed = false;
    const abort = () => { void worker.session?.abort(); };
    try {
      const sdk = await loadSdk();
      const customTools = await reviewerTools(sdk, cwd);
      if (prowl?.name === "ryoni_prowl") customTools.push(prowl);
      signal.throwIfAborted();
      const { session } = await sdk.createAgentSession({
        cwd, agentDir, modelRuntime, model, thinkingLevel, resourceLoader: loader,
        sessionManager: sdk.SessionManager.inMemory(cwd), tools: customTools.map(tool => tool.name), customTools,
        settingsManager: sdk.SettingsManager.inMemory({ ...sessionSettings(model.contextWindow), retry: { enabled: false } }),
      });
      worker.session = session;
      setupContext(session, model.contextWindow);
      signal.throwIfAborted();
      signal.addEventListener("abort", abort, { once: true });
      session.agent.afterToolCall = async context => ({ content: context.result.content.map(part => part.type === "text"
        ? { ...part, text: limitToolText(maskSecrets(part.text), model.contextWindow) } : part) });
      session.subscribe(event => {
        if (signal.aborted && event.type === "agent_start") abort();
        if (event.type === "tool_execution_start") { row.progress.toolCount++; announce("subagent_progress"); }
        if (event.type === "message_end") {
          const message = event.message;
          if (message.role === "assistant") {
            const { input, output, cacheRead, cacheWrite, totalTokens, cost } = message.usage;
            events.usage({ input, output, cacheRead, cacheWrite, cost: cost.total });
            row.progress.tokens += totalTokens;
            announce("subagent_progress");
            if (message.stopReason === "error" || (++turns >= 8 && message.stopReason === "toolUse")) {
              failed = true;
              abort();
            }
          }
          // The transcript needs the tool name, arguments and outcome, never a second copy of the file.
          const shown = message.role === "toolResult" ? { role: message.role, toolName: message.toolName, toolCallId: message.toolCallId, isError: message.isError }
            : message.role === "assistant" ? { role: message.role, timestamp: message.timestamp, provider: message.provider, model: message.model,
              content: message.content.filter(part => part.type !== "thinking").map(part =>
                part.type === "text" ? { type: "text", text: maskSecrets(part.text).slice(0, 4000) } : part) } : message;
          if (worker.messages.length >= 48) worker.messages.shift();
          worker.messages.push(parseMasked(JSON.stringify(shown)));
        }
        if (event.type === "message_update") {
          // SDK updates also include the entire reply so far. Forward only the changed text.
          const delta = event.assistantMessageEvent;
          if (delta.type === "text_delta") events.subagent("subagent_event", { id, parentToolCallId, event: {
            type: event.type, message: { role: "assistant" }, assistantMessageEvent: {
              type: delta.type, contentIndex: delta.contentIndex, delta: maskSecrets(delta.delta),
            },
          } });
        } else if (event.type === "message_end") {
          events.subagent("subagent_event", { id, parentToolCallId, event: { type: event.type, message: worker.messages.at(-1) } });
        } else if (event.type === "message_start" || event.type === "tool_execution_start" || event.type === "tool_execution_end") {
          events.subagent("subagent_event", { id, parentToolCallId, event: parseMasked(JSON.stringify(event)) });
        }
      });
      await session.prompt(row.assignment, { expandPromptTemplates: false });
      signal.throwIfAborted();
      answer = maskSecrets(session.getLastAssistantText() ?? "").trim().slice(0, 2200);
      if (!answer || failed) throw new Error();
      row.status = "completed";
    } catch {
      row.status = signal.aborted && signal.reason?.name !== "TimeoutError" ? "cancelled" : "failed";
      answer = row.status === "cancelled" ? "Cancelled." : "Review failed or reached its time or turn limit.";
    } finally {
      signal.removeEventListener("abort", abort);
      worker.session?.dispose();
      worker.session = undefined;
      announce("subagent_lifecycle");
    }
    return { row, answer };
  }

  const tool: ToolDefinition = {
    name: "task", label: "Delegate review", executionMode: "sequential",
    description: "Run up to three independent, read-only project reviews in parallel. Each uses this model with a fresh context and project search tools. Provide a short description and a self-contained assignment per reviewer.",
    parameters: { type: "object", required: ["tasks"], properties: { tasks: { type: "array", minItems: 1, maxItems: maxWorkers,
      items: { type: "object", required: ["description", "assignment"], properties: {
        description: { type: "string", minLength: 1, maxLength: 60 }, assignment: { type: "string", minLength: 1, maxLength: 2000 },
      } } } } },
    async execute(id, input, signal) {
      const tasks = list(record(input).tasks);
      signal?.throwIfAborted();
      if (!tasks.length || tasks.length > maxWorkers) throw new Error("Provide one to three assignments.");
      while (workers.size + tasks.length > 24) workers.delete(workers.keys().next().value!);
      const reviews = await Promise.all(tasks.map(task => review(id, record(task), signal)));
      return { content: text(reviews.map(({ row, answer }) => row.id + "\n" + answer).join("\n\n")),
        details: { results: reviews.map(({ row }) => ({ ...row, ...row.progress })) } };
    },
  };
  return {
    tool,
    list: () => [...workers.values()].map(worker => worker.row),
    messages: (id: string) => workers.get(id)?.messages ?? [],
    async steer(id: string, message: string) {
      const { session } = running(id);
      if (!session?.isStreaming) throw new OmpError("Wait for the reviewer to start.");
      await session.steer(maskSecrets(message));
    },
    async cancel(id: string) {
      const worker = running(id);
      worker.controller.abort();
      await worker.session?.waitForIdle();
    },
    async stop() {
      await Promise.all([...workers.values()].map(worker => {
        worker.controller.abort();
        return worker.session?.waitForIdle();
      }));
    },
  };
}
