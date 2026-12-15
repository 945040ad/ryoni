import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { HarnessId } from "../../../desktop/src/harness/harness-api";
import type { ModelSelection } from "../../../desktop/src/model";
import { openChatClient, type ChatClientOptions } from "./chat-client";
import { newChatId, readChat } from "./chat-file";
import { chatHarness, updateChatHarness } from "./chat-state";
import { firstModel, skillFolders } from "./open-chat";
import { OmpError } from "./omp/client";
import { harnessAdapter, harnessModels, readyModels, usableHarness } from "./registry";

/** Opens the newest chat in a bot's folder, the one OMP would open, so a bot keeps its memory when its harness changes. */
export async function openBotChat(choice: ModelSelection, directory: string, cwd: string, options: Pick<ChatClientOptions, "instructions" | "builtins" | "access">) {
  const harness = usableHarness(choice.harness) as Exclude<HarnessId, "omp">;
  const known = (await readyModels(harness)).find(row => row.provider === choice.provider && (row.id === choice.model || (harness === "ryoni" && !choice.model)));
  if (harness === "ryoni" && !known) throw new OmpError("Choose an available model in Bot settings.");
  const model = known ?? (choice.model ? { provider: choice.provider, id: choice.model } : await firstModel(harness));
  if (!model) throw new OmpError("Choose an available model in Bot settings.");
  const files = await Promise.all((await readdir(directory)).filter(name => name.endsWith(".jsonl")).map(async name => {
    const path = join(directory, name);
    return { path, at: (await lstat(path)).mtimeMs };
  }));
  const latest = files.sort((a, b) => b.at - a.at)[0]?.path;
  const header = latest ? (await readChat(latest)).header : undefined;
  const id = typeof header?.id === "string" ? header.id : newChatId();
  const path = header && latest ? latest : join(directory, `${new Date().toISOString().replace(/[:.]/g, "-")}_${id}.jsonl`);
  const client = await openChatClient(harnessAdapter(harness), {
    ...options, chat: { id, path, cwd }, model, effort: choice.thinkingLevel, persona: true, skills: options.builtins === "all" ? await skillFolders() : [],
    models: () => harnessModels(harness), native: chatHarness(id)?.native?.[harness],
    remember: (native, chatId) => { void updateChatHarness(chatId, { harness, native: { [harness]: native } }); },
  });
  return { client, chatId: id, model: { provider: model.provider, id: model.id }, resumed: !!header };
}
