# @mortal-doctrine/character-bishop

**Layer:** `content` · **May depend on:** `match-view` (the `FullCharacterDefinitionData` type),
`rig` and `animation` (the rig and clip data types and helpers; `clips.ts` also uses their
`loadRig`, `evaluate`, `loadClip` and `sample` to bake two channels), `simulation` (in
`./testing`: the `Policy` type of `simulation/testing`), `combat` and `commands` (the `Move`,
`FighterCombatData` and `CommandDefinition` types) and `sim-core` (`InputBit`, in `./testing`):
public entry points only. Tests also use `camera`, `renderer`, `movement/testing` (the mirror
helpers), `simulation/testing` (the character test helpers), `replay`, `effects` and `audio`
(with `audio/testing`'s fake audio context: his effects and cues headless) and Node `fs` (to read
this README and the assets).

The Bishop, the Christian fighter of M4, as designed in
[docs/characters/bishop.md](../../docs/characters/bishop.md): his full character definition.
The **gameplay part** is ticket 0584 (M4.08); the **presentation** is ticket 0585 (M4.09: his
rig, part art and a blocked-in first pass of every clip) and ticket 0586 (M4.10: the move
animation, his own effects and sounds, and the coin purse's art). The numbers are a first pass
inside the design's ranges; final balance comes from playtesting.

**Used by:** the Studio: the Character Lab and the Animation Lab list him, and the Combat
Sandbox mounts him as either player (see [Combat Sandbox](#combat-sandbox));
`apps/studio/tests/bishop-vs-mannequin.test.ts` and `sandbox-fighters.test.ts` (headless). The
game app's roster lists him (`apps/game/src/roster.ts`, M4.15).

## API

| Export   | Entry       | Meaning                                                                                                                                                                                                    |
| -------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BISHOP` | `.`         | The character definition (`id` `bishop`): 27 moves, 12 commands, the `testament` mode, `meter`, the movement parameters, and `presentation` (`rig`, `clips`, `effects`, `cues`, `mapping`, `projectiles`). |
| Fixtures | `./testing` | The two scripted game plans and what the playstyle tests share (below). For tests only; `src/index.ts` does not import it. Not an AI opponent (that is M5).                                                |

`parseCharacterDefinition(BISHOP)` (`@mortal-doctrine/simulation`) gives the `gameplay` part
`createInitialState` options are built from. `loadCharacter(BISHOP)`
(`@mortal-doctrine/match-view`) loads the whole definition; its textures are served from
`assets/` at `/content/character-bishop/` by the app that composes him.

`./testing`:

| Export                                | Meaning                                                                                                                                                                                        |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createPulpit()`, `createMission()`   | A fresh `Policy` for each playstyle of bishop.md. A policy keeps its own memory (queued inputs, a rotation counter): one per player and match.                                                 |
| `planPolicy(create)`, `Plan`, `guard` | Builds a policy from a plan: what to do when free (`neutral`) and inside a move (`follow`). Every such policy guards by level while stunned and techs a throw.                                 |
| `view(state, player)`, `View`         | What a policy reads of a snapshot from one side: distance, Testament, `meter`, the move it is in, whether it is threatened.                                                                    |
| `SPECIAL_INPUTS`                      | The input frames of the four motion specials, facing right.                                                                                                                                    |
| `START`, `AIR_PRESS`                  | The inputs that start each move from neutral, facing right; and, per air move, the tick after the jump its button is pressed on to hit a standing defender.                                    |
| `startSetup(id)`, `modeOf(id)`        | The crafted start state of a move (the Testament it needs, 100 `meter`; a guard cancel out of blockstun with 50), as a `FighterSetup` of `@mortal-doctrine/analysis`; and the Testament alone. |
| `MATCHUP`                             | The Bishop in the matchup matrix (`matchup` of `@mortal-doctrine/analysis`): `START` with the air moves timed and the guard cancels' buttons, and `startSetup`.                                |
| `COMBO_STARTS`                        | The Bishop's named-state starts in the combo explorer (`combos` of `@mortal-doctrine/analysis`): `new` (the default), then `old`.                                                              |

Each plan factory (`createPulpit`, `createMission`, and what `planPolicy` returns) and `view` take an optional
`Perception` of `@mortal-doctrine/analysis` (human error, M5.03): the plan then sees its opponent
through it, techs a throw when it sees the opponent in its `throw` action, and each `neutral` or
`follow` answer may be dropped (played as as many neutral frames). With none it plays as before.

The `Policy` type is `@mortal-doctrine/simulation/testing`'s; how differently the two plans play
is `profileDistance` of `@mortal-doctrine/analysis`; what each plan did is the match statistics of
`@mortal-doctrine/analysis` (`checkMatch` of its `./testing` plays the match and checks their
conservation invariants): move starts by id and how each started, the `meter` spent by use
(`resources.meter.spent`: the guard cancels under `stun`, the Testament cancels under `cancel`,
`final-appeal` under `move`). A switch's frame and round are read from the events in the test.

## The data

Plain data in `src/`, one file per part:

| File                  | Export         | Holds                                                                                               |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------------- |
| `src/commands.ts`     | `COMMANDS`     | The 12 commands of bishop.md's "Move list".                                                         |
| `src/moves.ts`        | `COMBAT`       | The combat data: the 27 moves in priority order, `meter`, the `testament` mode, the hurtboxes.      |
| `src/rig.ts`          | `RIG`          | The rig: bones, slots, attachments and anchors ([Rig and art](#rig-and-art)).                       |
| `src/clips.ts`        | `CLIPS`        | The clip table: a clip per move and throw, the stun, neutral and match clips ([Clips](#clips)).     |
| `src/presentation.ts` | `PRESENTATION` | His effects, cues, their mapping and the purse texture ([Effects and sounds](#effects-and-sounds)). |
| `src/index.ts`        | `BISHOP`       | The definition: the parts and the movement parameters (the mannequin's values, as a first pass).    |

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
  jump. `scaling` is `[100, 90, 80, 70, 60, 50, 40, 30]` and `maxAirHits` is 4, the Dervish's values
  too (the mannequin authors neither).
- **Hurtboxes (#645).** The mitre has no hurtbox: it is costume only, on its own bone so that it
  can lag and tilt, and a box that followed it would let follow-through animation decide a hit.
  The rule: in each stance's neutral clip (`idle`, `crouch`, `air` and the Old Testament's three)
  the top of the stance's default hurtbox is at the head's crown (the end of the `head` bone) or at
  most 10 units above it; `tests/hurtboxes.test.ts` measures it. Standing: 175 over a crown of 170.
  Crouching: 120 over 116. Airborne: 160 over 154. Move poses are not held to the rule (a stance
  box, not a pose box). Deliberately kept from the first pass: the standing box, every box's `x`
  and width, and the airborne bottom (20, so the drawn shins are uncovered and a jump leaves low
  attacks at once, as on every fighter). `pole-prod`'s hitbox starts at the crouching box's top
  (y 12000), so it still passes over a crouching Bishop, the tallest crouch.

Nothing in the design needed a field the schemas reject.

## Frame data

Measured by `tests/moves.test.ts` from scripted runs (`measure` of
`@mortal-doctrine/simulation/testing`, with his start inputs in `src/testing.ts` and his start states in `tests/frame-data.ts`)
and compared with this table: the test fails, printing the measured table, when they differ.
Frames at 60 Hz. "On hit" and "On block" are his advantage: the tick the defender's last stun
ends minus the tick his move ends (`KD`: the hit knocks down or launches into a knockdown). "Level" is which guard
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
and +2 on block. A 25-`meter` `turn-new` out of `chain-swing` leaves him +4 on hit (too little
to link `open-hand`, 4) and -4 on block. Out of `collection` the `turn-new` window opens on move
frame 24, 8 frames after the purse spawns: whatever range the purse hits at, no New move links
after it. The switch out of Old is one-way through both `chain-swing` and `collection`. Every value is inside
bishop.md's range (`tests/moves.test.ts` holds the ranges).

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
  `moveAvailability` names `on` (or `cost`, one `meter` short) when it is closed; the one link
  (`turn-old` into `pole-jab`) continues the combo, and `turn-new` out of a landed `chain-swing`
  does not link into `open-hand`, nor `turn-new` behind a `collection` purse that hit into
  `open-hand` point blank or `outreach` at range in the corner.
- **Two playstyles** (`tests/playstyles.test.ts`, `apps/studio/tests/bishop-vs-mannequin.test.ts`):
  the Pulpit and Mission plans each play a full match (default rules) against each other, from
  each side, and against the mannequin. Each run logs the plan's move starts and the `meter` it
  spent by use. Pulpit takes one raw `turn-old` a round (the round reset puts him back in New),
  never pays for a switch and spends on the guard cancel; Mission pays for at least one switch a
  match; the plans' move-start distance (`profileDistance` of `@mortal-doctrine/analysis`) is at
  least `PLAYSTYLE_DISTANCE_THRESHOLD`, and each run logs the four component distances, the
  combined number and the threshold.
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
| `mitre`                             | `mitre`. Costume only: its own bone, so it can tilt and lag. No hurtbox covers it.                                                   |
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

Art: `art/` holds `parts.json` and 16 SVG sources (15 for the figure: about 790 shapes; with the
sources that draw two parts, about 1,000 on the figure; and the purse), rasterized into the 20
textures of `assets/` with
`node scripts/content-art.ts characters/bishop`
([Content art](../../docs/development.md#content-art)). Each source says in a comment where its
pivot and its bone's +x are. The trim is abstract (diamonds, chevrons, zigzag bands): no cross,
no figure, no lettering; the banner shows a thermometer chart that is nearly empty. The coin
purse of `collection` (`art/coin-purse.svg`, M4.10) is a plain russet leather bag tied at the
neck, two plain gold coins at its mouth: no symbol, lettering or figure. It is the projectile's
texture `coin-purse` in `assets/manifest.json` (20 textures: the rig's 19 and the purse), drawn
centred on the purse's hitbox and as wide as it.

## Clips

`src/clips.ts`: blocked in by M4.09, the move clips animated by M4.10. A pose is written in
world angles (0 forward, 90 up); `clip` turns it into the rig's local rotations and bakes two
channels a frame at a time: the hips' height, so the lowest body part is on the ground line on
every frame of a grounded clip, and the skirt's length, so its hem stays above the feet. No
inverse kinematics and no mesh deformation: the character definition carries no constraints or
meshes (match-view README, Character definition), so the poses are forward angles only.

- **Key frames.** A move's clip is as long as its move and holds a key pose on the key frames
  of its data, 0-based as `movePhase` counts them: frame 0 (startup), frame `startup` (first
  active) and frame `startup + active` (first recovery). `air-knee` has no recovery, so it has
  two. 80 key poses in all. A multi-hit move also has a pose of its own on the first frame of
  each later hit group (`chain-swing`: 18 and 22; `final-appeal`: 10, 15 and 20).
- **In-betweens** (`move` in `src/clips.ts`, the same rule for every move): the anticipation, a
  wind-up drawn 15% further back from what comes next and reached a third of the startup before
  the strike (four frames before a second startup pose); a breakdown a frame before the strike,
  70% of the way there, so the strike snaps in; the follow-through, the last strike carried 10%
  on by the last active frame; and the recovery settled 75% toward the stance halfway through,
  fast first. No startup is one held pose. Where a pose of the rule needs its own value, the move
  gives it: the shared reach of `collection` and `chain-swing` (`REACH_DEEP`, below), and
  `leg-sweep`'s cope, lifted so its follow-through stays off the floor.
- **Finishing poses** (ticket 0671, [Specials and normals](../../docs/content-conventions.md#specials-and-normals)):
  every special holds its first recovery pose still for 10 frames (`FINISH`, the `hold` of
  `move`), then settles over the rest of its recovery; no normal holds a pose that long (the
  longest is `knuckle-rap`'s 8, whose recovery pose is the crouch itself). Each finishing pose is
  bigger than the moves on the special's button (the size measure of the rule): `outreach` stays
  in the lunge, the left hand reaching far out in front, the pole tipped back over his shoulder
  and the cope flying; `collection` leaves the throwing hand out in front, palm up, the pole
  swung back and slanting up behind him; `chain-swing` dangles the box out at arm's length on
  its chain; `final-appeal` holds its bow over the dropped box. Only the 4 poses and holds of the
  specials changed, inside the moves' durations: no frame data, and no normal's clip.
- **Testament.** The 20 moves with a `requires` show it on every frame: the 8 New moves the pole
  in the crook of his right arm, the box at his belt and the smug `head`; the 10 Old moves the
  pole in his left hand, the box on its chain in his right and `head-stern`, except that
  `collection` keeps the box at the belt (he throws the purse) and `chain-swing` draws it out on
  frame 8. `turn-old` changes to the stern face on frame 7 with the pole planted in his hands from
  frame 0; `turn-new` tucks the pole into his arm from frame 0 and smiles again on frame 7.
  In a match the stern face is on him in every pose for as long as the Testament is `old`,
  whatever the clip keys (ticket 0659, the mechanism of #666: `poseFor` of match-view sets the
  slot): `clips.attachmentsByMode: { state: 'testament', values: { old: { head: 'head-stern' } } }`.
  So he keeps it through the stuns, the guard, the throws, the match clips and the seven moves of
  both Testaments, and `turn-old` shows it from its first frame there, not frame 7 (the Testament
  changes on the move's start tick); `turn-new` still changes on frame 7. `new` is not listed. The
  Animation Lab shows clips as sampled, without the entry.
- **Neutral clips.** `idle`, `walk` (one looping clip for both directions: the clip table has one
  `walk`), `crouch` and `air`, twice: the plain four show the New Testament, and
  `clips.neutral: { state: 'testament', values: { old: { idle, walk, crouch, air } } }` gives the
  Old Testament its own (`idle-old`, `walk-old`, `crouch-old`, `air-old`, #663): the stances his
  Old moves end in (`STAND_OLD`, `CROUCH_OLD`), the plain walk's legs over the same 32 frames and
  an air pose with the pole upright in his left hand. `new` is not listed, so it uses the plain
  four.
- **Other clips.** `landing`, hitstun and blockstun (standing, crouching), `airStun`,
  `falling`, `down`, `wakeup`, `thrown`, the two 40-frame throw sequences, and the match clips
  `intro`, `win`, `timeOutLoss` and `ko`.
- **Known limit.** Idle, walk, crouch and air follow the Testament (#663), as the HUD's readout
  does (`testament new` / `testament old`, #599), an Old Testament move ends in the pose of the
  Old neutral clip that follows it, and the face follows the Testament in every pose (ticket
  0659, above). The props do not: every other clip is chosen by move id or by stun, never by the
  Testament (the clip table has no per-mode entry for them, and `attachmentsByMode` can set an
  attachment of a slot but not hide one), so in the Old Testament these still show the pole in
  the crook of his arm and the box at his belt for as long as they last: the stun clips
  (hitstun, blockstun, `airStun`, `landing`, `falling`, `down`, `wakeup`, `thrown`), the guard,
  the two throw sequences, the match clips, and the seven moves that work in both Testaments
  (`air-knee`, `air-kick`, `air-stomp`, `throw`, `back-throw`, `guard-cancel`,
  `guard-cancel-low`). An air move out of an Old jump therefore stows the props and takes them
  out again, under the stern face. Whether the props must follow too is ticket #728.
- **Non-move clips** are M4.09's: review found no defect in them, so none was changed.

### Authoring notes: startups

Per [Character art](../../docs/content-conventions.md#character-art), a look-alike startup is
recorded here or it is a defect. The design allows one.

| Move               | Startup pose (frame 0)                                           | Strikes with                  | Shared startup     |
| ------------------ | ---------------------------------------------------------------- | ----------------------------- | ------------------ |
| `open-hand`        | Left palm cocked up beside the ear                               | Left palm                     | none               |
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
for their first 8 frames (move frames 0 to 7: `REACH_BACK` on frame 0, deepening to `REACH_DEEP`
on frame 7, in `src/clips.ts`; `tests/presentation.test.ts` holds them identical). From frame 8 they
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

**Specials and normals (ticket 0671).** A special's finishing pose (Finishing poses, above) is
its read after the strike: no normal holds still as long, and no normal's largest key pose is as
big as a special's on the same button (both Testaments' normals count). Measured by
`tests/specials.test.ts`; sizes in the docs rule's check results.

**Review report (M4.10).** From the key-pose screenshots and frame strips of the final clips
(Review evidence, below): `open-hand` and `usher` could not be told apart on frame 0 (the left
hand at the chest in both), so `open-hand`'s startup now cocks the palm up beside the ear.
Still hard to tell apart at game scale after that: `air-knee` and `air-kick` (both airborne with
the left knee up; the kick's thigh is level, the knee's lower), and `knuckle-rap`, `shin-kick` and
`leg-sweep` from above the waist (all three crouched; they differ in the left fist and the left
leg). `tests/presentation.test.ts` holds every frame-0 pose different from every other but for
the one deliberate look-alike; whether an opponent reads them in play is a playtesting call.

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
`e2e/studio-sandbox.spec.ts` (him against the mannequin, his switch and his purse in flight,
drawn with its texture) save a screenshot to their test output. The same sandbox test saves his
Testament on the fighter (ticket 0659): `sandbox-bishop-testament-new.png` (idle,
`testament new`), `sandbox-bishop-testament-old.png` (idle after `turn-old`, `testament old`) and
`sandbox-bishop-testament-old-air.png` (inside `air-knee` in the Old Testament: the stern face,
the props stowed). By hand: `/labs/sandbox`, "P1 The Bishop", J to switch, then W and U.

The M4.10 evidence (ticket 0586's job artifacts) was made with Playwright against the Studio dev
server (`pnpm --filter @mortal-doctrine/studio exec vite --port <free port> --strictPort`), and
can be made again the same way:

- **Per move:** the Character Lab's key poses side by side, from
  `/labs/character?character=bishop&move=<move>&frame=0`, and a frame strip of every move frame:
  from that URL, press Step once per frame and capture the stepped pose (the right quarter of the
  canvas, with its boxes), numbered and bordered by phase.
- **A played round:** `/labs/sandbox`, "P1 The Bishop" and "P2 The Bishop", Pause, Reset, then
  Step with the keys held: both walk in (D and Numpad 4, 50 ticks), P1 `open-hand` (U), P2
  `usher` (2), P1 `turn-old` (J), `pole-jab` (U), `banner-swing` (I), P2 `glad-hand` (3), P1
  `collection` (S, S+D, D, D+U) and `turn-new` (J); the canvas every second tick.
- **The Testament:** the same run's canvas on `open-hand`'s first active frame (New), on
  `pole-jab`'s and with the purse in flight (Old), and on move frame 7 of `turn-old` and of
  `turn-new` (mid-switch).

The ticket 0671 evidence (its job artifacts, `evidence/`, with the script `evidence.mjs`) is made
the same way:

- **Per special, beside its normal:** the frame strip of every move frame of the special (from
  `/labs/character?character=bishop&move=<special>&frame=0`, Step once per frame, the stepped
  pose captured) beside the strip of the standing normal on its button in the special's own
  Testament (`outreach` beside `usher`, `collection` beside `pole-jab`, `chain-swing` and
  `final-appeal` beside `hoist`).
- **A normal, then the special:** `/labs/sandbox`, "P1 The Bishop" and "P2 The Bishop", Pause,
  Reset, both walk in (D and Numpad 4), then P1 `usher` (I) and, once free, `outreach` (S, S+D,
  D, D+I), both hitting; the canvas every second tick, and on `outreach`'s start tick and hit
  tick. Listen to it live at `/labs/sandbox` for the cues: the capture has no sound.

## Effects and sounds

`src/presentation.ts` (M4.10, the format of M4.05): his own effects (ids `bishop/<name>`) and
cues (on the audio package's `TONES`) and what each event of his maps to. Everything else uses
the match's core defaults (a block, a command: the command flash and tone of every press, a
special's included). `alternate` is player
2's colours in a mirror match: the mitre, cope, robe and upper sleeves multiplied by `0xb0bce0`,
cream to a darker blue-grey (`tests/alternate.test.ts`, which also measures his lilac and gold
effect colours against the placeholder arena's purple and green blocks and its sky, ticket 0660).

| Event                                            | Effect                                              | Cue                                   |
| ------------------------------------------------ | --------------------------------------------------- | ------------------------------------- |
| Any hit of his (`events.hit`), his normals' hits | `bishop/hit-glint`: a gold glint                    | `bishop/hit`: a thump or a clack      |
| `turn-old` start                                 | `bishop/turn-old`: a lilac flash at chest           | `bishop/turn-old`: a short low tone   |
| `turn-new` start                                 | `bishop/turn-new`: a cream flash at chest           | `bishop/turn-new`: a short high tone  |
| `outreach` start                                 | `bishop/outreach-surge`: a big cream burst at skirt | `bishop/surge`: a rising tone         |
| `outreach` hit                                   | `bishop/heavy-thud`: a big cream burst              | `bishop/thud`: a low thud             |
| `collection` start                               | `bishop/collection-call`: a big gold flash at chest | `bishop/call`: a rising tone (voice)  |
| `collection`: the purse leaves the hand          | `bishop/purse-toss`: a small gold flash             | `bishop/jingle`: a bell               |
| `collection`: the purse hits                     | `bishop/coin-burst`: gold coins                     | `bishop/coins`: a bell or a low thud  |
| `chain-swing` start                              | `bishop/chain-whirl`: a big steel burst at chest    | `bishop/chain-whirl`: a long sting    |
| `chain-swing` hit                                | `bishop/chain-clank`: grey steel sparks             | `bishop/clank`: a low thud or a sting |
| `final-appeal` start                             | `bishop/appeal-flash`: a big gold flash             | `bishop/appeal`: a long sting         |
| `final-appeal` hit                               | `bishop/appeal-burst`: a big gold burst             | `bishop/appeal-hit`: a boom or a thud |

**Specials and normals** (ticket 0671, [the rule](../../docs/content-conventions.md#specials-and-normals)):
every special has its own start and its own hit; each start effect is at least twice his hit
glint (a sprite's size, a burst's reach both ways: 110 to 150 against 46), bigger and no
shorter-lived than anything a normal shows (the command flash, 40 and 400 ms; the glint), and
its cues use none of a normal's tones: no command tone (every press plays one), no thump and no
clack. They share the five left (`jump-voice`, `land-thud`, `wall-sting`, `round-bell`,
`ko-boom`) among themselves. The two switches have tones of their own (`switch-low`,
`switch-high`), which nothing else plays, and flashes that end with the switch. His normals map nothing: they start with
the command flash and tone alone and hit with his glint. Changed by the ticket: `finger-wag`
lost its start (the cream `wag-flash` at the raised hand and the `tut`, both removed; the raised
hand is still its tell) and `box-drop` no longer shares `outreach`'s heavy thud (it hits with
the glint); `outreach`, `collection` and `chain-swing` gained a start, `final-appeal` a hit cue;
`heavy-thud`, `coin-burst` and `chain-clank` grew; `bishop/jingle` (a high command tone) and
`bishop/coins` (a high command tone or a clack) moved to the bell (`coins`: or a low thud), and
`bishop/clank` (a clack) to a low thud or a sting. The effects keep off the purse's russet, which
the sandbox e2e test counts. `projectiles: { collection:
'coin-purse' }` names the purse's texture.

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
  consecutive key poses differ; each clip is as long as its move, a multi-hit move has a key on
  the first frame of every hit group, every clip has more keys than key poses and no startup
  holds one pose for more than half its frames; the frame-0 poses are pairwise different but for
  `collection` and `chain-swing`, identical on frames 0 to 7 and different from frame 8; his
  effects, cues, mapping and purse texture load with `bishop/` ids; the manifest has exactly the
  rig's 19 attachments and the purse, and every file exists.
- `tests/attachments.test.ts`: on every frame of every move clip, exactly one pole slot and one
  box slot, and the props and face of the move's Testament (the two switches changing over).
  The neutral clips: `clips.neutral` is keyed by `testament` with `old` only; the four Old clips
  show the held pole, the held box and the stern face on every frame and the four plain ones the
  New set; the Old walk loops over the plain walk's 32 frames; every Old move that ends in the
  Old Testament (and `turn-old`) ends in the pose of the Old idle or crouch; and in a session
  each player is shown in the four clips of his own Testament, through `turn-new` and `turn-old`.
  The face in every pose (ticket 0659): the table's `attachmentsByMode` names `testament`, `old`
  and `head: 'head-stern'`; in scripted sessions, each with player 0 in `old` and in `new`,
  `poseFor` shows on every tick the stern face on a player in `old` and the smug one on a player
  in `new`, while the clip as sampled shows the smug one and the pole, box and skirt slots are
  the clip's: hitstun, the guard and blockstun, the air stun and landing, falling, down and
  wake-up, thrown, both throws with their sequences, the three air moves and both guard cancels;
  `win` and `timeOutLoss` after a round ends; `turn-old` stern from its first frame and
  `turn-new` as sampled; and the smug face again after a round reset.
- `tests/specials.test.ts` (ticket 0671): the rule of
  [Specials and normals](../../docs/content-conventions.md#specials-and-normals), driven by the
  definition (specials from the commands' motions, the command tones and flash from the core
  `command` cue and effect): every special starts and hits with his own effect and cue, on none
  of a normal's ids or tones, and shares no mark with another move; no normal starts with one;
  every start effect is twice his hit glint, lives at least 400 ms and outsizes and outlives
  every normal's effect; every special holds a pose at least 6 frames, longer than any grounded
  normal; and its largest key pose outsizes the moves on its button, in both Testaments. And
  the two switches' flashes and tones.
- `tests/effects.test.ts`: a headless Bishop-against-Bishop run through `matchEffects`,
  `toneAudio` (fake audio context) and `createPresenter`: his `turn-old` start, purse spawn,
  purse hit, a `pole-jab` hit, his `turn-new` start and the start and hit of `outreach` each
  spawn his effect and play his cue once; presenting a frame
  again adds none; the recording played back with `@mortal-doctrine/replay` gives the same.
- `tests/grounded.test.ts`: on every frame of every grounded clip (the Old idle, walk and crouch
  among them) the lowest drawn point is on the ground line; `down` and `ko` lie on the floor; the wake-up never sinks into it.
- `tests/headroom.test.ts`: under the production camera the mitre and the pole stay below the
  HUD bars (y 66 px) while he is on the ground and below the viewport top while he is in the air,
  standing, through full jumps, in the three air moves and through `turn-old`; and with both in
  the Old Testament, the pole in his hand, standing and through full jumps. Standing (New and Old)
  and in the hoist they also stay below the HUD's meter and state rows (screen y 80,
  `hudRowsBottom(3)`), as does the top of every frame of `idle`, `walk`, `crouch`, the grounded
  Old neutral clips and `hoist` at the closest framing (#677); the tall attack clips and the
  airborne poses only keep the viewport top. Near a jump's apex the HUD may draw over the pole on
  purpose (ticket 0646).
- `tests/hurtboxes.test.ts` (#645): the three default hurtboxes; in each stance's neutral clip,
  New and Old, the box's top is at the head's crown or at most 10 units above it, under the
  mitre's tip.
- `tests/limbs.test.ts`: on every frame of every clip (the four Old neutral clips too) each part's pivot is on its parent's
  joint, the pole is in the left hand or the crook of the right arm, and the box is in the right
  hand or at the belt.
- `tests/moves.test.ts`: every move starts; the cancel graph; the one link; the frame-data
  table above and the design's ranges.
- `tests/testament.test.ts`: the Testament and the three uses of `meter`.
- `tests/playstyles.test.ts`: the two plans against each other.
- `tests/counterplay.test.ts`: counterplay, the answer matrix, the plans against their
  counter-policies; and the matchup matrix of the mirror (`@mortal-doctrine/analysis`) against
  both: every move-based answer has its cell, and what has none is listed by name (#688).
- `tests/determinism.test.ts`: repeat, restore, replay and mirror over one long match.
- `tests/harness.ts` and `tests/frame-data.ts` are their shared helpers: his crafted start
  states and the measurer's parameters (the start inputs are `./testing`'s `START`). The character-independent helpers
  (scripted inputs, the run loop, `playMatch`, the `route` policy that plays a route through his
  cancels, the frame-data measurer, the mirror helpers) are
  `@mortal-doctrine/simulation/testing`'s;
  `tests/poses.ts` is the pose tests' (the loaded character, its clips by table key, the drawn
  span of a pose, up and across).
