import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ResourceLoader, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { maskSecrets, parseMasked } from "../../secret-mask";
import { list, record, text, type HarnessAdapter, type HarnessEvents, type HarnessRun, type HarnessStart } from "../adapter";
import { harnessOff } from "../chat-state";
import { OmpError } from "../omp/client";
import { shellEnvironment } from "../omp/environment";
import { sessionEvents } from "../pi/events";
import { agentDir, loadSdk, probe, providerRevision, selectedModel } from "./providers";

const instructions = `You are Ryoni, a coding agent in a desktop workspace. Inspect the project and follow its instructions.
For substantial work, show a short plan with todo and keep it current. Use ask_user for decisions you cannot make from the project.
Use the available tools to complete the work, preserve unrelated changes and verify the result. Summarize changes, tests and any remaining limitations.`;

function interactiveTools(events: HarnessEvents): ToolDefinition[] {
  return [{
    name: "ask_user", label: "Ask a question", description: "Ask the user a focused question in the chat. Never request a password or key here.",
    parameters: { type: "object", required: ["question"], properties: {
      question: { type: "string", minLength: 1, maxLength: 1000 },
      options: { type: "array", maxItems: 6, items: { type: "string", minLength: 1, maxLength: 180 } },
    } },
    async execute(_id, input) {
      const { question, options } = record(input);
      const answer = (await events.ask("Ryoni has a question", [{ id: "answer", question: String(question),
        options: list(options).map(label => ({ label: String(label) })) }]))?.[0];
      return { content: text(answer?.customInput || answer?.selectedOptions.join(", ") || "The user skipped this question."), details: {} };
    },
  }, {
    name: "todo", label: "Update plan", description: "Show or replace the work plan. Include completed steps and keep one step in progress.",
    parameters: { type: "object", required: ["tasks"], properties: { tasks: { type: "array", maxItems: 24, items: {
      type: "object", required: ["content", "status"], properties: { content: { type: "string", minLength: 1, maxLength: 240 },
        status: { type: "string", enum: ["pending", "in_progress", "completed"] } },
    } } } },
    async execute(_id, input) {
      const tasks = list(record(input).tasks).map(record).map(({ content, status }) => ({
        content: String(content), status: status === "completed" ? "completed" as const : status === "in_progress" ? "in_progress" as const : "pending" as const,
      }));
      const phases = [{ name: "", tasks }];
      events.todos(phases);
      return { content: text("Plan updated."), details: { phases } };
    },
  }];
}

async function start(options: HarnessStart, events: HarnessEvents): Promise<HarnessRun> {
  const { cwd, tools: { owner } } = options;
  if (harnessOff("ryoni")) throw new OmpError("Ryoni is turned off in Settings › Harnesses.");
  const revision = providerRevision();
  const { modelRuntime, model, thinkingLevel } = await selectedModel(options.model, options.effort);
  const sdk = await loadSdk();
  const full = options.builtins === "all";
  const skills = sdk.loadSkills({ cwd, agentDir, includeDefaults: false, skillPaths: full ? options.skills : [] });
  // Only Ryoni supplies executable resources. Never discover a project's extensions, shell settings or provider overrides.
  const resources: ResourceLoader = {
    getExtensions: () => ({ extensions: [], errors: [], runtime: sdk.createExtensionRuntime() }),
    getSkills: () => skills, getPrompts: () => ({ prompts: [], diagnostics: [] }), getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: full ? sdk.loadProjectContextFiles({ cwd, agentDir }) : [] }),
    getSystemPrompt: () => options.persona ? options.instructions : instructions,
    getAppendSystemPrompt: () => options.persona ? [] : [options.instructions],
    getSystemPromptSource: () => undefined, getAppendSystemPromptSources: () => [],
    extendResources() {}, async reload() {},
  };
  const customTools: ToolDefinition[] = owner?.tools().map(tool => ({
    name: tool.name, label: tool.label, description: tool.description, parameters: tool.parameters,
    async execute(_id, input, signal) {
      signal?.throwIfAborted();
      const result = await owner.call(tool.name, record(input), signal ?? new AbortController().signal);
      if (result.isError) throw new Error(result.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n"));
      return { content: result.content, details: {} };
    },
  })) ?? [];
  if (full) {
    customTools.push(sdk.createBashToolDefinition(cwd, { exposeSessionEnvironment: false,
      spawnHook: ctx => ({ ...ctx, env: shellEnvironment(ctx.cwd) }) }) as ToolDefinition);
    if (!options.persona) customTools.push(...interactiveTools(events));
  }

  const sessions = join(agentDir, "sessions");
  if (!options.ephemeral) await mkdir(sessions, { mode: 0o700, recursive: true });
  const path = options.resume && sdk.SessionManager.findById(cwd, options.resume, sessions);
  if (options.resume && !path) throw new OmpError("Ryoni could not resume this session.");
  const sessionManager = options.ephemeral ? sdk.SessionManager.inMemory(cwd)
    : path ? sdk.SessionManager.open(path, sessions) : sdk.SessionManager.create(cwd, sessions);
  const { session } = await sdk.createAgentSession({
    cwd, agentDir, modelRuntime, model, sessionManager, resourceLoader: resources,
    settingsManager: sdk.SettingsManager.inMemory({ cacheWarming: "off" }),
    thinkingLevel,
    tools: [...(full ? ["read", "edit", "write", "ls"] : []), ...customTools.map(tool => tool.name)], customTools,
  });

  const before = session.agent.beforeToolCall;
  session.agent.beforeToolCall = async (context, signal) => {
    const { toolCall: { name }, args } = context;
    if (full && options.access !== "full" && !["read", "ls", "ask_user", "todo"].includes(name)) {
      const { command, path, ...rest } = record(args);
      const detail = maskSecrets(name === "bash" && typeof command === "string" ? command : JSON.stringify({ path, command, ...rest }));
      const approval = await events.approve({ title: name, detail: detail.length > 4000 ? detail.slice(0, 4000) + "… (truncated)" : detail });
      if (approval === "deny" || signal?.aborted) return { block: true, reason: "The user declined this action." };
    }
    return before?.(context, signal);
  };
  const after = session.agent.afterToolCall;
  session.agent.afterToolCall = async (context, signal) => {
    const changes = await after?.(context, signal);
    const content = changes?.content ?? context.result.content;
    return { ...changes, content: content.map(part => part.type === "text" ? { ...part, text: maskSecrets(part.text) } : part) };
  };

  if (!options.ephemeral) events.native(sessionManager.getSessionId(), sessionManager.getSessionFile());
  events.commands(skills.skills.map(skill => ({ name: "skill:" + skill.name, description: skill.description, source: "skill" })));
  const observe = sessionEvents(events, "Ryoni");
  const unsubscribe = session.subscribe(event => {
    if (event.type === "message_end" || event.type.startsWith("tool_execution_") || event.type === "auto_retry_start")
      observe(record(parseMasked(JSON.stringify(event))));
    else observe(event);
  });
  const stale = () => revision !== providerRevision() || harnessOff("ryoni");
  return {
    stale,
    async send(message, images) {
      if (stale()) throw new OmpError("Ryoni’s providers changed. Check the selected model and try again.");
      if (images.length && !model.input.includes("image")) throw new OmpError("Choose a model with image support for this attachment.");
      await session.prompt(message, { images }).catch(error => { throw new OmpError(maskSecrets(error instanceof Error ? error.message : "Ryoni could not reach the model.")); });
    },
    async steer(message) {
      if (!session.isStreaming) throw new OmpError("Queue this message for the next turn.");
      await session.steer(message);
    },
    pendingSteering: clear => clear ? session.clearQueue().steering : session.getSteeringMessages(),
    interrupt: () => session.abort(),
    async close() { unsubscribe(); session.dispose(); events.closed(); },
  };
}

export const ryoni: HarnessAdapter = { id: "ryoni", install: [], probe, start };
