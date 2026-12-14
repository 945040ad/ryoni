---
name: ryoni-review
description: Review a change or release for concrete regressions, missing tests and upgrade risks.
---

Keep the review read-only unless changes were requested. Confirm the base and scope. For local work, include staged, unstaged and relevant new files. When RTK is preferred, use `rtk git status` for orientation. Inspect the full patch and surrounding source before drawing conclusions.

Follow changed behavior through its callers, saved data, settings, packaging and tests. Use Prowl to find affected consumers when available. For a release, compare a clean install with an upgrade that has edited preferences, removed defaults and an unsent draft. Use isolated data and only run checks appropriate to the workspace's trust level.

Look for:

- **Changed behavior:** a new default, a removed branch, a different error or order, a renamed setting.
- **Edges:** empty or missing input, a second call, a retry, a timeout, callers at the same time, very large input.
- **Missing tests:** a new branch or fixed bug with no test that fails without the change.
- **Risky edits:** migrations, deletes, permission checks, startup code, shared state, public APIs and wire formats.
- **Leftovers:** debug logging, commented-out code, a TODO that hides a real gap.

Lead with actionable findings in order of impact. For each one give the file and line, the condition that triggers it, the observed consequence and a focused way to verify it. Distinguish confirmed failures from risks. Mention style only when it hides a bug. If there are no findings, state what was covered and what you could not test. End with one line: ready to merge, or what must change first. Comment on a pull request only when the user asked for that.
