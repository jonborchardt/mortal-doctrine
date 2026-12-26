# @mortal-doctrine/analysis

**Layer:** `simulation` · **May depend on:** `combat`, `simulation` (and, in tests, `sim-core`,
`movement`).

Match statistics: one character-independent, pure function family that turns a match's events
(plus the two fighters' combat data) into a plain record of what each player did. The home of
the M5 balance and expression tooling (`docs/roadmap.md`, "M5 backlog"); M5.02 to M5.05 add
modules here. Pure and headless: no clocks, randomness, DOM or Node APIs; it never names a
character, move or state.

**Events only: no per-tick sampling.** Everything comes from the events `step` returns (and the
data); nothing reads a state. Time in neutral, distances and usage profiles are M5.02.

**Non-goals:** a HUD or post-match screen, a Studio lab (it is pure computation), tournaments
(M5.03), per-round player statistics (only the round records below are per round).

## API

| Export                                                                                | What it is                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createMatchStats(data)`                                                              | An accumulator for a session whose fighters have `data` (`[player 0's, player 1's]` `FighterCombatData`): `add(events)` folds in the next events, in the order `step` returned them; `result()` returns the statistics so far as a fresh plain copy. Works on a finished run and on a live one. |
| `matchStats(data, events)`                                                            | The one-call form: `createMatchStats(data)` fed with `events`, its `result()`.                                                                                                                                                                                                                  |
| `MatchStats`                                                                          | `{ players: [PlayerStats, PlayerStats], rounds: RoundStats[] }`.                                                                                                                                                                                                                                |
| `PlayerStats`, `MoveStats`, `ComboStats`, `ResourceStats`, `StateStats`, `RoundStats` | The parts of the result (below).                                                                                                                                                                                                                                                                |
| `checkMatch(options, policies, maxTicks?)` (`./testing`)                              | Plays a session as `playMatch` does (to `match-end` or `maxTicks`), feeds the statistics tick by tick, samples the state every tick and returns `{ state, events, result, violations }`: `violations` lists the broken conservation invariants (below), one line each, empty when they hold.    |

The result is plain JSON data (`JSON.parse(JSON.stringify(result))` equals it) and does not
depend on how the events were batched into `add` calls, nor on the order of the two players'
events within a tick. Keys are pre-seeded from `data`, so they are in data order whatever the
events: moves in move-list order, resources and states in data order.

## The result

Per player (`players[0]`, `players[1]`):

- **`moves`**, per move id (every move of the list, started or not):
  - `starts`, split into `neutral`, `cancel` (by the move cancelled from: one key per move with a
    cancel entry into it) and `stun` (out of a stun through a `fromStun` entry), so that
    `starts = neutral + Σ cancel + stun`.
  - Outcomes, one per instance of a move that could connect (it has hitboxes, a throw or a
    projectile), by priority: `hit` (a strike or projectile hit, or a throw that connected and was
    not teched), else `blocked` (a block, or a teched throw), else `whiffed`; `pending` while not
    yet judged when `result()` is read. A strike is judged when its move ends; a projectile move
    when its move has ended and its projectiles are gone; whatever is under way when the round
    resets is judged then. For a move that could connect `starts = hit + blocked + whiffed +
pending`; the outcomes of other moves stay 0.
  - `damage` (hit damage, its projectiles' included), `chip` (`block` damage) and `counterHits`.
- **`damage`**: hit damage by source, `strike`, `throw` (a hit of a throw move) and `projectile`
  (a hit with a `projectile` id), and `chip` from `block` events.
- **`combos`**: per `combo-end` of the player's combos its `hits`, `damage` and `starter` (the move
  of its first hit) in `list`, their `count` and the `largest` by damage (the first of equals;
  `null` without one). A combo still live when its round resets (a time-out) has no `combo-end`
  and is not listed.
- **`throws`**: `landed` (its throws that connected and were not teched), `techedByOpponent` (its
  throws the opponent teched, both throws of a simultaneous pair included) and `teched` (the
  opponent's throws it teched). One player's `techedByOpponent` is the other's `teched`.
- **`resources`**, per resource: `start` (the data's), `final`, `gained` by source (`hit`,
  `block`, `beingHit`, `whiff`; the authored amounts), `overflow` (gain lost to `max`) and
  `spent` by use: `move` (a move's own `cost`), `cancel` (a cancel entry's `cost`, by the move it
  starts) and `stun` (a `fromStun` entry's `cost`), each by move id, pre-seeded with every move
  that has such a cost on that resource. `start + gained - overflow - spent = final`. Read from
  combat's `resource-change` events, so a resource set outside `step` (`setResource`) is not seen.
- **`states`**, per named state: `changes` (its `state-change` events) and, for a mode, per value
  name its `entries` (changes into it) and `ticks`: the `fight` ticks of ended rounds it held. A
  change on a tick counts that tick for the new value; the round reset returns the default.

Shared, **`rounds`**: one record per ended round, `{ round, end, winner, ticks, damage, health }`.
`end` is `ko`, `double-ko`, `time-up` (a time-out with a winner) or `draw`; `ticks` counts the
round's `fight` ticks, the `fight` event's frame through the `round-end` event's, inclusive (a
timed-out round lasts `timerFrames`); `damage` is each player's damage dealt (hit damage plus
chip) and `health` each player's health at the end: full at `round-start`, less the damage taken,
clamped at 0, and back at `maxHealth` at each `combo-end` against a `refillOnComboEnd` fighter
that is not knocked out. A session without match rules has `rounds: []` and no mode ticks;
everything else still accumulates.

## Conservation (`checkMatch`)

Per round, each player's health at the end equals the state's on the `round-end` tick and, for a
fighter without `refillOnComboEnd`, `max(0, maxHealth - damage dealt to it)`; a timed-out round
lasts `timerFrames`. With match rules, a player's damage plus chip summed over its moves equals
its round damage. Per resource, `start + gained - overflow - spent` equals `final` and the final
state's amount. Per mode, the ticks over its values sum to the rounds' ticks and equal, value by
value, a sample of the state on every `fight` tick of an ended round. Per move, the start and
outcome sums above.

## Limit

A `fromStun` entry with no cost, started on the tick its stun ran out, cannot be told from a
neutral start. The rule: a start is `stun` when the player's `stun-end` came earlier on the tick,
the move has a `fromStun` entry for that stun kind and, when the entry has a cost, its
`stun-cost` `resource-change` is present. A cost-free entry is therefore counted as `stun` on
such a tick even when the stun simply ran out. No roster data has a cost-free entry; the exact
fix is a field on `move-start`.

## Usage

```ts
import { createMatchStats } from '@mortal-doctrine/analysis';

const stats = createMatchStats([state.combat[0].data, state.combat[1].data]);
// Each tick:
const { state: next, events } = step(state, inputs);
stats.add(events);
// At any point:
const { players, rounds } = stats.result();
players[0].moves['some-move']?.whiffed;
```

Consumers today: the Bishop's and the Dervish's playstyle and counterplay tests and
`apps/studio/tests/*-vs-mannequin.test.ts`.
