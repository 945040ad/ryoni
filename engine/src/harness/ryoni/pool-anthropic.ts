// Anthropic's Messages API over the pool, so Claude Code and other Anthropic clients can use free
// providers: requests become OpenAI chat requests, replies and streams come back as Messages.
import { randomUUID } from "node:crypto";

type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: string | Block[];
  source?: { type: string; media_type?: string; data?: string; url?: string }; is_error?: boolean };
type Message = { role: "user" | "assistant"; content: string | Block[] };
export type AnthropicRequest = { model?: string; system?: string | Block[]; messages?: Message[]; tools?: { name: string; description?: string; input_schema?: unknown }[];
  tool_choice?: { type: string; name?: string }; max_tokens?: number; temperature?: number; stop_sequences?: string[]; stream?: boolean; metadata?: { user_id?: string } };

const text = (content: string | Block[] | undefined) => typeof content === "string" ? content
  : (content ?? []).filter(block => block.type === "text").map(block => block.text ?? "").join("\n");

/** The same request as an OpenAI chat request. */
export function toOpenAI(body: AnthropicRequest, model: string): Record<string, unknown> {
  const messages: Record<string, unknown>[] = [];
  const system = text(body.system);
  if (system) messages.push({ role: "system", content: system });
  for (const message of body.messages ?? []) {
    if (typeof message.content === "string") { messages.push({ role: message.role, content: message.content }); continue; }
    if (message.role === "assistant") {
      const calls = message.content.filter(block => block.type === "tool_use").map(block => ({ id: block.id, type: "function",
        function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) } }));
      messages.push({ role: "assistant", content: text(message.content) || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // tool results become tool messages, in order, before what the user added
    for (const block of message.content.filter(item => item.type === "tool_result"))
      messages.push({ role: "tool", tool_call_id: block.tool_use_id, content: (block.is_error ? "Error: " : "") + text(block.content) });
    const parts = message.content.filter(block => block.type === "text" || block.type === "image").map(block => block.type === "text"
      ? { type: "text", text: block.text ?? "" }
      : { type: "image_url", image_url: { url: block.source?.type === "base64" ? `data:${block.source.media_type};base64,${block.source.data}` : block.source?.url } });
    if (parts.length) messages.push({ role: "user", content: parts.every(part => part.type === "text") ? parts.map(part => (part as { text: string }).text).join("\n") : parts });
  }
  const choice = body.tool_choice;
  return {
    model, messages, stream: !!body.stream, max_tokens: body.max_tokens, temperature: body.temperature,
    ...(body.stop_sequences?.length ? { stop: body.stop_sequences } : {}),
    ...(body.tools?.length ? { tools: body.tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.input_schema ?? { type: "object" } } })) } : {}),
    ...(choice && body.tools?.length ? { tool_choice: choice.type === "any" ? "required" : choice.type === "tool" ? { type: "function", function: { name: choice.name } } : choice.type === "none" ? "none" : "auto" } : {}),
  };
}

const stopReason = (reason?: string | null) => reason === "length" ? "max_tokens" : reason === "tool_calls" || reason === "function_call" ? "tool_use" : "end_turn";
const parseArguments = (value?: string) => { try { return JSON.parse(value || "{}"); } catch { return {}; } };

type Choice = { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null };
/** A whole OpenAI reply as a Message. */
export function fromOpenAI(data: { id?: string; choices?: Choice[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }, model: string) {
  const choice = data.choices?.[0], content: Record<string, unknown>[] = [];
  if (choice?.message?.content) content.push({ type: "text", text: choice.message.content });
  for (const call of choice?.message?.tool_calls ?? [])
    content.push({ type: "tool_use", id: call.id || `toolu_${randomUUID().replaceAll("-", "")}`, name: call.function?.name, input: parseArguments(call.function?.arguments) });
  return { id: `msg_${randomUUID().replaceAll("-", "")}`, type: "message", role: "assistant", model, content,
    stop_reason: content.some(block => block.type === "tool_use") ? "tool_use" : stopReason(choice?.finish_reason), stop_sequence: null,
    usage: { input_tokens: data.usage?.prompt_tokens ?? 0, output_tokens: data.usage?.completion_tokens ?? 0 } };
}

/** Turns an OpenAI chat stream into Messages stream events, one piece at a time. */
export function streamToAnthropic(model: string, write: (event: string, data: unknown) => void) {
  let index = -1, open: "text" | "tool" | undefined, buffer = "", finish: string | null | undefined, usage = { input_tokens: 0, output_tokens: 0 };
  const tools = new Map<number, number>(); // OpenAI tool index -> block index
  write("message_start", { type: "message_start", message: { id: `msg_${randomUUID().replaceAll("-", "")}`, type: "message", role: "assistant", model,
    content: [], stop_reason: null, stop_sequence: null, usage } });
  const close = () => { if (open) write("content_block_stop", { type: "content_block_stop", index }); open = undefined; };
  function event(data: { choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }) {
    if (data.usage) usage = { input_tokens: data.usage.prompt_tokens ?? 0, output_tokens: data.usage.completion_tokens ?? 0 };
    const choice = data.choices?.[0];
    if (!choice) return;
    if (choice.delta?.content) {
      if (open !== "text") { close(); index++; open = "text"; write("content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }); }
      write("content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: choice.delta.content } });
    }
    for (const call of choice.delta?.tool_calls ?? []) {
      const at = call.index ?? 0;
      if (!tools.has(at)) {
        close(); index++; open = "tool"; tools.set(at, index);
        write("content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use",
          id: call.id || `toolu_${randomUUID().replaceAll("-", "")}`, name: call.function?.name ?? "", input: {} } });
      }
      if (call.function?.arguments) write("content_block_delta", { type: "content_block_delta", index: tools.get(at), delta: { type: "input_json_delta", partial_json: call.function.arguments } });
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  return {
    push(chunk: string) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const data = /^data:\s*(\{.*\})\s*$/.exec(line)?.[1];
        if (data) try { event(JSON.parse(data)); } catch { /* a broken line is skipped */ }
      }
    },
    end() {
      close();
      write("message_delta", { type: "message_delta", delta: { stop_reason: tools.size ? "tool_use" : stopReason(finish), stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
      write("message_stop", { type: "message_stop" });
      return usage;
    },
  };
}
