---
name: wayfinder
description: Map unresolved decisions, dependencies and evidence for work too large for one session.
license: MIT
---

# Wayfinder for Ryoni

When several decisions depend on each other, start a compact decision map. Reuse the project's existing map if present. Keep the map in chat by default. Use a durable project document or issue tracker when the user has authorized that destination.

## Chart the map

- **Destination.** Describe the result and how to recognize it. Separate excluded work from in-scope questions that are still too vague to resolve.
- **Questions.** Give each precise question a stable ID and a type such as research, prototype, user decision or prerequisite. Record blocking IDs after all questions have IDs. Check for cycles.
- **Ready now.** List unanswered questions with all blockers resolved and no other owner. Pick the one that unlocks the most work unless the user named one.
- **Decisions.** Keep a one-line answer and an evidence pointer per resolved question. Keep the detail in one place.

## Advance the map

Read the destination and only the entries needed for the current decision. Use a focused read-only subagent for independent research when available. For a user choice, present the trade-off and a recommendation and wait for the actual decision. Verify prerequisites before recording them as complete.

Update the answer, evidence and newly unblocked questions together. Revisit old answers if the evidence changed. Turn a vague area into a question only when its terms are clear. Hand off the next ready ID, outstanding blockers and evidence locations so the next session can resume cheaply. Once the route is clear, switch to an implementation plan.
