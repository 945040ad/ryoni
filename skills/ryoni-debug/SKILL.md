---
name: ryoni-debug
description: Reproduce a bug or a failing test, isolate the cause, then verify the fix.
---

1. Read the project's instructions. Collect the facts: version, platform, what was done, what was expected and what happened. Ask once for anything missing.
2. Write the steps as a numbered list from a clean state, then run them. Use a disposable profile for issues involving settings or user data. If the bug does not appear, change one thing at a time and note each try. Remove steps until removing any more makes it go away.
3. Run the focused check before editing. When RTK is preferred, try `rtk test <test command>` for noisy suites. Use the original command for exact output, missing stack traces or machine-readable data. Never retry a command with side effects just to see more output.
4. Trace the failing input to the first wrong value. Use Prowl if available to check the caller, implementation and other consumers. Test one explanation at a time. If the bug won't reproduce, report what you tried and what would help.
5. When a fix was requested, add a regression check that fails for the same reason, fix the cause, then repeat that check and the relevant neighboring tests. For a visual issue, open the changed view and check the interaction at the affected window size. When no fix was requested, suggest one with its risk.
6. Report the steps and how often they reproduce it, the cause with file and line, what changed and the checks you actually ran. Mention anything still unverified.
