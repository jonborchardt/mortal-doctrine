# @mortal-doctrine/character-bishop

**Layer:** `content` · **May depend on:** `simulation` (the `CharacterDefinitionData` type; in
`./testing` also `createInitialState` and `step`), `combat` and `commands` (the `Move`,
`FighterCombatData` and `CommandDefinition` types) and `sim-core` (`InputBit`, in `./testing`):
public entry points only. Tests also use `movement/testing` (the mirror helpers), `replay` and
Node `fs` (to read this README).

The Bishop, the Christian fighter of M4, as designed in
[docs/characters/bishop.md](../../docs/characters/bishop.md): the **gameplay part** of his
character definition (ticket 0584, M4.08). He has no `presentation` yet: the rig, part art and
clips are M4.09 (#585) and the move animation, effects, sounds and projectile art M4.10 (#586).
The numbers are a first pass inside the design's ranges; final balance comes from playtesting.

**Used by:** `apps/studio/tests/bishop-vs-mannequin.test.ts` (headless) only. Nothing mounts
him yet: see [Combat Sandbox](#combat-sandbox).

## API

| Export   | Entry       | Meaning                                                                                                                                                        |
| -------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BISHOP` | `.`         | The character definition (`id` `bishop`), gameplay only: 27 moves, 12 commands, the `testament` mode, `meter`, the movement parameters. No `presentation` key. |
| Fixtures | `./testing` | The two scripted game plans and what the playstyle tests share (below). For tests only; `src/index.ts` does not import it. Not an AI opponent (that is M5).    |

`parseCharacterDefinition(BISHOP)` (`@mortal-doctrine/simulation`) accepts it and gives the
`gameplay` part `createInitialState` options are built from. `loadCharacter`
(`@mortal-doctrine/match-view`) rejects it until it has a `presentation`.

`./testing`:

| Export                                    | Meaning                                                                                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createPulpit()`, `createMission()`       | A fresh `Policy` for each playstyle of bishop.md. A policy keeps its own memory (queued inputs, a rotation counter): one per player and match.                 |
| `Policy`                                  | `(state, player) => InputFrame`: one player's input for the tick about to run, read from the state before it.                                                  |
| `planPolicy(create)`, `Plan`, `guard`     | Builds a policy from a plan: what to do when free (`neutral`) and inside a move (`follow`). Every such policy guards by level while stunned and techs a throw. |
| `view(state, player)`, `View`             | What a policy reads of a snapshot from one side: distance, Testament, `meter`, the move it is in, whether it is threatened.                                    |
| `SPECIAL_INPUTS`                          | The input frames of the four motion specials, facing right.                                                                                                    |
| `playMatch(options, policies, maxTicks?)` | Plays a session with match rules to `match-end`; returns the last state and every event.                                                                       |
| `planReport(events, player, moves)`       | One player's move starts by id, the `meter` he spent by use (guard cancel, Testament cancel, `final-appeal`) and his Testament switches.                       |
| `coreMoves(report, share?)`               | The moves that make up 80% of a report's starts.                                                                                                               |

## The data

Plain data in `src/`, one file per part:

| File              | Export     | Holds                                                                                                |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| `src/commands.ts` | `COMMANDS` | The 12 commands of bishop.md's "Move list".                                                          |
| `src/moves.ts`    | `COMBAT`   | The combat data: the 27 moves in priority order, `meter`, the `testament` mode, the hurtboxes.       |
| `src/index.ts`    | `BISHOP`   | The definition: the two parts and the movement parameters (the mannequin's values, as a first pass). |

- **Testament (A4).** One untimed mode, `testament`, values `new` (the default) and `old`.
  `turn-old` and `turn-new` (15 frames, no hitbox, no guard) switch it with one `enter` at
  `onStart`. Nine moves require `new`, eleven `old`, seven neither (the air normals, the throws,
  the guard cancels): the same command and stance start a different move in each Testament. The
  round reset returns it to `new` (`resetCombat`); `meter` is carried.
- **Meter.** 0 to 100, 0 at the start of a match. A hit gains a tenth of its damage, a block
  half of that (the purse 5 and 2), being hit 3; a whiff and a throw gain nothing. Three uses:
  the guard cancel (A3 + A4 out of blockstun, 50, standing and crouching), a Testament switch
  out of `outreach`, `chain-swing` or `collection` (25, on the cancel entry) and `final-appeal`
  (50, on the move).
- **Move list order** is bishop.md's: the specials first (a motion wins over the button it also
  fires, and `final-appeal`, whose input ends on forward + A3, over an overhead), the switches
  before the heavies (A3 + A4 from neutral switches), `back-throw` before `throw`, the guard
  cancels last (they start only out of blockstun).
- **Cancel routes** are the 21 edges of bishop.md's graph. `glad-hand` cancels into `outreach`
  from move frame 15, late enough that a blocked one leaves a gap (a frame trap), while a landed
  one combos.
- **Shared command ids.** `heavy`, `throw`, `back-throw` and `guard-cancel` are defined exactly
  as the mannequin's, so a session with both characters can merge the two command lists.
- **Authoring choices the design leaves to the data.** `box-drop` is a low launch
  (`launchGrounded`) into its soft knockdown on landing, not a knockdown on the hit, because
  nothing hits a fighter that is down and the design cancels it into `final-appeal` on hit.
  `chain-swing` and `final-appeal` relaunch an airborne defender low, so their later hits reach
  after a `hoist`. The air moves' proximity boxes reach down to the ground from the top of a
  jump. `scaling` and `maxAirHits` are absent, as in the mannequin's data.

Nothing in the design needed a field the schemas reject.

## Frame data

Measured by `tests/moves.test.ts` from scripted runs (`tests/frame-data.ts`) and compared with
this table: the test fails, printing the measured table, when they differ. Frames at 60 Hz.
"On hit" and "On block" are his advantage: the tick the defender's stun ends minus the tick his
move ends (`KD`: the hit knocks down or launches into a knockdown). "Level" is which guard
stops it, found by running the move into a standing and a crouching guard. The defender stands
at point blank (the pushboxes touch) unless "Reference" says otherwise. The air moves end when
he lands (`landing`), and their advantage varies with the height of the hit (`-`).

<!-- frame-data:start -->

| Move               | Startup | Active  | Recovery | Total | On hit | On block    | Damage        | Level | Reference                                                 |
| ------------------ | ------- | ------- | -------- | ----- | ------ | ----------- | ------------- | ----- | --------------------------------------------------------- |
| `final-appeal`     | 10      | 14      | 38       | 62    | KD     | -25         | 70 + 70 + 100 | mid   | point blank                                               |
| `collection`       | 16      | -       | 32       | 48    | -5     | -6          | 55            | mid   | the purse, at point blank                                 |
| `chain-swing`      | 18      | 7       | 24       | 49    | -2     | -10         | 55 + 55       | mid   | point blank                                               |
| `outreach`         | 13      | 5       | 18       | 36    | +2     | -5          | 85            | mid   | point blank                                               |
| `finger-wag`       | 22      | 3       | 15       | 40    | +3     | -5          | 65            | high  | point blank                                               |
| `box-drop`         | 22      | 3       | 24       | 49    | KD     | -9          | 120           | high  | point blank                                               |
| `turn-old`         | -       | -       | -        | 15    | -      | -           | 0             | -     | no hitbox                                                 |
| `turn-new`         | -       | -       | -        | 15    | -      | -           | 0             | -     | no hitbox                                                 |
| `glad-hand`        | 11      | 3       | 17       | 31    | 0      | -4          | 75            | mid   | point blank                                               |
| `leg-sweep`        | 11      | 3       | 24       | 38    | KD     | -11         | 75            | low   | point blank                                               |
| `hoist`            | 10      | 4       | 28       | 42    | KD     | -16         | 85            | mid   | point blank                                               |
| `box-drag`         | 13      | 4       | 20       | 37    | KD     | -8          | 70            | low   | point blank                                               |
| `air-stomp`        | 11      | 5       | landing  | -     | -      | -           | 80            | high  | neutral jump; the hit: the button 20 ticks after the jump |
| `usher`            | 7       | 3       | 11       | 21    | +2     | -1          | 50            | mid   | point blank                                               |
| `shin-kick`        | 8       | 3       | 12       | 23    | +2     | -2          | 45            | low   | point blank                                               |
| `banner-swing`     | 12      | 4       | 18       | 34    | -1     | -7          | 75            | mid   | point blank                                               |
| `pole-prod`        | 11      | 4       | 18       | 33    | -1     | -7          | 60            | mid   | point blank; it passes over a crouching defender          |
| `air-kick`         | 8       | 7       | landing  | -     | -      | -           | 55            | high  | neutral jump; the hit: the button 23 ticks after the jump |
| `open-hand`        | 4       | 2       | 7        | 13    | +4     | +1          | 30            | mid   | point blank                                               |
| `knuckle-rap`      | 5       | 2       | 8        | 15    | +3     | 0           | 30            | mid   | point blank                                               |
| `pole-jab`         | 7       | 3       | 13       | 23    | +5     | -4          | 50            | mid   | point blank                                               |
| `pole-skim`        | 10      | 3       | 15       | 28    | +1     | -6          | 45            | low   | point blank                                               |
| `air-knee`         | 5       | landing | landing  | -     | -      | -           | 35            | high  | neutral jump; the hit: the button 26 ticks after the jump |
| `back-throw`       | 5       | 2       | 22       | 29    | KD     | unblockable | 110           | throw | point blank                                               |
| `throw`            | 5       | 2       | 22       | 29    | KD     | unblockable | 110           | throw | point blank                                               |
| `guard-cancel`     | 4       | 3       | 20       | 27    | +2     | -14         | 40            | mid   | out of a blocked `open-hand`                              |
| `guard-cancel-low` | 4       | 3       | 20       | 27    | +2     | -14         | 40            | mid   | out of a blocked `open-hand`                              |

<!-- frame-data:end -->

A 25-`meter` `turn-old` out of `outreach` leaves him +9 on hit (enough to link `pole-jab`, 7)
and +2 on block. Every value is inside bishop.md's range (`tests/moves.test.ts` holds the ranges).

## Evidence

All headless, through `step`. Player 1 of the Bishop's own tests is a second Bishop, because a
content package may not depend on another one; the mannequin is the opponent in the Studio test.

- **Mechanic** (`tests/testament.test.ts`): A4 switches New to Old and back; per command and
  stance, `moveAvailability` lists the New move available and the Old one unavailable in `new`
  and the reverse in `old`; the round reset returns the Testament to `new` and keeps the `meter`.
- **Meter** (same file): the guard cancel starts out of blockstun with 50 and spends exactly 50,
  not with 49, and not from neutral (A3 + A4 there starts `turn-old`, or `turn-new` in `old`),
  hitstun or a move; `final-appeal` spends 50 (with 49 the same input is `box-drop`); each
  costed Testament cancel is taken with 25, spends exactly 25, and is not taken with 24.
- **Moves and routes** (`tests/moves.test.ts`): every move starts from each start state the
  design gives it; each of the 21 cancel edges is taken when its `on` holds and
  `moveAvailability` names `on` (or `cost`, one `meter` short) when it is closed; the two links
  (`turn-old` into `pole-jab`, `turn-new` into `open-hand`) continue the combo.
- **Two playstyles** (`tests/playstyles.test.ts`, `apps/studio/tests/bishop-vs-mannequin.test.ts`):
  the Pulpit and Mission plans each play a full match (default rules) against each other, from
  each side, and against the mannequin. Each run logs the plan's move starts and the `meter` it
  spent by use. Pulpit takes one raw `turn-old` a round (the round reset puts him back in New),
  never pays for a switch and spends on the guard cancel; Mission pays for at least one switch a
  match; the moves that make up 80% of each plan's starts share fewer than half with the other's.
- **Counterplay** (`tests/counterplay.test.ts`): each of the nine core options of bishop.md's
  Counterplay table loses to the answer the table names, in a scripted scenario.
- **No dominant option** (same file): each of the 27 moves, from its design start state, and
  each of the six routes of bishop.md's "branches" list loses to at least one of nine scripted
  answers (block standing, block crouching, neutral jump, throw tech, `open-hand`, `pole-jab`
  from its range, `hoist` against a jump, the guard cancel with 50, block then `open-hand`). An
  option loses when he takes more damage than he deals, or pays `meter` and lands nothing. The
  test logs the matrix. Each plan also plays a match against the counter-policy of its "Loses
  to" line and loses a round: Pulpit to "walk in, block, then `open-hand`", Mission to "retreat
  and `pole-jab`".
- **Determinism** (`tests/determinism.test.ts`): in one scripted match (default rules,
  two rounds, some 4700 ticks) in which he starts all 27 moves, a second run gives the same hashes, a
  state restored in the middle of a move continues identically, the recording plays back
  without a desync, and the match with mirrored inputs and swapped sides mirrors exactly.

## Findings

Options with no counterplay, and dominant options: **none found.** `tests/counterplay.test.ts`
asserts that list (`FINDINGS`, empty). A finding is reported here and as a ticket, and the data
is not changed to hide it.

Observed outside what those tests judge, and logged as ticket #619 for playtesting: the scripted
Pulpit plan wins its match against the scripted Mission plan 2 rounds to 0, and Mission, which
pays 25 for a switch as soon as it holds 25, never holds the 50 for `final-appeal`. The plans are
scripts, not players, so this points at what to look at and proves no imbalance.

How the scripted opponents play matters to both results: every plan and counter-policy guards by
level and techs throws on the first frame. While the fixtures were built, a version without the
throw tech had the Mission plan win its match against "retreat and `pole-jab`"; no test keeps
that version.

## Combat Sandbox

The Bishop is **not playable in the Combat Sandbox yet.** The Sandbox mounts loaded characters
(`apps/studio/src/labs/fighters.ts`), and `loadCharacter` requires a `presentation`: a rig, and a
clip for every move as long as the move. There is no stand-in drawing for a gameplay-only
character in the codebase, and building one is new presentation work outside this ticket. It is
logged as ticket #618 ("Combat Sandbox: per-player fighter choice with a stand-in drawing for a
gameplay-only character"); otherwise he becomes playable there with M4.09 and M4.10. Until then
he plays headless against the mannequin in `apps/studio/tests/bishop-vs-mannequin.test.ts`.

## Tests

- `tests/definition.test.ts`: the definition parses without `presentation`, also from a JSON
  round trip; the 27 moves in the design's order and Testaments; the 12 commands; the universal
  mechanics on the data.
- `tests/moves.test.ts`: every move starts; the cancel graph; the two links; the frame-data
  table above and the design's ranges.
- `tests/testament.test.ts`: the Testament and the three uses of `meter`.
- `tests/playstyles.test.ts`: the two plans against each other.
- `tests/counterplay.test.ts`: counterplay, the answer matrix, the plans against their
  counter-policies.
- `tests/determinism.test.ts`: repeat, restore, replay and mirror over one long match.
- `tests/harness.ts` and `tests/frame-data.ts` are their shared helpers (crafted start states,
  scripted inputs, the `route` policy that plays a route through its cancels, the measurements).
