# @mortal-doctrine/simulation

**Layer:** `simulation` · **May depend on:** `foundation`-layer packages (`sim-core`),
simulation-layer subsystem packages (`commands`, `movement`, `combat`), `zod`.

The authoritative, deterministic, headless game simulation and the composition package: it owns
`SimulationState`, the fixed 60 Hz `step` function, versioned serialization, and a fixed-step
runner for hosts. Shared contracts (time, numeric helpers, `InputFrame`, RNG, event envelope)
come from `@mortal-doctrine/sim-core` and are imported from there, not re-exported here. Also
the reference package for workspace conventions.

**Non-goals:** rendering, input devices, audio, clocks, React, browser or Node APIs, replay
recording, registration or subscription mechanisms. Hosts supply elapsed time and inputs;
presentation reads state and events and never writes them.

## State and phases

`SimulationState` is `{ frame, rng, input, arena, fighters, commands, combat }`, plus `match` for
a session created with match rules (see "Match flow"). Every number is an int32; positions are in sub-units (`SUBUNITS_PER_UNIT = 100` per world unit).

| Slice      | Owner                       | Contents                                                                                                         |
| ---------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `rng`      | `src/rng.ts`                | `{ state }` seeded from options; no gameplay draws yet, so `step` leaves it unchanged                            |
| `input`    | `src/input.ts`              | `{ capacity, history: [p1Frames, p2Frames] }`, raw frames oldest first, FIFO at `capacity`                       |
| `arena`    | `@mortal-doctrine/movement` | `{ width, maxSeparation? }` arena rules from options; read-only during a run                                     |
| `fighters` | `@mortal-doctrine/movement` | Two `{ x, y, vx, vy, grounded, crouching, facing, params }`: kinematics and pushboxes                            |
| `commands` | `@mortal-doctrine/commands` | `{ definitions, charges }`: the command list and per-player charge counters                                      |
| `combat`   | `@mortal-doctrine/combat`   | Two `{ data, action, health, hitstop, buffered, combo }`: data, action, health, freeze, input buffer, live combo |

Each owner exports its Zod schema, initial value and a pure
`(slice, readonlyContext) → { slice, events }` update. `step` calls them in a fixed, explicit
order and then increments `frame`:

0. **Match gate** (only with a `match` slice) — outside `fight` the tick's inputs are replaced
   by neutral frames for every later phase; `round-start` and `fight` are emitted on the first
   tick of their phase (see "Match flow").
1. **Input history** — append this tick's raw frames.
2. **Commands** — recognize the definitions from the history with the stored start-of-tick
   facing (`playerFacing`), emitting `command` in player, then definition order.
3. **Combat actions** — `updateCombatActions` with the start-of-tick fighters and this tick's
   `command` events: each fighter's timed modes count down first, and one that runs out returns
   to its default (`state-change`; named state, `combat` README); running moves advance or complete
   (`move-end` `completed`), stuns count down or end (`stun-end`, then `combo-end` for the
   opponent's combo, refilling health under `refillOnComboEnd`), then a neutral fighter starts the
   first move in its move list whose command fired, or waits in its input buffer, and whose stance
   matches (`move-start`); a fighter inside a cancel window whose condition holds cancels into a
   target instead (`move-end` `cancelled`, then `move-start`). A move that starts applies its
   `onStart` state effects (`state-change` per changed value, after its `move-start`). Other
   commands enter the buffer. A throw's paired sequence advances: its damage frame deals the damage
   (`hit`, `combo`, `combo-end`), its last tick frees the thrower (`move-end` `completed`) and puts
   the defender `down`, and the thrown fighter's throw command inside the tech window breaks it
   (`throw-tech`, both in `blockstun`). A `stun-end` starts the fighter's throw protection. Then the
   **proximity guard**, `updateProximityGuard` with the slice after this phase, the start-of-tick
   fighters and this tick's inputs: a grounded, neutral fighter holding back (without up) with a
   hurtbox inside the proximity box of the opponent's starting or active move is flagged `guarding`
   in the `combat` slice. No events.
4. **Movement** — `updateMovement` (walk, crouch, jump, gravity, landing, walls, max separation,
   pushbox separation, facing; rules in the `movement` README), emitting `jump`, `land` and
   `wall-contact` per player in that order. `step` passes `locked: lockedFighters(combat)`: a
   fighter in a move or stunned does not walk, jump, change crouch or turn. It passes the
   `guarding` flags: a guarding fighter does not walk (friction only). It also spreads
   `reactionMovement(state.combat, state.fighters)` into the context: `frozen` (hitstop),
   `velocity` (pushback, block pushback or launch on the first unfrozen tick after a hit or
   block) and `pushed` (the corner rule). On a throw's last tick it passes
   `place: throwPlacement(state.combat, state.fighters)`: the thrown fighter's `x` relative to
   the thrower, before walls and pushboxes. It passes `held: heldFighters(state.combat)`: a
   fighter held by a projectile's hitstop keeps its position and velocity.
5. **Combat landing** — `updateCombatLanding` with the end-of-tick fighters and, per fighter,
   the wall its pushbox is at (`walls`, from movement's `wallAt` and the arena width): first a
   fighter in `air` or `falling` stun with a pending rebound that touches its surface (a wall,
   or the ground) rebounds within its combo's limit (`bounce`, no landing); then an airborne
   move of a grounded fighter ends (`move-end` `landed`), a fighter in `falling` stun that
   landed goes `down` (`stun-start` `down`, `combo-end`), and a fighter in `air` stun or
   `air-blockstun` that landed enters landing recovery (`stun-start` `landing`). A fighter held
   by a projectile's hitstop is left alone.
   Then the **projectiles**, `updateProjectiles` with the end-of-tick fighters and the arena
   width: each projectile not held moves and ages, and is removed when its lifetime runs out or
   its hitbox is wholly out of the arena (`projectile-remove`); a fighter whose move is on its
   spawn frame spawns one at its position plus the mirrored offset (`projectile-spawn`) unless it
   is at the move's limit; opposing projectiles that overlap clash (`projectile-remove`
   `clash`).
6. **Combat hits** — `updateCombatHits` with the end-of-tick fighters and this tick's validated
   inputs (for the guard): first throws, an active throw box overlapping the hurtbox of a
   grounded, unstunned, unprotected defender that is neutral or in a move connects (`throw`,
   `stun-start` `thrown`) unless its thrower is hit on this tick, and two throws on one tick tech
   each other; otherwise each attacker's active hit groups that have not hit yet in this move
   instance and overlap a defender hurtbox hit (`hit` by attacker), or are blocked (`block`) when
   the defender is grounded, neutral or in blockstun, holds back (away from the attacker) and its
   guard height (`crouching`) stops the hitbox's `level`, or when the defender is airborne,
   neutral or in `air-blockstun`, holds back, has `airBlock` in its data and the move is not
   `airUnblockable`; health drops by the damage, or the
   chip of a block, clamped at 0. Trades apply both hits. A fighter that was hit is stunned
   (`move-end` `interrupted` if it was in a move, then `stun-start`), one that blocked everything
   enters `blockstun` (`air-blockstun` in the air), and both fighters get the largest `hitstop`. A
   hit on a defender in the startup or active frames of its own move is a counter-hit
   (`counter: true` on its `hit`, and the hitbox's `counter` bonus applies). Each unblocked hit
   extends the attacker's combo (damage scaled by its `scaling`, airborne hits capped by
   `maxAirHits`), and an attacker whose combo grew emits `combo`. After each attacker's strikes, its
   projectiles are tested against the opponent's hurtboxes under the same rules (the owner is the
   attacker; the event carries the projectile `id`); one passes through a fighter in a throw. Its
   hit holds only its defender and itself for its hitstop, counted down here on unfrozen ticks,
   never the shared `hitstop`; a stun it causes is never `pushed`. A projectile at 0 hits is removed
   (`projectile-remove` `hit` or `block`). Last, each attacker's groups that hit or were blocked
   apply their `onHit` or `onBlock` state effects to it (`state-change`, after every other event of
   the phase).

7. **Match** (only with a `match` slice) — `updateMatch` on the slices after phase 6: the round
   timer, KO or time-out (`time-up`), round award and `round-end`, `match-end`, the phase count
   and the round reset (see "Match flow").
8. **Collect events** — concatenate in phase order; within a phase by player index, then emission.

During hitstop (the `combat` slice's `hitstop` is above 0 at the start of the tick) phases 1 and
2 run as usual, phases 3 to 5 and the projectiles change nothing (no timed mode counts down) and
phase 6 only counts the hitstop down.

A command that fires on frame F therefore gives move frame `k` in the state after tick `F + k`
and neutral after tick `F + T`; frame tables, move selection and the landing-tick case are in
the `combat` README.

The state schema also checks rules that span slices: the arena against both fighters' pushboxes,
each command definition against the history capacity, and every move's `command` against the
defined command ids (`state.combat.<player>.data.moves.<move>.command: unknown command "…"`).

Adding a subsystem means adding one explicit call in `step` and one slice to the schema.

## API

| Export                                                                                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createInitialState(options?)`, `InitialStateOptions`                                              | `{ seed?, historyCapacity?, commands?, movement?, arena?, combat?, match? }` (`match`: `MatchRules`, default none, which is endless free play with no `match` key in the state) (`combat`: `[p0, p1]` fighter combat data, default no moves and no hurtboxes; throws naming the path for invalid data or a move whose command is not defined) (commands: definitions for both players, default none; throws naming the path or when one needs more history than the capacity) (seed in [0, 2³²−1], default 0; capacity in [1, 600], default 60); `movement`: `[p0, p1]` movement parameters, default `DEFAULT_MOVEMENT_PARAMETERS`; `arena`: rules, default width 96000. Throws naming the failing path for invalid parameters or rules, an arena narrower than both fighters' widest pushboxes, or a `maxSeparation` not above their half-widths. Fighters stand at x 24000 and 72000 by default |
| `step(state, inputs)`, `StepResult`                                                                | Pure: `{ state, events }` one tick later. Throws (no state) unless `inputs` is exactly two valid `InputFrame`s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `playerFacing(state)`                                                                              | `['right' \| 'left', …]`: each fighter's stored `facing`, which the next `step` uses for command recognition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `SimulationEvent`                                                                                  | `CommandEvent` (`@mortal-doctrine/commands`), `MovementEvent` (`@mortal-doctrine/movement`: `jump`, `land`, `wall-contact` with `side`) or `CombatEvent` (`@mortal-doctrine/combat`: `move-start`, `move-end` with `reason`, `hit` and `block` with `attacker`, `defender`, `move`, `damage`, `contact` (and `counter` on a counter-hit `hit`), `stun-start` with `kind`, `stun-end`, `combo` and `combo-end` with `attacker`, `defender`, `hits`, `damage`, `throw`, `throw-tech`, `bounce` with `player` and `surface`, `state-change` with `player`, `state`, `value`) or `MatchEvent` (`round-start` and `fight` with `round`, `ko` with `player`, `time-up` with `round`, `round-end` with `round` and `winner`, `match-end` with `winner`; only with match rules). Events arrays are new and frozen                                                                                         |
| `serializeState` / `deserializeState`, `SCHEMA_VERSION`                                            | JSON `{ schemaVersion: 12, state }`; deserialization throws naming the found/supported version or the failing path, never returning partial state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `simulationStateSchema`, `SimulationState`, `FighterState`                                         | Zod schema and types (`FighterState` is re-exported from `movement`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `createSimulationRunner(options?)`                                                                 | Fixed-step driver: `advance(elapsedMs, provider) → { ticks, events }`, `stepOnce(provider) → events`, `alpha`, `pause`, `resume`, `reset`, `setResource`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `InputProvider`, `AdvanceResult`, `SimulationRunner`                                               | `InputProvider` is `(frame) => FrameInputs`, called once per tick with the frame about to be processed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DEFAULT_HISTORY_CAPACITY`, `MAX_HISTORY_CAPACITY`                                                 | `60`, `600`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `FIGHTER_WIDTH`                                                                                    | `6000` sub-units: the default standing pushbox width (derived from `DEFAULT_MOVEMENT_PARAMETERS`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `characterDefinitionSchema`, `CharacterDefinition`, `CharacterDefinitionData`, `CharacterGameplay` | The character definition's base format (see "Character definition"): the strict Zod schema, its output and input types, and the type of the parsed `gameplay` part.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `parseCharacterDefinition(data)`                                                                   | Validates a definition's gameplay part and returns it parsed: unknown `schemaVersion` first, then the schema, then every move's command. Throws one error listing every problem with its path.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

| `DEFAULT_MATCH_RULES`, `matchRulesSchema`, `MatchRules`, `MatchSlice`, `MatchEvent` (`RoundStartEvent`, `FightEvent`, `KoEvent`, `TimeUpEvent`, `RoundEndEvent`, `MatchEndEvent`) | Match flow (see "Match flow"): the default rules `{ roundsToWin: 2, introFrames: 90, roundEndFrames: 180, timerFrames: 5940 }`, the strict rules schema (three positive int32s and an optional positive int32 `timerFrames`), and the slice and event types |

Runner: paused `advance` returns `{ ticks: 0, events: [] }` without calling the provider;
catch-up is capped at 250 ms; `stepOnce` runs one tick regardless of pause; `reset()` rebuilds
`createInitialState(options)` and keeps the pause flag. `setResource(player, id, amount)` is a
training tool (#326): between ticks it replaces the state with the combat package's pure
`setResource` applied to it (clamped to `0..max`; it throws for an undeclared resource or a
non-integer amount), so a session with a set no longer replays from its inputs alone. `alpha`
is the fraction of a tick accumulated but not yet run, in [0, 1) (0 initially, while paused and
after `reset`); renderers may use it to interpolate between snapshots. Reading it never affects
state.

`@mortal-doctrine/simulation/testing` exports fixtures for tests, benchmarks and labs: `held`
(ORs `InputBit`s into a frame), `IDLE`, `P1_RIGHT`, `P1_LEFT`, `SEEDED_OPTIONS` (non-default
seed and capacity 8), `SHORT_MATCH_RULES` (best of three, 5 ticks of intro, 7 of round end) and
`MATCH_ARENA` (width 40000, fighters 7000 apart: in reach of the combat fixtures' strikes and
throw from the first `fight` tick), `walkCycleScript` (an `InputProvider`, left/right only, that produces wall
contacts and opposing directions), `runFrames(state, script, count) → { state, events }` and
`GAMEPLAY_CHARACTER` (a gameplay-only character definition, `id` `placeholder`: nine of the
combat fixtures' move-set pieces on `moveSetFighter`, their commands after the generic ones, and
the default movement parameters; engine test data, not a character package's).

It also holds the character test helpers, character-independent: each character passes its own
start inputs (`Readonly<Record<moveId, InputFrame[]>>`, facing right), move list and start
states.

| Export                                                                   | Meaning                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Policy`                                                                 | `(state, player) => InputFrame`: one player's input for the tick about to run, read from the state before it.                                                                                                                                                                                                                      |
| `Frames`, `from(start, frames)`, `hold(first, last, input)`              | Frames by tick, written facing right.                                                                                                                                                                                                                                                                                              |
| `scripted(...frames)`, `idle`, `guardFrom(first, crouch?)`               | Policies: the frames by tick (mirrored for player 1), nothing, a guard held from a tick on.                                                                                                                                                                                                                                        |
| `run(state, p0, p1, ticks)`, `Run`, `starts(events, player?)`            | Steps `ticks` ticks asking each policy; the state after each tick and every event. The move ids a player started.                                                                                                                                                                                                                  |
| `playMatch(options, policies, maxTicks?)`, `MatchRun`                    | Plays a session with match rules to `match-end`; the last state and every event. Pass fresh policies.                                                                                                                                                                                                                              |
| `route(steps, { start, moves, after })`                                  | Player 0's route: each step as soon as it can start out of the one before (an open cancel entry in `moveAvailability`, or a link in the last 3 frames); a step that does not start ends it, then `after` plays. `reached()` counts the steps that started.                                                                         |
| `measuringRun`, `measure(id, options)`, `measureAll(options)`            | A move's frame data from scripted runs. `FrameDataOptions`: the moves, start inputs, `startState(id, { far, meter })`, the air moves' press ticks, the move the guard cancels start out of, and optional Reference texts for a projectile and for a mid that passes over a crouch. Advantage reads the defender's last `stun-end`. |
| `HEADER`, `cells(row)`, `frameDataTable(rows)`                           | The frame-data table as Markdown.                                                                                                                                                                                                                                                                                                  |
| `compareFrameDataTable(readme, rows)`                                    | The table between a README's `frame-data` markers against the measured rows: both as cells, whether they match, and the table to paste. The caller reads the README.                                                                                                                                                               |
| `play(inputs, from)`, `mirrorOf(event, width)`, `mirrorCombat`, `sorted` | Recorded inputs stepped from a state; an event and a combat entry as the mirrored match (sides swapped) has them; a tick's events in a canonical order.                                                                                                                                                                            |
| `coreMoves(report)`                                                      | The moves that make up 80% of a report's `starts`, most started first (ties by id).                                                                                                                                                                                                                                                |

## Match flow

Optional (M4.02, #578; the round timer M4.03, #579). `createInitialState({ match: rules })` adds the `match` slice; without
`match` the state has no `match` key, `step` runs neither match phase, no match event is emitted
and the session is endless free play, exactly as before match flow existed.

`MatchRules` is `{ roundsToWin, introFrames, roundEndFrames, timerFrames? }`: positive int32s, no
other key. `timerFrames` is the round timer in `fight` ticks; without it a round has no time
limit. `DEFAULT_MATCH_RULES` is `{ roundsToWin: 2, introFrames: 90, roundEndFrames: 180,
timerFrames: 5940 }` (best of three, 1.5 s and 3 s at 60 Hz, a 99 s timer). Invalid rules throw
naming `state.match.rules.<field>`.

The slice (`src/match.ts`) is `{ rules, round, phase, elapsed, wins, timer?, roundWinner?, result? }`:

| Field         | Meaning                                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules`       | The session's rules, unchanged during a run.                                                                                                                                                                        |
| `round`       | The current round, from 1.                                                                                                                                                                                          |
| `phase`       | `intro`, `fight`, `round-end` or `match-end`.                                                                                                                                                                       |
| `elapsed`     | Ticks run in `phase` so far (0 in `match-end`); every tick counts, hitstop included.                                                                                                                                |
| `wins`        | `[player 0, player 1]` round wins; a double KO or a drawn time-out is a win for each.                                                                                                                               |
| `timer`       | Present exactly when `rules.timerFrames` is: frames left in the round's `fight`, `0..timerFrames`.                                                                                                                  |
| `roundWinner` | Present exactly in `round-end` and `match-end`: the `winner` of the tick's `round-end` event (`null`: a double KO or a drawn time-out), set on the KO or time-up tick and dropped by the round reset (M4.04, #580). |
| `result`      | Present once a player has `roundsToWin` wins: `{ winner }`, `null` when both reached it on one tick.                                                                                                                |

Frame table, with I = `introFrames` and E = `roundEndFrames`:

| Tick       | Phase the tick runs in | What happens                                                                                    |
| ---------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| 0          | `intro`                | `round-start { round: 1 }`; inputs are ignored on 0..I−1                                        |
| I          | `fight`                | `fight { round: 1 }`; inputs count from this tick                                               |
| K          | `fight`                | a fighter's health reaches 0: `ko`, `round-end`, and `match-end` if the match is decided        |
| K+1 .. K+E | `round-end`            | inputs are ignored; the state after tick K+E is the next round's `intro`, reset, or `match-end` |
| K+E+1      | `intro`                | `round-start { round: 2 }`                                                                      |

With N = `timerFrames`, `timer` is N through `intro`, N−k after the k-th `fight` tick (tick
I+k−1, hitstop ticks included) and keeps its value through `round-end` and `match-end` (a HUD can
show the stopped time); the round reset sets it back to N. With no KO, tick I+N−1 (the N-th
`fight` tick) is the time-out tick K: `time-up { round }`, `round-end`, and `match-end` if the
match is decided. Seconds are for display only, as `ceil(timer / 60)`.

- **Outside `fight`** (`intro`, `round-end`, `match-end`) phase 0 replaces both inputs with
  neutral frames for every later phase, the input history included: no command, charge, buffer
  entry, guard, walk or jump comes from them, and the result equals a step with `[0, 0]`. The
  inputs are still validated. A fighter already in a move, a jump or a projectile's flight goes
  on.
- **KO** (phase 7, `fight` only). Each fighter at 0 health, in player order: `ko { player }`,
  then combat's `knockOut`: the fighter gets `ko: true` and goes `falling` in the air (landing
  into `down`), stays `thrown` until the throw's release puts it down, or else goes `down`
  (`stun-start` if its stun kind changed), and the opponent's combo on it ends (`combo-end`).
  The other player wins the round. Then `round-end { round, winner }` (`winner: null` for a
  double KO, a win for each) and, if a player reached `roundsToWin`, `match-end { winner }`
  (`null` if both did). While a fighter is `ko`, its `down` never becomes `wakeup` and
  `refillOnComboEnd` does not refill. Nothing connects once the round is decided (below), so a
  projectile that arrives after the KO does nothing.
- **Decided round** (#613). From the tick after a KO or a time-out (the phase at the start of the
  tick is `round-end` or `match-end`) `step` passes combat `decided`: no strike, throw or
  projectile connects for either fighter (no `hit`, `block` or `throw`), and a throw already in
  progress deals no damage on its damage tick (no `hit`, `combo`, `combo-end`, health change or
  `gainOnBeingHit`; the sequence and the release still run). Hits on the KO or time-up tick
  itself still count. Fighters are not frozen: moves run out, projectiles fly and expire, stuns
  end. Free play (no `match` slice) never sets it.
- **Time-out** (phase 7, `fight` only, with a timer). The timer counts down by 1 on every `fight`
  tick. When it reaches 0 and no fighter is at 0 health on that tick, the round ends:
  `time-up { round }` (no `ko`, nobody is knocked out), then `round-end` and `match-end` as for a
  KO. The fighter with the larger health share wins, compared exactly as the integers `health ×
opponent's maxHealth`; equal shares are a drawn round (`winner: null`, a win for each, like a
  double KO). A KO on the tick the timer reaches 0 is a KO: `ko`, no `time-up`. After a time-out
  no fighter is `ko`, but the round is decided: a move or projectile still in flight connects
  with nothing, so health holds from the time-up tick to the reset. The wins, result and
  `roundWinner` are fixed on the time-out tick; a HUD reads the round's winner from
  `roundWinner`, never from health.
- **Round reset** (the last `round-end` tick of an undecided match). Reset to the values of a
  fresh `createInitialState` of the same options: both fighters' position, velocity, facing and
  stance (`initialMovement`), the whole combat entry but the resources (`resetCombat`: action,
  health, hitstop, buffer, combo, `stunUses`, projectiles, named state and timers, throw
  protection, `guarding`, `ko`), the input history (emptied) and the command charge counters. So
  no motion, charge or buffered command from before the reset completes after it, whatever the
  phase lengths. Carried, and nothing else: each fighter's `resources`, `wins`, `rng` and `frame`
  (and the definitions, data, parameters, arena and rules, which never change).
- **`match-end`** is terminal: `step` keeps running on neutral inputs, and `wins`, `result` and
  both fighters' health never change. A host starts another match with a new state.

Not here: overtime or sudden death, freezing the fighters once a round is decided, a HUD or
announcements (they read these events and the slice), slow motion, pause, and match rules in
`apps/game`.

## Character definition

A character definition is the one value a character package exports. This package owns its base
format and validates the gameplay part, so simulation-layer code can take a fighter's gameplay
data without importing rig, clip or presentation code. `@mortal-doctrine/match-view` extends the
schema with the presentation part and loads the whole definition (its README, "Character
definition").

| Field               | Meaning                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `schemaVersion`     | The integer `1`.                                                                             |
| `id`                | The character id, kebab-case (`docs/content-conventions.md`, Identifiers).                   |
| `name`              | The display name, not empty.                                                                 |
| `gameplay.combat`   | The fighter's combat data (`fighterCombatDataSchema`, `@mortal-doctrine/combat`).            |
| `gameplay.commands` | The command definitions its moves name, in priority order (`commandListSchema`, `commands`). |
| `gameplay.movement` | Its movement parameters (`movementParametersSchema`, `@mortal-doctrine/movement`).           |
| `presentation`      | Optional and not inspected here (`unknown`); `match-view` requires and validates it.         |

The schema is strict at the top level and in `gameplay`: an unknown key is an error. There is no
manifest field: the asset manifest location is derived from `id` (`match-view` README).

`parseCharacterDefinition(data)` checks, in this order:

1. `schemaVersion` is `1`, before the schema runs:
   `Unsupported character schemaVersion 2; supported: 1`.
2. The schema. Every issue is listed with its path:
   `Invalid character definition: character.id: id "Monk_One" must be kebab-case; ...`.
3. Every move's `command` is the id of one of `gameplay.commands` (the combat package's
   `unknownMoveCommands`): `character.gameplay.combat.moves.2.command: unknown command "x"`.

The gameplay part feeds `createInitialState`. Both players share one command list
(`InitialStateOptions.commands`). For a match of two different characters, `sessionOptions` in
`@mortal-doctrine/match-view` merges the two lists by id: player 0's commands in its order, then
player 1's commands with new ids in its order; one id defined differently throws. A caller that
builds its own list must follow the same rule.

```ts
const { gameplay } = parseCharacterDefinition(definition);
const state = createInitialState({
  commands: gameplay.commands,
  movement: [gameplay.movement, gameplay.movement],
  combat: [gameplay.combat, gameplay.combat],
});
```

## Usage

```ts
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, serializeState, step } from '@mortal-doctrine/simulation';
import { runFrames, walkCycleScript } from '@mortal-doctrine/simulation/testing';

const { state, events } = step(createInitialState({ seed: 7 }), [InputBit.RIGHT, 0]);
const later = runFrames(createInitialState(), walkCycleScript, 600);
const saved = serializeState(later.state);
```

In a host loop:

```ts
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';

const runner = createSimulationRunner({ seed: 7 });
const p1 = createInputCapture(DEFAULT_PLAYER_BINDINGS[0]);
const p2 = createInputCapture(DEFAULT_PLAYER_BINDINGS[1]);
onDisplayFrame((elapsedMs) => {
  const { events } = runner.advance(elapsedMs, () => [p1.sample(), p2.sample()]);
  renderer.render(runner.state);
});
// on teardown: p1.dispose(); p2.dispose();
```

## Tests

`tests/character.test.ts` covers the character definition's gameplay part with simulation-layer
imports only: the fixture's parse is stable over a JSON round trip, a session built from its
gameplay part runs a scripted brawl to the same states and events as one built from hand-built
options, and the unknown command, unknown version, invalid id and unknown key rejections with
their paths.

`tests/match.test.ts` covers match flow through `step`: the frame tables of every phase with
non-default rules, the KO tick, inputs outside `fight` against a neutral run, the round reset
field by field against a fresh state, double KOs, the terminal `match-end`, the edge cases (KO
during hitstop, by a throw, in the air and inside a combo, a projectile arriving after the KO,
a motion, a charge and a buffered command entered before the reset), the events and their order,
mirror symmetry, determinism, restore on every tick of every phase, free play without a `match`
key and the version-11 rejection, the round timer: its frame table, hitstop, the time-out
winner by health share (exact near 2³¹−1), a KO on the last tick, no timer, the events, determinism
and restore, and `roundWinner`: equal to every `round-end` event's winner (KO, double KO, time-out
win, drawn time-out, the deciding round) on every `round-end` and `match-end` tick and absent
otherwise, unchanged by a strike still running in `round-end` after a time-out, replay and restore
on every tick, and its schema rule, and the decided round (#613): after a time-out no strike,
projectile (in `round-end` and in `match-end`) or throw connects, a throw in progress deals no
damage and still releases, health holds until the reset or `match-end`, a hit on the time-up
tick still counts, with replay and restore on every tick.

`pnpm --filter @mortal-doctrine/simulation test` · `... bench`. Covers step input validation,
command recognition through `step` (order, facing, restore mid-charge, 600-frame determinism),
int32 state, input history, event order and immutability, determinism (3,600 frames, mid-run
restore, no input mutation), serialization rejection and the runner. `tests/movement.test.ts`
covers movement through `step`: facing, walls and pushboxes on every frame of long runs, named
corner and cross-up cases, max separation, event order, mirror symmetry for both parameter
sets, 3,600-frame determinism with mid-air restore, and option/state validation.
`tests/combat.test.ts` covers combat through `step`: frame tables per fixture move, the movement
lock, stance and move-list priority, event order including the landing tick, mirror symmetry,
3,600-frame determinism with mid-move restore, and combat data validation.
`tests/hits.test.ts` covers hits through `step`: the first hit tick at the overlap boundary
(±1 sub-unit), hit-once and two-hit frame tables, whiffs and the lab scenarios, event order,
trade mirror symmetry, 3,600-frame determinism of a hitting script with health clamped at 0, and
restore between two hits. `tests/blocking.test.ts` covers blocking through `step`: the blockstun
frame table, measured block advantage for four fixture moves, a blocked two-hit, block pushback
mid-screen and in the corner, mirror symmetry, 3,600-frame determinism of `combatBlockScript`,
restore mid-blockstun and validation. `tests/proximity-guard.test.ts` covers the proximity
guard through `step` (the 1 sub-unit box boundary, friction instead of a stop, the frames the
box projects on, up-back, down-back, forward, the block that follows, the state round trip and
the version-1 rejection) and `tests/air-block.test.ts` air blocking (the switch off and on, the
air blockstun frame table, a second block, the wall, landing inside it, the air-unblockable
move). `tests/knockdown.test.ts` covers knockdown, wake-up and launchers through `step` (each
transition with its ticks and events, invulnerability while down, the reversal table, a juggle
ending in a knockdown, the sweep and launcher frame tables, mirror symmetry, restore on every
tick, the version-2 rejection). `tests/throw.test.ts` covers throws through `step` (connect,
whiff, each protection rule and its boundary, the forward and back throw frame tables, the
corner, the tech window and pushback tables, simultaneous throws, strike versus throw, mirror
symmetry, restore on every tick, the version-3 rejection). `tests/counter-hit.test.ts` and
`tests/bounce.test.ts` cover counter-hits and wall and ground bounces through `step` (the
counter bonus, a strike beating a throw, a trade; the wall bounce away from the corner and at
it, both surfaces in one combo, the juggle limit, the phase-5 event order, the state round trip,
mirror symmetry, restore on every tick, the version-4 rejection). `tests/stun-actions.test.ts`
covers moves that start out of hitstun and blockstun through `step` (the move set's burst and
guard cancel, a hit on the start tick, the counterplay of each, a session with `after` and
`limit` under restore on every tick, the version-6 rejection). `tests/projectiles.test.ts`
covers projectiles through `step` (the fireball's spawn, flight and each removal, the limit, the
hit rules, the defender hold, the corner, the clash, the owner hit or thrown, the round trip,
the version-7 rejection and restore on every tick). `tests/conditions.test.ts` covers typed
conditions through `step` (the fixture fighter's frame tables, `moveAvailability` against every
tick of a long run, mirror symmetry, restore on every tick). `tests/buffer-cancels.test.ts`,
`tests/combo.test.ts` and `tests/move-set.test.ts` cover buffering and cancels, combos and the
move-set pieces the same way (combat README, Tests). Each test file builds its own fighter from
the pieces its inputs reach (`moveSetFighter`, `moveSetCommands`). The whole system with the move set (soak,
player-swapped mirror of a whole fight, replay with the HUD) is tested in
`apps/studio/tests/integration-*`. `tests/step.bench.ts` (`pnpm bench`) times 3,600 frames of the
walk cycle and 3,600 frames of a move-set fight (`combatBlockScript`: hits, blocks, combos); figures
in [development.md](../../docs/development.md#m2-integration-2026-11-29-combat-sandbox).
