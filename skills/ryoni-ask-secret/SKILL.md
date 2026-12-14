---
name: ryoni-ask-secret
description: Use when a step needs a password, token, API key, PIN or code that only the user has.
---

# Asking for a secret

Use `ryoni_secret`. It opens a private card, so the value never becomes part of the chat. Never ask the user to type or paste a secret into a message.

## Before you ask

Check that you need it. A connected app, an existing login or a tool from Agent Vault may already give you access. Never search files, shell history or the keyring for one.

## Ask once

- `label` names the exact value: "GitHub token with read access to issues", not "token".
- `reason` says what you will do with it, in one sentence.
- `url` is the official page where they can create or find it.
- `fields` collects values that belong together, such as an email and a password, in one card.

Ask for the least access that does the job, and for a value that expires when there is a choice.

## Use it

Use what the tool returns only in the way it describes. Never print a secret, put it in a command line, or write it to a file in the project, a commit, a log or a message to another agent. If a command might print it, hide the output.

If the user closes the card, carry on without it or say what you cannot do. Do not ask again for the same thing. If a value ends up in the chat by accident, tell the user to replace it.
