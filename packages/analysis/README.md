# @mortal-doctrine/analysis

**Layer:** `simulation` · **May depend on:** `combat`, `replay`, `simulation` (and, in tests,
`sim-core`, `movement`).

Match statistics: one character-independent, pure function family that turns a match's events
(plus the two fighters' combat data) into a plain record of what each player did; and, on top of
them, usage profiles and the distance between two of them (below, "Usage profiles"). The home of
the M5 balance and expression tooling (`docs/roadmap.md`, "M5 backlog"); M5.03 to M5.05 add
modules here. Pure and headless: no clocks, randomness, DOM or Node APIs; it never names a
character, move or state.

**Events only: no per-tick sampling.** Everything comes from the events `step` returns (and the
data); nothing reads a state. Time in neutral and positions (spacing, time airborne) are not
measured.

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
  change on a tick counts that tick for the new value; the round reset returns the default. For
  a counter, `up` and `down`: its changes to a higher and to a lower value than it held
  (`changes = up + down`); the round reset returns its `start` with no event and is not a change.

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

## Usage profiles

How differently two players, or two scripted plans, used a character. It finds differences; it
does not say which play is better, and no number here is a verdict on a fighter.

| Export                                                 | What it is                                                                                                                                                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usageProfile(stats, player)`                          | `player`'s `UsageProfile` from a `MatchStats`.                                                                                                                                                     |
| `mergeProfiles(profiles)`                              | The profile of several matches together (below).                                                                                                                                                   |
| `profileDistance(a, b)`                                | `{ moves, damage, resources, states, combined }`: per component a number from 0 (the same shares) to 1 (nothing in common), and their mean.                                                        |
| `profileDiversity(profiles)`                           | `{ mean, closest }` of a set of profiles of one character: the mean combined distance over every pair, and the most similar pair, `{ pair: [i, j], distance }` by index (the first of equals).     |
| `replayProfiles(replay)`                               | Plays a `Replay` (`@mortal-doctrine/replay`) to its end with `createReplayPlayer`, folds every tick's events and returns `[player 0's, player 1's]` profile. Throws on a desync, naming its frame. |
| `PLAYSTYLE_DISTANCE_THRESHOLD`, `SIDE_TOLERANCE`       | The two documented constants (below).                                                                                                                                                              |
| `UsageProfile`, `Distribution`, `ProfileDistance`, ... | The plain JSON data these take and return.                                                                                                                                                         |

A `Distribution` is `{ total, shares }`: `shares` by key sum to 1, keys with a zero share are
omitted, and it is empty (`total` 0, no shares) when there was nothing to share out; `total` is
what was shared out. A `UsageProfile` has `ticks` (the `fight` ticks of its ended rounds) and four
components, each one or more distributions, with keys in the statistics' (data) order:

1. **`moves`**: move starts by move id.
2. **`damage`**: two distributions, `source` (hit damage by `strike`, `throw`, `projectile`, and
   `chip`) and `move` (damage plus chip by move id).
3. **`resources`**: per resource, the amount spent by use and move id: `move:<id>` (a move's own
   cost), `cancel:<id>` (a cancel entry's, by the move it starts) and `stun:<id>` (a `fromStun`
   entry's).
4. **`states`**: per mode, its `fight` ticks by value name; per counter, its changes `up` and
   `down`.

**Distance.** The distance of two distributions is their total variation distance: half the sum
of the absolute differences of their shares, a key missing on one side counting as 0. It is
bounded, symmetric, needs no smoothing for a move one side never used, and reads as "the share of
play that differs". Two empty distributions are at 0; an empty one against one that is not is at
1 (one player spent a resource and the other never did). A component's distance is the mean over
its distributions (a resource or state only one profile has is that distribution against an empty
one; a component with no distribution at all is 0), and `combined` is the mean of the four
components, so a character without resources or named state contributes 0 for that component.

**Merging.** `mergeProfiles` weights each distribution by its own `total` (starts, damage, amount
spent, mode ticks, counter changes) and adds up `ticks`. That is exactly the profile of the
matches' summed statistics, and it weights mode time by the ticks played.

### Measured distances

The scripted plans of the two roster fighters, each pair in one full match (default rules) from
each side, and each plan in its own match against the mannequin (player 1; the mannequin walks in
and presses its light and heavy). Measured on 2026-12-26 by the tests named in "Usage" below,
which log these numbers on every run; rounded to four decimals here.

| Pair                  | Run                              | `moves` | `damage` | `resources` | `states` | `combined` |
| --------------------- | -------------------------------- | ------- | -------- | ----------- | -------- | ---------- |
| Pulpit and Mission    | Pulpit as player 1, one match    | 0.8473  | 0.4531   | 1.0000      | 0.8848   | 0.7963     |
| Pulpit and Mission    | Mission as player 1, one match   | 0.8473  | 0.4531   | 1.0000      | 0.8848   | 0.7963     |
| Pulpit and Mission    | each against the mannequin       | 0.7657  | 0.4385   | 1.0000      | 0.8058   | 0.7525     |
| Caravan and Whirlwind | Caravan as player 1, one match   | 1.0000  | 0.6060   | 1.0000      | 0.1706   | 0.6941     |
| Caravan and Whirlwind | Whirlwind as player 1, one match | 1.0000  | 0.6060   | 1.0000      | 0.1706   | 0.6941     |
| Caravan and Whirlwind | each against the mannequin       | 1.0000  | 0.5000   | 1.0000      | 0.2730   | 0.6932     |

Reading them: the two side orders of a pair are equal because the mirrored match is exactly the
same match (below). Caravan and Whirlwind start no move in common (the first two rows log
0.9999999999999999, a rounding of 1). `resources` is 1 for both pairs because each plan spends
its `meter` on uses the other never pays for.

**`PLAYSTYLE_DISTANCE_THRESHOLD` = 0.7.** The move-start distance from which two plans count as
meaningfully different playstyles. The smallest move-start distance in the table is 0.7657,
rounded down to one decimal: the plans that were designed as two playstyles pass, and the bar is
not above what they show. It is a heuristic set from this measurement, never tuned to make a pair
pass; a pair below it is a finding for a person to look at.

**`SIDE_TOLERANCE` = 0.01.** The combined distance below which two profiles of one plan played
from opposite sides count as the same play. Measured: the fixture plans of
`tests/profile.test.ts` (asserted there) and all four roster plans (compared once by hand when
the constant was set, 2026-12-26; the equal side orders in the table show the same), each plan
from both sides, are at exactly 0 in every component: the simulation is side-symmetric. The tolerance therefore only has to sit
above floating-point noise (about 1e-15) and far below the threshold; 0.01 is one start in a
hundred.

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

Comparing two players:

```ts
import { profileDistance, replayProfiles, usageProfile } from '@mortal-doctrine/analysis';

const result = stats.result();
profileDistance(usageProfile(result, 0), usageProfile(result, 1)).moves;
// Two recorded players of one character:
profileDistance(replayProfiles(replayA)[0], replayProfiles(replayB)[0]).combined;
```

Consumers today: the Bishop's and the Dervish's playstyle and counterplay tests and
`apps/studio/tests/*-vs-mannequin.test.ts`. The playstyle and `*-vs-mannequin` tests assert that
their two plans' move-start distance is at least `PLAYSTYLE_DISTANCE_THRESHOLD` and log the
distances and the threshold (`--silent=false`; the commands are in `docs/development.md`, "Usage
profiles and playstyle distance").
