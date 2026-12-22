import { statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chatImageBlock, maxToolImageBytes } from "../../chat-images";
import type { HostTool } from "../../chat/host-tools";
import { list, record, string, type ToolContent } from "../../harness/adapter";
import { OmpError } from "../../harness/omp/client";
import { shellEnvironment } from "../../harness/omp/environment";
import { jsonProcess, pendingReplies } from "../../harness/process";

interface StudioRequest {
  kind: "card-studio";
  project: string;
  scope: "card" | "selection" | "ask";
  selected: string[];
}

// ryoku-hub's own bounds (studio.go): at most 64 layer ids of 1 to 32 characters each.
export function isStudioRequest(value: unknown): value is StudioRequest {
  const fields = record(value);
  const { kind, project, scope, selected } = fields;
  return Object.keys(fields).length === 4 && kind === "card-studio" && typeof project === "string" && /^[a-f0-9]{12}$/.test(project)
    && (scope === "card" || scope === "selection" || scope === "ask") && Array.isArray(selected) && selected.length <= 64
    && selected.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(id));
}

/** Which ryoku-hub is on PATH, and when it was written. A desktop update replaces it under open chats. */
export function studioStamp() {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    try { return `${join(dir, "ryoku-hub")} ${statSync(join(dir, "ryoku-hub")).mtimeMs}`; } catch { /* next */ }
  }
  return "";
}

// `ryoku-hub studio mcp` answers MCP over stdio, one call at a time. Every Oni Helper reply starts one,
// so it is spoken here rather than through the SDK's client, which a packaged Ryoni would unpack first.
async function studioServer(args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal) {
  signal.throwIfAborted();
  const replies = pendingReplies("Card Studio");
  let over = false;
  const child = jsonProcess("ryoku-hub", args, { cwd: process.cwd(), env, name: "Card Studio", signal }, message => {
    if (message.method === undefined) replies.settle(message.id, record(message.result), message.error ? string(record(message.error).message) ?? "" : undefined);
  }, reason => { over = true; replies.fail(reason ?? "Card Studio closed."); });
  const request = (method: string, params: unknown, timeout = 10_000) => {
    const id = replies.id(), answer = replies.wait(id, timeout);
    child.send({ jsonrpc: "2.0", id, method, params });
    return answer;
  };
  try {
    const hello = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ryoni", version: "1.0.0" } });
    child.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    return { request, instructions: string(hello.instructions) ?? "", close: child.close, get over() { return over; } };
  } catch (error) {
    await child.close();
    throw error;
  }
}

export const studioReadTools = ["studio_guide", "studio_schema", "studio_library", "studio_get"];
// The Hub behind a project chat lists four more reads. They are exempt from the harness approval only:
// adding them to studioReadTools would hand the private Oni Helper session a way to reach every project.
export const studioChatReadTools = [...studioReadTools, "studio_templates", "studio_list", "studio_check", "studio_render"];

export async function cardStudioTools(request: StudioRequest | undefined, signal: AbortSignal, enabled?: () => boolean) {
  const args = ["studio", "mcp"];
  if (request) {
    args.push("--project", request.project, "--scope", request.scope);
    if (request.selected.length) args.push("--selected", request.selected.join(","));
    args.push("--private");
  }
  // A private session gets a plain environment, plus a dev shell's RYOKU_SHELL_DIR: without it the Hub
  // checks edits against the installed Studio library. A project chat's renders need the session's QML paths.
  const env = request ? { ...shellEnvironment(process.cwd()), RYOKU_SHELL_DIR: process.env.RYOKU_SHELL_DIR } : process.env;
  let live = studioServer(args, env, signal);
  // A server that ended is started again on the next call, until the chat lets go of these tools.
  const open = async () => {
    const current = live, server = await current.catch(() => undefined);
    if (server && !server.over) return server;
    if (live === current) live = studioServer(args, env, signal);
    return live;
  };
  const close = async () => { await (await live.catch(() => undefined))?.close(); };
  try {
    const server = await live;
    const listed = list((await server.request("tools/list", {})).tools).map(record);
    // A Hub that ignored --private must never give a selection assistant live writes.
    // Go checks each operation and limits the project data returned to the model.
    const allowed = [...studioReadTools];
    if (request?.scope !== "ask") allowed.push("studio_edit");
    if (!listed.length || listed.some(tool => request ? !allowed.includes(String(tool.name)) : !String(tool.name).startsWith("studio_")))
      throw new Error("Unexpected Card Studio tools.");
    const tools: HostTool[] = listed.map(tool => {
      const name = String(tool.name), schema = record(tool.inputSchema);
      return {
        name, label: string(tool.title) ?? name, description: string(tool.description) ?? name,
        parameters: { ...schema, type: "object", properties: record(schema.properties) },
        async run(input) {
          if (enabled && !enabled()) throw new OmpError("Desktop control is off.");
          const server = await open().catch(() => { throw new OmpError("Card Studio is unavailable. Update Ryoku and try again."); });
          const result = await server.request("tools/call", { name, arguments: input }, 420_000);
          const content = list(result.content).map(record);
          if (result.isError === true) throw new OmpError(content.map(part => string(part.text) ?? "").join(" ") || `${name} failed`);
          return { content: content.flatMap((part): ToolContent[] => {
            if (part.type === "text") return [{ type: "text", text: string(part.text) ?? "" }];
            if (part.type !== "image") return [];
            const image = chatImageBlock(part, maxToolImageBytes);
            if (!image) throw new OmpError("Card Studio returned an invalid image.");
            return [image];
          }) };
        },
      };
    });
    return { tools, instructions: server.instructions, close };
  } catch (error) {
    await close();
    throw error;
  }
}
