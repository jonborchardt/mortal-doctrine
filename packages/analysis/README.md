# @mortal-doctrine/analysis

**Layer:** `simulation` · **May depend on:** `combat`, `replay`, `sim-core`, `simulation` (and, in
tests, `movement`).

Match statistics: one character-independent, pure function family that turns a match's events
(plus the two fighters' combat data) into a plain record of what each player did; and, on top of
them, usage profiles and the distance between two of them (below, "Usage profiles"), and a
seeded model of human error for scripted policies with a tournament and its findings report
(below, "Human error and the tournament"), the matchup matrix (below, "The matchup matrix") and
the combo explorer (below, "The combo explorer"). The home of the M5 balance and expression
tooling (`docs/roadmap.md`, "M5 backlog"). Pure and headless: no
clocks, DOM or Node APIs, and no randomness but the error model's own seeded generator; it never
names a character, move or state.

**Events only: no per-tick sampling.** Everything comes from the events `step` returns (and the
data); nothing reads a state. Time in neutral and positions (spacing, time airborne) are not
measured.

**Non-goals:** a HUD or post-match screen, a Studio lab (it is pure computation), an AI opponent
(the plans are test fixtures; AI is M6) and its search or learning, per-round player statistics (only
the round records below are per round).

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

## Human error and the tournament

Scripted plans never err, so one match between two of them says little (#619, #634). M5.03 adds
a seeded model of human error for such policies, a tournament of every plan against every plan,
and a report that says where to look. **Tools find problems; they do not prove depth**: every
flag is a finding for a person, with the matches to replay it, and none is a verdict on balance.

| Export                                                                                      | What it is                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Policy`                                                                                    | `(state, player) => InputFrame`: one player's input for the tick about to run. Declared here (it is structurally the `Policy` of `simulation/testing`), so no production module imports a `./testing` entry.                                       |
| `Perception`, `SeenOpponent`                                                                | What a policy reads its opponent and issues its sequences through: `opponent(state, player)` returns the opponent's `{ fighter, combat }` as the policy sees it; `drops()` says whether the sequence just answered is dropped.                     |
| `createPerception(error, seed)`                                                             | A perception that errs as `error` (`ErrorModel`: `name`, `reactionFrames`, `dropRate`) says, its drops drawn from its own generator seeded with `seed` (`sim-core`'s RNG functions; never the match's `rng`).                                      |
| `ERROR_PRESETS`                                                                             | `perfect` (0 frames, 0), `strong` (12 frames, 2%), `average` (18 frames, 10%).                                                                                                                                                                     |
| `tournament(options)`                                                                       | A generator: every ordered pair of `entrants` (`{ character, plan, create(perception) }`), mirrors included, once per seed `1..seeds`, under the default match rules; it yields one `MatchResult` per match, so a caller can show progress.        |
| `MatchResult`                                                                               | Plain JSON: `pairing` (player 0's and player 1's `{ character, plan }`), `seed`, `ticks`, `ended`, `winner`, `stats` (the `MatchStats`: both players, and each round's `end`, `winner` and `ticks`) and `profiles` (both players' `UsageProfile`). |
| `tournamentReport(setup, results)`                                                          | The report as data (`TournamentReport`): the header facts, every ordered pairing's wins, each plan, each character's moves, the flags, the matches that did not end, the thresholds. Pure, and independent of the order of `results`.              |
| `reportMarkdown(report)`                                                                    | The report as Markdown.                                                                                                                                                                                                                            |
| `errorSeed(seed, player)`, `MATCH_TICK_CAP`                                                 | The seed of a player's error generator, and the tick cap (below).                                                                                                                                                                                  |
| `DOMINANT_WIN_RATE`, `DOMINATED_WIN_RATE`, `STALEMATE_TIMER_SHARE`, `ONE_MOVE_DAMAGE_SHARE` | The flags' thresholds (below).                                                                                                                                                                                                                     |

`session` in the options is the caller's: `(characters) => InitialStateOptions` for a match of
two characters (fighters, commands, arena, the match's seed). The package never names a
character; the roster is composed where the apps compose content
(`apps/studio/src/balance/`, run by `pnpm balance`: `docs/development.md`, "Balance tournament").

### The model

- **Reaction.** A policy sees its **opponent** as it was `reactionFrames` ticks ago and its own
  fighter as it is now. Its own combos stay whole; guarding, anti-airs and throw techs become
  reactions that come late. `opponent` returns the opponent of the oldest tick it was asked on
  within the last `reactionFrames` ticks, so before that much history exists (the first ticks
  of a round: a policy is not asked outside `fight`) it is the oldest seen.
- **A throw tech is a reaction.** A plan techs when it is `thrown` and sees the opponent in its
  `throw` action (with no delay the two are the same tick). **With 12 frames or more no script
  techs a throw on reaction: the tech window is 8.** This is the intended correction to #634,
  whose plans teched every throw.
- **Sequences and drops.** A sequence is one answer of a plan: the frames it returns when it is
  free, or when it follows up inside a move. Each draws once from the error generator and is
  dropped with probability `dropRate`: played as the same number of neutral frames. A dropped
  follow-up is still that move instance's answer (the link is missed, not delayed), and a
  dropped free answer still advances the plan's rotation. Answers out of a stun (the held guard,
  the tech, the guard cancel) are never dropped; `reactionFrames` governs them.
- **Seeds.** A tournament seed sets only the two players' error generators, at
  `errorSeed(seed, player) = 2 * seed + player` (distinct for the two players and for every
  seed). The match's own seed is the session's. Under `perfect`, which delays and drops
  nothing, every seed plays the same match.
- **Tick cap.** `MATCH_TICK_CAP` = 40,000 ticks a match (a three-round match with intros is
  about 18,630). A match that reaches it is a result with `ended: false` and no winner; it
  counts as played and won by nobody, and the report lists it under "Matches that did not end".
- **The presets are rough stand-ins, not measurements of people.** 12 ticks is 200 ms and 18 is
  300 ms; the drop rates are guesses at an input error now and then. They exist to make the
  scripts fallible in a repeatable way, not to model a player.

Deterministic: the same entrants, session, error and seeds give the same results and the same
report, byte for byte. A match's inputs are real input frames through `step`, so every match
can be played again by hand or replayed.

### The report

The header (the error preset with its `reactionFrames` and `dropRate`, the seeds, the entrants,
the tick cap, the match count), then:

- **Win matrix**: per ordered pairing (player 0's entrant, player 1's) the match wins and round
  wins of each side as counts with their totals.
- **Plans**: per entrant, its wins over matches from both sides, overall and against each other
  entrant (the mirror left out; a draw and a match that did not end are played, not won); the
  rounds of all its matches by end (KO, double KO, time-up, draw); the mean round length.
- **Moves**: per character, over every match of its entrants, each move's starts and damage
  (chip included) and their shares.
- **Flags** (`Flag`: `kind`, `subject`, `text`, `matches`), each threshold one constant:

| Flag                | Raised when                                                                                                      | Constant                      | Why that value                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| `dominant plan`     | It wins at least 70% of its matches against **every** other entrant (both sides; no flag with no other entrant). | `DOMINANT_WIN_RATE` = 0.7     | Well above an even 0.5, so a few seeds do not raise it by chance; below 1.                |
| `dominated plan`    | It wins at most 30% against every other entrant.                                                                 | `DOMINATED_WIN_RATE` = 0.3    | The mirror image.                                                                         |
| `stalemate pairing` | At least half the rounds of an ordered pairing end on the timer: `time-up` or `draw`, not `double-ko`.           | `STALEMATE_TIMER_SHARE` = 0.5 | A round to the timer now and then is play; most of them means neither gets through.       |
| `unused move`       | No plan of its character started the move in any match.                                                          | none (zero starts)            | It cannot tell a dead move from a gap in the scripts, and says so.                        |
| `one-move damage`   | One move deals over 40% of its character's damage (chip included) across its plans.                              | `ONE_MOVE_DAMAGE_SHARE` = 0.4 | Two fifths of everything from one move of a couple of dozen is a character leaning on it. |
| `unbought use`      | A cost seeded in the statistics (`spent.move`, `spent.cancel` or `spent.stun`) no plan of its character paid.    | none (zero paid)              | A price nobody pays is either too high or missing from the scripts.                       |

`dominant plan`, `dominated plan`, `stalemate pairing` and `one-move damage` carry the matches
behind them (`matches`: pairing, seed and ticks, enough to play each again); `unused move` and
`unbought use` name the character's entrants and the number of matches covered. The thresholds
are heuristics: the report prints the ones it used, and no data is tuned to quiet a flag.

## The matchup matrix

For every move of an attacker against a defender: what the defender can do about it (M5.04).
Each cell is one short run through `step` with input frames only, from a crafted start state:
nothing forces a move to start or edits state mid-run, so every reported punish, link, row and
flag carries the **script** that reproduces it. **Tools find problems; they do not prove depth**:
a flag is a finding for a person, never a verdict, and no data is tuned to quiet one.

| Export                                                                                                  | What it is                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `matchup(options)`                                                                                      | The matrix (`Matchup`, plain JSON): one `MatchupRow` per attacker move, in move-list order. Deterministic; with `side: 1` (the attacker as player 1) the cells are the same.                                                                                 |
| `MatchupOptions`                                                                                        | `attacker`, `defender` (`MatchupFighter`), `session` (as the tournament's, free play), and optionally `moves` (the attacker moves computed), `side` and `reactionFrames`.                                                                                    |
| `MatchupFighter`, `FighterSetup`                                                                        | What the caller supplies per fighter: `character`, `start` (per move the inputs that start it, facing right, the button last) and `setup(move)`, its crafted start state (named state, timers, resources, an `action` for a start out of a stun, crouching). |
| `MatchupRow`, `BlockedCell`, `GuardCancelCell`, `OnHitCell`, `WhiffCell`, `ThrowCell`, `Punish`, `Link` | The cells (below).                                                                                                                                                                                                                                           |
| `Script`, `replayScript(options, script)`                                                               | A run from its crafted start state (`side`, `gap`, both setups, both players' run-length encoded frames) and the events of playing it again.                                                                                                                 |
| `matchupFlags(matchup)`, `rosterFlags(matchups)`                                                        | The four flags of one matchup, and the roster forms over every ordered pair (below).                                                                                                                                                                         |
| `matchupMarkdown(matchup)`, `rosterMarkdown(matchups)`                                                  | One pair's table, flags and scripts; and the flags of every pair with the roster forms. Both print the thresholds used.                                                                                                                                      |
| `DEFAULT_REACTION_FRAMES`, `PUNISH_DAMAGE_SHARE`, `RANGE_STEP`, `CELL_TICK_CAP`                         | The thresholds: 12 ticks (the `strong` preset's reaction), 0.2, 500 and 200. Each constant's comment says why.                                                                                                                                               |

The package names no character and holds no character measurement: the roster's entries are in
the characters' `./testing` (`MATCHUP`) and are composed in `apps/studio/src/balance/`
(`pnpm balance matchup`: `docs/development.md`, "Matchup matrix"). A move without `start` inputs
is left out, as a row and as an answer; a move whose inputs do not start it from its crafted
state throws.

### The rules of a run

- **Gap** is the distance between the fighters' x. **Point blank** is where the two standing
  pushboxes touch (half of each width, from the session's movement parameters). The **furthest**
  connecting range is the largest gap, on `RANGE_STEP` from point blank up to the distance the
  fighters start a round at, at which the move connects on a defender standing still; **outside**
  is the next step. A move that connects at no gap whiffs at point blank and has no blocked or
  on-hit cell; one that connects at every gap has no whiff cell.
- **First actionable tick**: the tick a fighter can first start a move: neutral on the ground, or
  the last tick of a ground move, of a throw or of a stun that returns control, with no hitstop.
  **Advantage** is the defender's minus the attacker's: positive, the attacker is first.
- **Guard.** The defender holds the standing guard from the tick the move's button is pressed,
  or the crouching one where only that blocks (a tick throw is taken crouching: a standing guard
  walks back once its stun ends). The attacker "holds guard" from its first actionable tick:
  crouching, standing against a `high`.
- **Starting an answer on a first actionable tick**: the button on that tick with the inputs
  before it played inside the stun or move; if the move does not start so, each later start; and
  last one neutral tick first, because a fighter keeps its stance through a stun and needs a tick
  to stand up or crouch. The first way that starts the move is the one played.
- Every move, the attacker's or an answer, starts from its own crafted start state. A defender
  move that starts out of a stun (its setup has an `action`) is not an answer; the guard cancel
  has its own cell.

### The cells of a row

- **`blocked.pointBlank`, `blocked.furthest`**: the advantage, and the **punishers**: each
  defender move that, started on the defender's first actionable tick while the attacker guards,
  lands a `hit`: a strike, a projectile, or a throw the attacker cannot tech. When a throw
  connects, the attacker presses its own throw input (the last frame of its throw's start
  inputs) on the first tick it is thrown, as the defender does for `techable`; a throw that
  breaks is no punisher, one that still deals its damage is (the attacker has no throw input,
  or it was grabbed in its move's recovery, which the engine does not let it tech out of:
  ADR 0010). Each punisher has its first hit's `frame` and `damage`
  and the run's `total`; `fastest` is the earliest hit, `mostDamaging` the largest total.
- **`guardCancel`**: the defender's move with a `fromStun.blockstun` entry and the stance of its
  guard, holding exactly that entry's cost, pressed on the earliest tick after the move's last
  blocked hit on which it starts (between two hits of a move the second would beat it). One row
  per cancel entry of the move that can be taken on block (the attacker starts it on the earliest
  tick it can, from a start state in which both moves hold), and one with no follow-up (the
  attacker guards). `beats`: the guard cancel hits and the attacker lands nothing after the
  block; `trades`: both land; `loses`: the guard cancel does not hit. A follow-up that cannot
  start from the crafted state has `outcome: null`.
- **`onHit`**: the advantage against a defender that did nothing, whether it was knocked down,
  the damage, and the **links**: the attacker moves that, started on its first actionable tick,
  hit as the second or later hit of the same combo.
- **`whiff`**: at the outside gap the attacker whiffs and guards from its first actionable tick.
  The defender waits `reactionFrames` ticks from the move's start, walks forward (not before the
  move's active frames are over) and starts each move: the cell lists each move that hits with
  the fewest ticks of walk. The search stops when the attacker can act again. A throw counts
  as for a blocked move: only when the attacker cannot tech it.
- **`tickThrow`**: after the move is blocked at point blank the attacker starts its throw on its
  first actionable tick without walking, or, while the defender's throw protection would make
  that whiff, the fewest ticks later (`delay`). `reaches`: it connects. `techable`: the
  defender's throw input on the first tick it is thrown breaks it (false when it is grabbed in
  its move's recovery, ADR 0010). **`throw`**: the same for a
  move that is a throw.
- **`freePressure`**: present when, after the move is blocked at point blank, the attacker's
  fastest-startup ground strike started on its first actionable tick hits and the attacker is not
  hit, against every defender move started on the defender's first actionable tick. Holding the
  guard and the guard cancel are not among them.

No run is longer than `CELL_TICK_CAP` ticks.

### The flags

| Flag                | Raised for a move when                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `unpunishable-plus` | blocked at point blank and at its furthest range it has no punisher and a positive advantage. Roster form: against every defender.       |
| `no-whiff-punish`   | it has a whiff cell and no defender move hits it.                                                                                        |
| `always-punished`   | at both ranges a punisher's run deals at least `PUNISH_DAMAGE_SHARE` of the attacker's `maxHealth`. Roster form: against every defender. |
| `free-pressure`     | the row has `freePressure`.                                                                                                              |

`rosterFlags` takes every ordered pair of a roster and gives, per attacker, the moves flagged
against each of its defenders.

### Limits

It reports single moves: no combo after a punish (M5.05), no movement but the walk on whiff, no
answer started on sight (a startup interrupt), no read, jump or anti-air. The fighters'
hand-written counterplay scenarios cover those; their tests compare each move-based answer they
assert with its cell (`characters/*/tests/counterplay.test.ts`) and hold the rest in named lists
(ticket #688). One ordered pair of the M4 roster takes about 30 seconds.

## The combo explorer

From a starter that hits, in a start situation: a bounded best-first search through `step` for
the routes that keep the combo going, reported by damage and by damage per `meter` (M5.05). The
search plays input frames only: every move is started by its start inputs, a motion's direction
frames on the ticks before its press, so a route that needs an impossible input (a motion that,
entered while free, walks or crouches the fighter) is not found, and every route carries the
frames that reproduce it. **A route found is not the best possible route**: a search that stops on
its budget says so, and a flag is a finding for a person, never a verdict.

| Export                                                                                                                            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `combos(options)`                                                                                                                 | The report (`ComboReport`, plain JSON): one `SituationResult` per start situation, in the order starter x named-state start x `meter` x position x defender stance x hit kind. Deterministic: the same options give a deep-equal report.                                                                                                                                                                                                                                                                                                         |
| `ComboOptions`                                                                                                                    | `attacker`, `defender` (`ComboFighter`), `session` (as the tournament's, free play), and optionally `starters` (default: every attacker move with start inputs), `meter` (one level; default each of `METER_LEVELS`), `corner` (cornered starts only), `timing` (`'all'`), `budget` and `top`; to search fewer situations, `named`, `position`, `stance` and `hit` (one value each), and `progress(steps, budget)`, called every `COMBO_PROGRESS_STEPS` (1,000) steps of a search. Absent, the report is unchanged; `progress` never changes it. |
| `ComboFighter`, `NamedStart`                                                                                                      | What the caller supplies per fighter: `character`, `start` (per move the inputs that start it, facing right, the button last) and `starts`, the attacker's labelled named-state starts (`state` and `stateTimers` of a `FighterSetup`, the default, an empty setup, first). The defender's `starts` are not read.                                                                                                                                                                                                                                |
| `Situation`, `SituationResult`, `ComboStart`, `ComboSearch`, `ComboRoute`, `ComboEnding`, `DefenderStance`, `Position`, `HitKind` | The parts of the report (below). A situation that could not be built has `unbuilt` (why) and no `search`.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `playRoute(players, route)`                                                                                                       | Plays a route of either kind through `step` from its start state (the session's initial state with the route's attacker setup): the final state (its `hash`) and every event (its hits and damage).                                                                                                                                                                                                                                                                                                                                              |
| `routeFrames(players, route)`                                                                                                     | What `playRoute` plays: the route's start state and player 0's and player 1's input frames from tick 0, decoded, for stepping a route tick by tick.                                                                                                                                                                                                                                                                                                                                                                                              |
| `routeReplay(players, route)`                                                                                                     | A `replay` route as a `Replay` of `@mortal-doctrine/replay`, recorded with `createReplayRecorder` from tick 0; `createReplayPlayer` plays it. Throws for a `crafted` route.                                                                                                                                                                                                                                                                                                                                                                      |
| `comboFlags(report)`, `comboMarkdown(report)`                                                                                     | The four flags (below), and the report as Markdown: the bounds, thresholds, start rules and known limits, the flags, the best route at each `meter` level, every searched situation with its routes and their scripts, and the situations not searched with why. Byte-identical for the same report.                                                                                                                                                                                                                                             |
| `DEFAULT_COMBO_BUDGET`, `COMBO_DEPTH_CAP`, `WALK_BACK_CAP`, `TOP_ROUTES`, `METER_LEVELS`, `METER_STEP`                            | The bounds: 200,000 steps per situation, 16 moves after the starter, 10 ticks, 5 routes, `meter` 0, 50 and 100, steps of 25. Each constant's comment says why.                                                                                                                                                                                                                                                                                                                                                                                   |
| `HEALTH_BAR_SHARE`, `HEALTH_BAR_METER_SHARE`, `METER_WORTH_SHARE`, `ONE_STARTER_RATIO`                                            | The flag thresholds: 0.5, 0.7, 0.1 and 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The package names no character: the roster's start inputs are the matchup matrix's (`MATCHUP`)
and the named-state starts are each fighter's `COMBO_STARTS` in its `./testing`, composed in
`apps/studio/src/balance/` (`pnpm balance combos`: `docs/development.md`, "Combo explorer").

### Start situations

A starter (a move with start inputs) crossed with the defender standing, crouching or airborne,
midscreen or cornered, the attacker's `meter` at 0, 50 or 100, each named-state start, and a
normal hit or a counter-hit. The attacker is player 0 on the left. Every start is reached with
prelude inputs from `createInitialState(session(...))`; only the attacker's `meter` above 0 and a
non-default named state are crafted, before tick 0. One rule each, printed in every report:

- **Spacing.** The attacker holds forward until the gap stops shrinking (point blank), then plays
  the starter's start inputs. If it does not connect, it first walks back the fewest ticks (up to
  `WALK_BACK_CAP`) at which it does.
- **Cornered.** Before that, the defender holds back until its x stops changing.
- **Crouching.** The defender holds down until the tick of the first `hit`.
- **Airborne.** The defender neutral-jumps (up for one tick); the starter starts on the earliest
  tick, counted from the jump input, at which its first `hit` finds the defender off the ground.
- **Counter-hit.** The defender starts its move of the situation's stance with the longest startup
  (having start inputs, no `cost`, `requires` or `fromStun`; ties by move-list order), on the
  latest tick for which the starter's first `hit` has `counter: true` and the defender lands
  nothing.
- The defender inputs nothing from the tick after the first `hit`. A situation that cannot be
  built (the starter does not start, has nothing to hit with, does not connect, the defender has
  no move to be counter-hit in) is listed with the reason and not searched. Cornered means within
  half the defender's widest pushbox of a wall (a jumping fighter's narrower pushbox leaves the
  wall).

`ComboStart` records how the start was built (`walkBack`, `delay` from the jump input, the
defender's `counterMove` and `counterPress`) and what the first `hit` found (`counter`,
`crouching`, `airborne`, `cornered`).

### The search

- A **node** is the state after a move's press, while the combo counts (between the first `hit`
  and its `combo-end`); the root is the state after the starter's press. From a node the
  simulation is played on with nothing pressed (the node's **roll**) to the combo's end: that is
  the route ending with the node's move, kept only when that move hits in the combo.
- A **decision tick** is one, after the first `hit` and outside hitstop, on which
  `moveAvailability` reports a move with start inputs that could start: a cancel target while the
  attacker is in a move, or a move while it is free. The choices: a **cancel** at the first and the
  last tick of each of its windows; a **link** on the first tick the attacker is free (with
  `timing: 'all'`, on every free tick); passing (the roll itself).
- A move starts by its start inputs, the button on the decision tick and the direction frames on
  the ticks before it (never before the previous press). A choice is kept when the move starts on
  that tick and the combo has not ended.
- **Memo**: a node whose state equals one already reached, the frame counter (and the fighters'
  constant data) left out, is not searched again. The key is the state's full serialized text
  (the text `hashState` hashes), not its 32-bit hash, so two states never merge on a collision.
- **Bounds**: the step budget per situation (every `step` of a roll or a choice counts; default
  `DEFAULT_COMBO_BUDGET`), the depth cap (`COMBO_DEPTH_CAP` moves after the starter) and a roll's
  tick cap (600). The search's `stopped` says whether it ran out of budget or cut a route at the
  depth cap.
- **Order**: best-first on the combo damage at the node, ties in the order reached, so a stopped
  search still returns strong routes.

### The report

Per searched situation: the `top` routes by damage, one per sequence of moves, each with its
hits, damage and share of the defender's `maxHealth`, `meter` spent and gained (from tick 0, so a
costed starter's cost counts), its length in ticks (first `hit` to the combo's end), its ending
(the defender down, who reaches a first actionable tick first and by how many ticks, the
distance, cornered), `replay` (from the session's initial state: `routeReplay`) or `crafted`
(`playRoute`), its attacker setup, both players' run-length encoded frames from tick 0 and the
final `hashState`. Also the best meterless route (`meterless`), the best damage per amount of
`meter` spent (`bests`), the damage each extra 25 `meter` buys (`extra`: for k = 25, 50, ... up to
the start `meter`, the best of the routes spending at most k minus the best of those spending
none) and the `loop` the search met. The Markdown sets the situations that differ only in their
start `meter` side by side ("Best route at each meter level").

### The flags

| Flag                   | Constant                                     | Raised for a situation when                                                                                                                                                    | Why                                                                                                                                |
| ---------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `health-bar`           | `HEALTH_BAR_SHARE`, `HEALTH_BAR_METER_SHARE` | its best route spending no `meter` deals over 50% of the defender's health, or its best route over 70%.                                                                        | The documented reading of "most of a health bar" (`docs/universal-mechanics.md` reopens the combo escape decision on such routes). |
| `possible-loop`        | `COMBO_DEPTH_CAP`                            | a route comes back to a state equal to an earlier one of it apart from health and the combo counter (hits, damage), is still going at the depth cap, or outlasts a roll's cap. | Scaling and the juggle and rebound limits should make a true infinite impossible; this is the check.                               |
| `meter-never-worth-it` | `METER_WORTH_SHARE`                          | it starts with `meter` above 0 and no route spending `meter` beats its meterless best by more than 10% of health (not judged when every route spends).                         | A spend that buys less than a tenth of a bar is not worth more than holding the `meter` for the guard cancel.                      |
| `one-starter`          | `ONE_STARTER_RATIO`                          | among the searched situations equal in everything but the starter, its starter's best route deals more than double every other's. Not computed for a run of one starter.       | A starter worth double every alternative leaves nothing else to start a combo with.                                                |

### Known limits

Stated in every report:

- No walking, dashing or jumping between hits: routes that need a step forward are not found.
- The defender does nothing: no throw tech mid-route, no combo escape, no guard cancel. Resets
  (letting the combo end on purpose and hitting again) are outside the search.
- Against one defender at a time: hurtbox differences between defenders need one run per
  defender.

A route from a crafted start (`meter` above 0, a named state) is not a `Replay`: a recording
starts from `createInitialState(options)`. It is played with `playRoute`.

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

The matchup of two fighters:

```ts
import { matchup, matchupFlags, replayScript } from '@mortal-doctrine/analysis';

const options = { attacker, defender, session }; // two `MatchupFighter`s
const { rows } = matchup({ ...options, moves: ['some-move'] });
const [punish] = rows[0]?.blocked.pointBlank?.punishers ?? [];
// The reported hit, played again from its script:
replayScript(options, punish.script).find((event) => event.type === 'hit');
```

The combo routes of a fighter:

```ts
import { comboFlags, combos, playRoute } from '@mortal-doctrine/analysis';

const report = combos({ attacker, defender, session, starters: ['some-move'], meter: 0 });
const [best] = report.situations[0]?.search?.routes ?? [];
playRoute({ attacker, defender, session }, best).events; // its hits again
comboFlags(report);
```

Consumers today: the Bishop's and the Dervish's playstyle and counterplay tests,
`apps/studio/src/balance/` (the tournament, the matchup matrix and the combo explorer), the
Character Lab's Routes panel (`apps/studio/src/labs/character/`: the combo explorer in a worker)
and `apps/studio/tests/*-vs-mannequin.test.ts`. The playstyle and `*-vs-mannequin` tests assert that
their two plans' move-start distance is at least `PLAYSTYLE_DISTANCE_THRESHOLD` and log the
distances and the threshold (`--silent=false`; the commands are in `docs/development.md`, "Usage
profiles and playstyle distance").
