import { chatImageBlock, maxToolImageBytes } from "./chat-images";
import type { HostTool } from "./chat/host-tools";
import { record } from "./harness/adapter";
import { OmpError } from "./harness/omp/client";
import { shellEnvironment } from "./harness/omp/environment";
import { sdkModule } from "./harness/ryoni/sdk";

interface StudioRequest {
  kind: "card-studio";
  project: string;
  scope: "card" | "selection" | "ask";
  selected: string[];
}

export function isStudioRequest(value: unknown): value is StudioRequest {
  const fields = record(value);
  const { kind, project, scope, selected } = fields;
  return Object.keys(fields).length === 4 && kind === "card-studio" && typeof project === "string" && /^[a-f0-9]{12}$/.test(project)
    && (scope === "card" || scope === "selection" || scope === "ask") && Array.isArray(selected) && selected.length <= 64
    && selected.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id));
}

export async function cardStudioTools(request: StudioRequest | undefined, signal: AbortSignal, enabled?: () => boolean) {
  const { McpClient, StdioTransport, toLlmContent }: typeof import("@earendil-works/pi-mcp") = await sdkModule("pi-mcp");
  const client = new McpClient({ name: "ryoni", version: "1.0.0", protocolVersion: "2025-06-18", requestTimeoutMs: 10_000 });
  const args = ["studio", "mcp"];
  if (request) {
    args.push("--project", request.project, "--scope", request.scope);
    if (request.selected.length) args.push("--selected", request.selected.join(","));
    args.push("--private");
  }
  const close = () => client.close().catch(() => undefined);
  signal.throwIfAborted();
  signal.addEventListener("abort", close, { once: true });
  try {
    await client.connect(new StdioTransport({ command: "ryoku-hub", args, inheritEnv: false, env: shellEnvironment(process.cwd()) as Record<string, string> }));
    const listed = await client.listTools({ signal });
    // A Hub that ignored --private must never give a selection assistant live writes.
    // Go checks each operation and limits the project data returned to the model.
    const allowed = ["studio_guide", "studio_schema", "studio_library", "studio_get"];
    if (request?.scope !== "ask") allowed.push("studio_edit");
    if (!listed.length || listed.some(tool => request ? !allowed.includes(tool.name) : !tool.name.startsWith("studio_")))
      throw new Error("Unexpected Card Studio tools.");
    const tools: HostTool[] = listed.map(tool => ({
      name: tool.name, label: tool.title ?? tool.name, description: tool.description ?? tool.name,
      parameters: { ...tool.inputSchema, type: "object", properties: tool.inputSchema.properties ?? {} },
      async run(input, signal) {
        if (enabled && !enabled()) throw new OmpError("Desktop control is off.");
        const result = await client.callTool(tool.name, input, { signal, timeoutMs: 420_000 });
        const content = toLlmContent(result);
        if (result.isError) throw new OmpError(content.map(part => part.type === "text" ? part.text : "").join(" ") || `${tool.name} failed`);
        return { content: content.map(part => {
          if (part.type === "text") return part;
          const image = chatImageBlock(part, maxToolImageBytes);
          if (!image) throw new OmpError("Card Studio returned an invalid image.");
          return image;
        }) };
      },
    }));
    return { tools, instructions: client.instructions ?? "", close };
  } catch (error) {
    await close();
    throw error;
  }
}
