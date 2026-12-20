# Conversations in Ryoni

Press **Ctrl+N** to start a conversation. Choose **Ryoni** and a connected model. To work on code, select a project under the composer. Ask a question like “Where does this menu return focus after Escape?” and follow the file links in the reply.

**Ctrl+K** finds chats, bots and actions. Try a phrase from an unfinished draft to find the conversation you left open. Inside **Settings**, press **/** to search, use the arrow keys to move through matches, and press **Enter** to open one.

## Read, review and follow up

- Expand the work summary to see the steps behind an answer. For a proposed edit, review the file and changes before choosing whether to allow it. Open **Changes** after the edit to examine the diff. Select a line number to bring that location into the draft.
- Use the controls on a code block to wrap, expand or copy it. **Settings → Chat** has a live preview of text size, spacing, code wrapping and completed work.
- **Reuse prompt** brings a previous request back to the composer. Select part of an answer to quote just that passage. **Discuss with a bot** opens a draft with the excerpt. Check the recipient and text before sending.
- If a paste or quote takes the draft over 24,000 characters, Ryoni keeps the full text in the composer and shows how much to shorten it. Move long source material into a file and attach it.
- The volume button reads a reply aloud locally with eSpeak NG when installed. In a bot conversation, the headphones turn on spoken replies for that chat. Set the voice in **Settings → Voice** or override it in **Bot settings → Voice**.
- The microphone turns speech into draft text. Check **Settings → Voice → Transcribe with** before recording. **On this device** uses local transcription. A remote destination sends audio to that host or provider.

## Give a bot a job

1. Choose **Create a bot** at welcome or use the plus beside **Bots** in the bot list. Start with a role or a blank profile. You can change its pet, purpose, instructions, access, model and memory.
2. Open its chat. The first message is a draft. Add details, change the question or clear it. New workers start with read-only tools. If the bot needs a model, **Add provider** opens Ryoni providers. Return to the draft and choose a model or **Use Ryoni Auto** when available.
3. Open **Bot home** to change the model or access, edit memory, schedule work or look through the bot’s files. Check **Inbox** for decisions that need your attention.
4. Bookmark a useful reply. **Bot home → Library** searches that bot’s conversations and filters saved replies and outputs. Pick a result to reopen the original conversation. A bookmark points to that reply and stays out of the bot’s prompts.

![Reviewing a menu with Scout in Ryoni](bot-chat.png)

### Hand work to a bot

Select a passage in a reply and choose **Discuss with a bot → Assign a task**. Edit the excerpt, describe the result you want and choose a worker. To include the current project folder, check its path before you assign the task. The worker gets the brief and excerpt. Controller reviews the result.

To start from your own message in a bot chat, choose **Create task from message** and check the text, worker and project. This leaves a separate draft on the Tasks board alone. For recurring work, **Schedule this prompt** opens an editable schedule. You can set a time and create a worker from **Schedule** even on a new workspace.

Follow the task in the original chat. Open it for details, answer a question or request a change. **Quote result** adds the report to the current draft for review. Dismissing the result leaves it in **Tasks**.

### Teach just this bot

Try “Please remember that I like a one-line summary before the details.” In a direct conversation a bot with the memory tool can propose a note. Edit the suggestion and select **Save note**, or skip it. You can also use **Save to bot memory** on a message or selected passage yourself.

Each bot has a separate `MEMORY.md` in its workspace on the engine host. Renaming keeps notes. Duplicating starts with empty memory. A proposed note can contain up to 600 characters. The memory document holds 12,000 characters. **Bot home → Memory** lets you inspect, edit or clear it. Shared notes in **Settings → Memory** have a wider audience.

| Include notes in prompts | Where Ryoni adds this bot’s notes |
| --- | --- |
| Direct chats only | Direct conversations with you. This is the default for new bots. |
| Chats and tasks | Also tasks and scheduled runs. Older bots without a preference retain this behavior. |
| Off | Notes remain on disk and are omitted from new prompts. |

Ryoni omits personal bot notes from shared team and connector prompts. These controls govern what Ryoni adds automatically. Tools with file access can still read files. Editing or clearing a note leaves earlier chat messages and provider history intact. Keep passwords and keys out of messages and memory.

No separate memory service is required. The selected model receives the notes included in its prompt. For local processing, choose a local model on a local workspace and check the tools and transcription settings you enable. **Ryoni Auto** can route requests among your configured providers.

## Browse together

Select **Chat browser** in a project chat or in the bot composer. Open a page or ask the agent to use the browser. The status shows who has control.

1. Choose **Take control** before interacting with a page yourself. Use **Browser options** to send Tab, Shift+Tab, Space or Escape to the page. Pressing Escape on your own keyboard returns focus to Ryoni.
2. Use **Annotate element** to mark a specific control and explain the change. Add the screenshot to the draft and inspect it before sending. Check for private content in the entire frame.
3. Choose **Return control** to let the agent continue or **End browser session** to close the session.

**Settings → Browser & desktop** manages agent access, automatic opening and the default viewport. The separate OMP options apply to OMP tools.

## Share a screen or start a desktop task

Open **Side panel → Desktop**. For a local preview, choose a window or display. **Add to chat** takes a single frame and adds it to the draft. Use **Stop preview** to end the stream.

On a local Ryoku desktop with computer use enabled, **New task** runs an independent desktop agent. Review the instruction and model. The agent can see and control the whole screen, even when the preview shows a single window. Close sensitive content first. Fallback to other listed models is optional. A selected pool such as Ryoni Auto still uses its own provider order.

Closing the panel leaves a task running. Use its icon in the left rail to pause, answer a question, resume or stop it from another chat. Copy the result there, or open **Desktop** in the destination conversation to quote the result into its draft.

## Ask Oni about a passage

On a local desktop with [Oni Helper](https://github.com/Ryoku-dev/oni-helper) installed, choose its model and enable it in **Settings → Oni Helper**. Select text in a reply, choose **Ask Oni**, review the selection and question, then submit. Copy the answer or add it to your draft. You can also press **Ctrl+K** and search for **Open Oni Helper**. Outside Ryoni, use **Super + /** with the Ryoku shortcuts installed.
