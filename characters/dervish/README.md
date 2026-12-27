# @mortal-doctrine/character-dervish

**Layer:** `content` · **May depend on:** `match-view` (the `FullCharacterDefinitionData` type),
`rig` and `animation` (the rig and clip data types and helpers; `clips.ts` also uses their
`loadRig`, `evaluate`, `loadClip` and `sample` to bake its channels), `simulation` (in
`./testing`: its state and event types and the `Policy` type of `simulation/testing`), `combat` and `commands` (the `Move`,
`FighterCombatData` and `CommandDefinition` types) and `sim-core` (`InputBit`, in `./testing`):
public entry points only. Tests also use `camera`, `renderer`, `movement/testing` (the mirror
helpers), `simulation/testing` (the character test helpers), `replay`, `effects` and `audio`
(with `audio/testing`'s fake audio context: his effects and cues headless) and Node `fs` (to read
this README and the assets).

The Dervish, the Muslim fighter of M4, as designed in
[docs/characters/dervish.md](../../docs/characters/dervish.md): his full character definition.
The **gameplay part** is ticket 0587 (M4.11); the **presentation** is ticket 0588 (M4.12: his
rig, part art and a blocked-in first pass of every clip) and ticket 0589 (M4.13: the move
animation and his own effects and sounds; he has no projectile, so no projectile art). The
numbers are a first pass inside the design's ranges; final balance comes from playtesting.

**Used by:** the Studio: the Character Lab and the Animation Lab list him, and the Combat
Sandbox mounts him as either player (see [Combat Sandbox](#combat-sandbox));
`apps/studio/tests/dervish-vs-mannequin.test.ts` and `sandbox-fighters.test.ts` (headless). The
game app's roster lists him (`apps/game/src/roster.ts`, M4.15).

## API

| Export    | Entry       | Meaning                                                                                                                                                                                                                 |
| --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DERVISH` | `.`         | The character definition (`id` `dervish`): 26 moves, 13 commands, the `whirl` counter and the timed `trance` mode, `meter`, the movement parameters, and `presentation` (`rig`, `clips`, `effects`, `cues`, `mapping`). |
| Fixtures  | `./testing` | The two scripted game plans and what the playstyle tests share (below). For tests only; `src/index.ts` does not import it. Not an AI opponent (that is M5).                                                             |

`parseCharacterDefinition(DERVISH)` (`@mortal-doctrine/simulation`) gives the `gameplay` part
`createInitialState` options are built from. `loadCharacter(DERVISH)`
(`@mortal-doctrine/match-view`) loads the whole definition; its textures are served from
`assets/` at `/content/character-dervish/` by the app that composes him.

`./testing`:

| Export                                         | Meaning                                                                                                                                                                                                                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createCaravan()`, `createWhirlwind()`         | A fresh `Policy` for each playstyle of dervish.md. A policy keeps its own memory (queued inputs, a rotation counter): one per player and match.                                                                                                       |
| `planPolicy(create)`, `Plan`, `guard`          | Builds a policy from a plan: what to do when free (`neutral`) and inside a move (`follow`). Every such policy guards while stunned (low, standing only against a `high`) and techs a throw.                                                           |
| `view(state, player)`, `View`                  | What a policy reads of a snapshot from one side: distance, whirl, trance, `meter`, the move it is in, whether it is threatened.                                                                                                                       |
| `SPECIAL_INPUTS`                               | The input frames of the motion specials, facing right. Each ends on a standing tick (see [Findings](#findings)).                                                                                                                                      |
| `START`, `AIR_PRESS`, `airStart(id, press)`    | The inputs that start each move from neutral, facing right; per air move, the tick after the jump its button is pressed on to hit a standing defender; and the jump with that press.                                                                  |
| `startSetup(id)`, `needs(id)`, `TRANCE_FRAMES` | The crafted start state of a move (the trance with its whole timer and the whirl it needs, 100 `meter`; a guard cancel out of blockstun with 50), as a `FighterSetup` of `@mortal-doctrine/analysis`; what its `requires` needs; the trance's length. |
| `MATCHUP`                                      | The Dervish in the matchup matrix (`matchup` of `@mortal-doctrine/analysis`): `START` with the air moves timed and the guard cancels' buttons, and `startSetup`.                                                                                      |
| `COMBO_STARTS`                                 | The Dervish's named-state starts in the combo explorer (`combos` of `@mortal-doctrine/analysis`): `none` (the default), `whirl 3`, and `trance` with its whole timer.                                                                                 |

Each plan factory (`createCaravan`, `createWhirlwind`, and what `planPolicy` returns) and `view` take an optional
`Perception` of `@mortal-doctrine/analysis` (human error, M5.03): the plan then sees its opponent
through it, techs a throw when it sees the opponent in its `throw` action, and each `neutral` or
`follow` answer may be dropped (played as as many neutral frames). With none it plays as before.

The `Policy` type is `@mortal-doctrine/simulation/testing`'s; how differently the two plans play
is `profileDistance` of `@mortal-doctrine/analysis`; what each plan did is the match statistics of
`@mortal-doctrine/analysis` (`checkMatch` of its `./testing` plays the match and checks their
conservation invariants): move starts by id and how each started, the `meter` spent by use
(`resources.meter.spent`: the guard cancels under `stun`, the advancing cancel under `cancel`,
`grand-finale` under `move`) and the trances entered (`states.trance.values.on.entries`). The
whirl spent on plain follow-ups (each start times its move's `onStart` amount) and each trance's
highest and final whirl are read from the result and the events in the tests.

## The data

Plain data in `src/`, one file per part:

| File                  | Export         | Holds                                                                                            |
| --------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| `src/commands.ts`     | `COMMANDS`     | The 13 commands of dervish.md's "Move list".                                                     |
| `src/moves.ts`        | `COMBAT`       | The combat data: the 26 moves in priority order, `meter`, `whirl` and `trance`, the hurtboxes.   |
| `src/rig.ts`          | `RIG`          | The rig: bones, slots, attachments and anchors ([Rig and art](#rig-and-art)).                    |
| `src/clips.ts`        | `CLIPS`        | The clip table: a clip per move and throw, the stun, neutral and match clips ([Clips](#clips)).  |
| `src/presentation.ts` | `PRESENTATION` | His own effects, cues and their mapping ([Effects and sounds](#effects-and-sounds)).             |
| `src/index.ts`        | `DERVISH`      | The definition: the parts and the movement parameters (the mannequin's values, as a first pass). |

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
- **Cancel routes** are the 35 entries of dervish.md: the 21 plain edges and 10 trance edges of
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
  - `reel` and `trance-reel` have two entries into each follow-up (#696): on block from the
    frame after the last hit (`reel` 19, `trance-reel` 20, to 30), a string; on hit later, so
    the opponent's hitstun ends first and the follow-up is a reset he can guard: `reel` into
    `over-turn` from 21 to 30 and `under-turn` from 28 to 34, `trance-reel` into
    `trance-over-turn` from 24 to 30 and `trance-under-turn` from 30 to 36. The block entry
    comes first. The engine takes the first entry into a target that can be taken.
  - `toe-tap` into `low-spin` is a string, not a combo (#698): the entry is `on: 'either'` on
    move frames 6 to 11, and `low-spin`'s 12 frames of startup against `toe-tap`'s 12 of hitstun
    mean that on hit the low arrives as the hitstun ends and can be guarded; on block, with 9
    frames of blockstun, it is a frame trap. `toe-tap` into `streamer-skim` is the combo.
  - `air-spin` is one hit group with two boxes, in front of him and behind him.
  - `updraft` lifts him with `motion` (`vy` 600 on move frames 6 to 10; he lands again inside
    its recovery), launches a grounded defender (`launchGrounded`) into a soft knockdown on
    landing, and on its six startup frames replaces his standing hurtbox with one 6000 high.
  - `grand-finale` relaunches an airborne defender low, so its later hits reach.
  - `under-turn` and `trance-under-turn` knock down for 14 frames (soft), `heel-sweep` and the
    last hit of `grand-finale` for 40 (hard).
  - `scaling` is `[100, 90, 80, 70, 60, 50, 40, 30]` and `maxAirHits` is 4, the Bishop's values too
    (the mannequin authors neither).

Nothing in the design needed a field the schemas reject: the box behind him, a `motion` range
with `vx` 0, the hurtbox replacement, a negative `throw.x` and `onHit` on one hit group of two
all parse and behave as the design says (`tests/moves.test.ts`, `tests/whirl.test.ts`).

## Frame data

Measured by `tests/moves.test.ts` from scripted runs (`measure` of
`@mortal-doctrine/simulation/testing`, with his start inputs in `src/testing.ts` and his start states in `tests/frame-data.ts`)
and compared with this table: the test fails, printing the measured table, when they differ. Frames at 60 Hz.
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
  condition, the guard cancels out of standing and crouching blockstun). Each of the 35 cancel
  entries is taken when its `on` holds, and `moveAvailability` names `on` when it does not,
  `cost` one `meter` short, and `requires` when the target's whirl or trance condition fails.
  Also: `updraft` rises, its startup is passed by `streamer-snap` and hit by `toe-tap`;
  `air-spin` hits behind him after a jump over the opponent; `reel` stops when its hits begin
  and `trance-reel` travels further; `reel` into `grand-finale` is one combo of seven hits.
- **Reset after a hit reel** (`tests/reel-reset.test.ts`, #696): `reel` into `over-turn` and
  `under-turn`, and `trance-reel` into the trance versions, played as early as they are taken
  after a hit: the reel's combo ends (2 or 3 hits) before the follow-up hits, which is hit 1 of
  a new combo; a guard taken after the last reel hit blocks the follow-up when it is the right
  one (standing against the high, crouching against the low) and is hit when it is not; blocked,
  the cancel is taken on the same move frame as before, on hit later (authoring choices above). Over the
  production roster, the combo explorer finds no route against a standing or crouching defender
  with a follow-up straight after `reel` or `trance-reel`
  (`apps/studio/tests/balance-combos-dervish-reel.test.ts`).
- **Two playstyles** (`tests/playstyles.test.ts`, `apps/studio/tests/dervish-vs-mannequin.test.ts`):
  the Caravan and Whirlwind plans each play a full match (default rules) against each other,
  from each side, and against the mannequin. Each run logs the plan's move starts, the `meter`
  it spent by use, the whirl it spent on follow-ups and its trances. Caravan enters a trance
  (three in the plan match, two against the mannequin), spends no whirl on a plain follow-up and
  spends `meter` on the guard cancel; Whirlwind never enters a trance, spends its whirl on
  follow-ups and its `meter` on the advancing cancel and `grand-finale`; the plans' move-start
  distance (`profileDistance` of `@mortal-doctrine/analysis`) is at least
  `PLAYSTYLE_DISTANCE_THRESHOLD`, and each run logs the four component distances, the combined
  number and the threshold.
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
soon"). The playstyle tests read, per trance from the events, the highest whirl reached inside it
and the whirl held on the frame it returned to `off`; `tests/playstyles.test.ts` logs both and asserts the list of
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

**`updraft`'s input** (ticket #633, fixed). The design's motion ends on down-forward, a crouch,
and a move starts from the stance at the start of the tick. Since #633 the special's
crouch-motion command holds the tick (combat README, Buffer and cancels, case 1): with A3 pressed
on the down-forward tick, or on the first forward tick after it, `heel-sweep` no longer starts,
and `updraft` starts on the first tick he stands, inside the 5-frame buffer. If he keeps holding
down past the buffer, neither starts; starting it straight from a crouch is left to ticket 0600.
The same now holds for every motion special whose button has a crouching normal (quarter-circle
forward + A2 on the first forward tick is `reel`). `tests/moves.test.ts` shows it; the data and
`SPECIAL_INPUTS.updraft` (forward, down, down-forward, forward, forward + A3) are unchanged.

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

## Rig and art

`src/rig.ts`: a rig of his own, a side view facing right. His left side is the near one: the
left arm and leg are drawn in front of the body, the right ones, and the streamer in his right
hand, behind it. 20 bones, 19 slots, 22 attachments. A sprite starts at its bone's pivot and runs
along the bone, so every part hangs from a joint: the skirt's panels and the waist from a pivot 6
above the hips, under the jacket's sash, so a leaning torso opens no gap.

| Part (dervish.md)                   | Slot and attachments                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `head`                              | `head`: `head` (eyes half closed, a small pleased smile) or `head-trance` (eyes shut, a wide smile: the design's optional second face).                                                     |
| `hat`                               | `hat`. Costume only: its own bone, so it can tilt and lag.                                                                                                                                  |
| `torso`                             | `torso`: the short jacket, open over a shirt, and the sash. Costume only.                                                                                                                   |
| `pelvis`                            | `pelvis`: the waist and the drape between the two panels, the under layer that shows when they flare apart.                                                                                 |
| `skirt-left`, `skirt-right`         | One slot each, one source (`skirt.svg`, drawn flipped for `skirt-right`). `skirt-left` is the panel that swings to his front, `skirt-right` the one behind him. Costume only.               |
| `upper-arm-left`, `upper-arm-right` | One slot each, one source (`upper-arm.svg`).                                                                                                                                                |
| `forearm-left`, `forearm-right`     | One slot each, one source (`forearm.svg`), with the hand. Every unarmed strike uses the left arm; the right hand holds the wand.                                                            |
| `thigh-left`, `thigh-right`         | One slot each, one source (`thigh.svg`), under the skirt; a kick's clip and the crouch list the left leg in front of it.                                                                    |
| `shin-left`, `shin-right`           | One slot each, one source (`shin.svg`), with the soft boot.                                                                                                                                 |
| `streamer-wand`                     | `streamer-wand`, on a bone at the right hand.                                                                                                                                               |
| `streamer-ribbon`                   | A chain of three bones from the wand's tip, one slot each: `streamer-ribbon`, `streamer-ribbon-mid` (the same source) and `streamer-ribbon-tip` (its swallowtail end, a source of its own). |
| `sash-tails`                        | The whirl count (#664), on the `pelvis` bone, over the skirt's front panel and under the jacket: empty at 0 whirl, `sash-tails-1`, `-2` or `-3` at 1, 2 or 3. Costume only.                 |

So the design's 16 parts are 18 slots (the ribbon is three) and one more for the whirl count,
and one slot, `head`, has an alternative attachment.

**The whirl count on him.** The crimson sash has tails that hang from his waist down the front of
the skirt, each ending in a gold tuft: none at 0 whirl, one at 1, two at 2 and three at 3, side
by side, so the count is the number of tails (and of tufts). The first hangs straight down the
middle of the front panel, behind where his near hand rests in idle, so the whole tail shows at
1; the second and third fan out to his front, where the hand covers their tops and their lower
halves and tufts show. The `pelvis` bone carries them, so
they follow his waist in every pose and are mirrored with him. The clip table's
`stateAttachment` (`{ state: 'whirl', slot: 'sash-tails', values }`, `src/clips.ts`) sets the
slot from the counter in every pose `poseFor` returns: neutral, moves, stuns and match clips,
trance off or on. No clip keys the slot. The tails are not in `alternate`: player 2 of a mirror
match keeps their crimson and gold on his slate skirt. Measured (WCAG contrast): their ink
outline against the skirt is 10.0 to 13.7 on cream and 3.5 to 4.6 on slate; the crimson is 3.4
to 4.7 on cream. The skirt needs none for the crouch: the clips shorten its panels along
their length instead (below), and the crouch and the clips that hold it draw the near leg in front
of the skirt, so the knee and the shin show.

Art: `art/` holds `parts.json` and 16 SVG sources (about 540 shapes; with the sources that draw
two parts, about 720 on the figure; the three `sash-tails-N.svg` add 18 shapes a tail),
rasterized into the 22 textures of `assets/` with
`node scripts/content-art.ts characters/dervish`
([Content art](../../docs/development.md#content-art)). Each source says in a comment where its
pivot and its bone's +x are. Colours are plain: a teal jacket, a cream skirt, a crimson sash, a
tan felt hat, brown boots.

**Content rules** ([Content rules](../../docs/content-conventions.md#content-rules); dervish.md,
"Content-rules check"). No figure, no lettering, no calligraphy and no symbol is drawn anywhere:
no source has a `<text>` element, and the trim is abstract only: a gold zigzag band with beads
(the jacket's hem, cuffs and shoulder caps), buttons, stitches, a stripe down the ribbon and the
sash's tails with their gold tufts (plain ribbons, the sash's own cloth). The skirt has no trim: one plain cream cloth with
two folds and a stitched hem in its own colour, no pleats and no band. The hat is plain felt with
no band. No key pose
strikes with the hat, the skirt or the jacket (`tests/striking.test.ts` names each move's
striking part and refuses a costume part). The only weapon is the streamer, a stage performer's
ribbon on a wand: not prayer beads, a staff or anything devotional. Nothing marks a people or a
nation: no flag, emblem, national costume or skin-tone joke (his skin uses the Bishop's
colours); the hat and the skirt are the archetype's dress. He is nobody in particular.

## Clips

`src/clips.ts`: blocked in by M4.12, the move clips animated by M4.13. A pose is
written in world angles (0 forward, 90 up); `clip` turns it into the rig's local rotations and
bakes three things a frame at a time: the hips' height, so the lowest body part is on the ground
line on every frame of a grounded clip; the length of the skirt's panels, so the hem stays above
the feet in a crouch; and the streamer's angles on the ground, so the wand and the ribbon lie on
the floor instead of passing through it. No inverse kinematics and no mesh deformation: the
character definition carries no constraints or meshes, so the poses are forward angles only.

- **Key frames.** A move's clip is as long as its move and holds a key pose on the key frames
  of its data, 0-based as `movePhase` counts them: frame 0 (startup), frame `startup` (first
  active) and frame `startup + active` (first recovery). `air-knee` has no recovery, so it has
  two. 77 key poses in all. A multi-hit move also has a pose of its own on the first frame of
  each later hit group (`reel`: 13 and 18; `trance-spin`: 8 and 11; `trance-reel`: 11, 15 and
  19; `grand-finale`: 10, 13, 16 and 19 with the left forearm, high and low in turn, and 22 with
  the left heel, drawn over the skirt). A plain move and its trance move share one set of poses
  and use as many of the later hits as they have.
- **In-betweens** (`move` in `src/clips.ts`, the same rule for every move): the anticipation, a
  wind-up drawn 15% further back from what comes next and reached a third of the startup before
  the strike (four frames before a second startup pose; a second startup pose held for more
  than three frames is itself drawn 15% further back while it is held, so `over-turn`'s raised
  heel keeps rising); a breakdown a frame before the strike, 70% of the way there, so the strike
  snaps in; the follow-through, the last strike carried 10% on by the last active frame; and the
  recovery settled 75% toward the stance halfway through, fast first. No startup is one held
  pose. Where a pose of the rule needs its own value, the move gives it: the shared turn of the
  four follow-ups (`TURN_IN` to `TURN`, below).
- **Finishing poses** (ticket 0671, [Specials and normals](../../docs/content-conventions.md#specials-and-normals)):
  every special holds its first recovery pose still for 10 frames (`FINISH`, the `hold` of
  `move`), then settles over the rest of its recovery; no normal holds a pose for more than one
  frame of its active and recovery frames. Each finishing pose is bigger than the moves on the
  special's button (the size measure of the rule): `reel` and `trance-reel` stop dead with both
  arms flung out level, front and back, the skirt a bell and the ribbon streaming behind him;
  `updraft` hangs at the top of the gust in the same open pose; `over-turn` lands its heel in a
  long lunge with the left arm thrown up and the streamer flung back; `under-turn` half rises on
  the right knee, the swept leg still out, the left arm thrown up in front; `enter-trance` takes the
  whirler's pose, head back, the streamer hand raised up and back, the left hand out low in front;
  `grand-finale` holds its bow. The trance versions share the poses. Only the 13 poses and holds
  of the specials changed, inside the moves' durations: no frame data, and no normal's clip.
- **A turn** cannot be drawn in a side view. The spins show it with the skirt's bell (the two
  panels swing apart), the hat's lag (it tips one way, then the other on the next hit) and the
  ribbon circling behind him and over the top.
- **Trance.** As clips (what the Animation Lab plays): the four trance moves wear `head-trance`
  on every frame; `enter-trance` changes to it on frame 17, its one active frame; every other
  move clip, every stun clip and every match clip wears `head` on every frame; and
  `clips.neutral` (state `trance`, value `on`) lists a second `idle`, `walk`, `crouch` and `air`
  (`neutral.on.idle` and so on in the Animation Lab), the plain four with `head-trance` on every
  frame: the same poses, lengths and loop, so the face is the only difference. In the match view
  (the game, the Combat Sandbox, the Character Lab, the Match Stage Lab) he wears the face of
  the trance in every pose for as long as the trance runs (#666): the clip table's
  `attachmentsByMode` (`{ state: 'trance', values: { on: { head: 'head-trance' } } }`,
  `src/clips.ts`) sets the `head` slot of every pose `poseFor` returns while the mode is `on`:
  hitstun, blockstun, the air stun, `landing`, `falling`, `down`, `wakeup`, `thrown`, the
  proximity-guard pose, the throw sequences, `win` and `timeOutLoss`, and every move without a
  trance version. The face follows the mode's value and nothing else: `enter-trance` turns the
  trance on on its start tick, so in a match he wears the face from the move's first frame, not
  from clip frame 17; and when the trance runs out inside a stun or a move, the face changes
  back on that tick (the four trance moves key it themselves and keep it to their end)
  (`tests/attachments.test.ts`).
- **Other clips.** `idle`, `walk` (one looping clip for both directions: the clip table has one
  `walk`), `crouch`, `air`, `landing`, hitstun and blockstun (standing, crouching), `airStun`,
  `falling`, `down`, `wakeup`, `thrown`, the two 40-frame throw sequences, and the match clips
  `intro` (a stage bow to an audience that is not there), `win`, `timeOutLoss` and `ko`; and
  the four neutral clips of the trance (`neutral.on.idle`, `.walk`, `.crouch`, `.air`, above).
- **Known limit.** Since #599 the HUD shows the whirl count as pips and a running trance with
  its seconds left, and the clip table picks the neutral clips by the trance (`clips.neutral`):
  a Dervish in a trance wears its face standing, walking, crouching and in the air, in the four
  trance moves and from frame 17 of `enter-trance`. Since #664 the whirl count is on him too, as
  the tails of his sash ([Rig and art](#rig-and-art)), and since #666 the face of the trance is
  on him in every other pose as well (Trance, above). What is still not shown:
  - **No effect follows a running trance.** The gold flash on `enter-trance` marks the start of
    a trance, not that one is running: an effect does not follow the fighter or the trance's
    timer. The round reset returns the trance to `off`.
  - **The marks name a kind of move, not a count.** The marks (Effects and sounds) name a
    "building move" and a "follow-up": the build mark also shows when the counter is already at
    3, and `reel`'s gain (its first hit group only, on hit) has no mark, because a mapping cannot
    single out one hit group. The tails of his sash show the count, that gain included.
- **Non-move clips** are M4.12's: the review of the played round's frame strips (walk, crouch,
  jump, hitstun, blockstun, down, wake-up) found no defect in them, so none was changed; the
  neutral clips of the trance are the same four with the other face. The match samples one
  clip per fighter as before, so the frame budget measured with two Dervishes
  ([Diagnostics and performance](../../docs/development.md#m413-dervish-2026-12-25-combat-sandbox))
  stands.

### Authoring notes: startups

Per [Character art](../../docs/content-conventions.md#character-art), a look-alike startup is
recorded here or it is a defect. The design allows one.

| Move                | Startup pose (frame 0)                                                   | Strikes with                     | Shared startup       |
| ------------------- | ------------------------------------------------------------------------ | -------------------------------- | -------------------- |
| `palm`              | Left palm drawn back to the hip                                          | Left palm                        | none                 |
| `toe-tap`           | Crouched, left knee lifted                                               | Left foot                        | none                 |
| `air-knee`          | Airborne, both legs tucked under him                                     | Left knee                        | none                 |
| `streamer-snap`     | Wand drawn back level at the hip, ribbon behind him, leaning back        | Streamer                         | none                 |
| `streamer-skim`     | Crouched, wand drawn back low, ribbon on the floor behind him            | Streamer                         | none                 |
| `air-heel`          | Airborne, left knee chambered high                                       | Left heel                        | none                 |
| `streamer-lash`     | Wand drawn far back over the shoulder, ribbon hanging behind him         | Streamer                         | none                 |
| `heel-sweep`        | Crouched, left leg coiled under him                                      | Left heel                        | none                 |
| `air-lash`          | Airborne, wand raised behind his head                                    | Streamer                         | none                 |
| `spin`              | Upright, left arm wound across his chest                                 | Left forearm (a backhand)        | none (`trance-spin`) |
| `trance-spin`       | As `spin`, with the face of the trance                                   | Left forearm (a backhand)        | none (`spin`)        |
| `low-spin`          | Crouched, folded low over his knees, arms wrapped in                     | Left heel (a turning sweep)      | none                 |
| `air-spin`          | Airborne, arms folded across his chest                                   | Both forearms, one to each side  | none                 |
| `reel`              | Leaning into a run, both arms opening, a step forward                    | Left forearm                     | none (`trance-reel`) |
| `trance-reel`       | As `reel`, with the face of the trance                                   | Left forearm                     | none (`reel`)        |
| `updraft`           | Coiled low, head tucked, left forearm drawn in to his chest              | Left forearm (a rising turn)     | none                 |
| `over-turn`         | The start of the turn on the spot: upright, arms low, the skirt swinging | Left heel (a dropping kick)      | with the three below |
| `trance-over-turn`  | The same turn, with the face of the trance                               | Left heel (a dropping kick)      | with the turns       |
| `under-turn`        | The same turn                                                            | Left shin (a turning sweep)      | with the turns       |
| `trance-under-turn` | The same turn, with the face of the trance                               | Left shin (a turning sweep)      | with the turns       |
| `enter-trance`      | Standing still, arms crossed on his chest                                | Nothing (no hitbox)              | none                 |
| `grand-finale`      | Both arms flung up and wide, the ribbon high: a showman's flourish       | Left forearm, then the left heel | none                 |
| `throw`             | Both hands raised open in front of him                                   | Hands (a grab)                   | none                 |
| `back-throw`        | Weight on the back foot, left arm drawn back, right arm reaching         | Hands (a grab)                   | none                 |
| `guard-cancel`      | Both forearms up in the guard, the wand upright                          | Left forearm (a shove)           | none                 |
| `guard-cancel-low`  | Crouched, both forearms up in the guard                                  | Left forearm (a shove)           | none                 |

**The one deliberate look-alike** (dervish.md, "Deliberate look-alike startup"): `over-turn` and
`under-turn`, and their trance versions, show the same motion, the turn on the spot, for their
first 7 frames (move frames 0 to 6: from `TURN_IN` on frame 0, the skirt swinging and the ribbon
trailing low, to `TURN` on frame 6, legs crossed, the skirt a full bell, the hat lagging and the
ribbon circling up, in `src/clips.ts`; `tests/presentation.test.ts` holds the four identical on
each of those frames, apart from the face, and every frame different from the one before). From
frame 7 they part, and by
frame 10 they are apart: the left leg is up and the body leans back for the overhead (the heel
then stays up, still rising, for 10 frames, 8 in the trance), or the body has dropped over the
right knee for the sweep. Reason, from the design: they are the high/low follow-up the opponent must guess
between, and that guess is what whirl buys; the overhead stays reactable after the shared part.

**A trance move and its plain move** share their poses on purpose (dervish.md: "same pose, but the
trance versions are faster and the trance itself shows on him"): they are the same move to the
opponent, on different frames, and never both available. The trance versions wear `head-trance`.

**Kept distinct** (dervish.md, "Key poses to keep distinct"): `spin` (upright, one arm wound
across the chest, then out level) against `reel` (leaning forward from frame 0, both arms
opening, then both out); `updraft` (coiled low, arms drawn in, then risen with the forearm
upright) against every other spin (arms out); `streamer-snap` (wand level at the hip, then
thrust level) against `streamer-lash` (wand far back over the shoulder) against `streamer-skim`
(crouched, wand low); `enter-trance` (still, arms crossed on the chest, the head tilting back,
both arms on his chest from frame 0 until he lets go in the recovery) against every attack. The four air moves start from the airborne
stance and differ on frame 0 in their legs (`air-knee`, `air-heel`) or arms (`air-lash`,
`air-spin`); the guard cancels start from the guard, standing and crouching.

**Specials and normals (ticket 0671).** A special's finishing pose (Finishing poses, above) is
its read after the strike: no normal holds still, and no normal's largest key pose is as big as
a special's on the same button. Measured by `tests/specials.test.ts` (holds: every special 10,
every normal 1; sizes in the docs rule's check results).

**Review report (M4.13).** From the key-pose screenshots, the sheet of every move's frame 0 and
the frame strips of the final clips (Review evidence, below). No pair of different moves was
found with the same startup, and no pose was changed after the review. Hard to tell apart at
game scale, apart from the recorded look-alikes:

- A trance move and its plain move (`spin`, `reel`, `over-turn`, `under-turn`): the same poses
  by design, told apart by the face only, which is small at game scale, and by their speed.
- `toe-tap` and `heel-sweep` on frame 0: both crouched with the left leg drawn up (the knee
  lifted in front, or the leg coiled under him with the body further forward).
- `air-knee` and `air-heel` on frame 0: both airborne with the left leg drawn up (tucked under
  him, or the knee chambered high); `air-lash` and `air-spin` differ clearly (wand behind the
  head; arms folded).
- `enter-trance`, `guard-cancel` and `streamer-snap` on frame 0: all upright with the arms close
  to the chest. They differ in the wand (upright in front in the guard cancel, level behind the
  hip in the snap) and in the lean; `enter-trance` then stays still, which is its tell.
- `spin` and the shared turn of the follow-ups on frame 0: both upright with the ribbon low
  behind him (the left arm is wound across the chest in `spin`, low in the turn). A follow-up
  is usually cancelled into from `spin`, so the two are seen one after the other.

`tests/presentation.test.ts` holds every frame-0 pose different from every other but for the
recorded sets; whether an opponent reads them in play is a playtesting call.

**Striking surfaces and boxes.** `tests/striking.test.ts` checks, on each move's first active
frame, that the part in "Strikes with" is inside or touching each hitbox of the first hit (or the
throw's box). In an unarmed strike the streamer hand is drawn back behind him, so the ribbon is
not in the box. One disagreement is left to the data: `air-spin`'s two boxes sit at his legs and
skirt hem (10 below his origin to 50 above), below where forearms can be; the pose dips and
swings both arms steeply down so the hands touch the top of each box. Ticket #655 proposes
raising the boxes to forearm height. `src/moves.ts` is unchanged.

### Review evidence

The Character Lab shows a move's key poses side by side and its stepped pose with its boxes:
`/labs/character?character=dervish&move=<move>&frame=<frame>` (Studio dev server, port 5174),
with `frame` 0, the move's `startup` and its `startup + active`; with `frame` at `startup`, one
screenshot of the figure under the move list holds the three key poses and the first active frame
with its boxes. The stand, deep-crouch and knee-raise poses are in the Animation Lab:
`/labs/animation?rig=character-dervish&clip=idle&frame=0`, `clip=crouch` and
`clip=moves.air-knee&frame=5`. The part sheet is the 22 files of `assets/textures/`, one per
attachment id. Beside the Bishop and the mannequin at game scale: the Combat Sandbox, "P1 The
Dervish" with "P2 The Bishop" or "P2 Mannequin". `e2e/studio-character.spec.ts` (a move's key
poses and boxes) and `e2e/studio-sandbox.spec.ts` (him against the mannequin, then the Bishop)
save a screenshot to their test output.

The M4.13 evidence (ticket 0589's job artifacts, with the script that made it, `evidence.mjs`)
was made with Playwright against the Studio dev server
(`pnpm --filter @mortal-doctrine/studio exec vite --port <free port> --strictPort`), and can be
made again the same way:

- **Per move:** the Character Lab's key poses side by side, from
  `/labs/character?character=dervish&move=<move>&frame=<startup>`, and a frame strip of every
  move frame: from `/labs/character?character=dervish&move=<move>&frame=0`, press Step once per
  frame and capture the stepped pose (the right quarter of the canvas, with its boxes), numbered
  and bordered by phase. Frame 0 of all 26 moves on one sheet, the same way.
- **A played round:** `/labs/sandbox`, "P1 The Dervish" and "P2 The Dervish", Pause, Reset, then
  Step with the keys held: both walk in (D and Numpad 4, 52 ticks), then P1 `spin` (J),
  `under-turn` (S, S+A, A, A+U), `spin`, `low-spin` (S, S+J), `spin`, P2 `streamer-snap` (2),
  P1 `enter-trance` (S, S+A, A, A+J), `trance-spin` (J), `updraft` (D, S, S+D, D, D+O) and
  `palm` (U), walking in (D) between them; the canvas every second tick.
- **The trance off and on:** the same run's canvas on `spin`'s first active frame (off), on
  move frame 19 of `enter-trance` and on `trance-spin`'s first active frame (on).
- **The trance in neutral** (`evidence.mjs neutral`): `/labs/sandbox`, "P1 The Dervish" and "P2
  The Dervish", Pause, Reset, then Step with the keys held; the canvas and a close-up of P1 on
  each named tick. Standing, trance off (tick 1). Then three whiffed `spin`s for 3 whirl (J,
  then 44 ticks, three times: tick 136), `enter-trance` (S, S+A, A, A+J: tick 140) and 45 ticks
  until he is free (tick 185): standing, trance on. Walking back (A for 8 ticks: tick 193),
  crouching (S for 4: tick 197), and in the air (2 ticks, W, then 12: tick 212), all with the
  trance on. P2 never moves and keeps the everyday face. The clips alone are in the Animation
  Lab: `/labs/animation?rig=character-dervish&clip=neutral.on.idle&frame=0` (and
  `neutral.on.walk`, `neutral.on.crouch`, `neutral.on.air`).
- **The marks:** the same run's canvas eight ticks after `spin` starts and after `updraft` hits
  (the building move's teal burst) and eight ticks after `under-turn` starts (the follow-up's
  crimson burst). An effect ages with the stepped ticks, so it is still spreading there.

The ticket 0671 evidence (its job artifacts, `evidence/`, with the script `evidence.mjs`) is made
the same way:

- **Per special, beside its normal:** the frame strip of every move frame of the special (from
  `/labs/character?character=dervish&move=<special>&frame=0`, Step once per frame, the stepped
  pose captured) beside the strip of the standing normal on its button (`reel` beside
  `streamer-snap`, `updraft`, `over-turn` and `grand-finale` beside `streamer-lash`,
  `under-turn` beside `palm`, `enter-trance` beside `spin`; the trance versions beside the same).
- **A normal, then the special:** `/labs/sandbox`, "P1 The Dervish" and "P2 The Dervish", Pause,
  Reset, both walk in (D and Numpad 4), then P1 `streamer-snap` (I) and, once free, `reel`
  (S, S+D, D, D+I), both hitting; the canvas every second tick, and on `reel`'s start tick and
  its hit ticks. Listen to it live at `/labs/sandbox` for the cues: the capture has no sound.

## Effects and sounds

`src/presentation.ts` (M4.13, the format of M4.05): his own effects (ids `dervish/<name>`) and
cues (on the audio package's `TONES`) and what each event of his maps to. Everything else uses
the match's core defaults (a block, a command: the command flash and tone of every press, a
special's included). He has no projectile, so
`projectiles` is absent. `alternate` is player 2's colours in a mirror match: the skirt
multiplied by `0x8094c0` (cream to slate) and the jacket by `0xff80ff` (teal to navy)
(`tests/alternate.test.ts`).

| Event                                                             | Effect                                                     | Cue                                         |
| ----------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| Any hit of his (`events.hit`), his normals' hits                  | `dervish/hit-spark`: a teal spark                          | `dervish/hit`: a thump                      |
| `streamer-snap`, `streamer-skim`, `streamer-lash`, `air-lash` hit | `dervish/ribbon-snap`: pink sparks, the ribbon's colour    | `dervish/ribbon`: a clack                   |
| `spin` start (a building move)                                    | `dervish/whirl-build`: a teal burst at his skirt           | `dervish/whirl-build`: a high tone          |
| `low-spin` start (a building move)                                | `dervish/whirl-build`                                      | `dervish/whirl-build`                       |
| `air-spin` hit (a building move)                                  | `dervish/whirl-build`, where it lands                      | `dervish/whirl-build`                       |
| `reel` start, `trance-reel` start                                 | `dervish/reel-rush`: a big cream burst at his skirt        | `dervish/reel-rush`: a rising tone          |
| `reel` hit, `trance-reel` hit                                     | `dervish/reel-burst`: a big cream burst                    | `dervish/reel`: a low thud or a sting       |
| `updraft` start                                                   | `dervish/updraft-gust`: a big cream gust at his skirt      | `dervish/updraft`: a rising tone            |
| `updraft` hit (a building move)                                   | `dervish/whirl-build`, where it lands                      | `dervish/updraft-hit`: a low thud           |
| `over-turn` start, `under-turn` start (a follow-up)               | `dervish/whirl-spend`: a big crimson burst at his skirt    | `dervish/whirl-spend`: a long sting         |
| `trance-over-turn` start, `trance-under-turn` start               | `dervish/trance-flare`: a big pale-gold flash at his skirt | `dervish/trance-turn`: a bell               |
| The four follow-ups' hits                                         | `dervish/turn-crash`: a crimson burst                      | `dervish/turn-hit`: a low thud              |
| `enter-trance` start (the trance marker)                          | `dervish/trance`: a big pale-gold flash at his chest       | `dervish/trance`: a bell                    |
| `grand-finale` start                                              | `dervish/finale-flash`: a big pale-gold flash              | `dervish/finale`: a long sting              |
| `grand-finale` hit                                                | `dervish/finale-burst`: a big pale-gold burst              | `dervish/finale-hit`: a low thud or a sting |

The two marks name a kind of move, not a count: the count is the tails of his sash
([Rig and art](#rig-and-art)). A
**building move** shows its mark on the one event that is its whirl gain: `spin` and `low-spin`
when they start, also on a whiff; `air-spin` and `updraft` when they hit, and nothing when they
are blocked (a block uses the core default). `reel` has no mark. A **follow-up** shows its mark
when it starts, which is when it spends whirl; the trance follow-ups spend none and flare gold
instead.

**Specials and normals** (ticket 0671, [the rule](../../docs/content-conventions.md#specials-and-normals)):
every special has its own start and its own hit; each start effect is at least twice his hit
spark (a sprite's size, a burst's reach both ways: 120 to 170 against 42), bigger and no
shorter-lived than anything a normal shows (the command flash, 40 and 400 ms; the ribbon snap,
100), and its cues use none of a normal's tones: no command tone (every press plays one), no
thump and no clack. They share the five left (`jump-voice`, `land-thud`, `wall-sting`,
`round-bell`, `ko-boom`) among themselves and with the A4 moves: the trance's bell is the round
bell's tone, the stings the wall's. One recorded exception: `updraft` hits with the build mark
(it is a building move) and its own cue. His normals map no start: they start with the command
flash and tone alone, and hit with his teal spark or, the streamer's, the pink snap. Changed by
the ticket: `reel`, `trance-reel`, `trance-over-turn` and `trance-under-turn` gained a start;
the follow-ups and `grand-finale` a hit cue and the follow-ups a hit effect; `updraft-gust`
grew (90 to 130, 350 to 450 ms), `reel-burst` grew (a 140 reach to 180) and `whirl-spend` grew
(150 to 170, 500 ms); `dervish/reel` moved off the thump (to a low thud or a sting) and
`dervish/whirl-spend` off the low command tone (to the sting). The effects are colour flashes and
bursts in his costume's colours only: no symbol, no lettering and no devotional object.

## Combat Sandbox

The Dervish is **playable in the Combat Sandbox** (`/labs/sandbox`): the "Fighters" buttons pick
each player's character among the loaded packages (`apps/studio/src/labs/sandbox/fighters.ts`),
the mannequin being the default. The Sandbox's free-play health refill applies to him too (health
refills when a combo ends): it is the Sandbox's rule, not his data's. Air blocking is the
mannequin's playground rule only; he keeps his own data's `airBlock` (absent, so off), so he
cannot block in the air there either. His controls are listed under the lab's bindings, and his
whirl and trance show in the lab's named-state readout, and his whirl on him as the tails of his
sash.
The game app's roster lists him since M4.15.

## Tests

- `tests/definition.test.ts`: the definition parses and loads, parses equal from a JSON round
  trip; the 26 moves in the design's order; the 13 commands; the mechanic's rules as fields; the
  universal mechanics on the data.
- `tests/presentation.test.ts`: `loadCharacter` accepts the definition, also from JSON, with no
  clip gap (26 moves, 2 throw sequences, 4 match clips); every move's clip has a key pose on
  each key frame of its data, read from `startup`, `active` and `recovery` alone (77 in all), and
  consecutive key poses differ; each clip is as long as its move, a multi-hit move has a key on
  the first frame of every hit group, every clip has more keys than key poses and no startup
  holds one pose for more than half its frames; the frame-0 poses are pairwise different but for
  the recorded sets (the four turns, identical on frames 0 to 6 and apart by frame 7, and each
  trance move with its plain move, told apart by the face); his effects, cues and mapping load
  with `dervish/` ids, the build mark is mapped on exactly its four events and no projectile
  texture is named; the manifest has exactly the rig's 22 attachments and every file exists.
- `tests/attachments.test.ts`: on every frame of every move clip the `head` slot shows
  `head-trance` exactly in the four trance moves and from frame 17 of `enter-trance`;
  `clips.neutral` is keyed by `trance` for `on` only, and each of its four clips is the plain
  clip (same length and bone transforms on every frame) with `head-trance`; in a session a
  Dervish shows `head` before `enter-trance`, the `on` clips with `head-trance` standing,
  walking, crouching and in the air while the trance runs, and `head` again once its timer has
  run out, while the opponent shows `head` throughout. The trance in every pose (#666): the clip
  table's `attachmentsByMode` names `trance`, `on` and `head: 'head-trance'`; in scripted
  sessions with the trance on, `poseFor` shows `head-trance` on every tick, with ticks reached
  in hitstun (the opponent's `palm`), the proximity guard and blockstun, the air stun and
  `landing`, `falling`, `thrown`, `down` and `wakeup`, his own throw and its sequence, `palm`,
  `streamer-snap`, `updraft` and `grand-finale`, while the clip as sampled shows `head`; the
  same sessions with the trance off show `head`; a `round-end` snapshot shows it in `win` and
  `timeOutLoss` with the trance on and `head` with it off; `enter-trance` shows it from its
  first frame in a session; a trance that runs out inside a hitstun changes the face back on
  that tick; and the opponent shows `head` on every tick. The whirl count (#664): the clip table's
  `stateAttachment` names `whirl`, `sash-tails` and one attachment for each of 1, 2 and 3; no
  clip keys the slot; standing, walking, crouching and in the air, trance off and on, the slot
  shows four different values for whirl 0 to 3 (nothing at 0) while the opponent at 0 shows
  nothing; and in a session of three `spin`s, an `over-turn`, a fourth `spin` and
  `enter-trance` the slot equals the counter's attachment on every tick and changes on exactly
  the ticks the counter does.
- `tests/specials.test.ts` (ticket 0671): the rule of
  [Specials and normals](../../docs/content-conventions.md#specials-and-normals), driven by the
  definition (specials from the commands' motions, the command tones and flash from the core
  `command` cue and effect): every special starts and hits with his own effect and cue, on none
  of a normal's ids or tones; no normal starts with one; every start effect is twice his hit
  spark, lives at least 400 ms and outsizes and outlives every normal's effect; every special
  holds a pose at least 6 frames, longer than any grounded normal; and its largest key pose
  outsizes the moves on its button.
- `tests/effects.test.ts`: a headless Dervish-against-Dervish run through `matchEffects`,
  `toneAudio` (fake audio context) and `createPresenter`: the start and both hits of `reel`, the
  start of `enter-trance`, of two
  `spin`s, a `low-spin` and an `under-turn`, an `updraft` hit and a `palm` hit each spawn his
  effect and play his cue once, and a blocked `updraft` shows none of his; presenting a frame
  again adds none; the recording played back with `@mortal-doctrine/replay` gives the same.
- `tests/grounded.test.ts`: on every frame of every grounded clip (the trance's `idle`, `walk`
  and `crouch` included) the lowest drawn point is on the ground line; `down` and `ko` lie on the floor; the wake-up never sinks into it.
- `tests/headroom.test.ts`: under the production camera the hat, the wand and the ribbon stay
  below the viewport top standing, through full jumps, in the four air moves, in `updraft` and
  in `streamer-lash`. Standing they also stay below the HUD's meter and state rows (screen y 80,
  `hudRowsBottom(3)`), as does the top of every frame of `idle`, `walk`, `crouch` and the
  grounded trance neutral clips at the closest framing (#677).
- `tests/limbs.test.ts`: on every frame of every clip each part's pivot is on its parent's
  joint: the limbs, the hat, both skirt panels, the wand in the right hand and each ribbon bone.
- `tests/striking.test.ts`: on each move's first active frame its striking part is inside or
  touching each box of the first hit; no move strikes with a costume part.
- `tests/moves.test.ts`: every move starts; the cancel graph; the frame-data table above and the
  design's ranges.
- `tests/whirl.test.ts`: whirl, the trance and the three uses of `meter`.
- `tests/playstyles.test.ts`: the two plans against each other, and the whirl built in a trance.
- `tests/counterplay.test.ts`: counterplay, the answer matrix, the plans against their
  counter-policies; and the matchup matrix of the mirror (`@mortal-doctrine/analysis`) against
  both: every move-based answer has its cell, and what has none is listed by name (#688).
- `tests/determinism.test.ts`: repeat, restore, replay and mirror over one long match.
- `tests/harness.ts` and `tests/frame-data.ts` are their shared helpers: his crafted start
  states and the measurer's parameters (the start inputs are `./testing`'s `START`). The character-independent helpers
  (scripted inputs, the run loop, `playMatch`, the `route` policy that plays a route through his
  cancels, the frame-data measurer, the mirror helpers) are
  `@mortal-doctrine/simulation/testing`'s. `tests/poses.ts` is the pose tests' (the loaded
  character, its clips by table key, the drawn span of a pose, up and across).
