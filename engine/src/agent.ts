import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { controllerBotId, type Bot, type ModelSelection, type Thread } from "../../desktop/src/model";
import { harnessNames } from "../../desktop/src/harness/harness-api";
import { nativeFiles } from "./harness/chat-state";
import { openBotChat } from "./harness/open-bot";
import { openOmp, OmpError, type OmpFrame } from "./harness/omp/client";
import { projectDirectory } from "./projects/projects";
import { botSessionDirectory, openBotHome } from "./bot-home";
import { formatStorage, reviewStorage } from "./storage";
import { installHostTools, type HostTool } from "./chat/host-tools";
import { readBotDocuments } from "./bot-files";
import { botSystemPrompt, usesBotMemory } from "./bot-prompt";
import { botModelSelection, openBotSession } from "./harness/omp/models/connections";
import { watchBotToolApprovals } from "./bot-tool-approval";
import { continuationConfig } from "./harness/omp/recovery";
import { endSecretTurn } from "./secret-requests";
import { messageTextWithImages, type ChatImageBlock } from "./chat-images";
import { mentionBlock, turnContext } from "./attachment-context";
import { forgetRyokuDesktopTurn, ryokuDesktopTurn } from "./ryoku-agent";

const storageTool = {
  name: "review_downloads_storage", label: "Review Downloads", loadMode: "essential",
  description: "Read totals by file type from Downloads and free space on the home filesystem. Makes no changes.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

export async function agentReply(bot: Bot, shared: ModelSelection, thread: Thread, text: string, requireStorage: boolean,
  toolsForHome?: (home: string) => HostTool[], modelContext?: string,
  live?: { signal: AbortSignal; phase: (status: string) => void; frame: (frame: OmpFrame) => void }, inbound = false, direct = false, images?: ChatImageBlock[],
  visual?: { context: string; project?: string; interactiveHost: boolean; desktop: boolean; automation?: boolean; ownerChat?: boolean;
    team?: { web: boolean; beforePrompt: (provider: string) => Promise<void> } }) {
  const manager = bot.id === controllerBotId;
  const allowStorage = !manager && !visual?.team && !inbound && bot.capabilities.includes("storage");
  const choice = botModelSelection(bot, shared);
  // An assigned worker may have interactive tools. Only a direct user message opts in to personal chat notes.
  const conversational = toolsForHome && !visual?.automation;
  const mode = inbound ? "connector" : (conversational ? "chat" : "automation");
  const documents = await readBotDocuments(bot, !visual?.team && usesBotMemory(bot, mode, !!visual?.ownerChat));
  const context = botSystemPrompt(bot, documents, mode, direct, !!visual?.ownerChat);
  const toolAccess = !manager && direct && !inbound && bot.permission !== "read-only";
  const approvalUi = toolAccess || !!(direct && !inbound && visual?.interactiveHost);
  const home = await openBotHome(bot.id);
  const project = direct && !inbound && !manager ? visual?.project ?? bot.project : undefined;
  const cwd = project ? await projectDirectory(project) : home;
  const directory = await botSessionDirectory(home, thread.id);
  live?.signal.throwIfAborted();
  const prompt = visual ? `${context}\n\n${visual.context}` : context;
  live?.phase(`Connecting to ${harnessNames[choice.harness ?? "omp"]}`);
  const tools = toolsForHome?.(cwd) ?? [];
  const flags = ["--session-dir", directory, continuationConfig(), "--system-prompt", prompt];
  if (toolAccess) flags.push("--tools", `read,grep,glob,edit,write,bash${visual?.desktop ? ",eval" : ""}`, "--approval-mode", bot.permission === "full" ? "yolo" : "always-ask");
  else if (visual?.team?.web && !manager) flags.push("--tools", "web_search");
  else if (approvalUi) flags.push("--approval-mode", bot.permission === "full" ? "yolo" : "always-ask");
  else if (visual?.automation) flags.push("--approval-mode", "yolo");
  const restrictedTools = visual?.team?.web && !manager ? "web" : "none";
  const other = choice.harness && choice.harness !== "omp" ? await openBotChat(choice, directory, cwd, {
    instructions: prompt, access: visual?.automation || bot.permission === "full" ? "full" : "ask",
    builtins: toolAccess ? "all" : restrictedTools,
  }) : undefined;
  const client = other?.client ?? await openOmp(cwd, flags, approvalUi ? "bot-tools" : "restricted", visual?.team?.web);
  const canceled = new AbortController();
  const stop = AbortSignal.any([canceled.signal, ...(live ? [live.signal] : [])]);
  const desktopKey = `bot:${thread.id}`;
  const unsubscribe = client.subscribe(frame => {
    if (frame.type === "auto_compaction_end" || frame.type === "manual_compaction_end") forgetRyokuDesktopTurn(desktopKey);
    live?.frame(frame);
  });
  const stopApprovals = approvalUi ? watchBotToolApprovals(client, bot, thread, stop, tools.some(tool => tool.name === "ryoni_remember")) : undefined;
  let scan: Promise<string> | undefined;
  let reviewedStorage = false;
  try {
    stop.throwIfAborted();
    await client.request("set_event_filter", { events: null, messageUpdates: "delta" }, 2500).catch(() => undefined);
    const session = other ?? await openBotSession(client, choice, directory);
    const { model } = session;
    if (allowStorage) tools.push({ ...storageTool, loadMode: "essential", run: async () => {
      scan ??= reviewStorage(stop).then(formatStorage);
      const report = await scan.catch(() => { throw new OmpError("Ryoni could not finish the storage review."); });
      reviewedStorage = true;
      return report;
    } });
    if (tools.length) await installHostTools(client, tools);
    const earlier = !requireStorage && thread.messages.at(-1)?.role === "user" && thread.messages.at(-1)?.text === text ? thread.messages.slice(0, -1) : thread.messages;
    const history = session.resumed ? "" : earlier.filter(message => !message.preview && !message.failed && (message.text || message.images?.length)).slice(-12)
      .map(message => `${message.role === "user" ? "User" : "Ryoni"}: ${messageTextWithImages(message).slice(0, 1500)}`).join("\n");
    // The live desktop rides the turn, where the harness already takes its per-turn context.
    if (!session.resumed) forgetRyokuDesktopTurn(desktopKey);
    const desktop = await ryokuDesktopTurn(desktopKey, tools.some(tool => tool.name === "ryoni_ryoku"));
    const expanded = turnContext(text, [desktop?.block, mentionBlock(modelContext)]);
    const message = text.trimStart().startsWith("/") ? `User message: ${expanded}` : expanded;
    const said = history ? `Earlier Ryoni conversation for context:\n${history}\n\nCurrent message:\n${expanded}` : message;
    await visual?.team?.beforePrompt(model.provider);
    stop.throwIfAborted();
    live?.phase("Waiting for model");
    const reply = await client.prompt(said, stop, images?.length ? images : undefined);
    desktop?.accepted();
    const answer = reply || (scan && reviewedStorage ? await scan : undefined);
    if (requireStorage && !reviewedStorage) throw new OmpError("The model did not run the Downloads tool. Choose a model that supports tool calls and try again.");
    if (!answer) throw new OmpError("The model finished without a reply. Try a different model in Bot settings.");
    return { text: answer, reviewedStorage, model: { provider: model.provider, id: model.id } };
  } finally {
    canceled.abort();
    unsubscribe();
    stopApprovals?.();
    await client.close();
    const sessionFiles = (await readdir(directory).catch(() => [])).filter(name => name.endsWith(".jsonl"));
    await endSecretTurn(thread.id, [...sessionFiles.map(name => join(directory, name)), ...other ? nativeFiles(other.chatId) : []]);
  }
}
