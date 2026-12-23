# Development

Commands are listed in the [README](../README.md#commands). This page covers workflows.

## Dev servers

- `pnpm dev` starts both apps in parallel; `pnpm dev:game` / `pnpm dev:studio` start one.
- Default ports: game 5173, Studio 5174. Both use `strictPort`: if the port is taken, Vite exits
  with an error instead of silently moving. Override per run:
  `pnpm dev:game --port 6100` (arguments pass through to Vite).
- Stop with Ctrl+C in the terminal that started them.
- **Windows note.** The root dev scripts run through `scripts/dev.ts`, which ends the whole `pnpm`
  process tree on Windows when the `pnpm` run is killed (Task Manager, `taskkill`, a job runner).
  It does not cover an app's own `pnpm dev` or a kill of the launcher process alone.
- `pnpm test:e2e` never reuses a running dev server; it starts and stops its own on free ports.
  Orch's checks never run `pnpm dev`, and agents doing browser verification use Playwright specs
  rather than background dev servers.

## Placeholder mannequin art

The placeholder mannequin's part textures are rasterized from the SVG sources in
`scripts/mannequin-art/`. After editing a source, regenerate the PNGs and commit them with it:

```sh
pnpm exec playwright install chromium   # once
node scripts/mannequin-art.ts
```

It writes each PNG twice, to the Studio skeleton fixture (`apps/studio/public/fixtures/skeleton`)
and to the mannequin character package (`characters/mannequin/assets`), each at the path its
own manifest names; `scripts/mannequin-art.test.ts` checks the two copies are identical. No
build or CI step runs the generator: both apps serve the package copies at
`/content/character-mannequin/` for the fighters (M3.06); the Studio fixture copies are what the
Skeleton Lab draws. Chromium's
antialiasing differs between machines, so a re-run elsewhere can change bytes without changing
the art; commit regenerated PNGs only with a source change.

## Known technical debt

None recorded.

## Bug fixes and the regression gate

orch's regression gate applies to jobs of `bug` tickets. orch, not the agent, picks the job's
added or modified test files and runs `node scripts/regression.ts <files>` (`factory.json`,
`verification.regression`) twice: first with the job's non-test changes reverted to the merge
base, where it must fail, then at HEAD, where it must pass. A job that changes only `*.md` files
is exempt.

`scripts/regression.ts` runs `*.test.ts` / `*.test.tsx` files with `vitest run` and
`e2e/**/*.spec.ts` files with `playwright test`, each runner once; other files under `tests/` or
`e2e/` (helpers, fixtures, benches) are skipped. It exits non-zero when no file was runnable or a
runner failed. It is a policy script: a change to it is reviewed like a change to `factory.json`.

Intermittent tests. A defect that cannot fail deterministically (flaky, load-dependent,
environmental) is not evidenced statistically. The job escalates through `needs-human`, and a
person, never an agent, decides whether to run `orch ticket edit <key> --type chore`; there is no
waiver flag. A red obtained by rerunning a test until it fails is never evidence. Where a
deterministic cause can be forced in a test (a fixed seed, a scripted frame sequence, a stubbed
clock), the ticket stays a bug and gets that test.

## Adding a workspace package

Create a package only for meaningful isolation (a subsystem with its own responsibility, public
API and tests) — not for every module, and never empty "for later". Use the
`create-subsystem` skill; `packages/simulation` is the reference.

```text
packages/<name>/
  package.json     name @mortal-doctrine/<name>, "mortalDoctrine": { "layer": ... },
                   "exports", scripts typecheck/test, every directly imported dependency
  tsconfig.json    extends ../../tsconfig.base.json; layer-appropriate "lib"
  README.md        responsibility, non-goals, permitted dependencies, usage example
  src/index.ts     the public API (only what consumers need)
  src/testing.ts   optional public fixtures, exported as "./testing"
  tests/           *.test.ts (and *.bench.ts) importing through ../src/index or ../src/testing
```

Then `pnpm install`, and run `pnpm check`. Root configs pick up the new package automatically
(Vitest, ESLint, typecheck, boundaries) — no root edits needed. Determinism lint and the DOM-free
`tsconfig` check apply from the declared layer (`foundation`, `simulation`, `animation`); see
[architecture.md](architecture.md#layers--implemented-enforced).

## Adding a Studio lab

Use the `create-studio-lab` skill. In short:

1. Create `apps/studio/src/labs/<id>/lab.ts`:

   ```ts
   import { lazy } from 'react';
   import type { LabDefinition } from '../../lab-registry';

   export const lab: LabDefinition = {
     id: 'movement',
     name: 'Movement Lab',
     description: 'One sentence on what it lets you observe.',
     route: '/labs/movement',
     category: 'Simulation',
     component: lazy(() => import('./MovementLab').then((m) => ({ default: m.MovementLab }))),
   };
   ```

2. Implement the component next to it. It must:
   - call production packages only (add them to `apps/studio/package.json`);
   - start from a deterministic fixture with no manual setup, and offer Reset to it;
   - own its controls and state, and tear down every renderer, listener and timer on unmount
     (React StrictMode double-mounts in dev, which exposes leaks);
   - expose observable values with semantic roles or `data-testid` for Playwright.
3. Add `e2e/studio-<id>.spec.ts` (the `studio` Playwright project matches `studio*.spec.ts`) that
   loads `/labs/<id>` directly.

No central file needs editing: the folder is discovered, and it replaces any "planned" entry with
the same id in `labs/index.ts`.

## Adding a character

One character package exists: [`characters/mannequin`](../characters/README.md) (M3.05). The
game, the Combat Sandbox and the Integration Lab load it for both players (M3.06). The format
and its loaders are implemented:

- One package per character: `characters/<id>/`, name `@mortal-doctrine/character-<id>`,
  layer `content`, depending only on public engine entry points; never on another character.
- The package exports one **character definition**: plain data with `schemaVersion: 1`, `id`,
  `name`, `gameplay: { combat, commands, movement }` and `presentation: { rig, clips }`. The
  format is in [content-conventions.md](content-conventions.md#character-definition); the
  fields, the loader and its checks are in the
  [simulation](../packages/simulation/README.md) and
  [match-view](../packages/match-view/README.md) READMEs ("Character definition").
- Simulation-layer code takes the gameplay part with `parseCharacterDefinition`
  (`@mortal-doctrine/simulation`) and passes it to `createInitialState`.
- Presentation loads the whole definition with `loadCharacter` (`@mortal-doctrine/match-view`):
  it returns the gameplay part, the runtime rig, the `ClipTable` for `poseFor` and the manifest
  URL, and rejects a definition whose moves name unknown commands, lack clips of their length,
  or whose clips name bones the rig does not have. Every error names the failing path.
- Assets under the package's `assets/` with a manifest; see
  [content-conventions.md](content-conventions.md). The composing app serves them at
  `/content/<package name without scope>/` (ADR 0008; `apps/game/vite.config.ts` and
  `apps/studio/vite.config.ts` do it for `arena-training-hall` and `character-mannequin` with
  `scripts/content-assets.ts`),
  so the manifest URL is `/content/character-<id>/manifest.json`, which the loader derives from
  `id`. Once the manifest is loaded, `checkCharacterTextures` checks that every rig attachment
  has a texture; `mountMatchStage` runs it for each fighter.
- To put a character in the game or the labs: add its package as a dependency of the app, serve
  its `assets/` with `contentAssets`, `loadCharacter` it, and pass the loaded value per player
  to `mountMatchStage` (`characters`), `sessionOptions` and `poseFor` (`apps/game/src/match.ts`,
  `apps/studio/src/labs/fighters.ts`). To review it in the Character Lab, add it to
  `CHARACTER_PACKAGES` in `apps/studio/src/labs/character/review.ts`.
- The fixtures to copy from are `GAMEPLAY_CHARACTER` (`@mortal-doctrine/simulation/testing`) and
  `MANNEQUIN_CHARACTER` (`@mortal-doctrine/match-view/testing`).
- Adding a character must not require engine changes for ordinary behavior. If it does, the
  engine contract is missing something: raise a separate ticket.

## Diagnostics and performance

- The Simulation Lab shows target and measured tick rate, render FPS, simulation update time per
  display frame and frame CPU time (`renderer.frameCpuMs`: callbacks + scene update + draw
  submission; GPU time excluded). It also shows the seed, the RNG state, recent raw input
  history per player (direction and button glyphs) and an event log with frame numbers. While
  paused, Step runs one tick and Advance 10 runs ten through the same path. Its
  rendering controls select the viewport (recreating the loop), toggle interpolation (with an
  alpha readout), register a lab-local fixture renderable in a chosen layer and pick its texture
  resolution; a readout lists every fixture's update count, destroy count and texture release. The game
  is the combat playground in the Training Hall arena (the composition of the Combat Sandbox
  below, with refilling health and the HUD on the canvas): it shows frame number, FPS, each
  player's x in world units, counts of effects spawned, audio cues triggered, hits and blocks, a
  Combat boxes toggle and both players' bindings.
- The Input Lab (`/labs/input`) shows, per player, raw device state (held keys, gamepad buttons
  and stick), presses latched for the next tick, the frames sampled each tick, and a log of
  latched taps. Pause and Step make single ticks observable.
- The Command Lab (`/labs/commands`) plays a scripted fixture (or live input) through `step` with
  the generic commands and shows the frame, each player's facing and input timeline, and the
  recognized commands with frame numbers. Pause and Step make single ticks observable.
- The Movement Lab (`/labs/movement`) plays a movement scenario (`MOVEMENT_SCENARIOS`) with a
  chosen placeholder parameter set through production `step`, paused at frame 0. An SVG view
  draws both pushboxes (resizing when crouching or airborne) and each fighter's trajectory;
  readouts show the frame and each fighter's x, y, vx, vy, facing and state, plus the movement
  event log. Play/Pause, Step and Reset. The last `Scenario` entry is live input (keyboard /
  gamepad): it samples one `@mortal-doctrine/input` capture per player
  (`DEFAULT_PLAYER_BINDINGS`) once per tick instead of a script, in the default arena. Pause,
  hold keys, then Step to walk, crouch or jump frame by frame.
- The Combat Lab (`/labs/combat`) plays one fixture move (`COMBAT_SCENARIOS`) for player 1
  through production `step`, paused at frame 0. Readouts show the frame and player 1's move id,
  move frame and phase; a timeline has one cell per move frame (S / A / R) with the current one
  marked; an SVG view draws both fighters' hurtboxes and hitboxes (`combatBoxes`) and pushboxes
  (`pushboxOf`) with text labels. Move select, Play/Pause, Step and Reset. The chain scenario
  (`CHAIN_SCENARIO`) plays light, heavy, special with a buffered input and two cancels: readouts
  list player 1's move sequence and buffered commands, and the timeline gets one row per move
  with cancel windows, the cancelled frame and the buffered frame marked. The throw scenario
  (`THROW_SCENARIO`) plays the move set's throw, which whiffs: the view draws player 1's throw
  box (`combatBoxes`' `throw`, labelled `P1 grab`) on its active frames.
- The Pose Constraints Lab (`/labs/pose-constraints`) runs the mannequin's rest pose through the
  production constraint stage (`MANNEQUIN_REACH`: two-bone IK on the right arm, an aim on the
  head, angle limits). Drag the target or type its position; a mix slider and a bend control
  change the constraint data. The SVG view draws the limit arcs; readouts show the target, the
  end effector, its distance from the shoulder against full reach, and each limited bone's
  rotation.
- The Arena Lab (`/labs/arena`) draws `PLACEHOLDER_ARENA` with the production arena renderable
  (renderer placeholders off), paused at frame 0. Pan (Left / Hold / Right) makes both fighters
  walk through production `step`; the production camera frames them. Play/Pause, Step, Reset and
  one visibility toggle per arena layer; readouts show the frame, the visible span and the
  fighters' midpoint.
- The Integration Lab (`/labs/integration`) composes every M1 system from its production
  package, starting paused at frame 0 of a seeded fixture: live device capture, `step` with the
  generic commands, both fighters loaded from the mannequin character package
  (`apps/studio/src/labs/fighters.ts`: rig, clips through the public `poseFor`, textures and
  gameplay) and drawn by the skeletal renderer, the camera, `PLACEHOLDER_ARENA`, and effects and audio driven by
  simulation events. Reset, Play/Pause, Step, Record, Stop and Play replay; readouts show the
  frame, seed, mode, each fighter's x, y and state, active and spawned effects, triggered audio
  cues, the visible span, the final frame and state hash of the recording and of its playback,
  render FPS, tick rate, frame CPU time and simulation update time. The presentation order and
  the stage are `packages/match-view`, shared with `apps/game`; the camera, effects, cues and
  seed are its placeholder fixture. Its recordings name the characters; the
  lab's record / playback session (`apps/studio/src/labs/integration/session.ts`) also runs headless in the Studio's Node tests,
  including a soak of ten simulated minutes (`apps/studio/tests/integration-soak.test.ts`).
- The Combat Sandbox (`/labs/sandbox`) is the playable two-mannequin playground: the same
  `match-view` composition as `apps/game` (move set, hit and block effects and cues, HUD, box
  overlay, keyboard and gamepad for both players) on `PLACEHOLDER_ARENA`, with both fighters from
  the mannequin character package (`@mortal-doctrine/character-mannequin`), running
  `PLAYGROUND_SESSION` from `apps/studio/src/labs/fighters.ts` (`sessionOptions` over the loaded
  characters plus the free-play flags), so a fighter's health refills on the tick the combo
  against it ends and air blocking is on (a jumping fighter holding back blocks everything but
  the air-unblockable overhead; the box overlay shows the overhead's proximity guard box in
  yellow). Pause/Play, Step (one tick with the keys held at that moment), Advance 10 (ten such
  ticks through the same path, paused only), Reset (start
  positions, full health, cleared effects and audio) and a Combat boxes toggle; readouts show
  the frame, each fighter's x, y, state, health and combo (the HUD's own view model), counts of
  hits, blocks, effects spawned and audio cues, render FPS and frame CPU time. Both players'
  bindings are on screen. Its composition also runs headless in
  `apps/studio/tests/sandbox-fight.test.ts`. Training tools, all lab-local and headless-tested
  (`dummy.ts`, `readouts.ts`; `apps/studio/tests/sandbox-dummy.test.ts`,
  `sandbox-readouts.test.ts`): a Player 2 dummy replaces player 2's device with ordinary input
  frames (Off, Stand, Crouch, Jump, Block all, Block after first hit, Playback), so the
  simulation and the replay format are unchanged. Block all holds back, away from player 1,
  while player 1 is in a move or has a projectile in flight or the dummy is in blockstun, and
  down-back against a move or projectile with a `low` hitbox; a standing dummy walks back while it guards outside blockstun, except inside
  the `proximity` box of player 1's move (the engine's proximity guard; in the placeholder move
  set only the overhead has one), and it cannot stop a high/low mix inside one blockstun. Block after
  first hit guards only once a hit has landed, until the dummy has been neutral for
  `REARM_FRAMES` (60) ticks. Record / Stop (one button; while recording the dummy is off and the
  selector locked) capture player 2's sampled device frames into memory and Playback loops them
  (raw left/right, not mirrored). Reset left corner / Reset right corner
  reset and then walk both fighters to that wall with scripted, unpresented, unrecorded ticks,
  so the frame readout starts above 0. Frame-data readouts are folded from the events: last
  move and its startup, last hit or block with its damage and frame advantage (defender's first
  free frame minus the attacker's), the last combo (live, then its final totals) and each
  fighter's action (move and frame, or stun and frames left), its proximity guard (`guarding`
  while it holds back inside an attack's proximity box, when its action still reads neutral)
  and its projectiles in flight (move, x and y).
- The Character Lab (`/labs/character`) is the place to review a character's routes and
  readability. It loads a character package's definition (the mannequin) through `loadCharacter`,
  the game's path, and shows its validation result (each problem with its definition path), the
  move list with frame data, requirements and costs, and the cancel graph as a table (one row per
  `cancels` entry: from, into, frames, on, requires, cost). One canvas, the production renderer
  with one skeletal renderable per pose and the box overlay, shows the selected move's key poses
  (the first frame of startup, active and recovery) side by side and its frame-steppable pose
  with all five box kinds (Step back, Step, First active frame). Number inputs and selects set
  player 1's named state (counters, modes) and resources; the availability table is
  `moveAvailability` at rest (neutral, standing, start position) with those values, each
  unavailable move with its failing condition or cost. The pose and boxes come from a
  hypothetical snapshot (`createInitialState` over `sessionOptions`, `setResource`, the state
  values and the move frame as plain data, validated by `simulationStateSchema`) that is never
  stepped. Reset returns to the declared start values and the first move. Its tables are
  headless (`apps/studio/src/labs/character/review.ts`; `apps/studio/tests/character-lab.test.ts`).
- Diagnostics are measured by the host app around simulation calls; the simulation itself never
  reads clocks.
- `pnpm bench` runs headless Vitest benchmarks (`tests/*.bench.ts`). Compare results only on the
  same machine; there are no CI performance thresholds.

### Baseline (2026-11-26, hello world)

Intel i7-4930K (2013 desktop), Windows 10, Node 24.19, Chromium via Playwright:

| Measurement                          | Result                                 |
| ------------------------------------ | -------------------------------------- |
| `pnpm bench`: 3600 simulation frames | ~1.05 ms mean (~0.3 µs/tick)           |
| Studio Simulation Lab, steady state  | 60 FPS, 60 ticks/s, frame CPU ≈ 0.3 ms |

The ~1.05 ms `pnpm bench` row is the M0 / pre-sim-core (hello world) value. Current `pnpm bench`
at commit `eb626ff` (2026-11-29, Intel i7-4930K, Windows 10 19045, Node v24.19.0): ~28.8 ms mean
per 3600 frames (~8.0 µs/tick) for `3600 frames (one minute of gameplay)`; current `main`, not
sim-core alone.

Caveats: Vitest's module runner adds per-call overhead to cross-module imports (it prints a
warning) so the benchmark overstates real cost; browser numbers are from a headed dev build with
vsync and say nothing about lower-end hardware.

### M1 integration (2026-11-27, Integration Lab)

Same machine and toolchain as the baseline (Intel i7-4930K, Windows 10, Node 24.19, Chromium via
Playwright, headed dev build with vsync). The baseline above is unchanged, for comparison.

| Measurement                                                 | Result                                           |
| ----------------------------------------------------------- | ------------------------------------------------ |
| Integration Lab, live play, both fighters walking, jumping  | 60 FPS, 60 ticks/s                               |
| Frame CPU (`renderer.frameCpuMs`), ten samples 1 s apart    | 0.8 to 2.3 ms, median 1.5 ms (baseline ≈ 0.3 ms) |
| Simulation update per display frame, same samples           | 0.1 to 0.5 ms, mostly 0.1 ms                     |
| Integration soak test: 36,037 frames, simulated three times | 5 to 7 s of test time                            |

Frame CPU is about five times the hello-world baseline and under 15% of the 16.7 ms frame
budget. The frame now holds the arena layers, two skeletal renderables, 3 to 6 active effects,
the camera, audio triggers and about twenty DOM readouts. Caveats: each sample is one display
frame's value read once a second while a script held the keys, not an average; the browser
coarsens `performance.now()` to 0.1 ms, so the simulation figure is at the resolution limit;
GPU time is not included; when measured, replay playback stepped every tick twice, so its
simulation time was about double (fixed since by ticket #220; not re-measured); the soak time includes a state hash per tick, which costs more
than the tick itself. One desktop's numbers say nothing about lower-end hardware.

### M2 combat sandbox (2026-11-29, Combat Sandbox)

Same machine as the baseline (Intel i7-4930K, GeForce GTX 1080, Windows 10 19045, Node 24.19,
Chromium via Playwright, headed dev build with vsync), on the branch of ticket 0251.

| Measurement                                                    | Result                                   |
| -------------------------------------------------------------- | ---------------------------------------- |
| Combat Sandbox, live play, both fighters attacking, jumping    | 60 FPS (ten samples: nine at 60, one 61) |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart | 0.6 to 1.5 ms, median 0.9 ms             |

Frame CPU is under 10% of the 16.7 ms frame budget, with the HUD, the hidden box overlay, hit
sparks and about twenty DOM readouts on top of the M1 frame. Caveats: a script pressed the keys
of both players (about ten presses a second: lights, heavies, overheads and jumps; 8 hits and 78
effects in the 11 s sampled), not two people; each sample is one display frame's value, not an
average; GPU time is not included. One desktop's numbers say nothing about lower-end hardware.

### M2 integration (2026-11-29, Combat Sandbox)

Ticket 0253 (M2.13). Same machine as the baseline: Intel Core i7-4930K (3.4 GHz, 6 cores / 12
threads), 16 GB RAM, NVIDIA GeForce GTX 1080, Windows 10 Pro 10.0.19045, Node v24.19.0,
Playwright 1.65.1 Chromium 159.0.8154.6, headed dev build of the Studio with vsync.

| Measurement                                                       | Result                                          |
| ----------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm bench`: 3600 frames, walk cycle (no combat)                 | 54.1 ms mean (~15 µs/tick), ±2.25%, 64 samples  |
| `pnpm bench`: 3600 frames, move-set fight (`combatBlockScript`)   | 112.2 ms mean (~31 µs/tick), ±0.93%, 64 samples |
| Combat Sandbox, live play, both fighters walking in and attacking | 60 FPS in all ten samples                       |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart    | 0.7 to 1.4 ms, median 0.9 ms                    |

The fight case is 3,600 frames with the fixture move set on both fighters and
`combatBlockScript` (110 moves, 59 hits, 45 blocks, 59 `combo` events; both fighters end at 0
health and keep fighting). It costs about twice the walk cycle per tick and about 0.2% of the
16.7 ms frame. Frame CPU is unchanged from the M2 combat sandbox figures above (median 0.9 ms,
under 10% of the frame budget). The sandbox samples came from a script that held both players'
forward keys and pressed lights, heavies, overheads and jumps about ten times a second (31 hits
and 117 effects in the 10 s sampled).

Caveats: Vitest's module runner adds per-call overhead to cross-module imports (it prints its
warning on this run too), so both bench rows overstate the real cost, and the walk cycle row is
higher than the 28.8 ms measured at `eb626ff` (not investigated; other processes on the machine
were not controlled), so compare only rows of one run. Each sandbox sample is one display frame's value read once a
second, not an average; GPU time is not included. One desktop's numbers say nothing about
lower-end hardware. No CI job checks these numbers.
