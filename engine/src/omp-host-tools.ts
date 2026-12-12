import { OmpError, type OmpClient } from "./omp";
import type { ChatImageBlock } from "./chat-images";

type HostResult = string | { content: (ChatImageBlock | { type: "text"; text: string })[] };

export interface HostTool {
  name: string;
  label: string;
  description: string;
  loadMode?: "essential" | "discoverable";
  parameters: Record<string, unknown>;
  run: (input: Record<string, unknown>, signal: AbortSignal) => Promise<HostResult>;
}

export async function installHostTools(client: OmpClient, tools: HostTool[]) {
  const active = new Map<string, AbortController>();
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  const unsubscribe = client.subscribe(frame => {
    if (frame.type === "host_tool_cancel" && typeof frame.targetId === "string") active.get(frame.targetId)?.abort();
    if (frame.type !== "host_tool_call" || !frame.id || active.has(frame.id)) return;
    const { id } = frame;
    const tool = typeof frame.toolName === "string" ? byName.get(frame.toolName) : undefined;
    const args = frame.arguments;
    const input = args && typeof args === "object" && !Array.isArray(args) ? args as Record<string, unknown> : {};
    const controller = new AbortController();
    active.set(id, controller);
    const reply = (output: HostResult, isError = false) => {
      const result = typeof output === "string" ? { content: [{ type: "text", text: output }] } : output;
      if (!controller.signal.aborted) client.send({ type: "host_tool_result", id, isError, result });
    };
    void Promise.resolve().then(() => {
      if (!tool) throw new OmpError("This tool is unavailable in this conversation.");
      return tool.run(input, controller.signal);
    }).then(text => reply(text), error => reply(error instanceof OmpError ? error.message : "Ryoni could not complete this request.", true))
      .finally(() => { active.delete(id); });
  });
  const dispose = () => { unsubscribe(); for (const pending of active.values()) pending.abort(); };
  void client.closed.then(dispose);
  try { await client.request("set_host_tools", { tools: tools.map(({ run: _run, ...tool }) => tool) }); }
  catch (error) { dispose(); throw error; }
  return dispose;
}
