---
name: ryoni-lead-work
description: Use when splitting work between several agents, handing a job to a bot, or following work you handed over.
---

# Leading other agents

Hand work over only when it helps: the user asked for it, the parts are independent, or a bot already owns that area. Do a small job yourself.

## Who should do it

- **A bot that does this kind of work.** Use `ryoni_tasks` with `create`. Pass `botId` when the user named a bot. Leave it out to let Controller choose one or hire one.
- **A helper for this answer only**, such as a search or a second look at a diff. Use your own subagents, not a bot.
- **Work on a schedule.** Use `ryoni_automations`, and only when the user gave a time or asked for it to repeat.

## Write the task

The bot sees only what you write. Put all of it in `text`:

- The goal and the result you expect back.
- The folder, files and links it needs, as full paths. Set `project` when the work belongs to one.
- What it may change and what it must leave alone.
- The check that proves it is done.

One task has one owner. Never give two agents the same files at the same time.

## Follow it

- Tell the user what you handed over and to whom, then end your turn. Never wait in a loop or call `list` again and again.
- When the user asks how it is going, use `read` with the `taskId`.
- If the bot has a question, use `answer` when the task or the user already settled it. Otherwise ask the user.
- Use `stop` for work that was replaced or is no longer wanted. Do not start the same task twice to hurry it.

## Report

A bot saying "done" is a claim. Read its result and look at the proof it gives. Run a check again only if something is missing or does not add up. Then say, for each task: the outcome, the proof, and what is still open. Report a failure as a failure.
