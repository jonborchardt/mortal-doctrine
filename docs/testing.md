# Testing

| Kind               | Tool       | Location                                                | Runs in  |
| ------------------ | ---------- | ------------------------------------------------------- | -------- |
| Unit / integration | Vitest     | `packages/*/tests`, `apps/*/tests`, `scripts/*.test.ts` | Node     |
| Benchmarks         | Vitest     | `packages/*/tests/*.bench.ts`                           | Node     |
| Browser            | Playwright | `e2e/<app>*.spec.ts`                                    | Chromium |

`pnpm test` runs all Vitest tests from the root; `pnpm --filter @mortal-doctrine/<pkg> test` runs
one package. `pnpm test:e2e` runs browser tests; append `--project studio` or a file name to
narrow.

## Unit tests

For math, state transitions, input interpretation, deterministic algorithms, schema validation
and single-subsystem behavior. Fast, deterministic, no browser, no network, no clocks.

## Integration tests

For public package interfaces, subsystem interactions, serialization round trips, event
production and app composition logic (e.g. the Studio lab registry). Import through the package's
public entry points (`src/index.ts`, `src/testing.ts`), not internal files.

## Required determinism tests

Every simulation-layer subsystem must show:

1. Identical state + inputs ⇒ identical serialized state and identical events over a long
   scripted run.
2. Serialize mid-run → restore → continue equals an uninterrupted run, in state and events.
3. Operations never mutate their input state.

## Fixtures

- Packages publish reusable fixtures from `src/testing.ts`, exported as
  `@mortal-doctrine/<pkg>/testing`. Production code never imports `testing`: `apps/game` takes
  its camera, core effects, cues and seed from the main entry of `@mortal-doctrine/match-view`
  (M4.05), its arena from `@mortal-doctrine/arena-training-hall` and its fighters from
  `@mortal-doctrine/character-mannequin` (M3.06). A character package's `src/` other than
  `src/testing.ts` must not import an engine `testing` entry: a character owns its data. A
  character may publish fixtures of its own: `@mortal-doctrine/character-bishop/testing` holds
  the Bishop's two scripted game plans (`createPulpit`, `createMission`), which its playstyle
  tests and `apps/studio/tests/bishop-vs-mannequin.test.ts` share;
  `@mortal-doctrine/character-dervish/testing` holds the Dervish's (`createCaravan`,
  `createWhirlwind`), shared with `apps/studio/tests/dervish-vs-mannequin.test.ts`. What a plan
  did is read from the generic match statistics (`@mortal-doctrine/analysis`); its `./testing`
  `checkMatch(options, policies)` plays the match, feeds the statistics tick by tick and returns
  the broken conservation invariants (an empty list when they hold).
- Character test helpers live once, in `@mortal-doctrine/simulation/testing`; each character
  passes only its start inputs, its crafted start state and its plans. The scripted-policy
  runner (`Policy`, `Frames`, `from`, `hold`, `scripted`, `idle`, `guardFrom`, `run`, `starts`,
  `playMatch`), `route(steps, { start, moves, after })` (a route played through
  `moveAvailability`), the frame-data measurer (`measuringRun`, `measure`, `measureAll` with a
  `FrameDataOptions`: moves, start inputs, start state per move, air presses, the blocked move
  of the guard cancels and the optional Reference texts; `cells`, `HEADER`, `frameDataTable`),
  the README table check (`compareFrameDataTable(readme, rows)`: the test reads the README),
  and the mirrored-match helpers (`play`, `mirrorOf`, `mirrorCombat`, `sorted`).
- Simulation fixtures today: `held(...bits)` (builds an `InputFrame`), `IDLE`, `P1_RIGHT`,
  `P1_LEFT`, `SEEDED_OPTIONS` (non-default seed and history capacity), `walkCycleScript` (an
  `InputProvider` mapping absolute frame → `FrameInputs`; left/right only) and
  `runFrames(state, script, count) → { state, events }`.
- Movement fixtures (`@mortal-doctrine/movement/testing`): `RAMPED_MOVEMENT_PARAMETERS` (the
  second placeholder set, with acceleration and friction ramps) and `PARAMETER_SETS`,
  `MOVEMENT_SCENARIOS` (walk forward/back, crouch, neutral/forward/back jump, corner push,
  cross-up, max separation; player 1's scripted input), the mirror helpers (`mirrorFrame`,
  `mirrorInputs`, `mirrorFighter`, `mirrorSlice`, `mirrorEvent`) for symmetry tests and the
  `runMovement` harness. Kinematics frame tables in `packages/movement/tests` are literals
  derived independently of the code under test.
- Command fixtures (`@mortal-doctrine/commands/testing`): generic definitions (`GENERIC_COMMANDS`
  and each one by name), `MOTION_CASES` with `spanned` for window boundary tables, `mirror`,
  `COMMAND_SCRIPTS` / `commandCycleScript` (inputs for both players), and the
  `startRun` / `advanceRun` recognizer harness.
- Combat fixtures (`@mortal-doctrine/combat/testing`): one-button commands (`FIXTURE_COMMANDS`:
  `PUNCH`, `KICK`, `HEAVY`), six placeholder moves covering the three stances, zero startup,
  several hitbox ranges and hurtbox overrides (`FIXTURE_COMBAT_DATA`: `JAB`, `FLICK`, `TWO_HIT`,
  `SWEEP`, `AIR_KICK`, `AIR_JAB`), `COMBAT_SCENARIOS` (one scripted start per move, with the frame
  its command fires on) and `COMBAT_LAB_ARENA`, `combatCycleScript` (inputs for both players
  that start every move, for long runs) and `mirrorBoxes` for symmetry tests. A separate chain
  data set for buffering and cancels: `CHAIN_COMMANDS` (with the `SPECIAL` motion),
  `CHAIN_COMBAT_DATA` (`CHAIN_LIGHT`, `CHAIN_HEAVY`, `CHAIN_SPECIAL`, a 5-frame buffer),
  `combatChainScript` and `CHAIN_SCENARIO`. Move-set pieces, one move per engine feature
  (`CHAIN_LIGHT`, `MOVE_SET_*` and their commands): no export holds them all; a test builds its
  own fighter with `moveSetFighter(...moves)` from the moves its inputs reach, their cancel
  targets and the moves that compete for the same input, and takes its commands from
  `moveSetCommands(fighter)`. They are independent of the mannequin's data
  (`characters/mannequin/src`), which is authoritative for the character. Frame tables and
  box rectangles in the combat tests are literals worked out by hand from the fixture data.
- Camera fixtures (`@mortal-doctrine/camera/testing`): `FIXTURE_CAMERA_CONFIG`, a placeholder
  960×540 framing whose visual bounds reach 4000 sub-units beyond each wall of the default arena,
  with `land` and `wall-contact` shakes.
- Match fixtures (`@mortal-doctrine/match-view/testing`): `SESSION_OPTIONS`, `CLIPS`,
  `fighterClip`, `fighterPose`, `PRESENTATION` and `STAGE` over `PLACEHOLDER_CHARACTER`, a small
  placeholder fighter (the simulation fixture `GAMEPLAY_CHARACTER`, nine move-set pieces) on the
  rig fixture with generated move clips; it has no assets, so anything drawn passes its own
  `characters`. Tests of the mannequin itself are in `characters/mannequin/tests`.
- Arena fixtures (`@mortal-doctrine/arena/testing`): `PLACEHOLDER_ARENA`, four flat-colour layers
  (parallax 0, 0.25, 0.5, 1) with a non-zero ground line over the camera fixture's visual bounds;
  its textures and manifest are the Studio fixture `apps/studio/public/fixtures/arena/`.
- Keep fixtures small, readable and built from public APIs. Before production characters exist,
  use geometric placeholders and reference mannequins (future: a minimal test rig in the skeleton
  package), never production content.

## Browser tests

- Playwright starts each app on a free port and sets `baseURL` per project (`game`, `studio`);
  use relative URLs (`page.goto('/labs/simulation')`).
- Prefer roles and accessible names; use `data-testid` for values without semantics (frame
  counters, state dumps).
- Assert behavior, not existence: counters advance, Step adds exactly one frame, keys move x.
- Wait with auto-retrying assertions (`expect(...).toHaveText`, `expect.poll`). Never
  `waitForTimeout`.
- The canvas colour poll (`expectColours` in `e2e/canvas.ts`) has a 15 s budget: on a starved
  runner one screenshot-and-decode sample can take longer than the default 5 s `expect` budget.
- Labs are tested by loading their URL directly. The Studio dev server pre-transforms every lab
  component at start (`server.warmup` in `apps/studio/vite.config.ts`), so a lab's first visit
  does not spend the assertion budget on on-demand transforms of its lazy chunk. Playwright waits
  on the dev-only `/__studio-ready` path, which answers once warmup has finished, so the first
  Studio test does not pay the cold start (ticket 0208). Readiness also waits for the shell entry
  (`src/main.tsx`) and for dependency pre-bundling to finish (ticket 0210).
- A lazy lab's first assertion waits for the lab heading with a 30 s readiness budget, because
  `goto` does not wait for the lazy chunk to load (ticket 0335). Lab specs load a lab through the
  shared `openLab(page, path, heading)` in `e2e/lab.ts`, which does both (ticket 0344).
- Playwright runs one worker per four hardware threads, at most 3 and at least 1, because each
  worker renders WebGL in software (SwiftShader); the default of half the threads starved tests
  into timeouts (ticket 0213). The measurements are in the comment above `workers` in
  `playwright.config.ts`.
- A test that steps a lab many ticks focuses the button once and presses `Enter` per tick: a
  click per tick re-runs the actionability check every time. Long scenarios are split into
  separate tests rather than given more timeout (ticket 0212). When the lab has a multi-tick
  control (Advance 10 in the Simulation Lab and the Combat Sandbox), prefer it: fewer browser
  round-trips make the test insensitive to load (ticket 0313). The helpers in
  `e2e/studio-sandbox.spec.ts` show the pattern (ticket 0336).
- Accessibility: `e2e/studio-sandbox-axe.spec.ts` runs axe (`@axe-core/playwright`, the WCAG
  2.0, 2.1 and 2.2 A and AA tags, no rule disabled) on the Combat Sandbox at rest and paused
  mid-scenario, and expects no violations. It scans the whole page, Studio shell included.
  `e2e/studio-combat-axe.spec.ts` does the same on the Combat Lab, at rest and with a hitbox
  shown (ticket 0301). `e2e/game-flow.spec.ts` does it on each game screen (title, select,
  match, result).
- The game's browser tests in `e2e/game.spec.ts` open `/?debug` (readouts and Combat boxes
  toggle) and reach the match through the flow with the shared `toMatch` helper (the default
  picks, the Bishop twice, in the church); they also play each pairing of the Bishop and the
  Dervish, counting texture requests over the match-load window only (from the confirm until the
  match canvas draws), and check the select screen's portraits (`e2e/portraits.ts`).
  `e2e/game-flow.spec.ts` plays whole matches without it, once on the keyboard (the Bishop
  against the Dervish) and once on stubbed gamepads (`navigator.getGamepads`, the Bishop twice).
- A scripted fight must leave neutral frames to walk on, since a press repeated inside the input
  buffer chains move into move. The game's fight (player 1, the Bishop) walks in holding forward
  and presses the heavy alone once every 120 simulation frames, not every so many polls or
  seconds of wall clock, so neither slow polls nor a slow simulation starve the fight into
  `Time up` or leave no walk between presses. The frame is read from the arena's `data-frame`
  attribute, a test hook `apps/game/src/match.ts` writes every display frame with or without
  `?debug` (ticket 0745). The press poll releases forward, because forward + heavy is his
  overhead, and he walks again only once a read after the press shows a later frame, so the
  press was sampled with forward released (tickets 0591, 0745; the mannequin's lunge, which
  advanced by itself, did this before). A stubbed pad state must last one
  animation frame, as the game polls pads once per frame (`setPads`, `e2e/game-flow.spec.ts`,
  ticket 0654). `KO` shows for 90 frames only, so the fight records every announcement in the
  page (a `MutationObserver`) and waits for `KO` among them, not for a poll to land on it
  (ticket 0671).

## Visual evidence

Tickets that change visuals include screenshots (before/after when changing existing visuals),
the direct Studio lab URL, and reproduction steps. Visual regression tests, when warranted, use a
deterministic fixture paused at a known frame and compare a cropped canvas region with a
tolerance — not pixel-perfect full-page snapshots. None exist yet.

## CI

On a pull request, GitHub Actions runs `pnpm check` and `pnpm test:e2e` on Ubuntu and Windows
with a frozen lockfile, as parallel jobs: `check (<os>)` and two shards `e2e (<os>, 1)` and `e2e (<os>, 2)`
(`--shard=n/2`, split by file). The protected checks `verify (ubuntu-latest)` and
`verify (windows-latest)` are aggregator jobs that fail unless every `check` and `e2e` job
succeeded. Playwright reports and traces are uploaded on failure, one artifact per OS and shard.
On a push to `main` the `e2e` jobs skip the browser tests (kept for `main`'s commit status and a
warm pnpm cache; see `docs/build-system.md`). Headless Chromium uses SwiftShader for WebGL (`--enable-unsafe-swiftshader`).

Failure traces keep DOM snapshots, the action log, console, network and a final screenshot, but
no screencast (its per-frame readbacks loaded slow runners); rerun with `--trace on` for a film
strip.
