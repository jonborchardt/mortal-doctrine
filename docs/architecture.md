# Architecture

Sections are marked **Implemented** (exists and is enforced today) or **Intended** (direction for
future milestones, not yet built). Decision records live in [decisions/](decisions/).

## Overview — Implemented

```text
 keyboard, gamepad ──▶ input ──▶ InputFrame (sim-core bitmask), once per tick
                                     ▼
                 simulation (pure, 60 Hz fixed step, built on sim-core)
                 state + FrameInputs ──step──▶ { state, events }
                                     │ read-only snapshot + events
                                     ▼
                     renderer (PixiJS, display rate)
                                     ▲
           apps/game, apps/studio: compose the above; React for UI only
```

- The **app** owns the loop: each display frame (Pixi ticker) it feeds elapsed time to the
  simulation runner, which runs zero or more fixed 60 Hz ticks, then hands the latest state to
  the renderer. The runner asks an input provider for `FrameInputs` once per tick. Simulation
  and display rates are independent.
- **React** renders shells, menus and lab controls. Per-frame values (frame counter, FPS, state
  view) are written straight to DOM nodes from the loop, never through React state.

## Layers — Implemented (enforced)

| #   | Layer          | Contains                                                        | Today                                                                                         |
| --- | -------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | `foundation`   | math primitives, narrowly scoped shared contracts               | `sim-core`, `math`                                                                            |
| 2   | `simulation`   | headless gameplay: state, stepping, movement, collision, combat | `simulation`, `commands`, `movement`, `combat`, `replay`, `analysis`                          |
| 3   | `animation`    | presentation-independent skeleton and animation evaluation      | `rig`, `animation`                                                                            |
| 4   | `presentation` | rendering, effects, camera, audio, browser device adapters      | `renderer`, `skeleton-renderer`, `input`, `camera`, `arena`, `effects`, `audio`, `match-view` |
| 5   | `content`      | `characters/*`, `arenas/*`                                      | —                                                                                             |
| 6   | `application`  | `apps/*` composition and tooling                                | `game`, `studio`                                                                              |

A package declares its layer in `package.json`:

```json
"mortalDoctrine": { "layer": "simulation" }
```

`pnpm check:boundaries` ([scripts/check-boundaries.ts](../scripts/check-boundaries.ts)) fails when:

- a package depends on a higher layer, or a content package depends on another content package;
- the workspace dependency graph has a cycle;
- a source file imports a package not declared in that package's own `package.json`;
- an internal dependency is not `workspace:*`;
- a package's name, location or layer disagree (`packages/x` → `@mortal-doctrine/x`,
  `characters/x` → `@mortal-doctrine/character-x`, `arenas/x` → `@mortal-doctrine/arena-x`);
- a non-app package lacks `exports` or `README.md`.

**Known limitation (accepted for now):** the checker finds imports by regex over source text
(`import … from '…'`, `export … from '…'`, `import('…')`, side-effect imports). It does not build
a module graph, so it cannot see computed specifiers. Therefore computed `import()` specifiers
are prohibited everywhere and ESLint rejects them (`no-restricted-syntax`). Upgrade to real
module-graph analysis (TypeScript resolution or a dedicated tool) only when this rule becomes a
practical obstacle or a violation slips through.

ESLint adds file-level rules: no deep imports (`@mortal-doctrine/x/internal`) and no React outside
`apps/`.

**Determinism enforcement is derived from the declared layer.** Every package whose
`mortalDoctrine.layer` is `foundation`, `simulation` or `animation` is covered; there is no
hand-maintained path list. `eslint.config.js` builds its determinism block with
`determinismLintConfig(loadWorkspace(...))` from `scripts/check-boundaries.ts`, forbidding
`Date`, `performance`, `Math.random`, `pixi.js`, `react*` and `node:*`. `pnpm check:boundaries`
fails if such a package's own `tsconfig.json` is missing, lists a DOM lib or declares non-empty
`types` (only the package's own file is inspected, not its `extends` chain), so browser and
Node APIs are type errors there. A new deterministic package needs no root-config edit.

**Input is split across two layers.**

- _Device capture_ (keyboard, gamepad, bindings, per-frame sampling and buffering of raw device
  state) reads browser APIs, so it is `presentation` (today: `@mortal-doctrine/input`). It
  produces device-neutral `InputFrame` values defined by `sim-core`.
- _Command interpretation_ (input history, motion recognition such as quarter-circles, charge
  inputs, chords, buffering windows, negative edge) is gameplay logic. It is deterministic,
  headless `simulation`-layer code that consumes recorded input frames. That makes it testable
  from scripted input and identical in replays and rollback. It never sees a DOM event.

**Skeletal work is split across three responsibilities.**

- _Rig evaluation_ (bone hierarchy, attachments, local→world transforms, IK) and _animation
  evaluation_ (keyframes, interpolation, blending, deformation weights) are `animation` layer:
  pure TypeScript, no PixiJS or browser APIs, runnable in Node tests.
- _Skeletal rendering_ (turning an evaluated pose into Pixi sprites/meshes) is `presentation`.

When a new simulation-layer package (e.g. `combat`) arrives, declare its layer and give it a
DOM-free `tsconfig` (copy `packages/simulation`); the determinism rules then apply automatically.

### Rules that tools cannot fully enforce

- Apps compose subsystems; reusable engine logic belongs in `packages/`. Studio labs must call
  production packages, never reimplement them.
- Shared contracts stay small. `sim-core` admits a contract or deterministic primitive only when
  it is needed by at least two simulation-layer packages, and never gameplay rules. No catch-all
  `utils` package.
- Engine code contains no character- or arena-specific behavior. Character-specific mechanics
  plug in through engine contracts (to be designed in M2/M3).

## Simulation rules — Implemented, binding for all future work

### Contract placement

- `@mortal-doctrine/sim-core` (`foundation`, depends only on `zod`) owns the shared contracts:
  `TICK_RATE`/`TICK_MS`, `SUBUNITS_PER_UNIT` and the checked numeric helpers, the `InputFrame`
  bits and schema, `FrameInputs`, the opposing-direction resolver, the RNG and the event envelope.
- `@mortal-doctrine/simulation` is the composition package: `SimulationState`, `step`,
  serialization and the runner. It does not re-export `sim-core`; consumers import each symbol
  from the package that defines it.
- Future subsystem packages depend on `sim-core`; `simulation` depends on them. The graph stays
  acyclic.

### Authoritative state

- All gameplay-relevant state is in the simulation state object; nothing gameplay-relevant lives
  in renderers, React state or closures.
- State is plain JSON-compatible data, defined by a Zod schema (`simulationStateSchema`) and
  round-trippable through `serializeState` / `deserializeState`. The serialized form is
  `{ "schemaVersion": 13, "state": … }` (2 since M2b.05 #325: the combat slice gained the
  `guarding` flag and the `air-blockstun` stun; 3 since M2b.02 #322: the `falling`, `down` and
  `wakeup` stuns, the stun's `down` field and the hitboxes' optional `launchGrounded` and
  `knockdown`; 4 since M2b.03 #323: the `throw` action, the `thrown` stun, the fighter's
  `throwProtected` counter, the moves' optional `throw` and the data's optional
  `throwProtection`; 5 since M2b.04 #324: counter-hits and bounces; 6 since M2b.06 #326:
  resources; 7 since M2b.09 #339: the moves' optional `fromStun`, the stun's optional `elapsed`
  and the fighter's optional `stunUses`; 8 since M2b.07 #327: projectiles — the moves' optional
  `projectile`, the fighter's optional `projectiles` list and the stun's optional `projectile`
  flag and `hold`; 9 since M3.02 #542: named state — the data's optional `state`, the moves'
  optional `onStart`, the hitboxes' optional `onHit` and `onBlock`, and the fighter's optional
  `state` and `stateTimers`; 10 since M4.02 #578: match flow — the optional `match` slice and
  the fighter's optional `ko` flag; 11 since M4.03 #579: the round timer — the rules' optional
  `timerFrames` and the match slice's optional `timer`; 12 since M4.04 #580: the match slice's
  optional `roundWinner`; 13 since #692: the `thrown` stun's optional `untechable` flag, set
  when the throw connected in the recovery of the thrown fighter's move); an unsupported version
  throws naming the found and
  supported versions, invalid state throws naming the failing path, and nothing is partially
  restored. There is no migration framework until a real migration exists. The version is part
  of every replay state checksum, so a bump makes earlier replays report a desync
  ([ADR 0009](decisions/0009-replays-bound-to-simulation-build.md)).
- State is typed `readonly` and treated as immutable: `step` returns a new state. Presentation
  receives the same object as a read-only snapshot.
- Ownership: `SimulationState` is `{ frame, rng, input, arena, fighters, commands, combat }`,
  plus `match` for a session created with match rules (absent in free play).
  Each slice has one owning module (`packages/simulation/src/rng.ts`, `input.ts`, `match.ts`; the `commands`
  slice is owned by `@mortal-doctrine/commands`; `fighters` and the `arena` rules schema by
  `@mortal-doctrine/movement`; `combat` by `@mortal-doctrine/combat`) exporting its Zod schema,
  its initial value and a pure `(slice, readonlyContext) → { slice, events }` update. No module
  reads or writes another's slice except through the read-only context `step` passes it (the
  processed `frame`, the raw `FrameInputs` and read-only views of other slices). There is no
  registration mechanism or mutation hook: adding a subsystem means one explicit call in `step`
  and one slice in the schema.
- **Phase order** (also written in `step.ts`): (0) the match gate, only with a `match` slice
  (outside `fight` every later phase runs on neutral input frames; see Match flow below),
  (1) input history append, (2) command
  recognition (stored start-of-tick facing), (3) combat actions, then the proximity guard
  (which fighters guard instead of walking, from the slice after phase 3), (4) movement (walk, crouch,
  jump, gravity and landing, wall clamp, optional max separation, pushbox separation, facing;
  rules in the `movement` README), (5) combat landing, then the projectiles (travel, removal,
  spawn, clash), (6) combat hits, (7) match, only with a `match` slice (round timer, KO or
  time-out, round award, phase count, round reset), (8) collect events; then `frame + 1`. Combat has three phases because a move must lock movement before it runs, must see
  where the fighter ended up afterwards, and hits are tested on the boxes of the state after the
  tick (see Combat below). During hitstop phases 1 and 2 run as usual, phase 3 only records the
  tick's commands in the input buffers, the proximity guard, phases 4 and 5 and the projectiles
  change nothing and phase 6 only counts the hitstop down. The `rng` slice has no phase yet
  (no gameplay draws), so `step` leaves it unchanged. The `arena` rules are read-only during a
  run; `createInitialState` and `deserializeState` check them against both fighters' pushboxes
  (width ≥ the two widest pushbox widths; `maxSeparation` above the two widest half-widths and
  ≤ width).

### Combat

**Implemented (M2, done; `@mortal-doctrine/combat`; data format, frame tables, the box query,
the hit rules, the hit reactions, blocking, the input buffer, cancels and combos are in its
README; authoring rules in [content-conventions.md](content-conventions.md#moves-and-boxes)).**
The slice: the simulation owns combat (`combat` package, phases 3, 5 and 6 of `step`; the
phase order is above), presentation reads it (`match-view`: the box overlay, the hit and block
effects, cues and shake of the placeholder fixture, the combat HUD with its `hudStep` view
model), and the Studio exercises it (Combat Lab for frame tables and scenarios, Integration Lab
for the composed session with record and playback, Combat Sandbox for free play and training
tools: dummies, player 2 recording, corner resets and frame-data readouts). Each fighter has combat data
(`maxHealth`, the input `buffer` length, a move list, default hurtboxes per stance and the
optional combo `scaling` percentages and `maxAirHits` limit,
`createInitialState({ combat: [p0, p1] })`), `health`, the shared `hitstop` counter, the
`buffered` commands, its `combo` on the opponent (`{ hits, damage, airHits, bounces? }` or `null`, only
while the opponent is in `hitstun`, `air`, `falling` or `landing` stun) and an
action: neutral, a move with its frame counter and the hit groups that already hit or were
blocked, or a stun
(`hitstun`, `blockstun`, `air-blockstun`, `air`, `landing`, `falling`, `down` or `wakeup`) with
its remaining frames and a not-yet-applied velocity; and the optional `guarding` flag (the proximity guard, only on a
neutral fighter). Each hitbox carries `damage` and the reaction to its hit: `hitstop`, `hitstun`,
`pushback` and `launch`; and for a block its guard `level` (`high`, `mid`, `low`), `blockstun`,
`blockPushback` and `chip` (default 0). Each move's `cancels` name the moves it can be
cancelled into, a frame window and a condition (`hit`, `block`, `either`, `always`). The
optional `refillOnComboEnd` puts a fighter back at `maxHealth` when a combo against it ends
(free play: the Combat Sandbox's `PLAYGROUND_SESSION` in `apps/studio/src/labs/fighters.ts`;
the game plays matches without it). The optional `airBlock` is the air-blocking rule switch of
that fighter (off when absent). The Combat Sandbox's free-play session turns it on for the
mannequin only, as its playground rule; a character package keeps its own data's value there
(the Bishop cannot block in the air). The game leaves it to the character's data.

- **Phase 3, combat actions.** Per fighter in player order, from the start-of-tick `fighters` and
  this tick's `command` events: a running move's frame goes up by 1, and when it reaches the
  move's total `T = startup + active + recovery` the action becomes neutral (`move-end`,
  `completed`). Then move selection runs over this tick's commands plus the fighter's buffered
  ones: a neutral fighter (also one whose move or stun just ended) starts the first matching
  move, and a fighter still in a move whose new frame lies in a cancel window whose condition
  holds starts the first matching cancel target instead (`move-end` `cancelled`, then
  `move-start`, on the tick the old move would have shown that frame). A start empties the
  buffer. Otherwise buffered commands age by one tick (they last `buffer` unfrozen ticks) and
  this tick's commands are buffered, also by a neutral fighter for whose stance no move fits
  them; on a frozen tick commands are only recorded. A stun that runs out ends (`stun-end`) and
  ends the opponent's combo with it (`combo-end` directly after, with the final totals); a
  `down` stun that runs out becomes `wakeup` instead (`stun-start` `wakeup`). A fighter still in
  `hitstun` or `blockstun` starts nothing, unless a move of its data is authored to start out of
  that stun (`fromStun`, see Actions out of stun below).
- **Proximity guard (M2b.05 #325), between phases 3 and 4.** A move may carry a `proximity`
  box (authored like a hitbox), in effect on its startup and active frames. Combat's
  `updateProximityGuard(slice after phase 3, start-of-tick fighters, inputs)` flags a fighter
  `guarding` when it is grounded and neutral, holds back by the blocking rule without up, and one
  of its hurtboxes strictly overlaps the opponent's projected box. `step` passes the flags to
  movement as `MovementContext.guarding`: the fighter does not walk (its `vx` decays by
  friction), while jumping and crouching are unchanged. The flag stays in the slice for the
  guard pose; a stun removes it. A hit that then arrives is blocked by the ordinary rules.
- **Phase 5, combat landing.** From the end-of-tick `fighters` and the wall each one's pushbox
  is at (`step` passes `walls` from movement's `wallAt`): first a fighter in `air` or `falling`
  stun with a pending rebound that touches its surface rebounds (`bounce`, see below); then a
  fighter in an `airborne` move who is grounded becomes neutral (`move-end`, `landed`), one in
  `air` stun or `air-blockstun` enters `landing` stun (`stun-start`, `landing`), and one in
  `falling` stun goes `down` (`stun-start` `down`, then `combo-end`).
- **Projectiles (M2b.07 #327), between phases 5 and 6.** Combat's `updateProjectiles(slice
after phase 5, end-of-tick fighters, arena width)` moves and ages each projectile not held,
  removes it at its `lifetime` or once its hitbox is wholly outside the arena (the simulation
  has no camera), spawns one for a fighter whose move is on its spawn frame (within the move's
  `limit`), then cancels overlapping opposing projectiles (the clash). See Projectiles below.
- **Phase 6, combat hits.** From the slice after the projectiles, the end-of-tick `fighters` and this
  tick's validated `inputs` (only for the guard): per
  attacker, each hit group of the active hitboxes that has not hit yet in this move instance hits
  if one of its boxes strictly overlaps (touching is not overlap, the pushbox rule) one of the
  defender's hurtboxes. All hits are found before any is applied, so a trade applies both hits
  whatever the order; `health` drops by the damage and clamps at 0 (nothing else happens at 0).
  Each unblocked hit is the next hit of the attacker's combo (hit 1 without one) and its damage
  is scaled by the attacker's `scaling` (`max(1, damage × percent / 100)` truncated, 0 stays 0;
  `hit.damage` is the scaled value). Once the combo has `maxAirHits` air hits, the attacker's
  hitboxes do not hit the airborne defender at all, checked hit by hit in event order. Each
  attacker whose combo grew emits one `combo` with the new totals after the tick's other
  phase-6 events.
- **Blocking (M2.04).** A hit is blocked when, on the hit tick, the defender is grounded, neutral
  or in `blockstun`, and holds back: its raw input has the bit pointing away from the attacker
  (from the attacker's `x` towards its own; away from its facing on equal `x`) and not the other
  one. So a cross-up is blocked by holding away from the attacker, not away from the facing.
  The defender's end-of-tick `crouching` flag is the guard height: standing guard stops `high`
  and `mid`, crouching guard `mid` and `low`. A blocked hit emits `block` (the `hit` fields, with
  `damage` holding the `chip`) instead of `hit`, costs `chip` health and puts the defender in
  `blockstun` (`blockstun` frames, pending `blockPushback`), which counts down, locks and is
  `pushed` exactly like `hitstun`; hitstop and the attacker's `connected` record are as for a
  hit. With several hits on one tick, any unblocked one gives the hit reaction of the first
  unblocked hit. Block advantage is `blockstun − (T − 1 − k)`.
- **Air blocking (M2b.05 #325).** A rule switch in the defender's combat data (`airBlock`, off
  when absent). With it, an airborne defender that is neutral or in `air-blockstun` and holds
  back blocks a hit of any `level`, unless the attacker's move is flagged `airUnblockable`. The
  block is the grounded one (`block`, `chip`, hitstop) but the stun is `air-blockstun`:
  `blockstun` frames and the pending `{ vx: blockPushback, vy: 0 }`, locked, and, like `air`
  stun, not `pushed` (at a wall the defender is clamped and the attacker stays). It ends with
  `stun-end` in the air, or by landing, which starts the same `landing` recovery as an air hit.
- **Knockdown and launchers (M2b.02 #322).** Two optional hitbox fields. `launchGrounded` gives
  an unblocked, grounded defender the hitbox's `launch` (a ground hit; later hits are air hits).
  `knockdown: { on: 'hit' | 'landing', frames }` puts a grounded, unlaunched defender `down` on
  the hit (`on: 'hit'`; `on: 'landing'` is plain hitstun there), and makes an airborne or
  launched one `falling` (the `air` stun with the down length pending), which goes `down` on its
  landing tick. `down` counts `frames` unfrozen ticks, then `wakeup` lasts `WAKE_UP_FRAMES` (12)
  ticks and ends with `stun-end`; in both the fighter has no hurtboxes, so nothing hits it. The
  combo ends on the tick the defender goes down (`combo-end`), and a reversal is the ordinary
  buffered move on the `stun-end` tick.
- **Throws (M2b.03 #323).** A move's optional `throw` gives it a throw box (no hitboxes) on its
  active frames. In phase 6 it connects on a defender that is grounded, neutral or in a move,
  not stunned and without throw protection (the fighter data's `throwProtection` ticks after
  each `stun-end`), whatever it holds: no block. A strike on the thrower that tick wins. The
  attacker enters the `throw` action and the defender `thrown` stun (no hurtboxes), no hitstop;
  on sequence frame `damageFrame` the damage is a `hit` and a one-hit combo that ends on that
  tick, and on the last frame the attacker is neutral and the defender goes `down`. Combat never
  writes positions: `step` passes `throwPlacement` as `MovementContext.place`, which sets the
  defender's `x` (`attacker.x + facing × throw.x`, so behind for a back throw) before walls and
  pushboxes. The defender's own throw command in the tech window, or two throws on one tick,
  break it (`throw-tech`): both fighters get grounded `blockstun` with the tech's recovery and
  pushback, through the usual `reactionMovement`. A defender grabbed in its move's recovery is
  `untechable` and cannot tech (combat README Throws section,
  [ADR 0010](decisions/0010-no-throw-tech-out-of-recovery.md)).
- **Counter-hits and bounces (M2b.04 #324).** An unblocked hit on a defender in the startup or
  active frames of its own move (not recovery) is a counter-hit: its `hit` event has
  `counter: true`, and the hitbox's optional `counter` (a partial override of its reaction fields)
  replaces those fields for that hit; without one only the flag differs. A trade in active frames
  is a counter-hit for both; a throw's damage never is. A hitbox's optional
  `bounce: { surface: 'wall' | 'ground', vx, vy, max }` rides on the `air` or `falling` stun its
  hit causes; in phase 5 the fighter rebounds when it touches that surface at the end of an
  unfrozen tick (wall: its pushbox at an arena wall; ground: grounded) and the attacker's combo
  has fewer than `max` rebounds off it (`combo.bounces`, per surface): the stun goes on with the
  rebound as its pending velocity (wall `vx` away from that wall, ground `vx` away from the
  attacker) and no landing happens. A wall bounce requires `knockdown`, so it ends down. A
  rebound is not a hit; past `maxAirHits` the fighter still rebounds but is not hit again.
- **Timing.** A command firing on frame F gives the action `{ move, frame: k }` in the state
  after tick `F + k` for `k = 0..T−1` and neutral after tick `F + T`. Movement is locked on
  exactly ticks `F..F+T−1`, and a new move can start on tick `F + T`. An airborne move cut short
  by landing is neutral from the landing tick on.
- **Move selection.** The stance comes from the start-of-tick fighter (not grounded: airborne;
  else the `crouching` flag; else standing). The first move in **move-list order** whose
  `command` fired for that player this tick and whose `stance` matches starts. Command-definition
  order does not matter, nothing is consumed, and moves start only from neutral. Selection never
  looks ahead at movement: a fighter airborne at the start of tick L who lands during L starts
  its airborne move and phase 5 ends it in the same tick, so frame L carries `move-start`,
  `land` and `move-end` `landed` and the state after it is neutral.
- **Movement lock.** `step` derives `locked: [boolean, boolean]` (the action is a move, a throw
  or a stun after phase 3) with combat's `lockedFighters` and passes it in `MovementContext`: this is how
  movement learns that a fighter is not controllable, and neither slice reads or writes the
  other. A locked grounded fighter does not jump or walk, keeps `crouching` and decelerates by
  `groundFriction`; a locked airborne fighter integrates as usual; a locked fighter keeps its
  facing. Walls, max separation and pushbox separation are unchanged.
- **Hit reactions (M2.03).** A fighter hit on tick H reacts to the first hit it took: its move,
  if any, ends (`move-end` `interrupted`) and it enters `hitstun`, or `air` stun when airborne
  (`stun-start`); both fighters' `hitstop` becomes the largest hitstop of the tick's hits. Ticks
  `H + 1 .. H + hitstop` are frozen: `command` events still fire and enter the input buffers,
  and nothing else advances. From the first unfrozen tick `U`, `hitstun` lasts
  exactly `hitstun` unfrozen ticks; on tick `U + hitstun` the fighter is neutral (`stun-end`)
  and may act. Frame advantage on hit is therefore `hitstun − (T − 1 − k)` for a move of `T`
  frames hitting on move frame `k`. An `air` stun lasts until the fighter lands and is followed
  by `LANDING_RECOVERY` (6) frames of `landing` stun. A stunned fighter can be hit again, which
  restarts the reaction.
- **How reactions reach movement.** Like the lock, through `MovementContext` only. `step`
  spreads combat's `reactionMovement(state.combat, state.fighters)` (start-of-tick values) into
  it: `frozen` (hitstop: movement returns the fighters unchanged), `velocity` (on tick `U`, the
  defender's `pushback` as `vx` away from the attacker, or the `launch` for an airborne
  defender; movement applies it in place of its velocity rule on that tick) and `pushed` (the
  fighter is in hitstun or blockstun: what the wall clamp removes from its step moves the other fighter the
  opposite way, so in the corner the attacker is pushed back instead). The pushback distance is
  `v + (v − f) + (v − 2f) + …` for speed `v` and the defender's `groundFriction` `f`.
- **Move motion (M2b.01 #321).** A move's optional `motion` ranges give its fighter a velocity
  on chosen move frames. `step` passes combat's `moveMotion(slice after phase 3, start-of-tick
fighters)` (`vx` × the fighter's facing) as `MovementContext.velocity`, where a stun's
  reaction velocity wins. Movement applies it like a reaction velocity, under its usual walls,
  separation limit and pushbox rules; a grounded fighter given `vy > 0` leaves the ground and
  lands with a `land` event. No motion during hitstop, after the move ends, is cancelled or is
  interrupted; a cancel target's own motion applies. Combat never writes positions.
- **Cross-slice check.** Every move's `command` must be the id of a command definition. The rule
  is one function in `combat` (`unknownMoveCommands`) called by the state schema (path
  `state.combat.<player>.data.moves.<move>.command`) and by the replay schema
  (`replay.options.combat.<player>.moves.<move>.command`).
- **Combat events** (fields under Simulation events): `move-start`, `move-end` (`completed`,
  `cancelled`, `landed`, `interrupted`), `hit`, `block`, `stun-start` (`hitstun`, `blockstun`,
  `air-blockstun`, `air`, `landing`, `falling`, `down`, `wakeup`, `thrown`), `stun-end`, `combo`,
  `combo-end`, `throw`, `throw-tech` and `bounce`. Presentation keys its effects, cues,
  shake and HUD on them; none feeds back into gameplay.
- **Mirror symmetry.** A fight equals its mirror with the players swapped (fighters mirrored,
  combat slices swapped, events mirrored with `player`, `attacker` and `defender` swapped) on
  every tick: `apps/studio/tests/integration-mirror.test.ts` checks a whole scripted fight with
  the move set, the simulation tests each mechanic. Two differences are documented behaviour,
  not asymmetries: the events of one tick are ordered by player index, so the two players'
  same-tick events swap places (compared as a set per tick); and a `contact` x is the floored
  centre of the intersection, so it mirrors to `W − x` only when the intersection's `l + r` is
  even (`W − x − 1` when odd; combat README, Hits).

**Resources (#326).** A fighter's combat data may declare named integer resources (meters,
`{ id, max, start }`); each fighter's amounts live in its `combat` slice entry, keyed by id and
kept in `0..max`, present exactly when its data declares them. Hitboxes gain the attacker an
amount on hit or block, a move on a whiff and the defender's own data on being hit; a move or a
cancel entry can cost an amount, checked in selection and spent on the start tick. No new event:
`move-start`, `hit`, `block` and `move-end` mark the changes, and the HUD reads the amounts from
the snapshot. The only write from outside the inputs is the pure `setResource` operation (the
runner's training method). Which resources a game has and their prices are M4 content.

**Actions out of stun (#339).** A move may declare `fromStun: { hitstun?, blockstun? }`, each
entry `{ cost?, after?, limit? }`: phase 3 then lets it start while its fighter is still in that
stun, on an unfrozen tick, if its command is fired or buffered, its stance fits, the fighter can
pay the entry's cost plus the move's, the stun has run `after` unfrozen ticks (the stun action's
`elapsed`) and the fighter has started it fewer than `limit` times out of that stun kind this
round (the slice's `stunUses`; the round reset clears it, and a free-play session is one round). No other stun kind is
authorable. The start emits `stun-end`, `combo-end` (the move always ends the opponent's combo)
and `move-start`, in that order, and starts throw protection; no new event. A move without the
declaration, and data without one, behave and serialize as before. Whether a game has a burst
or a guard cancel, and its price, is M4 content; the move set's two are placeholders.

**Projectiles (#327).** A move may declare `projectile: { frame, offset, velocity, hitbox,
lifetime, hits?, limit? }`: on that move frame it spawns a projectile, kept in the owner's entry
of the combat slice (`projectiles`, so the slice stays the two-fighter tuple), with an `id` (the
spawn tick, unique per owner), the spawning move, its position, world velocity, facing, age,
remaining hits and an optional `hold`. It flies on its own and is independent of its owner once
released (the owner being hit, thrown or knocked down does not remove it). In phase 6, after its
owner's strikes, it hits or is blocked under the strike rules with the owner as the attacker
(guard, counter-hit, combo, scaling, juggle limit, gains), never its owner and never a fighter in
a throw; it does not touch its owner's action. Its hitstop is not the shared counter: its
defender is held (the stun's `hold`: position, stun countdown, `elapsed`, pending velocity and
move starts wait; movement's per-fighter `held`) and the projectile, if it survives, is held too,
both for the hitbox's `hitstop` unfrozen ticks, while the owner runs. A stun a projectile caused
is never `pushed` (the corner rule moves the owner only for strikes). Opposing projectiles that
overlap each lose the smaller hit count (the clash). New events `projectile-spawn` and
`projectile-remove` (`hit`, `block`, `expired`, `off-screen`, `clash`); a projectile's `hit` and
`block` carry its `id`. Presentation draws a placeholder disc per projectile from the snapshot
(`match-view`).

**Named state (#542).** A fighter's combat data may declare named state of its own: counters
(`{ kind: 'counter', id, min, max, start }`; a flag is a counter `0..1`) and modes
(`{ kind: 'mode', id, values, frames? }`, the first value the default, timed with `frames`). Each
fighter's values live in its `combat` slice entry as one int32 per id (`state`: a counter's
value, a mode's index), present exactly when its data declares them, with the timed modes'
timers beside them (`stateTimers`, only while one runs). They change only through a closed set of
typed effects (`set`, `add`, `enter`, `clear`) authored at three points of the fighter's own
moves (`onStart` on a move, `onHit` and `onBlock` on a hitbox), and when a timed mode's timer
runs out; the timer counts unfrozen ticks only (not during hitstop). Nothing resets the state
implicitly. Each real change is a `state-change` event. A move and a cancel entry read
state and resources through `requires` (#543): a closed set of typed conditions, checked in
phase 3 where `cost` is; `moveAvailability` is the pure query of that selection.

**Match flow (M4.02 #578; round timer M4.03 #579).** Optional: `createInitialState({ match: rules })` adds the `match`
slice, owned by `packages/simulation/src/match.ts`; without it the state has no `match` key,
`step` runs neither match phase and a session is endless free play (health stops at 0 and nothing
else happens). `MatchRules` is `{ roundsToWin, introFrames, roundEndFrames, timerFrames? }`
(positive int32s; `DEFAULT_MATCH_RULES` is 2, 90, 180 and a 99 s timer of 5940; no `timerFrames`
is no time limit). The slice is `{ rules, round, phase, elapsed, wins, timer?, result? }`: the
1-based round, the phase (`intro`, `fight`, `round-end`, `match-end`), the ticks run in it, each
player's round wins, the frames left on the round timer (present exactly when `timerFrames` is)
and, once a player has `roundsToWin` wins, `result: { winner }` (`null`: both reached it on one
drawn round).

- **Phase 0, the match gate.** Outside `fight` the tick's inputs are replaced by neutral frames
  for every later phase, the input history included, so nothing entered outside `fight` reaches
  commands, charges, buffers, the guard or movement (the given inputs are still validated). On
  the first tick of an `intro` it emits `round-start`, on the first tick of a `fight`, `fight`.
- **Phase 7, match**, on the slices after phase 6. In `fight`, the timer (if any) counts down by
  1, hitstop ticks included, and each fighter at 0 health is
  knocked out in player order: `ko`, then combat's `knockOut` (the fighter gets `ko: true` and
  is put down: `falling` in the air, staying `thrown` until the throw releases it, else `down`;
  `stun-start` if its stun kind changed; the opponent's combo ends, `combo-end`). The other
  player wins the round, a double KO is a win for each. With nobody at 0 health and the timer at
  0 the round ends by time-out: `time-up` (no `ko`, `knockOut` is not called), and the larger
  health share wins, compared exactly as the integers `health × opponent's maxHealth`; equal
  shares are a drawn round, a win for each. A KO on the timer's last tick is a KO. Then
  `round-end`, then `match-end` if a player reached `roundsToWin`; the phase becomes `round-end`.
  The timer keeps its value through `round-end` and `match-end` and is back at `timerFrames`
  after the round reset. While a fighter is `ko` its `down`
  never becomes `wakeup` and `refillOnComboEnd` does not refill. Once the round is decided (the
  phase at the start of the tick is `round-end` or `match-end`, after a KO or a time-out alike;
  `step` passes combat a `decided` flag) no strike, throw or projectile connects for either
  fighter and a throw already in progress deals no damage on its damage tick, so a move or
  projectile that arrives after the round is decided does nothing and health holds still until
  the reset. Hits on the KO or time-up tick itself still count. Fighters are not frozen: moves run
  out, projectiles fly and expire, stuns end (#613). `intro` and `round-end` count every tick, hitstop included. On the last `round-end`
  tick the phase becomes `match-end` if the match is decided, else the next round's `intro` with
  the round reset. `match-end` is terminal: the simulation keeps stepping on neutral inputs and
  wins and health never change.
- **Frame table** (I = `introFrames`, E = `roundEndFrames`). Round 1 is in `intro` on ticks
  0..I−1; tick 0 emits `round-start`. Tick I is the first `fight` tick and emits `fight`. A KO on
  tick K emits its events in phase 7 of tick K. Ticks K+1..K+E are `round-end`; the state after
  tick K+E is the next round's `intro` (its `round-start` is on tick K+E+1) or `match-end`.
  With N = `timerFrames` and no KO, the time-out tick K is I+N−1, the N-th `fight` tick.
- **Round reset.** `fighters` is `initialMovement` of the same parameters and arena (start
  positions, facing, no velocity), `combat` is combat's `resetCombat` (`initialCombat` of the
  same data: action, health, hitstop, buffer, combo, `stunUses`, projectiles, named state and
  timers, throw protection, `guarding` and `ko`), `input` is an empty history of the same
  capacity and `commands` the same definitions with every charge counter at its initial value,
  so no motion, charge or buffered command from before the reset can complete after it, whatever
  the phase lengths. Carried, and nothing else: each fighter's `resources`, `wins`, `rng` and
  `frame`.

**Intended (not built).** The extended mechanics are integrated by #328. Overtime and sudden death
are not planned. After a time-out, as after a KO, hits are blocked and the fighters are not
frozen (#613); a full freeze is not planned. (`apps/game` plays matches under
`DEFAULT_MATCH_RULES` since M4.07.)
Character move lists are content (M3); the only move set is the
`./testing` placeholder.

### Time

- Gameplay time is the integer `frame` counter at `TICK_RATE = 60`. Durations in content are
  integer frames.
- The simulation never reads a clock. `createSimulationRunner(options)` converts host-supplied
  elapsed milliseconds into whole ticks (accumulator, catch-up capped at 250 ms) and calls its
  input provider `(frame) => FrameInputs` exactly once per tick.
- Runner semantics: `pause()` stops `advance` (which then never calls the provider) and discards
  accumulated time; `stepOnce()` runs exactly one tick whether paused or not; `resume()`
  continues from the current state; `reset()` rebuilds `createInitialState(options)` (same seed
  and capacity) and keeps the pause flag. The runner exposes no other way to change state.
- `runner.alpha` is the fraction of a tick accumulated but not yet run, in [0, 1) (0 while
  paused). Rendering may interpolate between the snapshot one tick before the current one and
  the current one by `alpha` (implemented, opt-in: `render(state, { previous, alpha })`, placeholder
  fighter x only; the Simulation Lab can toggle it, the game does not enable it). The blend snaps
  to the current snapshot unless the previous one is exactly one frame behind (reset, seek).
  Interpolation is presentation only and never feeds back into the simulation.

### Determinism

- Same initial state + same input sequence ⇒ byte-identical serialized state and identical event
  lists (tested over 3,600 frames, including serialize → restore → continue).
- **Numeric convention:** all gameplay quantities are integers in sub-units
  (`SUBUNITS_PER_UNIT = 100` per world unit); velocities are sub-units per frame, accelerations
  sub-units per frame². Every stored number is an int32 (schemas enforce it); intermediates stay
  within `Number.MAX_SAFE_INTEGER` and the checked helpers throw rather than return an inexact
  value; division and ratio scaling truncate toward zero, so mirrored behavior is identical.
  Acceleration and gravity are integer additions; friction is `decelerate` (clamped at zero) or a
  bounded `scaleRatio`. See [content-conventions.md](content-conventions.md#coordinates-and-units)
  and the `sim-core` README. No vector or fixed-point types.
- **Randomness:** mulberry32 in `sim-core` as pure functions over `{ state }` (the 32-bit word
  stored as a signed int32), seeded through `createInitialState({ seed })`. Every integer seed
  in [0, 2³²−1] is valid, including the default 0; others throw. Golden sequences for seeds 0, 1
  and 2³²−1 are pinned in tests. `nextBelow` draws unbiased bounded integers by rejection. Only
  the `rng` slice owner may draw, and no gameplay does yet. Never `Math.random`.
- Iterate arrays in index order; never let `Map`/`Set` insertion order or object key order decide
  gameplay outcomes unless that order is itself deterministic and documented.
- Simultaneous interactions resolve in a stable documented order (e.g. player index, then entity
  id).

### Input

**Four kinds of input data, kept distinct:**

1. **Device event buffering** — transient key/gamepad state inside presentation-layer device
   adapters (`@mortal-doctrine/input`). Never simulation state. Key presses are latched until
   the next per-tick sample, so a tap shorter than a tick is not lost; gamepads are polled at
   the sample.
2. **Current authoritative input** — the `FrameInputs` passed to `step` for this frame: exactly
   one `InputFrame` per player. The runner's provider is called once per tick with the frame
   about to be processed.
3. **Gameplay input history** — the bounded `input` slice of simulation state, used by gameplay
   interpretation.
4. **Replay recording** — the complete per-tick `FrameInputs` stream, captured outside simulation
   state by `@mortal-doctrine/replay`, whose recorder wraps the runner's input provider. It never
   derives from the bounded history.

**InputFrame.** A non-negative integer bitmask: `LEFT`, `RIGHT`, `UP`, `DOWN` on bits 0–3,
generic buttons `A1`–`A6` on bits 4–9 (no gameplay meaning yet); other bits must be zero, and new
bits are only ever appended. Neutral (idle, absent, disconnected) is `0`. `step` throws, producing
no state, on a missing or extra player entry, `undefined` or an invalid bitmask; it never guesses.

**Raw versus resolved.** Raw frames are stored as captured, including opposing directions;
history and replays keep raw frames. Gameplay direction comes only from `sim-core`'s
`resolveDirection`: left + right → no horizontal direction, up + down → up. No consumer resolves
directions itself. Press, release and hold are derived by comparing consecutive raw frames in
history; chords and motions from sequences of raw frames.

**History.** `{ capacity, history: [p1, p2] }`: raw frames per player, oldest first, appended
before any other phase so later phases already see the current frame. Capacity is set through
`createInitialState({ historyCapacity })` (integer in [1, 600], default 60) and stored in state;
when full, the oldest frame is dropped. Serialization round-trips it exactly and rejects a
history longer than its capacity.

**Command recognition (implemented, `@mortal-doctrine/commands`).** Zod-validated definitions
(motion steps in nine facing-relative directions, optional charge, a press or release trigger
with a chord window, `maxFrames`) are passed once as `createInitialState({ commands })` and
stored in the `commands` slice; both players use the same list. Forward/back follow each
fighter's stored `facing` at the start of the tick (`playerFacing`); the movement phase turns
grounded fighters toward the opponent afterwards, so a turn applies from the next tick. A
definition may not read more history than `historyCapacity`.

**Charges longer than the history.** The `commands` slice keeps per-player, per-definition
charge counters (consecutive held frames and frames since the charge was last complete),
updated from the current frame only, so charge length is not limited by history capacity.

### Simulation events

**Implemented.** `step(state, inputs)` returns `{ state, events }`. Every event extends
`sim-core`'s `SimulationEventEnvelope` (`{ type, frame }`); `simulation` exports the union
`SimulationEvent`. These events exist today (`frame` is the frame being processed, i.e. the
input state's frame):

```ts
type SimulationEvent =
  | {
      readonly type: 'command';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly command: string; // the recognized definition's id
    }
  | { readonly type: 'jump'; readonly frame: number; readonly player: 0 | 1 } // take-off tick
  | { readonly type: 'land'; readonly frame: number; readonly player: 0 | 1 } // landing tick
  | {
      readonly type: 'wall-contact';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly side: 'left' | 'right';
    } // a pushbox edge is at a wall at the end of the tick and was not at its start
  | {
      readonly type: 'move-start';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly move: string; // the move's id
    } // the tick the move's command fired
  | {
      readonly type: 'move-end';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly move: string;
      readonly reason: 'completed' | 'cancelled' | 'landed' | 'interrupted';
    } // the tick after the move's last frame, a cancel, the landing tick of an airborne move, or the hit
  | {
      readonly type: 'hit';
      readonly frame: number;
      readonly attacker: 0 | 1;
      readonly defender: 0 | 1;
      readonly move: string; // the attacker's move id
      readonly damage: number; // the hitbox's damage, not the health lost
      readonly contact: { readonly x: number; readonly y: number }; // integer intersection centre
      readonly counter?: true; // present only on a counter-hit
      readonly projectile?: number; // present only for a projectile's hit: its id
    } // the tick whose resulting boxes first overlap, once per hit group and move instance (or per projectile hit)
  | {
      readonly type: 'block';
      readonly frame: number;
      readonly attacker: 0 | 1;
      readonly defender: 0 | 1;
      readonly move: string;
      readonly damage: number; // the hitbox's chip
      readonly contact: { readonly x: number; readonly y: number };
    } // in place of `hit` when the defender blocks it
  | {
      readonly type: 'stun-start';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly kind:
        | 'hitstun'
        | 'blockstun'
        | 'air-blockstun'
        | 'air'
        | 'landing'
        | 'falling'
        | 'down'
        | 'wakeup';
    } // the hit or block tick (hitstun, blockstun, air-blockstun, air, falling, down on hit), the landing tick (landing; down from falling) or the tick down runs out (wakeup)
  | {
      readonly type: 'stun-end';
      readonly frame: number;
      readonly player: 0 | 1;
    } // the tick control returns; a move may start on it
  | {
      readonly type: 'combo' | 'combo-end';
      readonly frame: number;
      readonly attacker: 0 | 1;
      readonly defender: 0 | 1;
      readonly hits: number;
      readonly damage: number; // scaled, before the health clamp
    } // combo: the attacker's combo grew on this tick; combo-end: right after the defender's stun-end
  | {
      readonly type: 'bounce';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly surface: 'wall' | 'ground';
    } // the tick the fighter rebounds off the surface (phase 5)
  | {
      readonly type: 'projectile-spawn';
      readonly frame: number;
      readonly player: 0 | 1; // the owner
      readonly id: number;
      readonly move: string; // the spawning move
      readonly x: number;
      readonly y: number;
    } // the tick a move on its spawn frame spawns the projectile
  | {
      readonly type: 'projectile-remove';
      readonly frame: number;
      readonly player: 0 | 1; // the owner
      readonly id: number;
      readonly reason: 'hit' | 'block' | 'expired' | 'off-screen' | 'clash';
    } // the tick the projectile is gone
  | {
      readonly type: 'state-change';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly state: string; // the named state's id
      readonly value: number; // the new stored value (a counter's value, a mode's index)
    } // the tick a named state's stored value changed (an effect, or a timed mode running out)
  | {
      readonly type: 'resource-change';
      readonly frame: number;
      readonly player: 0 | 1;
      readonly resource: string; // the resource's id
      readonly amount: number; // as authored, signed: a gain positive, a spend negative
      readonly value: number; // the amount held after it, 0..max (the clamp may absorb a gain)
      readonly cause:
        'cost' | 'cancel-cost' | 'stun-cost' | 'hit' | 'block' | 'being-hit' | 'whiff';
      readonly move?: string; // the player's own move it came from; absent for being-hit
    } // one authored amount the engine applied (combat actions, landing or hits)
  | {
      readonly type: 'round-start' | 'fight';
      readonly frame: number;
      readonly round: number; // from 1
    } // the first tick of a round's intro, and of its fight (match flow, phase 0)
  | {
      readonly type: 'ko';
      readonly frame: number;
      readonly player: 0 | 1; // the fighter knocked out
    } // the tick its health reached 0 during fight (phase 7)
  | {
      readonly type: 'time-up';
      readonly frame: number;
      readonly round: number;
    } // the tick the round timer reached 0 during fight with nobody knocked out (phase 7)
  | {
      readonly type: 'round-end';
      readonly frame: number;
      readonly round: number;
      readonly winner: 0 | 1 | null; // null: a double KO or equal health shares, a win for each
    } // the KO or time-up tick, after the ko or time-up events
  | {
      readonly type: 'match-end';
      readonly frame: number;
      readonly winner: 0 | 1 | null; // null: both players reached roundsToWin on one drawn round
    }; // the deciding round's KO or time-up tick, after its round-end
```

- Discriminated unions on `type`, plain serializable data, stamped with the processed `frame`.
- Returned as an ordered array: by phase in the fixed phase order, then by ascending player
  index, then by emission order. All events of a frame are returned; none are merged or dropped.
  So `command` events come before movement events of the same tick, player 0 before player 1;
  commands within a player in definition list order (the documented command priority; nothing
  is consumed or suppressed), movement events within a player as `jump`, `land`,
  `wall-contact`.
- Match events (only with a `match` slice) frame the others: `round-start` or `fight` (phase 0)
  comes before every other event of its tick; phase 7's come after all of them: per knocked-out
  player in player order `ko`, its `stun-start` if its stun kind changed and the opponent's
  `combo-end` if a combo was live, or `time-up` on a time-out, then `round-end`, then
  `match-end`.
- Combat events come from three phases. Order within a frame: `command` events; combat actions
  by player, within a player `move-end` (`completed`) or `stun-end` (and `combo-end` directly
  after it), then `move-start`; movement
  events; combat landing `bounce`, or `move-end` (`landed`) or `stun-start` (`landing`, or `down`
  then `combo-end`), by player; the projectiles by player, `projectile-remove` (`expired`,
  `off-screen`) then `projectile-spawn`, then the clash's `projectile-remove`s; combat
  hits: every `hit` or `block` by attacker, within an attacker by the data position of each hit
  group's first active box and then its projectiles' in list order, then per fighter that was
  hit or blocked, by player, `move-end` (`interrupted`) and `stun-start`, then `combo` per
  attacker whose combo grew, by player, then the `projectile-remove` (`hit`, `block`) of each
  projectile used up, by owner. `state-change`: in combat actions a player's timer expiries
  come before its other events and each `onStart` change directly after its `move-start`; in
  combat hits they come last, by attacker, then by that attacker's `hit` and `block` order.
  `resource-change`: in combat actions a whiff gain directly after its `move-end`, a start's
  costs directly after its `move-start` and a throw's being-hit gain after its `combo-end`; in
  combat landing the whiff gains last, by player; in combat hits per fighter, by player, after
  every `hit` and `block` and before that fighter's `move-end` and `stun-start`. So
  `land` precedes `move-end` `landed`, `land` or `wall-contact` precedes the `bounce` it causes,
  and a `hit` or
  `block` precedes the `move-end` and `stun-start` it causes.
- The array (and each event) is new and frozen every step. Nothing a consumer does with it can
  affect the simulation: the only inputs to `step` are state and `FrameInputs`.
- The runner's `advance` returns `{ ticks, events }` with events in tick order; `stepOnce`
  returns that tick's events.
- Consumers (effects, audio, camera, replay, UI, and `@mortal-doctrine/analysis`, which folds a
  match's events into its statistics) read the array for the frames they observed.
  There is no global event bus and no subscription from inside the simulation.
- Events are outputs only: they never feed back into gameplay.

## Presentation — Implemented (infrastructure)

`@mortal-doctrine/renderer` creates a PixiJS application, appends its canvas to a host element
and never mutates simulation state. Other presentation packages extend it without editing it:

- **Viewport:** a creation option (`width`, `height`, default 960×540), CSS-scaled to the host
  width; canvas backing store at 1×.
- **View:** a Pixi-free world→screen transform `{ scale, originX, originY }` from y-up sub-units
  to y-down logical pixels. The default framing shows 960 world units across with the ground
  line 80 units above the bottom edge; `setView` is the hook a camera (M1.11) drives.
- **Layers:** ordered named containers (default `background`, `fighters`, `effects`, `overlay`,
  bottom first). A renderable names its layer, is mounted into it via `register` (which returns
  an unregister), receives `{ state, previous, alpha, events, view }` every drawn frame and has
  a `destroy` hook. The placeholder floor and fighters are registered renderables.
- **Textures:** `loadTextureManifest` validates a `schemaVersion: 1` manifest with Zod and loads
  textures through Pixi `Assets` at a per-call resolution (default 2×). Each call returns its own
  handle with a release function; handles on the same URL are counted and share one texture (so
  one resolution), which is unloaded when the last handle is released.
- **Frame loops belong to hosts:** the renderer exposes `onFrame`, `setView` and `render` and
  ships no loop. The Simulation Lab owns its renderer and frame loop in lab-local code (as do the
  Replay, Command and Input Labs); the game and the Integration Lab use `match-view`.

`@mortal-doctrine/skeleton-renderer` is the first such package: a registered renderable that
draws a rig with one sprite per attachment-bearing slot. The caller supplies the pose, facing and
character origin each frame; the renderable evaluates the rig, orders the slots, and places each
texture (id = attachment id) with a Pixi-free transform function. It owns the textures it is
given and releases them on `destroy`.

**Audio (implemented, `@mortal-doctrine/audio`).** A Zod-validated cue registry binds event
`type`s to cues on an SFX, voice or music bus; an injected-`AudioContext` player consumes event
arrays and plays each event identity once (bounded dedupe window), so restores and replays do not
re-trigger sounds. Playback unlocks on the first user gesture. See the package README.

**Camera (implemented, `@mortal-doctrine/camera`).** `createCamera(config).update(state, events)`
returns the `View` a host passes to `setView` before `render`. It frames both fighters
horizontally between configured zoom limits, zooms out (the ground line never moves) so that a
configured headroom above a jumping fighter stays in frame, never shows world x outside the
caller-supplied visual bounds, and adds a decaying shake for configured event types. It advances
by snapshot frame number only (never a clock): the same frame again changes nothing, a backwards
frame or a seek snaps and clears the shake, so equal snapshot and event sequences give equal
views. The game and the Integration Lab drive it through `match-view`. See the package README.

**Arena (implemented, `@mortal-doctrine/arena`).** `parseArena` validates `schemaVersion: 1`
arena presentation data (layers with parallax factors, ground line, visual bounds, images naming
manifest texture ids); `createArenaRenderable` is a registered renderable that draws the layers
back to front in one renderer layer, shifting each horizontally by its factor for the frame's
`View` (Pixi-free rule: `parallaxToScreen`). It owns the textures it is given. Gameplay bounds
stay in `movement`. The first arena content package, `@mortal-doctrine/arena-training-hall`,
holds its rules and presentation data in one definition checked by its tests; the game creates
its match with those rules and draws that arena through `match-view`, loading the textures from
`/content/arena-training-hall/` (ADR 0008). See the package README.

**Effects (implemented, `@mortal-doctrine/effects`).** Zod-validated effect definitions
(`core/<name>` or `<character>/<name>`; placeholder `sprite` or `particles`) and an event-type →
effect mapping drive a renderable in the `effects` layer. It spawns each event identity once, at
the event's fighter in the drawn snapshot (a combat `hit` or `block` at its contact point; `combo`
and `combo-end` spawn nothing), ages effects only by host-supplied display time (`advance`) and
destroys them on expiry; a backwards snapshot frame or `clear()` destroys every effect and forgets
the spawned identities, so a re-simulation after a restore shows each effect once. The game and the
Integration Lab mount it through `match-view`. See the package README.

**Match view (implemented, `@mortal-doctrine/match-view`).** The composition `apps/game` and the
Integration Lab share: `createTickSource` splits a runner advance into per-tick
`{ state, events }`; `createPresenter` feeds the camera and audio every tick, then draws once
through the camera's view; `mountMatchStage` builds the Pixi stage (renderer, arena, two
skeletons, effects) and queues mounts so a teardown and the next build never interleave. It names no rig,
arena, cue or effect: each fighter is a loaded character definition per player
(`loadCharacter`, `sessionOptions`), and the placeholder match is its `./testing` fixture. The
game loads the two characters picked on its select screen (its roster is content data in
`apps/game/src/roster.ts`; only the lazily loaded `apps/game/src/match.ts` imports `match-view`),
uses the production defaults for the camera, effects and audio, and the Training Hall for the
arena. Its combat debug
overlay (`createBoxOverlay`, caller-registered on the `overlay` layer, hidden by default) draws each
fighter's pushbox, hurtboxes and active hitboxes from the snapshot (`combatBoxes`, `pushboxOf`)
through the camera's view; the Integration Lab toggles it. Its combat HUD (`createHud`,
caller-registered on the `overlay` layer, screen space) draws both health bars with a trailing
damage segment and the combo readouts from snapshots and events only, timed by frame numbers
(`hudStep`). See the package README.

The 960×540 viewport and the 2× texture resolution are **defaults, not architectural
constraints**. No code may assume the logical viewport equals the arena width.

## Animation — Intended

Hierarchical 2D skeletons with illustrated attachments; declarative, serializable,
programmatically authorable definitions; keyframes, interpolation, IK, mesh deformation and
swappable attachments; per-character skeletal extensions (extra limbs, wings, summons). Rig and
animation evaluation are presentation-independent (layer 3) so that any gameplay-relevant
transform can be evaluated deterministically; skeletal rendering is a separate presentation
concern (see Layers). Visual animation never determines combat timing; move frame data does.

**Implemented:** rigs and pose evaluation (`rig`); keyframed clips, sampling, blending and the pose
pipeline (`animation`); skeletal rendering of evaluated rigs (`skeleton-renderer`, presentation
layer); two-bone IK, aim and angle-limit constraints as a pose pipeline stage (`animation`); mesh
deformation by linear blend skinning (`animation`), drawn as Pixi meshes by `skeleton-renderer`.

## Studio — Implemented (convention), Intended (labs)

Each lab is a folder `apps/studio/src/labs/<id>/` with a `lab.ts` exporting a typed
`LabDefinition`; discovery is automatic (`import.meta.glob`). Every lab has the stable URL
`/labs/<id>`. The Simulation, Input, Command, Movement, Combat, Replay, Skeleton, Animation, Pose
Constraints, Camera and Arena Labs exist. See [development.md](development.md#adding-a-studio-lab).

## Deferred functionality (explicit non-goals of M0)

Hit resolution (damage, stun, blocking), combos, special moves, skeletal animation, characters,
arenas, effects, audio, AI, menus, settings, persistence, networking, rollback.

Move execution with hitbox and hurtbox data exists since M2.01; hits do not resolve yet.

(The seeded RNG, simulation events, gamepad input, replays, opt-in render interpolation,
movement with jumping and pushbox collision, skeletal animation, the camera, the arena parallax engine (placeholder fixture only) and the effects engine (placeholder effects only) now exist;
see above.)
