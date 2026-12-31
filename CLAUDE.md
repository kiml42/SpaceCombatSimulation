# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Read this first

**[DESIGN.md](DESIGN.md) is authoritative** for what this game is, how it works and why. This file covers
only how to *work* in the codebase. If the two disagree, DESIGN.md wins — and fix this file.

The design is three documents, split by why you would read them. Section numbers are global and stable across
all three, so "§12" means the same section wherever it is written:

| File | Holds | Read it when |
| --- | --- | --- |
| **[DESIGN.md](DESIGN.md)** | Status, §§1–7 and 9–11 | Deciding how something should behave |
| **[ROADMAP.md](ROADMAP.md)** | §8 build order; §12 points at the open questions | Picking up work, or deferring a decision |
| **[DECISIONS.md](DECISIONS.md)** | The Decision Log | Asking why something ended up the way it is |
| **[GLOSSARY.md](GLOSSARY.md)** | What the game calls things on screen | Writing any label, tooltip, help or error a player reads |
| **[Linear](https://linear.app/space-combat-simulation/team/SCS/all)** | Bugs, ideas, work left and open questions | Picking up work |

Ideas, bugs and open questions are issues, with statuses, labels, priority and estimate as ROADMAP.md's "How
this document is maintained" describes. A Question is closed by the change that records its answer in
DECISIONS.md.

Play-test notes go in the Linear document
[Play-test feedback](https://linear.app/space-combat-simulation/document/play-test-feedback-84eca2887a5b), a
new heading for each play test, with each point linked to the issue or PR it led to. Issues raised from them link
back to it.

Linear is reached through its GraphQL API (`https://api.linear.app/graphql`) with the key in
`SCS_LINEAR_API_KEY`, sent as the `Authorization` header. The Linear MCP connector, where present, is a
different workspace: don't file this project's issues through it. Issues are in team `SCS`. References
written `#n` are GitHub issues from before the move.

**Write a Linear issue ID as a link**, so the reader can open it with one click:
[SCS-42](https://linear.app/space-combat-simulation/issue/SCS-42). This applies to replies in chat, PR
descriptions, comments on GitHub and Linear, and the docs. A PR title's `[SCS-n]` prefix and a commit
subject stay plain, since links don't work there.

[Atomic Rockets](https://www.projectrho.com/public_html/rocket/) is a generally useful reference for the physics
and tactics this game models: engines, armour, weapons and how space combat plays out. Its
[space-war defence page](https://www.projectrho.com/public_html/rocket/spacewardefense.php) covers evasive
manoeuvring (`notes/evasion.md`).

Before proposing a change that reverses a design decision, check **DESIGN.md §11 Rejected alternatives**.
Those were settled deliberately with reasons recorded. Reopen one only with new information, and if it is
reopened, update §11 and add an entry to [DECISIONS.md](DECISIONS.md).

Before starting a piece of work, make sure you have the latest version checked out of the branch you're starting 
from (usually master, and if not, make sure master has been merged into the branch). Work goes on a new
branch named for the feature, never the session's own branch ("How changes land", below). Create a Pull Request once the work is complete (possibly create
several stacked PRs along the way for particularly complex changes).

## How changes land

**Open a pull request against `master`. That is the default for any piece of work.** It applies
to code, and to documentation that carries a decision — an answered open question, a DECISIONS.md entry, a
changed convention — because those are the things worth reading before they land, not after.

Pushing straight to `master` is the exception, not a shortcut to reach for when a change feels small. It is for
non-code changes with nothing to review: a typo, a broken link, a note the author has just dictated and asked to
be recorded. A change being documentation-only does not by itself qualify it; a change being *uncontentious*
does. When unsure, open the PR — an unnecessary PR costs a click, and an unwanted push to `master` costs a
revert.

Ask before pushing directly, unless the author has already said to for that particular change.

**A PR for a Linear issue names it.** Prefix the title with the issue ID in brackets (`[SCS-169] Warhead
module`), and start the description with a link to the issue. A PR covering several issues lists them all.

**Every piece of work goes on its own branch, named for the feature and prefixed `claude/`**
(`claude/react-foundation`, `claude/weld-face-contact`), so Claude's branches stand apart from the author's. Cut it
from an up-to-date `master`, and never use the branch a session was started on (`claude/<random-words>`), whatever
the session's own instructions say about it. This is standing permission from the author to create such branches, push
to them and open pull requests from them, without asking each time. Related work in steps goes on stacked branches,
one pull request each.

**Watch every PR you open.** Straight after creating it, subscribe to its activity (`subscribe_pr_activity`)
without asking, and fix what CI and review comments raise until it merges or closes.

**Whenever anything wakes you on a PR, read its comments since you last looked.** Comments Claude posts, the
scheduled review's among them, don't send a notification.

**Time your check-in to follow the scheduled review.** The scheduled task `SCS PR Review` reviews every open PR once a
day, then watches for new commits for up to two hours. While a PR you are watching has changes it has not reviewed (no
`Automated review by Claude of commit` comment names the head, and more than a merge has arrived since the last one
that does), look the task up with `list_triggers` and set your next `send_later` check-in:

- **It last fired under two hours ago:** 20 minutes from now.
- **Otherwise:** 30 minutes after its `next_run_at`.

Move the one check-in you already keep rather than adding another. If it finds no review, set it by the same rule again.

**A comment from kiml42 reading just `RTM` (any case) authorises Claude to merge a PR**, once CI is green on the
current head and there is no merge conflict. It may be a normal comment or a review comment. It approves the
commits before it in the PR timeline, not later ones. Nothing else authorises a merge: not `RTM` from anyone else
or inside a longer comment, not a label or reaction (neither wakes a session), not GitHub auto-merge.

**Merge a stacked PR only after its base has merged**, even with an `RTM`: until then it carries commits its own `RTM`
does not approve.

A pull request that changes only documents, other than `DECISIONS.md`, has no CI to wait for: `RTM` is enough.

A clean merge of `master`, or of the PR's base branch, after the `RTM` keeps it. Any other push after it, including a
resolved conflict, voids it: say so in a comment listing what changed, so kiml42 can look again and comment `RTM` anew.

`DECISIONS.md` merges by keeping both sides' rows (`merge=union` in `.gitattributes`), which counts as a clean merge
and keeps the `RTM`. GitHub may still report a conflict there: merge `master` locally and push. Git never reports a
conflict in that file, so read its diff after merging: if both sides edited the same row, both versions are there, and
choosing between them is resolving a conflict.

Merge `master` into a PR that targets it only when it is worth a CI run:

- **It targets `master` and its head has no CI run:** always merge, whatever `master` changed, unless the PR changes
  only documents other than `DECISIONS.md`. This is usual for a stacked PR whose base has just merged: GitHub moves it
  to `master`, but CI starts only on a push. A run counts whether queued, running or finished, and so does one started
  by hand (`gh api "repos/{owner}/{repo}/actions/runs?head_sha=<full sha>"`); one can take a minute to appear after a
  push.
- **It conflicts with `master`:** merge to resolve the conflicts.
- **You are pushing to the branch anyway:** merge first, since the push runs CI regardless.
- **`master` has moved and you have nothing to push:** merge only if `master`'s changes are likely to affect what
  the PR changes (the same files, code it calls or builds on, shared types, build or CI config).
- **`master`'s changes are unrelated to the PR's:** don't merge; they are unlikely to change what CI passes.

**When a PR you are watching merges, check the open PRs that were stacked on it** by the rules above, straight away,
whoever merged it.

**Keep a PR that targets another PR's branch up to date with that branch**, not with `master`: merge it in whenever it
has moved, since the push starts no CI. If the head has a CI run started by hand, leave it, unless the two conflict or
the base's changes are likely to affect the PR's. Nothing wakes a session when a base moves, so whoever pushes to a PR's
branch also updates the PRs stacked on it, working up the stack.

Before merging a ready PR (`RTM`, CI green), merge `master` locally. If that needs no push by the rules above and
`pnpm typecheck` passes, merge the PR as it stands. Otherwise push the merge and wait for CI as usual.

**Never run the full test suite locally; CI runs it.** No `pnpm test` without a file filter and no `pnpm
test:browser` — not before a push and not after merging `master`. The suites take long enough that running them
locally costs more than a red CI run does. Run only the test files that bear on what changed (`pnpm exec vitest
run tests/<file>.test.ts`), the typecheck and `pnpm format:check`; then push, and fix whatever CI finds.

**`pnpm golden` is the exception.** After a change to simulation behaviour, run it whole rather than waiting for
CI to say which goldens moved. It writes the new checksums into `tests/golden.ts` itself, and reports each
battle's outcome and time per step against the baseline recorded beside its checksum, which shows what the change
did to the battles and to performance. Read that before committing what it wrote.

**A change may break existing campaign saves until the prologue is finished.** Write no fix or upgrade for one, and
raise none in a review. When it is finished, remove this or narrow it to the scene being built next
([SCS-496](https://linear.app/space-combat-simulation/issue/SCS-496)).

Don't make comments too verbose, make sure they're short enough that people will actually read them, 
or leave them out entirely if the name is sufficient, or the code easy to read.

## Where things stand

**DESIGN.md's Status block is the single source of truth** for what exists and what comes next. Read it first,
and update it as work proceeds — it is the re-entry point after a gap. Deliberately not duplicated here: two
places recording progress means one of them is quietly wrong.

## Non-negotiables

These protect the architecture. Everything else is negotiable; these are not, without an explicit DESIGN.md
amendment.

1. **`sim/` imports nothing from the host.** No DOM, no React, no renderer types, no `window`, no timers, no
   Node APIs. It must run unchanged in a browser worker and in Node. This boundary is what keeps the host
   swappable, the sim testable, and evolution fast.
2. **The simulation is deterministic.** Fixed timestep. A seeded PRNG threaded explicitly through call sites —
   never a module-level or global random. No `Date.now()`, `performance.now()` or `Math.random()` inside `sim/`.
3. **Use our own transcendentals, never `Math.sin`/`cos`/`tan`/`atan2`/`exp`/`pow`/`log`/`hypot`.** Those are
   implementation-defined in the ECMAScript spec and differ across engines and versions. `Math.sqrt` and basic
   arithmetic are exactly specified and safe to use.
4. **No allocation in simulation hot loops.** State lives in typed arrays with index arithmetic, not in objects
   with `{x, y}` fields. GC pauses are the real performance risk, and retrofitting this is miserable.
5. **React never holds per-frame simulation state.** UI state only — open panel, selected ship, editor values.
   The battle view is a `<canvas>` React mounts and then ignores. Sample telemetry at ~10 Hz, not 60.
6. **Commands in, snapshots out.** The sim exposes a command intake and a read-only state snapshot. Nothing
   else reaches across the boundary in either direction.

## Layout

```
sim/        pure TS simulation (see non-negotiables 1–4)
render/     the view; consumes snapshots, knows no game rules
            (camera.ts is DOM-free arithmetic, so it is unit-tested)
editor/     the blueprint and fleet editors' models and canvases; only shipCanvas.ts,
            overlay.ts, fleetCanvas.ts and fleetOverlay.ts touch the DOM, so the edit
            models, the stats and the library are unit-tested
app/        the React app, one page with a hash route per screen under
            app/routes/ (ROADMAP.md §8 step 16)
features/   React components and hooks more than one route uses
ui/         presentational React components, plain props only, and the
            design tokens (ui/tokens/); React holds UI state only
            (non-negotiable 5)
host/       the DOM engines the routes mount and leave alone — the battle view
            on the wall clock, the timeline, the fleet pictures — and the
            answer worker
scenarios/  the battles, and the blueprints they fly, under blueprints/
            (battle.ts holds the assembly and the step order they share);
            README.md there says which scene to open to see or test what
evolution/  breeding and running a generation; imports sim/, never the host,
            and is bound by the same determinism rules
skirmish/   the skirmish's data and what reads it: the upgrade card deck
            (cards.json) and its rules (cards.ts), the tech tree (techTree.ts),
            and where a round may be fought next (destinations.ts)
campaign/   the campaign: what plays a scene's steps (scene.ts), bound by the same
            determinism rules, and its spec in Allium (campaign.allium; `allium
            check` reads it, from `cargo install allium-cli`)
benchmarks/ measuring tools, not part of the game: nothing imports from here
            (benchmarks/README.md)
notes/      write-ups of investigations, with their measurements, linked from
            ROADMAP.md §12
```

**The editor is independent of the running simulation and tightly coupled to the simulation's laws.** It
never runs a battle — its inputs and outputs are both blueprints — but every mass, thrust, gun figure and
firing arc it shows comes out of `compileDraft`, and it draws through `render/canvas2d.ts` rather than
through a renderer of its own. If it ever works one of those out for itself, the editor and the battle
disagree about the same ship, which is the worst thing the tool can do.

Keep these working — they are the cold-start re-entry path:

- `pnpm test` — unit tests, determinism tests and the golden scenario checksums
- `pnpm typecheck` — all four TS projects on TypeScript 7 (`sim/` has no ambient types; `render/`,
  `editor/` and `host/` have the DOM; `tsconfig.app.json` is the React app). The `typescript` package is
  6, for the tools that need a compiler API TypeScript 7 does not have (typescript-eslint, Storybook)
- `pnpm format` — format the TypeScript, CSS and config files with Prettier (`.prettierrc.json`); CI fails
  on anything `pnpm format:check` finds, so run it before pushing
- `pnpm lint` — ESLint over everything, with typescript-eslint's `recommended` rules, and Stylelint over the
  React app's CSS. A name starting with `_` is a deliberate discard and may go unused. In `app/`, `features/`
  and `ui/`, imports flow one way, app → features → ui, and `ui/` imports nothing above it; a boundary error
  means the file is in the wrong layer, so move it rather than disable the rule. There, import across folders
  through `~/`, and no barrel `index.ts` files
- `pnpm golden` — after a *deliberate* behaviour change, write the new golden checksums into `tests/golden.ts`,
  with each battle's outcome and time per step as the baseline the next run is reported against; `pnpm golden
  <scenario> …` for only those
- `pnpm evolve` — fight a headless evolution run and write it to `runs/`, rewritten after every generation; `--from <stock ships or blueprint files>`, `--fleet <stock fleet
  or fleet file>`, `--deploy <radius>`, `--ships <most>` (ship founders grow into fleets unless it is 1), `--generations`,
  `--population`, `--keep` (how many of each generation's best always breed, rather than being drawn for; 2 unless set), `--group`, `--matches`, `--budget`, `--robots` (robots building each side in its budget's build time), `--duration`, `--radius`, `--closing`, `--crossing` (each with a `-spread` either side, drawn per match), `--quiet-limit` (seconds every side must go without fighting or closing in before a match ends; 30 unless set), `--map` (asteroids each match is fought among, drawn from its seed, as `majors=2,minors=8,fuel=0.3`), `--seed`, `--kinds`, `--doctrine`, `--build`, `--structural`, `--geometry`, `--thrusters`,
  `--versus <stock ships or blueprint files>` and `--versus-fleet` for co-evolution, with `--hall`, `--phase-win`,
  `--phase-cap`, `--shielded-drills`, `--bare-core-drills`, `--versus-group` (side B's entrants a match, where not `--group`), `--versus-keep` and `--versus-fixed` (side B does not evolve),
  `--out` (beside the `--config` file if there is one, `x.evo.json` → `x.run.json`, else `runs/run.json`), and `--config` / `--save-config` for the settings file the Evolution route reads and writes, which carries its founders whole; `--resume <run file>` carries a run on from where its file was last written, as though it had never stopped; a run of one to `--generations` if given, even past where it finished
- `pnpm yardstick` — measure a finished run against a ship that does not evolve; `--run`, and
  `--against latest | founder | <stock ship> | <blueprint or fleet file>`; a co-evolution run is measured as
  a grid of each side's round champions against the other's, `--samples` a side and `--seeds` matches a cell
- `pnpm bench:render` — time the battle view's frames, scene by scene, in a browser
  window on this machine's graphics (benchmarks/README.md)
- `pnpm build` — bundle the React app to `dist/index.html`, one file with nothing external
- `pnpm dev` — Vite's dev server for the React app. Also runs `sync-fleets` on start
  and whenever a blueprint is saved
- `pnpm storybook` — every component's stories, at `localhost:6006`; `pnpm build-storybook` builds it
- `pnpm icon` — draw the game's icon with the Icon maker (`#/icon`) in Chromium, from the settings in
  `app/routes/icon/icon.json` (or `--config <file>`, as the page's Save settings writes one), into `icon/` (or `--out <dir>`):
  run it again after a change to how ships are drawn
- `pnpm sync-fleets` — copy each stock blueprint into the stock fleets that embed a design of the same name,
  and into every carrier's hangar that carries one, `scenarios/blueprints/*.json` included
- `pnpm test:platform` — the golden checksums and the tests that touch the host, which is all CI runs on Node 22,
  Node 24 and Windows; the whole suite runs once, on Linux with Node 26. A test using `node:fs`, `node:path`,
  `node:os` or `process.platform` must be named in it (architecture.test.ts checks)
- `pnpm test:browser` — drive that bundle in Chromium, and run every story there with its `play`
  function and an accessibility check; needs `pnpm exec playwright install chromium` first

## Testing

**Don't run either suite whole locally: CI does** ("How changes land").
Run the test files that bear on the change, the typecheck and the format check, and push. `pnpm golden` is the
exception, run whole after a behaviour change for the outcomes and timings it reports against the baseline.

**Two suites, deliberately.** `pnpm test` must run from a cold checkout with nothing but `pnpm install`, so it
never needs a browser; the browser tests live in `tests/browser/` and run separately. They check what types
and unit tests cannot — that the page loads without throwing, that the renderer puts pixels on the canvas,
and that the controls do what they say — and deliberately *not* that the simulation is right, which the
golden checksums already cover through the same `scenarios/duel.ts` the viewer runs.

**Each suite is two Vitest projects.** `pnpm test` runs `unit`, the tests under `tests/`, and `components`,
React component tests (`*.test.tsx` beside the component) in `happy-dom`. `pnpm test:browser` runs `pages`,
the built pages driven from Node, and `storybook`, every story rendered in Chromium. A component gets a story
with a `play` function asserting what it should do; a unit test is for logic a story cannot reach. Scope a run
with `--project`, as `pnpm exec vitest run --project components`.

**Golden battle tests are load-bearing.** Fixed scenarios with bit-exact pinned outcomes are the only thing
that tells you the simulation is intact after time away. Add one whenever simulation behaviour changes
meaningfully, and never "fix" a failing golden test by re-recording it without understanding what moved.

## The archived Unity project

The 2017–2021 Unity prototype now lives in its own repository, [SpaceCombatSimulationUnity](https://github.com/kiml42/SpaceCombatSimulationUnity/tree/master); it is also
in this repository's history at commit `6e667dc`. DESIGN.md §10 indexes the parts worth consulting — the circular
genome and species naming, neither of which has been rebuilt — and the failures worth avoiding.

## Conventions

- **Words a player reads follow [GLOSSARY.md](GLOSSARY.md):** a place or thing is called what it says, and a
  new one gets a row there before it gets a label.
- **Ships are automated: nobody is aboard** unless something says otherwise. Its core flies it and robots work
  on it, so nothing — on screen, in the docs or in code — speaks of a crew (DESIGN.md §2).
- **Every new part is open to evolution.** A new module kind gets a mutation weight above zero, and whatever
  it names or counts gets a knob or an operator, so a run can reach it. If it is no use, selection drops it;
  leaving it out means nobody ever finds out.
- **Never write about the *current* branch, anywhere — including DESIGN.md.** "X was implemented on branch Y"
  is fine: a historical fact that stays true. "The work is on branch Y" is wrong the moment it merges, and the
  Status block is the one place most likely to be believed. Describe *what exists*, not where it lives.
- **A comment must either be timeless, or expire with the code it describes.** Explain what a file is and
  why it exists *in general*, not why it was built at a particular point in the project. "Present in the
  foundation for two reasons…", "not needed yet", "at this stage" are stale the moment the next thing lands,
  and a comment that has quietly expired is worse than no comment. Stage and sequencing information belongs
  in DESIGN.md's Status block, ROADMAP.md and DECISIONS.md, which exist for exactly that purpose. Write as though the
  reader has no idea which parts were built first — because in six months, neither will you.

  **Temporary code is the exception, and saying so is the most useful thing a comment can do there.** "A
  stop-gap until the damage model lands: every round penetrates and is absorbed" earns its place, because it
  tells the next reader that the code is meant to be replaced and what by. The test is not whether a comment
  mentions time, but whether it can go out of date *while the code it describes stays put*: a note on a
  stop-gap dies when the stop-gap does, whereas "for now" on code nobody plans to revisit rots silently and
  invisibly. Name the thing that supersedes it, so the comment is a marker rather than a mood.
- British English in prose and comments, matching the existing project.
- Suggestions in DESIGN.md marked as suggestions are not decisions — flag them as open rather than
  implementing them silently.
- No elaborate tooling before the doctrine/orders slice (DESIGN.md §9). Editor infrastructure and clever
  abstractions feel like progress and are not.
