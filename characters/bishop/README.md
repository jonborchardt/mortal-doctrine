# @mortal-doctrine/character-bishop

**Layer:** `content` · **May depend on:** `match-view` (the `FullCharacterDefinitionData` type),
`rig` and `animation` (the rig and clip data types and helpers; `clips.ts` also uses their
`loadRig`, `evaluate`, `loadClip` and `sample` to bake two channels), `simulation` (in
`./testing`: `createInitialState` and `step`), `combat` and `commands` (the `Move`,
`FighterCombatData` and `CommandDefinition` types) and `sim-core` (`InputBit`, in `./testing`):
public entry points only. Tests also use `camera`, `renderer`, `movement/testing` (the mirror
helpers), `replay` and Node `fs` (to read this README and the assets).

The Bishop, the Christian fighter of M4, as designed in
[docs/characters/bishop.md](../../docs/characters/bishop.md): his full character definition.
The **gameplay part** is ticket 0584 (M4.08); the **presentation** (his rig, part art and a
blocked-in first pass of every clip) is ticket 0585 (M4.09). Move animation (in-betweens,
polish), effects, sounds and projectile art are M4.10 (#586). The numbers are a first pass
inside the design's ranges; final balance comes from playtesting.

**Used by:** the Studio: the Character Lab and the Animation Lab list him, and the Combat
Sandbox mounts him as either player (see [Combat Sandbox](#combat-sandbox));
`apps/studio/tests/bishop-vs-mannequin.test.ts` and `sandbox-fighters.test.ts` (headless). The
game app still mounts the mannequin: its character choice is M4.07.

## API

| Export   | Entry       | Meaning                                                                                                                                                       |
| -------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BISHOP` | `.`         | The character definition (`id` `bishop`): 27 moves, 12 commands, the `testament` mode, `meter`, the movement parameters, and `presentation` (`rig`, `clips`). |
| Fixtures | `./testing` | The two scripted game plans and what the playstyle tests share (below). For tests only; `src/index.ts` does not import it. Not an AI opponent (that is M5).   |

`parseCharacterDefinition(BISHOP)` (`@mortal-doctrine/simulation`) gives the `gameplay` part
`createInitialState` options are built from. `loadCharacter(BISHOP)`
(`@mortal-doctrine/match-view`) loads the whole definition; its textures are served from
`assets/` at `/content/character-bishop/` by the app that composes him.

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
| `coreMoves(report)`                       | The moves that make up 80% of a report's starts.                                                                                                               |

## The data

Plain data in `src/`, one file per part:

| File              | Export     | Holds                                                                                            |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------ |
| `src/commands.ts` | `COMMANDS` | The 12 commands of bishop.md's "Move list".                                                      |
| `src/moves.ts`    | `COMBAT`   | The combat data: the 27 moves in priority order, `meter`, the `testament` mode, the hurtboxes.   |
| `src/rig.ts`      | `RIG`      | The rig: bones, slots, attachments and anchors ([Rig and art](#rig-and-art)).                    |
| `src/clips.ts`    | `CLIPS`    | The clip table: a clip per move and throw, the stun, neutral and match clips ([Clips](#clips)).  |
| `src/index.ts`    | `BISHOP`   | The definition: the parts and the movement parameters (the mannequin's values, as a first pass). |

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

## Rig and art

`src/rig.ts`: a rig of his own, a side view facing right. His left side is the near one: the
left arm and leg are drawn in front of the body, the right ones behind it. 21 bones, 17 slots,
19 attachments. A sprite starts at its bone's pivot and runs along the bone, so every part
hangs from a joint: the skirt from a pivot 12 above the hips, under the torso, so a leaning
torso opens no gap.

| Part (bishop.md)                    | Slot and attachments                                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `head`                              | `head`: `head` (raised eyebrow, smug smile) or `head-stern` (the Old Testament's face).                                              |
| `mitre`                             | `mitre`. Costume only: its own bone, so it can tilt and lag.                                                                         |
| `torso`                             | `torso`: the robe's chest and the cope over the shoulders. Costume only.                                                             |
| `pelvis`                            | `pelvis`: `pelvis` (the skirt) or `pelvis-crouch` (bunched over the knees; the crouch clips also shorten it). Costume only.          |
| `cope-tail`                         | `cope-tail`: the cope's back drape, a follow-through part. Costume only.                                                             |
| `upper-arm-left`, `upper-arm-right` | One slot each, one source (`upper-arm.svg`).                                                                                         |
| `forearm-left`, `forearm-right`     | One slot each, with the hand. The right hand wears a plain ring (costume only): every one-handed strike uses the left hand.          |
| `thigh-left`, `thigh-right`         | One slot each, one source (`thigh.svg`), behind the skirt; a kick's clip lists them in front of it.                                  |
| `shin-left`, `shin-right`           | One slot each, one source (`shin.svg`), with the shoe.                                                                               |
| `appeal-pole`                       | Two slots, one shown at a time: `pole-held` (`appeal-pole`, in the left hand) or `pole-crook` (`appeal-pole-crook`).                 |
| `collection-box`                    | Two slots, one shown at a time: `box-held` (`collection-box`, on its chain in the right hand) or `box-belt` (`collection-box-belt`). |

Which prop slot is shown is pose data: New Testament clips carry the pole in the crook of his
right arm and the box at his belt; Old Testament clips put the pole in his left hand and the box
in his right. `pole-held` slides through the hand (the clips move its bone along the pole), so
the same texture is a planted staff, a level jab and a raised swing.

Art: `art/` holds `parts.json` and 15 SVG sources (about 790 shapes; with the sources that draw
two parts, about 1,000 on the figure), rasterized into the 19 textures of `assets/` with
`node scripts/content-art.ts characters/bishop`
([Content art](../../docs/development.md#content-art)). Each source says in a comment where its
pivot and its bone's +x are. The trim is abstract (diamonds, chevrons, zigzag bands): no cross,
no figure, no lettering; the banner shows a thermometer chart that is nearly empty. The coin
purse has no art yet: it is drawn as the engine's fallback disc (M4.10).

## Clips

`src/clips.ts`, a blocked-in first pass: key poses joined by straight interpolation. A pose is
written in world angles (0 forward, 90 up); `clip` turns it into the rig's local rotations and
bakes two channels a frame at a time: the hips' height, so the lowest body part is on the ground
line on every frame of a grounded clip, and the skirt's length, so its hem stays above the feet.

- **Key frames.** A move's clip is as long as its move and holds a key pose on the key frames
  of its data, 0-based as `movePhase` counts them: frame 0 (startup), frame `startup` (first
  active) and frame `startup + active` (first recovery). `air-knee` has no recovery, so it has
  two. 80 key poses in all. The startup pose is held until three frames before the strike, the
  active pose through the active frames. A multi-hit move (`chain-swing`, `final-appeal`) has no
  pose for its later hits yet (M4.10).
- **Other clips.** `idle`, `walk` (one looping clip for both directions: the clip table has one
  `walk`), `crouch`, `air`, `landing`, hitstun and blockstun (standing, crouching), `airStun`,
  `falling`, `down`, `wakeup`, `thrown`, the two 40-frame throw sequences, and the match clips
  `intro`, `win`, `timeOutLoss` and `ko`.
- **Known limit.** The clip table has one set of neutral and stun clips, so they always show the
  New Testament (pole in the crook of his arm, box at his belt), and an Old Testament move ends
  in the Old stance and then pops back. Showing the Testament in neutral is #599.

### Authoring notes: startups

Per [Character art](../../docs/content-conventions.md#character-art), a look-alike startup is
recorded here or it is a defect. The design allows one.

| Move               | Startup pose (frame 0)                                           | Strikes with                  | Shared startup     |
| ------------------ | ---------------------------------------------------------------- | ----------------------------- | ------------------ |
| `open-hand`        | Left palm cocked at the shoulder                                 | Left palm                     | none               |
| `knuckle-rap`      | Crouched, left fist drawn back to the hip                        | Left knuckles                 | none               |
| `usher`            | Left forearm raised across the chest, leaning back               | Left forearm                  | none               |
| `shin-kick`        | Crouched, left knee lifted                                       | Left foot                     | none               |
| `glad-hand`        | Both hands drawn back at chest height, leaning away              | Both palms                    | none               |
| `leg-sweep`        | Crouched, left leg coiled high                                   | Left leg                      | none               |
| `finger-wag`       | Left hand raised high above the mitre                            | Left hand (a chop)            | none               |
| `outreach`         | Shoulder dropped, head down, knees bent                          | Shoulder                      | none               |
| `turn-old`         | Leaning in, pole planted in front, tipped forward, both hands on | Nothing (no hitbox)           | none               |
| `turn-new`         | Pole in the right arm, tipped back; left hand open, low in front | Nothing (no hitbox)           | none               |
| `pole-jab`         | Pole level at chest height, drawn back, butt end forward         | Appeal pole (butt end)        | none               |
| `pole-skim`        | Crouched, pole drawn back low                                    | Appeal pole                   | none               |
| `banner-swing`     | Pole level behind him, banner end back                           | Appeal pole (banner end)      | none               |
| `pole-prod`        | Crouched, pole pulled back low, pointing forward and up          | Appeal pole                   | none               |
| `hoist`            | Pole's tip dipped low in front                                   | Appeal pole (an upward swing) | none               |
| `box-drag`         | Crouched, box lowered to the floor at his feet                   | Collection box on its chain   | none               |
| `box-drop`         | Box swung up behind his head on its chain                        | Collection box                | none               |
| `collection`       | Right hand reaches back to the belt                              | Coin purse (the projectile)   | with `chain-swing` |
| `chain-swing`      | Right hand reaches back to the belt                              | Collection box on its chain   | with `collection`  |
| `final-appeal`     | Pole raised behind his head, box swung up behind                 | Appeal pole, then the box     | none               |
| `air-knee`         | Airborne, both knees drawn up                                    | Left knee                     | none               |
| `air-kick`         | Airborne, left leg chambered, knee high                          | Left foot                     | none               |
| `air-stomp`        | Airborne, both knees pulled up to the chest                      | Both heels                    | none               |
| `throw`            | Both arms opened wide                                            | Hands (a grab)                | none               |
| `back-throw`       | Weight on the back foot, left arm drawn back, right arm reaching | Hands (a grab)                | none               |
| `guard-cancel`     | Both forearms up in the guard                                    | Both palms                    | none               |
| `guard-cancel-low` | Crouched, both forearms up in the guard                          | Both palms                    | none               |

**The one deliberate look-alike** (bishop.md, "Deliberate look-alike startup"): `collection` and
`chain-swing` show the same pose, the reach back to the belt with the box still hanging there,
for their first 8 frames (move frames 0 to 7; `REACH_BACK` in `src/clips.ts`). From frame 8 they
part: `collection` cocks the arm high behind the head for the throw, `chain-swing` draws the box
out behind him on its chain. Reason, from the design: the answer to the purse is a jump and the
answer to the swing is a guard, so jumping at the shared wind-up is a read. Both still have 8 or
more frames of their own before they are active (16 and 18 frames of startup).

**Kept distinct** (bishop.md, "Key poses to keep distinct"): `turn-old` (pole planted in front
of him from frame 0, both hands on the shaft, the banner in front) against `turn-new` (pole in
the crook of the right arm from frame 0, tipped back with the banner behind him, the left hand
open); `finger-wag` (hand high) against `glad-hand` (hands back at chest height); `hoist` (tip
dipped low) against `banner-swing` (pole level behind him); `box-drop` (box up behind the head)
against `box-drag` (box on the floor); `outreach` (shoulder dropped, head down) against every
New normal (upright). The three air moves start from the same airborne
stance and differ in their legs on frame 0; the guard cancels start from the guard, standing
and crouching.

**Striking surfaces.** No key pose strikes with the mitre, the cope or the robe: the unarmed
strikes lead with the left hand, forearm, shoulder, knee, leg or foot, and the Old Testament
with the appeal pole or the collection box, as the table says.

### Review evidence

The Character Lab shows a move's key poses side by side and its stepped pose with its boxes:
`/labs/character?character=bishop&move=<move>&frame=<frame>` (Studio dev server, port 5174),
with `frame` 0, the move's `startup` and its `startup + active`. Old Testament moves are
previewed whatever the Testament. The stand, deep-crouch and knee-raise poses are in the
Animation Lab: `/labs/animation?rig=character-bishop&clip=idle&frame=0`, `clip=crouch` and
`clip=moves.air-knee&frame=5`. Beside the mannequin at game scale: the Combat Sandbox,
"P1 The Bishop". `e2e/studio-character.spec.ts` (a move's key poses and boxes) and
`e2e/studio-sandbox.spec.ts` (him against the mannequin) save a screenshot to their test output.

## Combat Sandbox

The Bishop is **playable in the Combat Sandbox** (`/labs/sandbox`): the "Fighters" buttons pick
each player's character among the loaded packages (`apps/studio/src/labs/sandbox/fighters.ts`),
the mannequin being the default. The Sandbox's free-play health refill applies to him too (health
refills when a combo ends): it is the Sandbox's rule, not his data's. Air blocking is the
mannequin's playground rule only; he keeps his own data's `airBlock` (absent, so off), so he
cannot block in the air there either. His controls are listed under the lab's bindings. Ticket
#618 (a stand-in drawing for a gameplay-only character) stays open for characters without a
`presentation`.

## Tests

- `tests/definition.test.ts`: the definition parses and loads, parses equal from a JSON round
  trip; the 27 moves in the design's order and Testaments; the 12 commands; the universal
  mechanics on the data.
- `tests/presentation.test.ts`: `loadCharacter` accepts the definition, also from JSON, with no
  clip gap (27 moves, 2 throw sequences, 4 match clips); every move's clip has a key pose on
  each key frame of its data, read from `startup`, `active` and `recovery` alone (80 in all), and
  consecutive key poses differ; the manifest has exactly the rig's 19 attachments and every file
  exists.
- `tests/grounded.test.ts`: on every frame of every grounded clip the lowest drawn point is on
  the ground line; `down` and `ko` lie on the floor; the wake-up never sinks into it.
- `tests/headroom.test.ts`: under the production camera the mitre and the pole stay below the
  viewport top standing, through full jumps, in the three air moves and through `turn-old`.
- `tests/limbs.test.ts`: on every frame of every clip each part's pivot is on its parent's
  joint, the pole is in the left hand or the crook of the right arm, and the box is in the right
  hand or at the belt.
- `tests/moves.test.ts`: every move starts; the cancel graph; the two links; the frame-data
  table above and the design's ranges.
- `tests/testament.test.ts`: the Testament and the three uses of `meter`.
- `tests/playstyles.test.ts`: the two plans against each other.
- `tests/counterplay.test.ts`: counterplay, the answer matrix, the plans against their
  counter-policies.
- `tests/determinism.test.ts`: repeat, restore, replay and mirror over one long match.
- `tests/harness.ts` and `tests/frame-data.ts` are their shared helpers (crafted start states,
  scripted inputs, the `route` policy that plays a route through its cancels, the measurements);
  `tests/poses.ts` is the pose tests' (the loaded character, its clips by table key, the drawn
  span of a pose).
