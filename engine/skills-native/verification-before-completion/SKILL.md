---
name: verification-before-completion
description: Check each completion claim against fresh results from the current workspace.
license: MIT
---

# Superpowers • Verification before completion

List the claims you intend to make. Match each to evidence that could prove it wrong.

- For a bug, repeat the original reproduction and run the regression test.
- For a feature, exercise the user path and the important failure path.
- For a build or package, check the exit status and inspect the actual artifact.
- For delegated work, read the changes or cited evidence and verify the result yourself.

Run the checks on the final revision. Inspect exit codes, failure counts and skipped cases. If a summary hides an error, retrieve the relevant lines. Keep large logs out of the chat.

Compare the final diff and working tree with the requested scope. Resolve failures before reporting success. State what passed, what could only be tested in isolation, and any remaining blocker.
