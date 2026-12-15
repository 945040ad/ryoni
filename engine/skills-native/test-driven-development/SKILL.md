---
name: test-driven-development
description: Add a feature or correct a regression by proving the behavior with a failing test first.
license: MIT
---

# Superpowers • Test-driven development

Work on one observable behavior at a time.

1. **Red.** In the nearest relevant suite, write a short test named for the behavior. Use a realistic input and assert the public result or side effect. Replace only unavailable or unsafe dependencies with fixtures.
2. Run just that case. Confirm the failure demonstrates the missing behavior. A setup error needs fixing first. An unexpected pass calls for checking the premise and assertion.
3. **Green.** Implement the smallest complete change that meets the behavior. Run the same test again, then the affected suite. Check existing failures before attributing them to the change.
4. **Refactor.** While tests pass, remove duplication or improve names where it makes the behavior clearer. Run the checks again after the last edit.

For a defect found late, add a regression case and demonstrate its failure against an isolated pre-fix version when possible. Preserve the user's work. Report any check you could only simulate.
