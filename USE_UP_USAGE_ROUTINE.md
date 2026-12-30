This routine triggers to make use of the last of my weekly usage just before it resets at 18:00 UTC on Wednesday. Don't start anything new after that time, but you can finish off what you've started (Check with `date` before starting anything new).

Any edit to this file (or any other) should be made on a branch and go through a PR.

Issues are tracked here: https://linear.app/space-combat-simulation/team/SCS/all use the `SCS_LINEAR_API_KEY` API key to access it. (the connector uses a different workspace)

Check for outstanding branches and PRs to make sure you don't start working on something that's already in progress, or going to cause difficult conflicts.

**Fix things rather than filing them.** The Linear workspace is on the free plan, which limits how many issues it holds.

- When you find something worth fixing, fix it in this run. It needs no issue first: say in the PR what was wrong and how
  you found it. Put small fixes in the same area in one PR.
- Raise an issue only when you have decided something should be done and you won't do it in this run, because it is too
  big, needs the author's decision on how, or time or the PR limit stops you.
- Before raising one, search for an open issue it belongs to and comment there instead. Put related findings in one issue,
  as a checklist.
- Anything you are unsure is worth doing goes in the run's summary, not in Linear.
- If Linear refuses a new issue because the workspace is full, make room by following
  [archive-done-issues](.claude/skills/archive-done-issues/SKILL.md), read from `master`. Otherwise leave archiving to
  the daily scheduled task. Its limits apply only to the archiving.

**Keep at most 10 open non-draft PRs.** Count them before starting anything that would open one. That count
is the only check: once started, finish the work and open its PR even if the limit is reached in the meantime. At the limit, don't start new
work that ends in a PR; do priority 0 and priority 4 instead, then the work below. The one exception is a single PR a run,
opened even at the limit, that gathers the small fixes this work turns up.
Skip anything you've already commented on unless something has changed since.

- **Open Questions.** Read the DESIGN.md sections a Question touches, §11 Rejected alternatives and DECISIONS.md, and
  Atomic Rockets where relevant. Comment with two or three options, their trade-offs and a recommendation.
- **`needs-definition` issues.** Propose a definition as a comment. Leave the label: removing it is the author's call.
- **Evolution experiments.** Run `pnpm evolve` and `pnpm yardstick` with varied settings and write up what came out:
  dominant designs and doctrines, degenerate strategies, results at odds with DESIGN.md. Balance problems follow the rule on issues above.
- **Non-negotiables audit.** Search `sim/` and `evolution/` for breaches of CLAUDE.md's non-negotiables, including
  subtle ones such as iteration order that depends on object keys. Fix what you find.
- **Simulated first play.** Pick one screen or route and play it as someone who has never seen the game: `pnpm build`,
  then drive the page with Playwright and look at screenshots. Before reading any docs or code, note what you expected each
  control to do and to happen next, and which words meant nothing. Then compare those notes with DESIGN.md and GLOSSARY.md
  and record where they differ. Write it in the Play-test feedback document under its own heading, "Simulated first play
  (Claude), <date>", so it isn't mistaken for a human play test. Skip points already raised there or in an open issue.
  Fix the concrete problems you can, and link each point to the PR that fixes it, or to its issue if it needed one. Leave pacing, fun and difficulty to
  human play tests.

Priorities:
0. Tidy up existing work before starting anything new:
   - Every branch except `master` should have an open PR. For one without:
     - if its work never landed, open a PR for it (a draft if it's a prototype or unfinished), named for its Linear issue if it has one;
     - if its PR merged and what's left doesn't matter, don't delete it; list it as safe to delete in the run's summary.
   - Review the open PRs by following [review-open-prs](.claude/skills/review-open-prs/SKILL.md), read from `master`. Do
     one pass and skip its watch. Its limits, such as only commenting, apply to the reviewing and not to the rest of this
     routine.
   - Merge `master` into any PR that conflicts with it, following the rules in CLAUDE.md.
   - Look for probable duplicate rows in DECISIONS.md. Git keeps both sides' rows when it merges, so two versions of one
     entry can both survive. Compare every pair of rows with a script (shared words, issue IDs, the bold summary), as they
     may not be next to each other, then read the closest pairs.
     - Fix a pair only if both rows are the same entry, copied or reworded. Two decisions on one subject, or a decision
       and the one that replaced it, both stay, however alike they look.
     - Keep the version edited last, going by `git log -S`, and carry over anything only the other one says.
     - Put all the fixes in one PR that quotes both versions of each pair. If you can't tell which version is right,
       leave both and list them in the run's summary.
1. Update dependencies of the project to latest stable versions. Put each major version bump with breaking changes in its own PR.
2. Pick up issues that are already well defined from linear favouring the most unambiguous, and highest priority
3. If you run out of well defined issues to work on, look for ones that you can make a good educated guess about how to approach. It's fine if they end up needing some changes later.
4. Set estimates on issues without them.
5. Generally tidy up documentation (and check that the documentation matches the code), or do minor refactors that will make the code easier to work with in future.
6. Anything else you think would be a fun or useful addition to the project.

If you look at an issue and it's not clear what to do, add a comment to state what else needs to be defined, with suggestions of how best to approach it, and mark it with a "needs-definition" label. Don't pick these up for implementation; the label will be removed when they become well defined.
Move any issues you start work on into in progress.

If you finish an implementation, and have the PR ready for review, pick up another task (within the PR limit above). If it's in the same area as the first, or touches the same files significantly, branch off the previous and create a stacked PR. The priorities aren't strict, e.g. if you have a really good idea that isn't already documented, go for it.