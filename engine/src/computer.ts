// Computer use inside Ryoni's engine: a pi Agent whose hands are Ryoku's MCP
// tools (`ryoku agent mcp`), kept warm between tasks. The voice bridge ran a
// whole OMP turn per ask, about 6.5 s before any work; this runs in-process.
import { appendFile, readFile, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import lockfile from "proper-lockfile";
import { Agent, type AgentTool } from "@earendil-works/pi-agent-core";
import { createModels, type CredentialStore, type Model } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import { McpClient, StdioTransport, toLlmContent } from "@earendil-works/pi-mcp";
import type { ComputerResult } from "../../desktop/src/engine-api";
import { engineHome } from "./paths";

// Measured on form, list and picture tasks: Haiku 5.5 took 5-10 s for
// $0.001-0.002 a task, about twice as fast as GPT-6 Luna.
export const defaultComputerModel = "anthropic/claude-haiku-5-5";
const stepLimit = 30;

export interface ComputerHands {
  tools(): Promise<AgentTool<any>[]>;
  guide(): Promise<string>;
}

export type { ComputerResult };

type Models = ReturnType<typeof createModels>;
let shared: Models | undefined;
let ryoku: ComputerHands | undefined;

// The pi TUI's sign-ins: pi's auth.json, locked the way pi locks it
// (proper-lockfile on the resolved file), so a token refreshed here is the
// one pi uses next. pi's own AuthStorage would add 9.5 MB to the engine.
export function piCredentials(path = join(homedir(), ".pi", "agent", "auth.json")): CredentialStore {
  const load = async (): Promise<Record<string, any>> => JSON.parse(await readFile(path, "utf8").catch(() => "{}"));
  const modify: CredentialStore["modify"] = async (id, fn) => {
    await writeFile(path, "{}", { flag: "wx", mode: 0o600 }).catch(() => undefined);
    const file = await realpath(path);
    const release = await lockfile.lock(file, { retries: { retries: 20, minTimeout: 50, maxTimeout: 500 } });
    try {
      const all = await load();
      const next = await fn(all[id]);
      if (next === undefined) delete all[id];
      else all[id] = next;
      await writeFile(file, JSON.stringify(all, null, 2), { mode: 0o600 });
      return next;
    } finally {
      await release();
    }
  };
  return {
    read: async id => (await load())[id],
    list: async () => Object.entries(await load()).map(([providerId, credential]) => ({ providerId, type: credential.type })),
    modify,
    delete: async id => { await modify(id, async () => undefined); },
  };
}

function piModels(): Models {
  if (!shared) {
    shared = createModels({ credentials: piCredentials() });
    for (const provider of [anthropicProvider(), openaiProvider(), openaiCodexProvider()]) shared.setProvider(provider);
  }
  return shared;
}

// one `ryoku agent mcp` for the engine's life, opened again if it ended
function ryokuHands(): ComputerHands {
  if (ryoku) return ryoku;
  let client: McpClient | undefined;
  let instructions = "";
  const open = async () => {
    if (client) return client;
    const next = new McpClient({ name: "ryoni-computer", version: "1.0.0" });
    await next.connect(new StdioTransport({ command: "ryoku", args: ["agent", "mcp"] }));
    instructions = (next as any).serverInfo?.instructions ?? (next as any).instructions ?? "";
    next.onClose?.(() => { client = undefined; });
    client = next;
    return next;
  };
  ryoku = {
    guide: async () => { await open(); return instructions; },
    tools: async () => (await (await open()).listTools()).map(tool => ({
      name: tool.name,
      label: tool.title ?? tool.name,
      description: tool.description ?? tool.name,
      parameters: { ...tool.inputSchema, type: "object", properties: tool.inputSchema.properties ?? {} },
      execute: async (_id: string, params: Record<string, unknown>, signal?: AbortSignal) => {
        const result = await (await open()).callTool(tool.name, params, { signal });
        if (result.isError) throw new Error(toLlmContent(result).map((c: any) => c.text ?? "").join(" ") || `${tool.name} failed`);
        return { content: toLlmContent(result), details: undefined };
      },
    })),
  };
  return ryoku;
}

// ponytail: only the two newest screenshots stay in context; summarise older turns if tasks grow long
export function keepNewestImages<T>(messages: T[]): T[] {
  let kept = 0;
  return [...messages].reverse().map((message: any) => {
    if (!Array.isArray(message.content) || !message.content.some((c: any) => c.type === "image")) return message;
    return { ...message, content: message.content.map((c: any) => c.type === "image" && ++kept > 2 ? { type: "text", text: "(older screenshot removed)" } : c) };
  }).reverse();
}

const instructions = "You use the owner's Linux desktop for them through these tools. Work in short steps: look (ui_snapshot first, a screenshot when you need to see), act, then check the result before the next step. Scroll when what you need is not on screen. Prefer ui_act on a ref; for apps with no controls listed, use locate, then click its point. A question you can answer without the screen gets a direct answer. When the task is done, reply with one or two short plain sentences that read well aloud, and call no more tools.";

export async function computerTask(text: string, options: { models?: Models; model?: Model<any>; hands?: ComputerHands; signal?: AbortSignal; usageLog?: boolean } = {}): Promise<ComputerResult> {
  const models = options.models ?? piModels();
  const hands = options.hands ?? ryokuHands();
  const [provider, id] = (process.env.RYONI_COMPUTER_MODEL || defaultComputerModel).split("/");
  const model = options.model ?? models.getModel(provider, id);
  if (!model) throw new Error(`Ryoni has no model ${provider}/${id}.`);
  let steps = 0;
  const agent = new Agent({
    initialState: { systemPrompt: `${instructions}\n\n${await hands.guide()}`, model, thinkingLevel: "low", tools: await hands.tools() },
    streamFn: models.streamSimple.bind(models),
    toolExecution: "sequential",
    transformContext: async messages => keepNewestImages(messages),
    beforeToolCall: async () => ++steps > stepLimit ? { block: true, reason: "step limit", terminate: true } : undefined,
  });
  const began = Date.now();
  const abort = () => agent.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  try { await agent.prompt(text); } finally { options.signal?.removeEventListener("abort", abort); }
  const usage = { turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  let reply = "";
  for (const message of agent.state.messages as any[]) {
    if (message.role !== "assistant") continue;
    usage.turns++;
    usage.input += message.usage?.input ?? 0;
    usage.output += message.usage?.output ?? 0;
    usage.cacheRead += message.usage?.cacheRead ?? 0;
    usage.cacheWrite += message.usage?.cacheWrite ?? 0;
    usage.cost += message.usage?.cost?.total ?? 0;
    const said = (message.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(" ").trim();
    if (said) reply = said;
    if (message.errorMessage) throw new Error(message.errorMessage);
  }
  const result = { reply, model: `${model.provider}/${model.id}`, ms: Date.now() - began, steps: Math.min(steps, stepLimit), usage, jev: await jevSince(began) };
  if (options.usageLog !== false) await appendFile(join(engineHome, "computer-usage.jsonl"), JSON.stringify({ at: began, ...result, reply: undefined }) + "\n").catch(() => undefined);
  return result;
}

// Ryoku logs each Jev call's tokens; count the ones this task made
async function jevSince(began: number) {
  const runtime = process.env.XDG_RUNTIME_DIR;
  const lines = runtime ? await readFile(join(runtime, "ryoku-agent", "jev-usage.jsonl"), "utf8").catch(() => "") : "";
  const rows = lines.split("\n").filter(Boolean).map(line => JSON.parse(line)).filter(row => row.at * 1000 >= began - 1000);
  return { calls: rows.length, inputTokens: rows.reduce((sum, row) => sum + (row.input_tokens ?? 0), 0) };
}
