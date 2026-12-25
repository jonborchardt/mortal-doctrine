# @mortal-doctrine/character-dervish

**Layer:** `content` · **May depend on:** `simulation` (the `CharacterDefinitionData` type; in
`./testing` also `createInitialState` and `step`), `combat` and `commands` (the `Move`,
`FighterCombatData` and `CommandDefinition` types) and `sim-core` (`InputBit`, in `./testing`): public entry points only. Tests also use
`movement/testing` (the mirror helpers), `replay` and Node `fs` (to read this README).

The Dervish, the Muslim fighter of M4, as designed in
[docs/characters/dervish.md](../../docs/characters/dervish.md): the **gameplay part** of his
character definition (ticket 0587, M4.11). He has no `presentation` yet: the rig, part art and
clips are M4.12 (#588) and the move animation, effects and sounds M4.13 (#589). The numbers are a
first pass inside the design's ranges; final balance comes from playtesting.

**Used by:** `apps/studio/tests/dervish-vs-mannequin.test.ts` (headless) only. Nothing mounts
him yet: see [Combat Sandbox](#combat-sandbox).

## API

| Export    | Entry       | Meaning                                                                                                                                                                                    |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DERVISH` | `.`         | The character definition (`id` `dervish`), gameplay only: 26 moves, 13 commands, the `whirl` counter and the timed `trance` mode, `meter`, the movement parameters. No `presentation` key. |
| Fixtures  | `./testing` | The two scripted game plans and what the playstyle tests share (below). For tests only; `src/index.ts` does not import it. Not an AI opponent (that is M5).                                |

`parseCharacterDefinition(DERVISH)` (`@mortal-doctrine/simulation`) accepts it and gives the
`gameplay` part `createInitialState` options are built from. `loadCharacter`
(`@mortal-doctrine/match-view`) rejects it until it has a `presentation`.

`./testing`:

| Export                                    | Meaning                                                                                                                                                                                                                                         |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createCaravan()`, `createWhirlwind()`    | A fresh `Policy` for each playstyle of dervish.md. A policy keeps its own memory (queued inputs, a rotation counter): one per player and match.                                                                                                 |
| `Policy`                                  | `(state, player) => InputFrame`: one player's input for the tick about to run, read from the state before it.                                                                                                                                   |
| `planPolicy(create)`, `Plan`, `guard`     | Builds a policy from a plan: what to do when free (`neutral`) and inside a move (`follow`). Every such policy guards while stunned (low, standing only against a `high`) and techs a throw.                                                     |
| `view(state, player)`, `View`             | What a policy reads of a snapshot from one side: distance, whirl, trance, `meter`, the move it is in, whether it is threatened.                                                                                                                 |
| `SPECIAL_INPUTS`                          | The input frames of the motion specials, facing right. Each ends on a standing tick (see [Findings](#findings)).                                                                                                                                |
| `playMatch(options, policies, maxTicks?)` | Plays a session with match rules to `match-end`; returns the last state and every event.                                                                                                                                                        |
| `planReport(events, player, moves)`       | One player's move starts by id, the `meter` he spent by use (guard cancel, advancing cancel, `grand-finale`), the whirl he spent on plain follow-ups, and his trances: per trance the highest whirl reached inside it and the whirl at its end. |
| `coreMoves(report)`                       | The moves that make up 80% of a report's starts.                                                                                                                                                                                                |

## The data

Plain data in `src/`, one file per part:

| File              | Export     | Holds                                                                                                |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| `src/commands.ts` | `COMMANDS` | The 13 commands of dervish.md's "Move list".                                                         |
| `src/moves.ts`    | `COMBAT`   | The combat data: the 26 moves in priority order, `meter`, `whirl` and `trance`, the hurtboxes.       |
| `src/index.ts`    | `DERVISH`  | The definition: the two parts and the movement parameters (the mannequin's values, as a first pass). |

- **Whirl (A4).** A counter `whirl` (0 to 3) and a timed mode `trance` (`off`, the default, and
  `on`; 420 unfrozen ticks). `spin` and `low-spin` add 1 when they start, also on a whiff;
  `air-spin`, `reel` (its first hit group) and `updraft` add 1 on hit and nothing on block.
  `over-turn` and `under-turn` need 1 and spend it. `enter-trance` needs exactly 3 with the
  trance off, clears the whirl and enters the trance. In a trance `trance-spin`, `trance-reel`,
  `trance-over-turn` and `trance-under-turn` (which require `on`, and come directly before the
  plain move of the same command) replace `spin`, `reel`, `over-turn` and `under-turn`. The
  trance ends by its own timer. The round reset returns whirl to 0 and the trance to `off`
  (`resetCombat`); `meter` is carried.
- **Meter.** 0 to 100, 0 at the start of a match. A hit gains a tenth of its damage (every
  damage value is a multiple of 10), a block half of that, rounded down and at least 1, being
  hit 3; a whiff and a throw gain nothing. Three uses: the guard cancel (A3 + A4 out of
  blockstun, 50, standing and crouching), the advancing cancel into `reel` or `trance-reel` (25,
  on six cancel entries) and `grand-finale` (50, on the move).
- **Move list order** is dervish.md's: the specials first (a motion wins over the button it also
  fires), each trance move before its plain one, a follow-up with no whirl falls through to its
  button (`qcb-heavy` starts `streamer-lash`), `back-throw` before `throw`, the guard cancels
  last (they start only out of blockstun; A3 + A4 from neutral starts `spin`).
- **Cancel routes** are the 31 entries of dervish.md: the 19 plain edges and 8 trance edges of
  its graph and the 4 it does not draw (`palm` and `streamer-snap` into `trance-spin` and
  `trance-reel`, with the same `on` as the plain entry). No entry has a condition of its own:
  whirl and the trance are the target's `requires`.
- **Shared command ids.** `heavy`, `throw`, `back-throw` and `guard-cancel` are defined exactly
  as the mannequin's (asserted in the Studio test). `light`, `medium`, `qcf-medium`, `qcb-heavy`
  and `hcf-heavy` are written to be the Bishop's definitions too; that cannot be tested here (a
  character may not import another, and the Bishop is not on this branch's base), so it is to be
  checked where the two meet (M4.15).
- **Authoring choices the design leaves to the data.**
  - The six 25-`meter` cancel windows open late in their source move (for `spin`, on move frame
    17 of 31), so that a blocked one leaves the gap the design names ("a gap of `reel`'s
    startup"): the defender is free 5 frames before the first hit of the `reel` arrives.
  - `air-spin` is one hit group with two boxes, in front of him and behind him.
  - `updraft` lifts him with `motion` (`vy` 600 on move frames 6 to 10; he lands again inside
    its recovery), launches a grounded defender (`launchGrounded`) into a soft knockdown on
    landing, and on its six startup frames replaces his standing hurtbox with one 6000 high.
  - `grand-finale` relaunches an airborne defender low, so its later hits reach.
  - `under-turn` and `trance-under-turn` knock down for 14 frames (soft), `heel-sweep` and the
    last hit of `grand-finale` for 40 (hard).
  - `scaling` and `maxAirHits` are absent, as in the mannequin's data.

Nothing in the design needed a field the schemas reject: the box behind him, a `motion` range
with `vx` 0, the hurtbox replacement, a negative `throw.x` and `onHit` on one hit group of two
all parse and behave as the design says (`tests/moves.test.ts`, `tests/whirl.test.ts`).

## Frame data

Measured by `tests/moves.test.ts` from scripted runs (`tests/frame-data.ts`) and compared with
this table: the test fails, printing the measured table, when they differ. Frames at 60 Hz.
"On hit" and "On block" are his advantage: the tick the defender's last stun ends minus the tick
his move ends (`KD`: the hit knocks down or launches into a knockdown). "Level" is which guard
stops it, found by running the move into a standing and a crouching guard. The defender stands
at point blank (the pushboxes touch). Each move starts from the state its conditions need (the
trance on for the trance moves, 1 whirl for the plain follow-ups, 3 for `enter-trance`). The air
moves end when he lands (`landing`), and their advantage varies with the height of the hit (`-`).

<!-- frame-data:start -->

| Move                | Startup | Active  | Recovery | Total | On hit | On block    | Damage                 | Level | Reference                                                 |
| ------------------- | ------- | ------- | -------- | ----- | ------ | ----------- | ---------------------- | ----- | --------------------------------------------------------- |
| `grand-finale`      | 10      | 16      | 36       | 62    | KD     | -25         | 40 + 40 + 40 + 40 + 80 | mid   | point blank                                               |
| `updraft`           | 6       | 9       | 32       | 47    | KD     | -24         | 100                    | mid   | point blank                                               |
| `enter-trance`      | -       | -       | -        | 35    | -      | -           | 0                      | -     | no hitbox                                                 |
| `trance-reel`       | 11      | 11      | 16       | 38    | +4     | -3          | 40 + 40 + 40           | mid   | point blank                                               |
| `reel`              | 13      | 9       | 18       | 40    | +1     | -7          | 40 + 40                | mid   | point blank                                               |
| `trance-over-turn`  | 18      | 3       | 16       | 37    | +2     | -3          | 70                     | high  | point blank                                               |
| `over-turn`         | 20      | 3       | 16       | 39    | +2     | -5          | 70                     | high  | point blank                                               |
| `trance-under-turn` | 12      | 3       | 20       | 35    | KD     | -7          | 60                     | low   | point blank                                               |
| `under-turn`        | 13      | 3       | 20       | 36    | KD     | -9          | 60                     | low   | point blank                                               |
| `trance-spin`       | 8       | 6       | 12       | 26    | +4     | 0           | 40 + 40                | mid   | point blank                                               |
| `spin`              | 11      | 4       | 16       | 31    | +1     | -5          | 60                     | mid   | point blank                                               |
| `low-spin`          | 12      | 4       | 20       | 36    | -1     | -9          | 50                     | low   | point blank                                               |
| `air-spin`          | 9       | 7       | landing  | -     | -      | -           | 50                     | high  | neutral jump; the hit: the button 22 ticks after the jump |
| `streamer-lash`     | 15      | 4       | 24       | 43    | +1     | -9          | 90                     | mid   | point blank                                               |
| `heel-sweep`        | 10      | 3       | 24       | 37    | KD     | -11         | 70                     | low   | point blank                                               |
| `air-lash`          | 13      | 5       | landing  | -     | -      | -           | 80                     | high  | neutral jump; the hit: the button 18 ticks after the jump |
| `streamer-snap`     | 10      | 3       | 15       | 28    | 0      | -5          | 50                     | mid   | point blank                                               |
| `streamer-skim`     | 11      | 3       | 17       | 31    | 0      | -7          | 50                     | low   | point blank                                               |
| `air-heel`          | 8       | 7       | landing  | -     | -      | -           | 50                     | high  | neutral jump; the hit: the button 23 ticks after the jump |
| `palm`              | 4       | 2       | 7        | 13    | +4     | +1          | 30                     | mid   | point blank                                               |
| `toe-tap`           | 5       | 2       | 8        | 15    | +3     | 0           | 20                     | low   | point blank                                               |
| `air-knee`          | 5       | landing | landing  | -     | -      | -           | 30                     | high  | neutral jump; the hit: the button 26 ticks after the jump |
| `back-throw`        | 5       | 2       | 22       | 29    | KD     | unblockable | 110                    | throw | point blank                                               |
| `throw`             | 5       | 2       | 22       | 29    | KD     | unblockable | 110                    | throw | point blank                                               |
| `guard-cancel`      | 4       | 3       | 20       | 27    | +2     | -14         | 40                     | mid   | out of a blocked `palm`                                   |
| `guard-cancel-low`  | 4       | 3       | 20       | 27    | +2     | -14         | 40                     | mid   | out of a blocked `palm`                                   |

<!-- frame-data:end -->

Every value is inside dervish.md's range (`tests/moves.test.ts` holds the ranges).

## Evidence

All headless, through `step`. Player 1 of the Dervish's own tests is a second Dervish, because
a content package may not depend on another one; the mannequin is the opponent in the Studio
test.

- **Mechanic** (`tests/whirl.test.ts`): `spin` and `low-spin` add 1 whirl on the tick they
  start, on a whiff, a hit and a block; `air-spin`, `reel` (first hit only) and `updraft` add 1
  on hit and nothing on block or whiff; whirl stops at 3. `over-turn` and `under-turn` are
  unavailable at 0 (`moveAvailability` names `requires`; the input starts `streamer-lash` or
  `palm`), available from 1, and spend 1. `enter-trance` is available only at 3 with the trance
  off, clears the whirl and enters the trance on its start tick, and cannot guard. In a trance
  the four trance moves are available and `spin`, `reel` and `enter-trance` name `requires`, and
  the reverse outside one; the plain follow-ups never start in a trance (the trance move of the
  same command starts, and no whirl is spent). The trance returns to `off` 420 unfrozen ticks
  after it was entered with no move (hitstop does not count). A round reset returns whirl to 0
  and the trance to `off` and keeps the `meter`.
- **Meter** (same file): the guard cancel starts out of blockstun with 50 and spends exactly 50,
  not with 49, and not from neutral (A3 + A4 there starts `spin`, or `trance-spin`), hitstun or
  a move; `grand-finale` spends 50 (with 49 the same input is `streamer-lash`); each of the six
  costed cancels into `reel` or `trance-reel` is taken with 25, spends exactly 25, and is not
  taken with 24.
- **Moves and routes** (`tests/moves.test.ts`): every move starts from each start state the
  design gives it (43 scripted starts: in and out of a trance where the move has no trance
  condition, the guard cancels out of standing and crouching blockstun). Each of the 31 cancel
  entries is taken when its `on` holds, and `moveAvailability` names `on` when it does not,
  `cost` one `meter` short, and `requires` when the target's whirl or trance condition fails.
  Also: `updraft` rises, its startup is passed by `streamer-snap` and hit by `toe-tap`;
  `air-spin` hits behind him after a jump over the opponent; `reel` stops when its hits begin
  and `trance-reel` travels further; `reel` into `grand-finale` is one combo of seven hits.
- **Two playstyles** (`tests/playstyles.test.ts`, `apps/studio/tests/dervish-vs-mannequin.test.ts`):
  the Caravan and Whirlwind plans each play a full match (default rules) against each other,
  from each side, and against the mannequin. Each run logs the plan's move starts, the `meter`
  it spent by use, the whirl it spent on follow-ups and its trances. Caravan enters a trance
  (three in the plan match, two against the mannequin), spends no whirl on a plain follow-up and
  spends `meter` on the guard cancel; Whirlwind never enters a trance, spends its whirl on
  follow-ups and its `meter` on the advancing cancel and `grand-finale`; the moves that make up
  80% of each plan's starts share fewer than half with the other's.
- **Counterplay** (`tests/counterplay.test.ts`): each of the eleven core options of dervish.md's
  Counterplay table loses to an answer the table names, in a scripted scenario. Where a row names
  a projectile, its other answer is used (the opponent is a second Dervish).
- **No dominant option** (same file): each of the 26 moves, from its design start state, and
  each of 19 routes (the branches of `reel`, `spin`, the follow-ups and `streamer-lash`, and the
  trance strings) loses to at least one of ten scripted answers (block standing, block
  crouching, neutral jump, throw tech, `palm`, `streamer-snap`, `updraft` against a jump, the
  guard cancel with 50, block then `palm`, block then `streamer-lash`). An option loses when he
  takes more damage than he deals, or pays `meter` or whirl and lands nothing. The test logs the
  matrix. Each plan also plays a match against the counter-policy of its "Loses to" line and
  loses a round (both lose both rounds): Caravan to "walk in, guard, then `palm`" (it is not let
  build), Whirlwind to "anti-air and a patient guard".
- **Determinism** (`tests/determinism.test.ts`): in one scripted match (default rules, two
  rounds, some 4400 ticks) in which he starts all 26 moves, a second run gives the same hashes,
  a state restored in the middle of a move continues identically, the recording plays back
  without a desync, and the match with mirrored inputs and swapped sides mirrors exactly.

## Findings

Options with no counterplay, and dominant options: **none found.** `tests/counterplay.test.ts`
asserts that list (`FINDINGS`, empty). A finding is reported here and as a ticket, and the data
is not changed to hide it.

**Whirl built inside a trance** (the design's watch item "one trance follows another too
soon"). `planReport` records, per trance, the highest whirl reached inside it and the whirl held
on the frame it returned to `off`; `tests/playstyles.test.ts` logs both and asserts the list of
plans that reached 3 inside one (`FINDINGS` there, empty):

| Plan      | Match                 | Trances entered | Highest whirl inside a trance | Whirl when it ended |
| --------- | --------------------- | --------------- | ----------------------------- | ------------------- |
| Caravan   | against Whirlwind     | 3               | 0, 0, 0                       | 0, 0, 0             |
| Caravan   | against the mannequin | 2               | 0, 0                          | 0, 0                |
| Whirlwind | both                  | 0               | -                             | -                   |

No plan reaches 3 whirl inside a trance, so no ticket proposes the design's remedy (a `trance`
`off` condition and plain copies for `low-spin`, `air-spin` and `updraft`), and the data keeps
its 26 moves. This is weak evidence: the Caravan plan does not press `low-spin` or `air-spin`
in a trance and its `updraft` did not land in one. The data allows it (those three build in a
trance, `tests/whirl.test.ts`), so it stays a question for playtesting; #634 records it.

**`updraft`'s input** (ticket #633). The design's motion ends on down-forward, a crouch, and a
move starts from the stance at the start of the tick: with A3 pressed on the down-forward tick,
or on the first forward tick after it, `heel-sweep` (crouching A3) starts and the buffered
`updraft` is dropped. It starts only when the button comes after a tick on which he already
stands (`SPECIAL_INPUTS.updraft`: forward, down, down-forward, forward, forward + A3).
`tests/moves.test.ts` shows both. The same holds for every motion special whose button has a
crouching normal; the data is not changed.

**The scripted plans against each other** (ticket #634, for playtesting): all three rounds of
the Caravan against Whirlwind match end on the timer, 2 rounds to 1 for Caravan. Whirlwind's
`reel` and `palm` are almost all guarded, and it has no opening against a guard that never
errs; Caravan answers with `streamer-snap` and 13 guard cancels. The plans are scripts, not
players, so this points at what to look at and proves no imbalance.

How the scripted opponents play matters to these results: every plan and counter-policy guards
low, stands only against a `high`, and techs throws on the first frame. A fighter in blockstun
keeps its guard height, so a standing guard that has blocked a mid is hit by a low cancelled
into inside that blockstun (`trance-spin` into `trance-under-turn`); while the fixtures were
built, plans that stood against mids lost to exactly that. No test keeps that version; #634
records it.

## Combat Sandbox

The Dervish is **not playable in the Combat Sandbox yet.** The Sandbox mounts loaded characters
(`apps/studio/src/labs/fighters.ts`), and `loadCharacter` requires a `presentation`: a rig, and a
clip for every move as long as the move. There is no stand-in drawing for a gameplay-only
character in the codebase, and building one is new presentation work outside this ticket. It is
already logged as ticket #618 ("Combat Sandbox: per-player fighter choice with a stand-in drawing
for a gameplay-only character"); otherwise he becomes playable there with M4.12 and M4.13. Until
then he plays headless against the mannequin in `apps/studio/tests/dervish-vs-mannequin.test.ts`.

## Tests

- `tests/definition.test.ts`: the definition parses without `presentation`, also from a JSON
  round trip; the 26 moves in the design's order; the 13 commands; the mechanic's rules as
  fields; the universal mechanics on the data.
- `tests/moves.test.ts`: every move starts; the cancel graph; the frame-data table above and the
  design's ranges.
- `tests/whirl.test.ts`: whirl, the trance and the three uses of `meter`.
- `tests/playstyles.test.ts`: the two plans against each other, and the whirl built in a trance.
- `tests/counterplay.test.ts`: counterplay, the answer matrix, the plans against their
  counter-policies.
- `tests/determinism.test.ts`: repeat, restore, replay and mirror over one long match.
- `tests/harness.ts` and `tests/frame-data.ts` are their shared helpers (crafted start states,
  scripted inputs, the `route` policy that plays a route through its cancels, the measurements).
  They repeat the Bishop's; #632 proposes one engine home for both.
