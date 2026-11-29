# @mortal-doctrine/combat

**Layer:** `simulation` · **May depend on:** `@mortal-doctrine/sim-core`, `zod`
(`@mortal-doctrine/commands` only for the `./testing` fixtures: the fixture command types and its
`mirror` helper).

Deterministic move execution: a command starts a move, the move runs through startup, active and
recovery on exact frames, carries hitboxes and hurtboxes as data, and locks the fighter's
movement while it runs. The package owns the `combat` slice of simulation state (schemas, initial
value, two pure updates, events) and the box query; `@mortal-doctrine/simulation` composes it as
phases 3 and 5 of `step`.

**Non-goals (later M2 tickets):** hit detection, damage and health (#242); stun, hitstop and
pushback (#243); blocking (#244); buffering and cancels (#245); moves that move the fighter;
throws, projectiles, knockdown, meter. No character move lists: move sets are data passed in by
the caller, and the ones here are `./testing` placeholders.

## Data (D1)

Every schema is a Zod `strictObject` (unknown keys are rejected); every number is an int32; all
durations are integer frames.

- **Box** `{ x, y, width, height }`: `x` / `y` are the offsets of the left and bottom edges from
  the fighter origin (bottom centre of the pushbox, +y up), authored facing right; `width` and
  `height` are > 0.
- **Move** `{ id, command, stance, startup, active, recovery, hitboxes, hurtboxes }`. `id` and
  `command` are non-empty; `command` is the id of the command definition that starts the move;
  `stance` is `standing`, `crouching` or `airborne`; `startup ≥ 0`, `active ≥ 1`, `recovery ≥ 0`
  and the total `T = startup + active + recovery` is an int32. Move frames are numbered
  `0..T−1`: startup first, then active, then recovery (`movePhase`).
- `hitboxes` and `hurtboxes` are lists of `{ from, to, boxes }` over move frames, inclusive,
  with `0 ≤ from ≤ to < T`, ascending and non-overlapping within a list. A **hitbox** range lies
  inside the active window `[startup, startup + active − 1]` and has at least one box. A
  **hurtbox** range replaces the default hurtboxes on its frames; an empty `boxes` means the
  fighter has no hurtbox there.
- **Fighter combat data** `{ moves, hurtboxes: { standing, crouching, airborne } }`: the move list
  (ids unique, order is priority) and the default hurtboxes per stance. Omitted from
  `createInitialState`, a fighter gets `DEFAULT_FIGHTER_COMBAT_DATA`: no moves, no hurtboxes.
- **Slice** `combat: [{ data, action }, { data, action }]`. `action` is `{ kind: 'neutral' }` or
  `{ kind: 'move', move, frame }`, where `move` names a move in `data` and `0 ≤ frame < T`.

Invalid data is rejected with the failing path, e.g. `state.combat.0.data.moves.1.startup`.

## Phases and timing (D2)

`step` runs: (1) input history, (2) commands, (3) **combat actions**, (4) movement, (5) **combat
landing**, (6) collect events, then `frame + 1`.

- **Phase 3, `updateCombatActions`**, per fighter in player order, reads the start-of-tick
  fighters and this tick's `command` events. A running move's `frame` goes up by 1; if it reaches
  `T` the action becomes neutral (`move-end`, reason `completed`). Then, if the fighter is
  neutral (also when its move just ended), move selection runs.
- **Phase 5, `updateCombatLanding`**, reads the end-of-tick fighters: a fighter in a move whose
  `stance` is `airborne` and who is grounded becomes neutral (`move-end`, reason `landed`).

So for a command that fires on frame F and a move of `T` frames:

| Tick    | State after the tick                 | Movement locked on the tick | Events on the tick      |
| ------- | ------------------------------------ | --------------------------- | ----------------------- |
| `F − 1` | neutral                              | no                          |                         |
| `F`     | `{ move, frame: 0 }`                 | yes                         | `command`, `move-start` |
| `F + k` | `{ move, frame: k }` (`0 < k < T`)   | yes                         |                         |
| `F + T` | neutral, or frame 0 of the next move | only if a move starts       | `move-end` `completed`  |

The jab fixture (`startup 3, active 2, recovery 4`, `T = 9`) with its command on frame 2:

| Tick (frame)    | 2       | 3       | 4       | 5      | 6      | 7        | 8        | 9        | 10       | 11      |
| --------------- | ------- | ------- | ------- | ------ | ------ | -------- | -------- | -------- | -------- | ------- |
| Move frame      | 0       | 1       | 2       | 3      | 4      | 5        | 6        | 7        | 8        | —       |
| Phase           | startup | startup | startup | active | active | recovery | recovery | recovery | recovery | neutral |
| Hitbox out      | no      | no      | no      | yes    | yes    | no       | no       | no       | no       | no      |
| Movement locked | yes     | yes     | yes     | yes    | yes    | yes      | yes      | yes      | yes      | no      |

`move-start` is on frame 2 and `move-end` `completed` on frame 11. A move with `startup: 0` is
active in the state after the tick its command fires. A new move can start on tick `F + T`, the
tick the previous one ends; that is not a cancel (cancels are #245), and a move therefore costs
exactly `T` ticks.

An airborne move cut short by landing is the one exception: it is neutral from the landing tick
on. An airborne move shorter than the rest of the jump ends in the air with `completed`.

## Move selection (D3)

The stance is taken from the **start-of-tick** fighter: not grounded is `airborne`, else the
`crouching` flag decides between `crouching` and `standing`. The first move **in move-list
order** whose `command` is among the command ids fired for that player this tick and whose
`stance` equals that stance starts. The order of the command definitions does not matter, and
nothing is consumed. Moves start only from neutral: a command that fires during a move starts
nothing.

Consequences worth knowing:

- Pressing down plus a button from standing starts the standing move (the fighter is not
  crouching yet), and the lock then prevents the crouch.
- **Landing tick.** A fighter who is airborne at the start of tick L and lands during tick L
  still starts the airborne move: selection never looks ahead at movement. Phase 5 ends it in
  the same tick. Frame L carries, in order, `command`, `move-start`, `land`, `move-end`
  `landed`; the state after tick L is neutral and grounded; the lock covered tick L only, and an
  airborne lock changes nothing in movement, so the fighter's position is the same as without
  the move. Presentation sees a `move-start` / `move-end` pair with nothing between.

## Movement lock (D4)

`lockedFighters(slice)` is `[boolean, boolean]`: the action is a move. `step` computes it after
phase 3 and passes it to movement as `MovementContext.locked`; combat never writes the `fighters`
slice and movement never reads the `combat` slice. A locked grounded fighter does not jump or
walk, keeps `crouching` as it is and only decelerates by `groundFriction`. A locked airborne
fighter moves exactly as an unlocked one. A locked fighter keeps its facing, also when the
opponent crosses over. Walls, max separation and pushbox separation are unchanged.

## Events (D5)

```ts
{ type: 'move-start', frame, player, move }
{ type: 'move-end', frame, player, move, reason: 'completed' | 'landed' }
```

Frozen, stamped with the processed frame; `move` is the move id. Order within a frame: `command`
events; phase 3 by player, within a player `move-end` then `move-start`; movement events (`jump`,
`land`, `wall-contact`); phase 5 `move-end` `landed` by player. So `land` precedes `move-end`
`landed`, and player 0 precedes player 1 inside each phase.

## Box query (D6)

`combatBoxes(combat, fighters)` returns per fighter `{ hurtboxes, hitboxes }` as world
rectangles `{ x, y, width, height }` with `x` the left and `y` the bottom edge:

- facing `1`: `x = fighter.x + box.x`; facing `-1`: `x = fighter.x − box.x − box.width`;
  `y = fighter.y + box.y`.
- In a move: the hitboxes of the range covering the move frame (none otherwise), and the
  override hurtboxes if a hurtbox range covers the frame, otherwise the default hurtboxes of the
  fighter's current stance.
- Neutral: the default hurtboxes of the current stance and no hitboxes.

The result is exact: coordinates are sums of int32 values, so they are safe integers but may lie
outside int32. Nothing stores them. Pushboxes are not part of this query: use
`pushboxOf(fighter)` from `@mortal-doctrine/movement`. `fighters` is `state.fighters` (only
`x`, `y`, `grounded`, `crouching` and `facing` are read).

## Move/command cross-check (D7)

`unknownMoveCommands([p0, p1], commandIds)` returns, in player then move-list order,
`{ player, move, command }` (the move's index and the unknown id) for every move whose `command`
is not among `commandIds`.
It is the only implementation of that rule and has two reporters:

- `simulation`'s state schema, with the ids of `state.commands.definitions`: path
  `state.combat.<player>.data.moves.<move>.command` from `createInitialState` and
  `deserializeState`.
- `replay`'s schema, with the ids of `options.commands`: path
  `replay.options.combat.<player>.moves.<move>.command` from `deserializeReplay`.

Both messages contain the unknown command id.

## API

| Export                                                                      | Purpose                                                           |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `moveSchema`, `fighterCombatDataSchema`                                     | Zod schemas of the data (D1)                                      |
| `combatSliceSchema`, `CombatSlice`, `CombatAction`                          | The two-fighter slice and the action                              |
| `Move`, `FighterCombatData`, `MovePhase`                                    | Data types                                                        |
| `DEFAULT_FIGHTER_COMBAT_DATA`                                               | No moves, no hurtboxes                                            |
| `initialCombat(data?)`                                                      | Both fighters neutral with their data (default: the default data) |
| `updateCombatActions(slice, { frame, fighters, commands })`                 | Phase 3: advance, complete, select. Pure, `{ slice, events }`     |
| `updateCombatLanding(slice, { frame, fighters })`                           | Phase 5: end airborne moves of grounded fighters. Pure            |
| `lockedFighters(slice)`                                                     | `[boolean, boolean]` for `MovementContext.locked`                 |
| `moveFrames(move)`, `movePhase(move, frame)`                                | `T`; `startup`, `active` or `recovery` for a move frame           |
| `combatBoxes(slice, fighters)`, `WorldBox`, `FighterBoxes`, `CombatFighter` | The box query (D6)                                                |
| `unknownMoveCommands(data, commandIds)`                                     | The cross-check (D7)                                              |
| `CombatEvent`, `MoveStartEvent`, `MoveEndEvent`                             | Event types (D5)                                                  |

`@mortal-doctrine/combat/testing` (tests and labs only): the one-button commands `PUNCH` (A1),
`KICK` (A2), `HEAVY` (A3) and `FIXTURE_COMMANDS`; the moves `JAB` (standing punch, 3 / 2 / 4),
`FLICK` (standing kick, 0 / 3 / 2), `TWO_HIT` (standing heavy, 2 / 5 / 3, two hitbox ranges and
two hurtbox overrides), `SWEEP` (crouching punch, 5 / 3 / 8), `AIR_KICK` (airborne kick,
4 / 6 / 50, always ends by landing), `AIR_JAB` (airborne punch, 2 / 2 / 2) and
`FIXTURE_COMBAT_DATA` holding all six; `COMBAT_SCENARIOS` (one scripted start per move, with the
frame its command fires on) and `COMBAT_LAB_ARENA` for the Combat Lab; `combatCycleScript` (a
240-frame loop per player that starts every move, for long runs); `mirrorBoxes(boxes, width)`.

## Usage

```ts
import { combatBoxes, type FighterCombatData } from '@mortal-doctrine/combat';
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step } from '@mortal-doctrine/simulation';

const data: FighterCombatData = FIXTURE_COMBAT_DATA;
let state = createInitialState({ commands: FIXTURE_COMMANDS, combat: [data, data] });
const { state: next, events } = step(state, [InputBit.A1, 0]);
// events: command "punch", then { type: 'move-start', frame: 0, player: 0, move: 'jab' }
// next.combat[0].action: { kind: 'move', move: 'jab', frame: 0 }
const [p0] = combatBoxes(next.combat, next.fighters); // hurtboxes and (from frame 3) hitboxes
```

Who calls it: `simulation` (`step`, the state schema), `replay` (the options schema), and the
Studio Combat Lab (`/labs/combat`), which draws `combatBoxes` and `pushboxOf` for the fixture
moves.

## Tests

`pnpm --filter @mortal-doctrine/combat test`: frame tables of `movePhase`, both updates, literal
`combatBoxes` rectangles for every frame of `TWO_HIT` in both facings, the cross-check and schema
rejections. Integration through `step` (frame tables, the lock, stance and priority, event
order, symmetry, 3,600-frame determinism with mid-move restore, validation) is in
`packages/simulation/tests/combat.test.ts`; replay coverage in `packages/replay/tests`.
