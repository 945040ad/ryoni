import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { list, record, type ToolContent } from "./adapter";

export interface OfferedTool { name: string; label: string; description: string; parameters: Record<string, unknown> }
export interface ToolOwner {
  tools: () => OfferedTool[];
  call: (name: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<{ content: ToolContent[]; isError?: boolean }>;
}

// Ryoni's own tools for harnesses that take them over MCP. Loopback only, and every chat has its own key.
const owners = new Map<string, { key: Buffer; owner: ToolOwner }>();
let listening: Promise<number> | undefined;

function port() {
  return listening ??= new Promise<number>((resolve, reject) => {
    const server = createServer((request, response) => { void answer(request, response).catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); }); });
    server.once("error", error => { listening = undefined; reject(error); });
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    server.unref();
  });
}

export async function offerTools(owner: ToolOwner, direct = false) {
  if (direct) return { owner, url: "", token: "", stop() {} };
  const id = randomUUID(), token = randomBytes(32).toString("base64url");
  owners.set(id, { key: Buffer.from(token), owner });
  return { url: `http://127.0.0.1:${await port()}/${id}`, token, stop: () => { owners.delete(id); } };
}

async function answer(request: IncomingMessage, response: ServerResponse) {
  const entry = owners.get(request.url?.slice(1) ?? "");
  const given = Buffer.from(request.headers.authorization?.replace(/^Bearer /, "") ?? "");
  // A page in a browser always sends an origin. Nothing that should call this does.
  if (!entry || request.headers.origin || given.length !== entry.key.length || !timingSafeEqual(given, entry.key)) { response.writeHead(401).end(); return; }
  if (request.method !== "POST") { response.writeHead(405, { allow: "POST" }).end(); return; }
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) { parts.push(part); size += part.length; if (size > 16 * 1024 * 1024) { response.writeHead(413).end(); return; } }
  const message = record(JSON.parse(Buffer.concat(parts).toString()));
  if (message.id === undefined || message.id === null) { response.writeHead(202).end(); return; }
  const { owner } = entry, params = record(message.params);
  const reply = (value: unknown) => ({ jsonrpc: "2.0", id: message.id, ...record(value) });
  if (message.method !== "tools/call") {
    const result = message.method === "initialize" ? { protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
      capabilities: { tools: {} }, serverInfo: { name: "ryoni", version: "1" } }
      : message.method === "ping" ? {} : message.method === "tools/list" ? { tools: owner.tools().map(tool => ({ name: tool.name, title: tool.label, description: tool.description, inputSchema: tool.parameters })) } : undefined;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(reply(result ? { result } : { error: { code: -32601, message: "Unknown method" } })));
    return;
  }
  // A tool can wait for the user for minutes. A steady trickle keeps the caller from giving up.
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  response.write(": waiting\n\n");
  const beat = setInterval(() => response.write(": waiting\n\n"), 10_000);
  const gone = new AbortController();
  response.on("close", () => { if (!response.writableEnded) gone.abort(); });
  try {
    const { content, isError } = await owner.call(String(params.name), record(params.arguments), gone.signal);
    const blocks = list(content).map(record).map(block => block.type === "image" ? { type: "image", data: block.data, mimeType: block.mimeType } : { type: "text", text: block.text });
    response.write(`data: ${JSON.stringify(reply({ result: { content: blocks, isError: !!isError } }))}\n\n`);
  } finally { clearInterval(beat); response.end(); }
}
