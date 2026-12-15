---
name: systematic-debugging
description: Trace a bug or failing check to the first incorrect value before editing.
license: MIT
---

# Superpowers • Systematic debugging

1. Reproduce the failure with the smallest input that still shows it. Record the command, expected behavior and first useful error. If intermittent, record conditions and frequency.
2. Trace the bad value back through callers. At each boundary check what went in and what came out. Compare a working case, recent changes, configuration and versions. Keep credentials and private inputs out of logs.
3. State one hypothesis and the observation that would disprove it. Vary one input or add one temporary probe. If the result contradicts the hypothesis, revise it before editing.
4. Capture the failure in a regression test. Fix the first incorrect assumption, remove temporary probes and rerun the failing case plus affected callers.

After repeated failed fixes, revisit the design and the reproduction. Report what the evidence rules out and what remains unknown. When an external service is unavailable, test its boundary locally and identify the unverified step.
