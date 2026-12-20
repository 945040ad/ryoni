import { appendBotNote } from "../../desktop/src/bot-files-api";
import type { ConversationApproval } from "../../desktop/src/conversation-tools-api";
import type { Bot } from "../../desktop/src/model";
import { handleBotFiles } from "./bot-files";
import type { HostTool } from "./chat/host-tools";
import { ownerDecision, reviewedNote } from "./conversation-approvals";
import { OmpError } from "./harness/omp/client";

/** A proposal for the current bot only. Never expose another bot's notes to the caller. */
export function botMemoryTool(bot: Bot, origin: ConversationApproval["origin"], current: () => Bot | undefined): HostTool {
  const { id: botId, name, memoryUse } = bot;
  function check() {
    const owner = current();
    if (origin.kind !== "bot" || !owner || owner.id !== botId || owner.name !== name || owner.memoryUse !== memoryUse || memoryUse === "off")
      throw new OmpError("The bot or its memory settings changed. The note was not saved.");
  }
  return {
    name: "ryoni_remember", label: "Remember a preference", loadMode: "essential",
    description: "Only when the user explicitly asks you to remember something, propose one brief, non-sensitive note for this bot. The user reviews it before saving. Never edit MEMORY.md with other tools or claim success before this tool confirms it.",
    parameters: { type: "object", required: ["note"], additionalProperties: false,
      properties: { note: { type: "string", maxLength: 600, description: "A fact or preference for future conversations with this bot." } } },
    async run(input, signal) {
      check();
      const note = reviewedNote(input.note);
      const path = "MEMORY.md";
      async function read() {
        const { botFile } = await handleBotFiles(bot, { op: "bot-file-read", path, botId });
        if (!botFile) throw new OmpError("Could not open bot memory.");
        return botFile;
      }
      let file = await read();
      const proposal = appendBotNote(file.text, note);
      if (proposal.duplicate) return "This note is already saved for this bot.";
      if (proposal.over) throw new OmpError("There is not enough room in this bot’s memory. Shorten the note or edit saved notes first.");
      const decision = await ownerDecision({ action: "remember", origin, target: name, detail: note, directOnly: memoryUse === "chat" }, signal, {
        async saveNote(text) {
          const latest = await read();
          signal.throwIfAborted();
          check();
          if (latest.revision !== file.revision) {
            file = latest;
            throw new OmpError("The notes changed. Save again to append your edit to the latest version.");
          }
          const { duplicate, next } = appendBotNote(file.text, text);
          if (duplicate) return;
          const result = await handleBotFiles(bot, { op: "bot-document-save", path, botId, revision: file.revision, text: next });
          if (!result.botFile) throw new OmpError(result.botFileError || "Could not save the note.");
        },
      });
      if (!decision?.allow) throw new OmpError("The user did not approve the note. Do not ask again.");
      return "Saved the note as reviewed by the user. It may differ from your proposal.";
    },
  };
}
