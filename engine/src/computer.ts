// Computer use inside Ryoni's engine: a pi Agent whose hands are Ryoku's MCP
// tools (`ryoku agent mcp`), kept warm between tasks. The voice bridge ran a
// whole OMP turn per ask, about 6.5 s before any work; this runs in-process.
import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { McpClient } from "@earendil-works/pi-mcp";
import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { connectedProviders, selectedModel } from "./harness/ryoni/providers";
import type { ComputerResult } from "../../desktop/src/engine-api";
import { sdkModule } from "./harness/ryoni/sdk";
import { engineHome } from "./paths";

// Measured on form, list and picture tasks: Haiku 5.5 took 5-10 s for
// $0.001-0.002 a task, GPT-6 Luna 12-25 s, Prism Flash 26-51 s.
// Ember comes last: a subscription or key the owner connected themselves answers first.
const computerModels = [{ provider: "anthropic", id: "claude-haiku-5-5" }, { provider: "charm", id: "prism-flash" },
  { provider: "openai", id: "gpt-6-luna" }, { provider: "openai-codex", id: "gpt-6-luna" }, { provider: "ember", id: "ember" }];

// The model of the first of Ryoni's own providers that is connected (in
// Ryoni's settings, never the pi TUI's sign-ins), or RYONI_COMPUTER_MODEL.
export function computerChoice(connected: string[], override = process.env.RYONI_COMPUTER_MODEL) {
  const [provider, id] = override?.split("/") ?? [];
  if (provider && id && connected.includes(provider)) return { provider, id };
  return computerModels.find(choice => connected.includes(choice.provider));
}
const stepLimit = 30;

export interface ComputerHands {
  tools(): Promise<AgentTool<any>[]>;
  guide(): Promise<string>;
}

export type { ComputerResult };

type Models = Pick<ModelRuntime, "getModel" | "streamSimple">;
let ryoku: ComputerHands | undefined;

// one `ryoku agent mcp` for the engine's life, opened again if it ended
function ryokuHands(): ComputerHands {
  if (ryoku) return ryoku;
  let client: McpClient | undefined;
  let instructions = "";
  const open = async (): Promise<McpClient> => {
    if (client) return client;
    const { McpClient, StdioTransport } = await sdkModule("pi-mcp");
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
        const { toLlmContent } = await sdkModule("pi-mcp");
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

export async function computerTask(text: string, options: { models?: Models; model?: Model<any>; hands?: ComputerHands; Agent?: any; signal?: AbortSignal; usageLog?: boolean } = {}): Promise<ComputerResult> {
  let { models, model } = options;
  if (!models || !model) {
    const choice = computerChoice(connectedProviders());
    if (!choice) throw new Error("Connect Ryoku Ember, sign in with Claude or ChatGPT, or connect Charm Hyper in Ryoni's settings under Harnesses, Ryoni, so it can work the desktop.");
    ({ modelRuntime: models, model } = await selectedModel(choice));
  }
  const Agent = options.Agent ?? (await sdkModule("pi-agent-core")).Agent;
  const hands = options.hands ?? ryokuHands();
  let steps = 0;
  const agent = new Agent({
    initialState: { systemPrompt: `${instructions}\n\n${await hands.guide()}`, model, thinkingLevel: "low", tools: await hands.tools() },
    streamFn: models.streamSimple.bind(models),
    toolExecution: "sequential",
    transformContext: async (messages: any[]) => keepNewestImages(messages),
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
