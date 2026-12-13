---
name: ryoni-debug
description: Reproduce a bug or a failing test, isolate the cause, then verify the fix.
---

1. Read the project's instructions. Establish the expected behavior, the observed failure and the smallest safe reproduction. Use a disposable profile for issues involving settings or user data.
2. Run the focused check before editing. When RTK is preferred, try `rtk test <test command>` for noisy suites. Use the original command for exact output, missing stack traces or machine-readable data. Never retry a command with side effects just to see more output.
3. Trace the failing input to the first wrong value. Use Prowl if available to check the caller, implementation and other consumers. Test one explanation at a time. If the bug won't reproduce, report the evidence and what is missing.
4. When a fix was requested, add a regression check that fails for the same reason, fix the cause, then repeat that check and the relevant neighboring tests. For a visual issue, open the changed view and check the interaction at the affected window size.
5. Report the cause, what changed and the checks you actually ran. Mention anything still unverified.
