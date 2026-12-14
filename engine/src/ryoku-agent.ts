import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import type { RyokuAgentAccess, RyokuAgentInfo, RyokuAgentManifest, RyokuCommandReference } from "../../desktop/src/ryoku-agent-api";
import { approveConversationAction } from "./conversation-approvals";
import { OmpError } from "./harness/omp/client";
import type { HostTool } from "./chat/host-tools";
import { localCommand } from "./ryoku-native";

export const ryokuAgentContext = "Use ryoni_ryoku first for local Ryoku tasks when it is available. For a request to play music in Ryotunes, immediately call run with operation music.play and args containing the song or artist as one string. It opens Ryotunes, searches, plays a matching track, and verifies playback in one call. For an unfamiliar task, call search with the user's intent to find a runnable operation, installed app, or relevant Kit command. Reference searches the full Super+K Ryoku catalog. State returns exact window and workspace IDs. Tell the user before requesting an operation marked confirm and wait for their decision. Only use the desktop for the user's requested work.";

const id = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
const sections = ["all", "windows", "workspaces", "outputs", "keyboard", "apps"];
const command = (args: string[], signal?: AbortSignal) => localCommand("ryoku", ["agent", ...args], 22_000, { signal });

let cached: { expires: number; value: Promise<RyokuAgentManifest | undefined> } | undefined;
function manifest(refresh = false) {
  if (refresh || !cached || cached.expires <= Date.now()) {
    const value = command(["manifest"]).then(output => {
      const result = JSON.parse(output) as RyokuAgentManifest;
      return result?.version === 1 && Array.isArray(result.operations) ? result : undefined;
    }).catch(() => undefined);
    cached = { expires: Date.now() + 3000, value };
  }
  return cached.value;
}

export async function ryokuAgentAvailable() {
  return (await manifest())?.live === true;
}

export async function ryokuAgentInfo(): Promise<RyokuAgentInfo | undefined> {
  const info = await manifest(true);
  if (!info) return undefined;
  const prompt = await command(["prompt"]).catch(() => "");
  return { manifest: info, prompt };
}

export async function ryokuAgentReference() {
  const output = await command(["reference", "--all"]).catch(() => undefined);
  if (!output) return undefined;
  const reference = JSON.parse(output) as RyokuCommandReference;
  return Array.isArray(reference?.groups) && Array.isArray(reference.commands) ? reference : undefined;
}

interface Preview {
  operation: string;
  label: string;
  target: string;
  access: RyokuAgentAccess;
  detail?: string;
  session: string;
}

async function preview(operation: string, args: string[], signal: AbortSignal) {
  const result = JSON.parse(await command(["preview", operation, ...args], signal)) as Preview;
  if (result?.operation !== operation || !["read", "change", "confirm"].includes(result.access) ||
      typeof result.label !== "string" || typeof result.target !== "string" || !/^[0-9a-f]{24}$/.test(result.session)) {
    throw new OmpError("Ryoku returned an invalid operation preview.");
  }
  return result;
}

export function ryokuAgentTool(origin: () => ConversationApproval["origin"], enabled: () => boolean, readOnly = () => false): HostTool {
  return {
    name: "ryoni_ryoku", label: "Ryoku desktop", loadMode: "essential",
    description: "Use the local Ryoku desktop through its CLI. Search matches the intent against runnable operations, apps, and Super+K commands. For music in Ryotunes, run music.play with the artist or song in args. It opens the app and verifies playback. Run applies a manifest operation and asks the owner when confirmation is required.",
    parameters: { type: "object", required: ["action"], additionalProperties: false, properties: {
      action: { type: "string", enum: ["search", "manifest", "guide", "reference", "state", "preview", "run"] },
      query: { type: "string", description: "The intent or terms to look up for search or reference." },
      section: { type: "string", enum: sections },
      operation: { type: "string", description: "Exact operation ID from manifest." },
      args: { type: "array", maxItems: 8, items: { type: "string" }, description: "Arguments in manifest order. Use exact IDs from state." },
    } },
    async run(input, signal) {
      signal.throwIfAborted();
      function checkEnabled() {
        if (!enabled()) throw new OmpError("Desktop control is off. The owner can enable it in Ryoni Settings › Ryoku.");
      }
      checkEnabled();
      if (input.action === "guide") return command(["prompt"], signal);
      if (input.action === "manifest") return command(["manifest"], signal);
      if (input.action === "reference" || input.action === "search") {
        if (typeof input.query !== "string" || !input.query.trim() || input.query.length > 240 || input.query.includes("\0")) {
          throw new OmpError("Enter a command search under 240 characters.");
        }
        return command([input.action, "--", input.query], signal);
      }
      if (input.action === "state") {
        if (input.section === undefined) return command(["state"], signal);
        if (typeof input.section !== "string" || !sections.includes(input.section)) throw new OmpError("Choose a section from the Ryoku state catalog.");
        return command(["state", input.section], signal);
      }
      if (input.action !== "preview" && input.action !== "run") throw new OmpError("Choose a Ryoku desktop action.");
      if (typeof input.operation !== "string" || input.operation.length > 64 || !id.test(input.operation)) throw new OmpError("Use an operation ID from the Ryoku manifest.");
      const args = input.args ?? [];
      if (!Array.isArray(args) || args.length > 8 || args.some(value => typeof value !== "string" || value.length > 4096 || value.includes("\0"))) {
        throw new OmpError("Send ordered arguments as strings.");
      }
      const operation = input.operation;
      const request = await preview(operation, args, signal);
      if (input.action === "preview") return JSON.stringify(request);
      function checkAccess() {
        checkEnabled();
        if (request.access !== "read" && readOnly()) throw new OmpError("This bot chat has read-only access.");
      }
      checkAccess();
      const confirm = request.access === "confirm";
      if (confirm) {
        await approveConversationAction({ action: "ryoku-desktop", origin: origin(), target: request.target,
          detail: [request.label, request.detail].filter(Boolean).join("\n") }, signal);
        checkAccess();
        const current = await preview(operation, args, signal);
        if (JSON.stringify(current) !== JSON.stringify(request)) throw new OmpError("The desktop target changed during approval. Inspect the current state and request again.");
      }
      checkAccess();
      return command(["run", ...(confirm ? ["--confirm"] : []), operation, ...args], signal);
    },
  };
}
