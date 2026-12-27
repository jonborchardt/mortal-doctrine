# Roadmap

Directional; refined as subsystems mature. Work is tracked as orch tickets, not in this file.

| Milestone                                              | Goal                                                                                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0** — Project and autonomous development foundation | Workspace, tooling, enforced boundaries, conventions, Studio lab convention, hello world. **Done.**                                                                   |
| **M1** — Independent technical subsystems              | Core subsystems built and verified in isolation, each with tests and (if visual) a Studio lab. **Done.**                                                              |
| **M2** — Combat engine and combat playground           | Hit/hurt boxes, attack resolution, hitstun/blockstun, combos, a playable sandbox with mannequins. **Done.**                                                           |
| **M2b** — Extended combat mechanics                    | Moves that move the fighter, knockdown, throws, bounces, air block, resources, projectiles, stun actions. **Done.**                                                   |
| **M3** — Character production pipeline                 | Character package format, schemas, rig/animation authoring, asset manifests, Character Lab. **Done.**                                                                 |
| **M4** — First playable game                           | Two complete fighters, each with at least two meaningfully different playstyles; one arena, match flow. Owner's playtest pending ([sheet](playtest-m4.md)). **Done.** |
| **M5** — Balance and expression tooling                | Tools that measure how the two M4 fighters are played and find balance problems; the problems they find in the combos fixed.                                          |
| **M6** — Complete single-player and local multiplayer  | Menus, settings, AI opponents, local versus, audio polish.                                                                                                            |
| **M7** — Online multiplayer                            | Rollback netcode built on the deterministic simulation.                                                                                                               |
| **Later** — Larger roster                              | Five more fighters and their home arenas (seven in total). On hold until the owner asks for more than two fighters; its place in the order is open.                   |

## M1 backlog

The individual specifications, acceptance criteria and status live in **orch** (the source of
truth): `orch ticket show <id>`, or `orch ticket list --repo .` for the whole milestone. This
table only maps planning ids to tickets.

**M1.01 (#182) is the foundation gate.** Every other M1 ticket has a blocking orch dependency on
it, so none becomes ready until it merges. M1.17 is nonblocking technical debt.

| ID    | orch | Ticket                                      | Priority | Depends on | Layer(s)                 |
| ----- | ---- | ------------------------------------------- | -------- | ---------- | ------------------------ |
| M1.01 | #182 | Deterministic simulation core and contracts | P1       | —          | foundation, simulation   |
| M1.02 | #183 | Device input capture and buffering          | P1       | 01         | presentation             |
| M1.03 | #184 | Gameplay command recognition                | P1       | 01         | simulation               |
| M1.04 | #185 | Mathematical and geometric primitives       | P1       | 01         | foundation               |
| M1.05 | #186 | Movement, kinematics and pushboxes          | P1       | 01         | simulation               |
| M1.06 | #187 | Skeletal rig engine                         | P1       | 01, 04     | animation                |
| M1.07 | #188 | Rendering infrastructure and extension API  | P1       | 01         | presentation             |
| M1.08 | #189 | Skeletal animation engine                   | P1       | 01, 06     | animation                |
| M1.09 | #190 | Inverse kinematics and pose constraints     | P2       | 01, 06, 08 | animation                |
| M1.10 | #191 | Skeletal rendering integration              | P1       | 01, 06, 07 | presentation             |
| M1.11 | #192 | Camera engine                               | P2       | 01, 07     | presentation             |
| M1.12 | #193 | Arena and parallax engine                   | P2       | 01, 07, 11 | presentation (+ content) |
| M1.13 | #194 | Visual effects engine                       | P2       | 01, 07     | presentation             |
| M1.14 | #195 | Audio engine                                | P2       | 01         | presentation             |
| M1.15 | #196 | Deterministic replay system                 | P1       | 01         | simulation (+ app)       |
| M1.16 | #197 | Skeletal mesh deformation and skinning      | P2       | 01, 06, 10 | animation, presentation  |
| M1.17 | #198 | Windows development process cleanup         | P3       | 01         | tooling                  |
| M1.18 | #199 | M1 technical integration and acceptance     | P1       | 01–16      | application              |

**Parallel waves** (after M1.01 merges): {02, 03, 04, 05, 07, 14, 15, 17} → {06, 11, 13} →
{08, 10, 12} → {09, 16} → 18. Critical path: 04 → 06 → 08 → 09, and 06 + 07 → 10 → 16.

## M2 backlog

The individual specifications, acceptance criteria and status live in **orch** (the source of
truth), as for M1. This table only maps planning ids to tickets.

**M2.01 (#241) is the foundation gate:** no other M2 ticket starts before it merges.

| ID    | orch | Ticket                                                                 | Priority | Depends on       | Layer(s)                                      |
| ----- | ---- | ---------------------------------------------------------------------- | -------- | ---------------- | --------------------------------------------- |
| M2.01 | #241 | Combat state, move data and action state machine                       | P1       | —                | simulation (+ studio)                         |
| M2.02 | #242 | Hit detection, attack resolution and damage                            | P1       | 01               | simulation                                    |
| M2.03 | #243 | Hit reactions: hitstop, hitstun, pushback and air hits                 | P1       | 02               | simulation                                    |
| M2.04 | #244 | Blocking: guard levels, blockstun and block pushback                   | P1       | 03               | simulation                                    |
| M2.05 | #245 | Input buffering and cancels                                            | P1       | 03               | simulation                                    |
| M2.06 | #246 | Combo tracking, damage scaling and juggle limit                        | P2       | 03               | simulation                                    |
| M2.07 | #247 | Combat debug overlay: hitboxes, hurtboxes and pushboxes over the match | P2       | 01               | presentation                                  |
| M2.08 | #248 | Mannequin move set and combat animation                                | P1       | 04, 05, 07       | presentation fixtures (+ simulation fixtures) |
| M2.09 | #249 | Combat presentation: hit and block effects, sounds and camera shake    | P2       | 04               | presentation                                  |
| M2.10 | #250 | Combat HUD: health bars and combo readout                              | P2       | 06               | presentation                                  |
| M2.11 | #251 | Combat sandbox: playable two-mannequin playground                      | P1       | 08, 09, 10, #202 | application                                   |
| M2.12 | #252 | Training tools: dummy behaviours, recording and frame-data readouts    | P2       | 11               | application                                   |
| M2.13 | #253 | M2 combat integration and acceptance                                   | P1       | 01–12            | application                                   |

Order: 01 → 02 → 03 → {04, 05, 06} → 08 → 11 → 12 → 13, with 07 after 01, 09 after 04 and 10 after 06.

## M2b backlog

The individual specifications, acceptance criteria and status live in **orch** (the source of
truth), as for M1 and M2. This table only maps planning ids to tickets.

**M2b.01 (#321) gates the rest:** every other M2b ticket depends on it.

| ID     | orch | Ticket                                                                              | Priority | Depends on (orch) | Layer(s)   |
| ------ | ---- | ----------------------------------------------------------------------------------- | -------- | ----------------- | ---------- |
| M2b.01 | #321 | Moves that move the fighter: lunges and advancing specials                          | P1       | #253              | simulation |
| M2b.02 | #322 | Knockdown, wake-up, sweeps and launching a grounded defender                        | P1       | 01                | simulation |
| M2b.03 | #323 | Throws and throw escapes                                                            | P1       | 01, 02            | simulation |
| M2b.04 | #324 | Counter-hit, wall bounce and ground bounce                                          | P1       | 01, 02            | simulation |
| M2b.05 | #325 | Air blocking and proximity guard                                                    | P1       | 01                | simulation |
| M2b.06 | #326 | Resources: named per-fighter meters gained in combat and spent on moves and cancels | P1       | 01 (done)         | simulation |
| M2b.07 | #327 | Projectiles: a second kind of attacking entity in the simulation (done)             | P1       | 01                | simulation |
| M2b.08 | #328 | M2b integration and acceptance: extended combat mechanics together (done)           | P1       | 01–07, 09         | simulation |
| M2b.09 | #339 | Defensive actions out of stun: moves that can start during hitstun or blockstun     | P1       | 01, 06 (done)     | simulation |

## M3 backlog

The individual specifications, acceptance criteria and status live in **orch** (the source of
truth), as for M1, M2 and M2b. This table only maps planning ids to tickets.

#219 (Animation Lab: draw with the Pixi skeletal renderer) is an existing ticket that M3.08 and
M3.09 depend on.

| ID    | orch | Ticket                                                                                                  | Priority | Depends on (orch)  | Layer(s)                  |
| ----- | ---- | ------------------------------------------------------------------------------------------------------- | -------- | ------------------ | ------------------------- |
| M3.01 | #541 | Character definition format (built)                                                                     | P1       | —                  | simulation, presentation  |
| M3.02 | #542 | Named per-fighter state: character-declared flags, counters and modes, changed by typed effects (built) | P1       | —                  | simulation                |
| M3.03 | #543 | Typed conditions on moves and cancels: availability that depends on state and resources (built)         | P1       | #542 (done)        | simulation                |
| M3.04 | #544 | Studio serves content packages at `/content/<package>/` (built)                                         | P1       | —                  | application (tooling)     |
| M3.05 | #545 | Mannequin as the first character package (built)                                                        | P1       | 01                 | content                   |
| M3.06 | #546 | Game and Combat Sandbox load fighters from a character definition (built)                               | P1       | 04, 05             | presentation, application |
| M3.07 | #547 | Character Lab (built)                                                                                   | P1       | 02, 03, 04, 05, 06 | application               |
| M3.08 | #548 | Authoring workflow: edit data files, see them live in the labs (built)                                  | P2       | 07, #219           | application               |
| M3.09 | #549 | M3 integration and acceptance (built)                                                                   | P1       | 01–08, #219        | application               |

Order: {01, 02, 04} → {03, 05} → 06 → 07 → 08 → 09. Critical path: 01 → 05 → 06 → 07 → 08 → 09;
02 → 03 must land before 07.

M3.05 as built ([character-mannequin README](../characters/mannequin/README.md)):
`characters/mannequin` exports `MANNEQUIN`, at first the match-view fixture `MANNEQUIN_CHARACTER`
re-exported (one copy of the data; engine fixtures unchanged), and `assets/` with a manifest of
one texture per rig attachment (15), written by `scripts/content-art.ts` alongside the Studio
skeleton fixture. Its tests load the definition, find no clip gap, check the manifest against
the rig and start all 17 moves in a scripted run. Since ticket 0558 the package owns the data:
its commands, moves, rig and clips are plain data files in `characters/mannequin/src`, the
fixture `MANNEQUIN_CHARACTER` is gone, the engine `./testing` entries hold small fixtures (a
placeholder fighter of nine move-set pieces; each test builds the fighter it needs), and the art
script writes only the package's PNGs.

M3.06 as built ([match-view README](../packages/match-view/README.md), Stage and Character
definition): `mountMatchStage` takes `characters: [LoadedCharacter, LoadedCharacter]` instead of
`rig` and `skeletonManifest`, and `sessionOptions(characters)` builds the `createInitialState`
commands, movement and combat from the two characters (one command list, merged by id in
player 0's order). The game, the Combat Sandbox and the Integration Lab load `MANNEQUIN` with
`loadCharacter` once per app and use it for both players: rig, textures
(`/content/character-mannequin/`, served by both apps; the game no longer serves `/fixtures/`),
clips and gameplay. A replay may name its characters (`characters: [id, id]`, optional;
`REPLAY_VERSION` 1); the Integration Lab writes `['mannequin', 'mannequin']`. The initial state,
soak hashes and event counts are unchanged.

M3.07 as built ([development.md](development.md#diagnostics-and-performance), Character Lab):
`/labs/character` (Content) loads a character package's definition through `loadCharacter` and
shows its validation, move list, cancel graph, key poses and a frame-steppable pose with boxes
on one canvas, and move availability (`moveAvailability`) at rest for a chosen named state and
resources. `MANNEQUIN` was then the fixture `MANNEQUIN_CHARACTER` extended by one conditional move, the
`fury-jab` (A1 in the `fury` stance, directly before the light, with the light's frames, hitbox
and clip), whose cancel into the heavy requires the `marked` flag; the match-view fixture and
every engine fixture are unchanged. The game's and the labs' fighters therefore start a
fury-jab instead of a light while in fury: the Studio soak now starts all 18 moves (its
determinism checks are unchanged), and the labs' sessions start from the placeholder fixture
with that move list.

M3.08 as built ([development.md](development.md#adding-a-character)): no watcher, plugin or
engine change. The Character Lab and the Animation Lab keep their selection in the URL query
(`?character=&move=&frame=`, `?rig=&clip=&frame=`) and import a character package when they
mount and again after each hot update, inside a catch, so an edit of the definition or of a file
it imports shows without a reload, an invalid edit shows its problems in the lab (a
`loadCharacter` problem with its definition path; an error thrown while the modules are imported
at the path `character`), and the next valid save restores the view on the same selection. The
Animation Lab lists each character package as a "Rig" entry (`character-mannequin`): its rig,
every clip of its clip table under the table key, its own textures. "Adding a character" is the
numbered workflow. Not covered: texture and manifest changes need a page reload; the game, the
Combat Sandbox and the Integration Lab still load the character when their module is imported.
When built, the mannequin's data was mostly engine fixtures, so its import-time errors carried
the fixture loader's text, not a definition path. With the data in the package (ticket 0558) an
invalid move, command, rig or clip is reported by `loadCharacter` with its definition path
(ticket 0569 removed the package's import-time clip check).

M3.02 as built ([combat README](../packages/combat/README.md), Named state): `state` in the
fighter data (counters, a flag being a counter `0..1`, and modes, optionally timed), one int32
per id in the fighter's slice entry (`state`, with `stateTimers` for running timed modes), four
effects (`set`, `add`, `enter`, `clear`) at three points (`onStart`, `onHit`, `onBlock`), a
`state-change` event per real change, timers that count unfrozen ticks only, and no implicit
reset. `SCHEMA_VERSION` is 9. The Combat Sandbox reads each fighter's state (P1 and P2 named
state).

M3.03 as built ([combat README](../packages/combat/README.md), Conditions): `requires` on a move
and on a cancel entry, a list of typed conditions (`mode`, `counter`, `resource`; `eq`, `gte`,
`lte`) on the fighter's own state and resources, all of which must hold, read on the tick the
move would start where `cost` is; a move whose conditions fail is skipped like an unaffordable
one. `moveAvailability` reports what selection allows on the next unfrozen tick and why not. No
slice change: `SCHEMA_VERSION` stays 9. The fixture fighter is `CONDITION_COMBAT_DATA`
(`./testing`); the move set is unchanged.

M3.09 as built ([M4 readiness](#m4-readiness)): tests and docs only, no runtime change. The
Studio soak also restores on the first frame a timed mode runs (its 24 seeded restores, event
count and final hash unchanged), and the mirror and replay tests assert a `state-change` and a
`fury-jab` start inside the windows they compare. A throwaway second character
(`packages/match-view/src/second-character.ts`, exported as `SECOND_CHARACTER` from
`@mortal-doctrine/match-view/testing`: 12 bones with a tail, two commands and three
moves of its own) loads with `loadCharacter`, fights a scripted run headless, restores mid-move
and is posed by `poseFor` and `createPresenter` over every bone, with no engine change. The
frame budget with package-loaded fighters is in
[development.md](development.md#m3-integration-2026-12-22-combat-sandbox).

## M4 backlog

The individual specifications, acceptance criteria and status live in **orch** (the source of
truth), as for M1 to M3. This table only maps planning ids to tickets.

#593 (Mosque arena, the Muslim fighter's home) follows M4 and is not part of its acceptance.

| ID    | orch | Ticket                                                                  | Priority | Depends on     | Layer(s)                 |
| ----- | ---- | ----------------------------------------------------------------------- | -------- | -------------- | ------------------------ |
| M4.01 | #577 | Fighter designs: the Christian and the Muslim fighter                   | P1       | —              | docs                     |
| M4.02 | #578 | Match flow: KO, rounds, round reset, end of a match (built)             | P1       | —              | simulation               |
| M4.03 | #579 | Round timer and time-out (built)                                        | P1       | 02             | simulation               |
| M4.04 | #580 | Match presentation: HUD, announcements, intro, win and KO poses (built) | P1       | 02, 03         | presentation             |
| M4.05 | #581 | Per-character presentation: effects, sounds, projectile art (built)     | P1       | —              | presentation (+ content) |
| M4.06 | #582 | Content art script for any character or arena (built)                   | P1       | —              | tooling                  |
| M4.07 | #583 | Game flow: title, character select, match, result, rematch (built)      | P1       | 04             | application              |
| M4.08 | #584 | Christian fighter: gameplay data, mechanic and playstyle (built)        | P1       | 01             | content                  |
| M4.09 | #585 | Christian fighter: rig, part art and blocked-in clips (built)           | P1       | 08, 06         | content                  |
| M4.10 | #586 | Christian fighter: animation, effects, sounds, projectile art (built)   | P1       | 09, 05, 04     | content                  |
| M4.11 | #587 | Muslim fighter: gameplay data, mechanic and playstyle (built)           | P1       | 01             | content                  |
| M4.12 | #588 | Muslim fighter: rig, part art and blocked-in clips (built)              | P1       | 11, 06         | content                  |
| M4.13 | #589 | Muslim fighter: move animation, effects, sounds (built)                 | P1       | 12, 05, 04     | content                  |
| M4.14 | #590 | Church arena: the Christian fighter's home (built)                      | P1       | —              | content                  |
| M4.15 | #591 | The game plays the two fighters in the church (built)                   | P1       | 07, 10, 13, 14 | application              |
| M4.16 | #592 | M4 integration and acceptance (built)                                   | P1       | 01–15          | application              |

Parallel waves: {01, 02, 05, 06, 14} → {03, 08, 11} → {04, 09, 12} → {07, 10, 13} → 15 → 16.
Critical path: 01 → 08 → 09 → 10 → 15 → 16 (and the same through 11 → 12 → 13); 02 → 03 → 04
must land before 10 and 13.

M4.02 as built (#578; [simulation README](../packages/simulation/README.md), Match flow): match
flow is optional in the simulation. `createInitialState({ match })` adds a `match` slice
(`roundsToWin`, `introFrames`, `roundEndFrames`; default rules 2, 90, 180) with the phases
`intro`, `fight`, `round-end` and `match-end`; a fighter at 0 health in `fight` is knocked out on
that tick, a double KO is a win for each player, the round reset keeps only resources, wins, the
RNG and the frame, and `match-end` is terminal. Without `match` a session is free play as before.
Five events (`round-start`, `fight`, `ko`, `round-end`, `match-end`); `SCHEMA_VERSION` is 10; a
replay carries the rules as an optional `options.match`. The Match Flow Lab (`/labs/match`) plays
scripted rounds.

M4.03 as built (#579; [simulation README](../packages/simulation/README.md), Match flow): the
rules gain an optional `timerFrames` (default rules: 5940, 99 s; none: no time limit) and the
slice an optional `timer`, the frames left. It counts down on every `fight` tick, hitstop
included, and holds in `intro`, `round-end` and `match-end`. With nobody knocked out, the tick it
reaches 0 ends the round by time-out (`time-up`, then `round-end`): the larger health share wins,
compared exactly as `health × opponent's maxHealth`, and equal shares are a drawn round scored
like a double KO; a KO on that tick is a KO. `SCHEMA_VERSION` is 11; replays carry the timer in
`options.match` with no format change. The Match Flow Lab shows the timer and can set a 60-frame
one. After a time-out, as after a KO, nothing connects until the round reset (#613): health holds
in `round-end`; the fighters are not frozen.

M4.04 as built (#580; [match-view README](../packages/match-view/README.md), Combat HUD and Pose
mapping): the `match` slice gains `roundWinner`, the last round's `round-end` winner, present
exactly in `round-end` and `match-end` (`SCHEMA_VERSION` 12), so presentation never recomputes a
winner from health. `matchHud(state)` is the HUD's match view, a pure function of the snapshot:
the timer (`ceil(timer / 60)`), `roundsToWin` markers per player and the announcement (`Round N`
or `Final round`, `Fight`, `KO`, `Double KO` or `Time up`, then the round's or the match's
winner). `createHud` draws it, with optional display names (`LoadedCharacter.name`). The clip
table gains the optional `intro`, `win`, `timeOutLoss` and `ko` clips, reported by `clipCoverage`
and mapped by `clipFor`; the mannequin has them. The match's core defaults (`EFFECTS`,
`EFFECT_MAPPING`, `CUES`) have one effect and one tone cue each for `ko` and `round-start` (the
`round-start` effect spawned at the fighters' midpoint, a new `effects` rule). The Match Flow
Lab draws the production stage: the mannequin with 60 health in the Training Hall, with the
camera, effects, audio, HUD and an `aria-live` announcement; its short timer is 60 frames.

M4.05 as built (#581; [match-view README](../packages/match-view/README.md), Per-character
presentation and Production defaults): a character definition's `presentation` may carry its own
effects and cues (ids `<character>/<name>`), a mapping of its `hit`, `block`, `move-start` and
`projectile-spawn` events (per character and per move) to them, and a manifest texture id per
projectile-spawning move; `loadCharacter` cross-checks them with the failing path. An event uses
its owner's mapping and the core defaults for what the owner does not map, once per event in live
play and replay. Projectiles are drawn with their character's texture, mirrored by facing, with
the tinted disc as the fallback. The core effects and cues, the camera configuration (without
arena bounds), the stage defaults and the seed are production exports of match-view: the game
imports no `testing` entry. Cues are still synthesized tones. The mannequin's fireball has its
own flash, burst, cue and projectile art; the Character Lab names and plays a move's effect and
cue on the frames they happen.

M4.07 as built (#583; [development.md](development.md#diagnostics-and-performance)): `apps/game`
is title → character select → match → result → rematch or back to select for two players on one
machine. The roster and arena list (`apps/game/src/roster.ts`) are content data only: the
mannequin and the Training Hall until M4.15 (now the Bishop, the Dervish and the church). Each player picks and confirms on their own device;
the match is `DEFAULT_MATCH_RULES` with the match presentation of M4.04, no health refill and
`airBlock` as the character's data says; the result names `match.result.winner`. Menus take
keyboard and gamepad through `createInputCapture`, polled outside React, and focus starts on each
screen's primary control. PixiJS stays in the lazily loaded `match.ts`. `?debug` adds the
readouts (now with each player's health) and the Combat boxes toggle to the match screen. Tests:
`e2e/game-flow.spec.ts` (keyboard and gamepad flow, axe, eight screenshots at 1280 and 375 px),
`e2e/game.spec.ts` (the earlier tests through the flow with `?debug`) and
`apps/game/tests/match.test.ts` (leaving the match releases everything).

M4.08 as built (#584; [character-bishop README](../characters/bishop/README.md)): the Bishop's
gameplay as a character package without `presentation`. `BISHOP` holds the 27 moves, 12
commands, the `testament` mode on A4 and `meter` of [the design](characters/bishop.md), with
first-pass numbers inside its ranges and no engine change. The README's frame-data table is
measured by a test. Headless tests show the mechanic through `moveAvailability`, the three uses
of `meter`, every cancel edge, two scripted playstyles (also against the mannequin, in
`apps/studio/tests`), counterplay to the nine core options, an answer matrix in which every move
and route loses to something, and repeat, restore, replay and mirror equivalence over one long
match. No option without counterplay was found. Without a `presentation` he was not playable in
the Combat Sandbox until M4.09 (below). #619 records what the scripted plans showed for
playtesting.

M4.09 as built (#585; [character-bishop README](../characters/bishop/README.md)): the Bishop's
`presentation`, on M4.08's unchanged gameplay data and with no engine change. A rig of his own
(21 bones, 17 slots; the appeal pole and the collection box each have a carried and a held
slot, chosen by pose data), 15 SVG part sources rasterized into 19 textures, and a blocked-in
clip table: a clip per move with a key pose on its first startup, first active and first
recovery frame (80 key poses, read from the frame data), the neutral, stun and throw clips and
the four match clips. Package tests hold every grounded clip to the ground line on every frame,
the mitre and the pole under the camera's headroom, and every part on its joint. The Character
Lab and the Animation Lab list him, and the Combat Sandbox lets each player pick him or the
mannequin (the mannequin stays the default; #618's stand-in drawing stays open). The game app's
character choice is M4.07; in-betweens, effects, sounds and the coin purse's art are M4.10. The
neutral clips showed the New Testament only (the clip table can pick them by a mode's
value, `clips.neutral`, #599; his Old Testament neutral clips came with #663). The silhouette comparison with the Dervish
came with his rig (M4.12, below).

M4.10 as built (#586; [character-bishop README](../characters/bishop/README.md)): the Bishop
finished, as content only, on M4.08's unchanged frame data and with no engine change. Every move
clip is animated around its key poses: an anticipation, a breakdown a frame before the strike, a
follow-through to the last active frame and a recovery that settles fast first, and the later
hits of `chain-swing` and `final-appeal` have poses of their own on their hit frames. The 20
moves with a `requires` show their Testament on every frame (New: the pole in the crook, the box
at the belt, the smug face; Old: the pole and the box in his hands, the stern face), and the two
switches change face and pole inside their 15 frames; the stun clips and the seven
both-Testament moves are keyed with the New set (#599 added `clips.neutral` for the neutral clips
and the HUD's Testament readout; #663 authored his Old idle, walk, crouch and air with it; #659
put the stern face on every pose of the match view while the Testament is `old`, with
`clips.attachmentsByMode`, so in those clips only the pole and the box still show the New set:
#728). His own effects and tone cues are mapped for his hits, his
six specials and the two switches, and the coin purse of `collection` is drawn with its own
texture. Package tests hold the key frames, the in-betweens, the startups that are not one held
pose, the props and face of each Testament on every frame, the one deliberate look-alike startup,
and his effects and cues once per event live, on repeated presents and in a replay; the sandbox
e2e test sees the purse's texture. The frame budget with two Bishops is in
[Diagnostics and performance](development.md#m410-bishop-2026-12-25-combat-sandbox).

M4.11 as built (#587; [character-dervish README](../characters/dervish/README.md)): the Dervish's
gameplay as a character package without `presentation`. `DERVISH` holds the 26 moves, 13
commands, the `whirl` counter and the timed `trance` mode on A4 and `meter` of
[the design](characters/dervish.md), with first-pass numbers inside its ranges and no engine
change. The README's frame-data table is measured by a test. Headless tests show the mechanic
through `moveAvailability`, the three uses of `meter`, every one of the 31 cancel entries, two
scripted playstyles (also against the mannequin, in `apps/studio/tests`), counterplay to the
eleven core options, an answer matrix in which every move and route loses to something, and
repeat, restore, replay and mirror equivalence over one long match. No option without
counterplay was found, and no scripted plan reached 3 whirl inside a trance (the design's watch
item), so the design's remedy for that is not applied. `updraft`'s motion ends on a crouch; since
#633 its button on that crouch holds the tick and it starts once he stands. Without a `presentation` he was not
playable in the Combat Sandbox until M4.12 (below). #634 records what the scripted plans showed
for playtesting; #632 proposes one home for the test helpers the two fighters repeat.

M4.12 as built (#588; [character-dervish README](../characters/dervish/README.md)): the Dervish's
`presentation`, on M4.11's unchanged gameplay data and with no engine change. A rig of his own
(20 bones, 18 slots: the hat, two skirt panels that swing apart into a bell, the wand in his
right hand and the ribbon on a chain of three bones), 13 SVG part sources rasterized into 19
textures, and a blocked-in clip table: a clip per move with a key pose on its first startup,
first active and first recovery frame (77 key poses, read from the frame data), the neutral,
stun and throw clips and the four match clips. The clips bake the hips' height, the skirt's
length in a crouch and the streamer's angles on the floor a frame at a time. Package tests hold
every grounded clip to the ground line on every frame, the hat and the streamer under the
camera's headroom (jumps, the air moves, `updraft`, `streamer-lash`), every part on its joint,
and each move's striking part in or on its first hitbox. The Character Lab and the Animation Lab
list him, and the Combat Sandbox offers him to each player beside the mannequin (the default)
and the Bishop, which is where the two silhouettes are compared. The one deliberate look-alike
startup (`over-turn` and `under-turn`) is recorded in the README's authoring notes. #655
moved `air-spin`'s hitboxes up to the forearms (done). The game app's roster is M4.15;
in-betweens, effects, sounds and the trance's marker are M4.13 (the HUD shows the whirl count
and the trance's time left, and the clip table can pick neutral clips by the trance,
`clips.neutral`, since #599; M4.13 authored those clips, below).

M4.13 as built (#589; [character-dervish README](../characters/dervish/README.md)): the Dervish
finished, as content only, on M4.11's unchanged frame data and with no engine change. Every move
clip is animated around its key poses: an anticipation, a breakdown a frame before the strike, a
follow-through to the last active frame and a recovery that settles fast first; the later hits
of `reel`, `trance-spin`, `trance-reel` and `grand-finale` have poses of their own on their hit
frames, and the turn the four follow-ups share for frames 0 to 6 is a motion, not a held pose.
The four trance moves wear the face of the trance on every frame and `enter-trance` from frame
17, and a neutral Dervish wears it for as long as the trance runs (`clips.neutral`: his idle,
walk, crouch and air clips with the other face). His own effects and tone cues are mapped for his hits, the start of a trance, a building
move (on the one event that is its whirl gain), a follow-up's start and his specials. He has no
projectile, so there is no projectile art. Package tests hold the key frames, the in-betweens,
the startups that are not one held pose, the recorded look-alikes, the face on every frame and
in a session with the trance off, on and run out, and his effects and cues once per event live,
on repeated presents and in a replay. Not visible on the fighter as M4.13 built him: the trance
in the stun clips, the guard pose, the match clips and the moves without a trance version, and
the whirl count. Both are on him since: the whirl count as the tails of his sash (#664,
`clips.stateAttachment`), and the face of the trance in every pose of the match view for as long
as the trance runs (#666, `clips.attachmentsByMode`, an engine change in match-view), which in a
match is from the first frame of `enter-trance`. The frame budget
with two Dervishes is in
[Diagnostics and performance](development.md#m413-dervish-2026-12-25-combat-sandbox).

M4.14 as built (#590; [arena-church README](../arenas/church/README.md)): the content package
`@mortal-doctrine/arena-church` exports `CHURCH` (`{ rules, arena }`). Its rules equal the
Training Hall's (width 96000, no separation limit, visual bounds −4000…100000), chosen from the
fighter designs; M4.08 and M4.11 may retune them. Four layers: `wall` 0.25, `arcade` 0.5, `nave`
0.75, `floor` 1, drawn dark so the debug overlay and HUD keep their contrast (measured in
`e2e/studio-arena.spec.ts`). The art is SVG in `art/`, rasterized with `scripts/content-art.ts`.
The Arena Lab and the Combat Sandbox have an Arena choice (Placeholder, the default; Church); the
game and the Studio serve `/content/arena-church/`, and the game plays in it from M4.15. The
"foreground" pillar edges and candle stands are gameplay-plane props outside the walls; a layer
drawn over the fighters is ticket #612.

M4.15 as built (#591; [development.md](development.md#diagnostics-and-performance)): the game's
roster is the Bishop and the Dervish (`apps/game/src/roster.ts`) and its one arena is the church,
whose entry records the Bishop as its home fighter (data only: nothing selects an arena by it);
the mannequin and the Training Hall left the game and stay in the Studio. Character select shows
each fighter by name beside a portrait of its neutral standing pose, drawn by the production rig
evaluation and skeleton renderer from the fighter's served textures (`apps/game/src/portrait.ts`,
one renderer per roster fighter, lazily loaded so PixiJS stays out of the first paint, released
when the screen is left). A mirror match fetches each texture once and draws player 2 in the
alternate colours (#670). The `?debug` readouts gained frame CPU time. Tests: the flow on
keyboard (the Bishop against the Dervish, rematch) and gamepads in `e2e/game-flow.spec.ts`, the
three pairings, the portraits, the served assets and the church at both camera extremes in
`e2e/game.spec.ts`, and `apps/game/tests/portrait.test.ts` (a disposed portrait releases its
renderer and textures). The frame budget is in
[Diagnostics and performance](development.md#m415-game-bishop-v-dervish-in-the-church-2026-12-25-game).
The title's Controls table still names the mannequin's moves (#675).

M4.16 as built (#592; [playtest sheet](playtest-m4.md)): headless acceptance of the game as one
thing, tests and docs only, in `apps/studio/tests/m4-*.test.ts` under the game's own session
(`m4-session.ts`: the production `SEED`, `sessionOptions` of the two loaded fighters, the church,
`DEFAULT_MATCH_RULES`). `m4-matches.test.ts`: Bishop v Dervish (4,060 ticks; player 1, player 0,
player 1 win by KO), Bishop v Bishop (2,678 ticks; KO, KO, then a double KO: a draw) and Dervish v
Dervish (7,996 ticks; KO, KO, then a time-out won on health), each over exactly three rounds; run
again each gives the same hash every tick, its recording replays through the export format with
no desync to the same hash, and a state restored in `intro`, `fight`, `round-end` and `match-end`
continues identically. `m4-soak.test.ts`: 20 matches drawn from one seeded RNG (pairing and plans
from shuffle bags, the match seed, 1 to 4% noise frames), 111,793 ticks, 46,936 events, 40
seeded restores equal to the uninterrupted runs, every recording replayed without a desync; the
Dervish's `air-lash`, `air-knee` and `back-throw` never started (#680). `m4-mirror.test.ts`: the
Bishop and Dervish mirrors with the inputs swapped and mirrored are mirrored every tick, with the
opposite winner. `m4-playstyles.test.ts`: Pulpit and Mission against Caravan and Whirlwind from
both sides (8 matches, `checkMatch` clean): Pulpit won all four pairings and three plans lean on
one move in one pairing (#679). `m4-counterplay.test.ts`: all 9 Bishop and 11 Dervish
Counterplay rows and the four plans' "Loses to" lines have a working answer from the other
fighter's own moves; no finding. Local times on the baseline machine: 27 s, 44 s, 7 s, 8 s and
5 s. The browser flow is `e2e/game-flow.spec.ts` (M4.07, M4.15) and the frame budget M4.15's
measurement; the content-rules review is recorded in #592's build summary, with the owner's
judgement left open (#682). M4 is done; the owner's playtest is pending.

## M5 backlog

Orch is the source of truth for the specifications. The owner decided on 2026-12-27 that M5 stays
with the two M4 fighters: it is the balance and expression tooling, and the new fighters moved to
[Larger roster](#larger-roster-on-hold).

| ID    | orch | Ticket                                               | Priority | Depends on                               | Layer(s)    |
| ----- | ---- | ---------------------------------------------------- | -------- | ---------------------------------------- | ----------- |
| M5.01 | #635 | Match statistics from a match's events (done)        | P2       | #632                                     | simulation  |
| M5.02 | #636 | Usage profiles and playstyle distance (done)         | P2       | 01                                       | simulation  |
| M5.03 | #637 | Imperfect scripted opponents and a tournament (done) | P2       | 01, 02                                   | simulation  |
| M5.04 | #638 | Matchup matrix: block, hit and whiff answers (done)  | P2       | 03                                       | simulation  |
| M5.05 | #639 | Combo explorer (done)                                | P2       | 03                                       | simulation  |
| M5.06 | #640 | Character Lab: explore and step combo routes         | P2       | 05                                       | application |
| M5.07 | #641 | Balance baseline of the M4 game                      | P2       | 03, 04, 05, #592, #699, #700, #701, #703 | docs        |
| M5.10 | #747 | M5 acceptance                                        | P2       | 01–07                                    | application |

M5.08 (#642, which religions) is decided, and M5.09 (#643, the designs) left M5.

Order: the combo fixes → 07 → 10, with 06 beside them. The combo explorer found combos that loop or
take most of a health bar: the Bishop's Testament switches (#699, done; #701), the Dervish's corner
juggle (#703) and the damage scaling neither fighter has (#700). They are fixed before the baseline
is measured, or its numbers would be out of date at once.

## Larger roster (on hold)

The owner decided on 2026-12-27 to focus on two fighters. Nothing here is scheduled until the owner
asks for more.

- **Fighters:** Judaism, Hinduism, Buddhism and Sikhism (#642, 2026-12-25) and an atheist (owner,
  2026-12-26), which makes seven. Their designs are #643.
- **The game for more than two fighters:** the select layout, tests generated from the roster and a
  check of the shared command ids are #681.
- **Not filed yet:** for each new fighter its gameplay, its rig and art, and its animation (three
  tickets each, as M4.08 to M4.13), its home arena, and the milestone's acceptance. They are written
  after the designs.

The mosque (#593), the Dervish's home, is not part of this: it can be built now. It also brings the
rule for which arena a match uses, the home arena of player 2's fighter.

## M2 readiness

Checked by M1.18 (#199) on 2026-11-27 through the Integration Lab (`/labs/integration`) and the
Studio tests `apps/studio/tests/integration-*.test.ts`. "Done" means the system runs in the
composed session from its production package. A gap names the ticket that closes it.

| Item                                    | Status | Evidence or gap                                                                         |
| --------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| Simulation core and contracts (M1.01)   | done   | Every tick of the lab and of the soak runs through `step`                               |
| Device input capture (M1.02)            | done   | Live capture drives the fighters (`e2e/studio-integration.spec.ts`)                     |
| Command recognition (M1.03)             | done   | `command` events in the soak, with their effects and cues                               |
| Math primitives (M1.04)                 | done   | Used through `rig`, `animation` and `skeleton-renderer`                                 |
| Movement and pushboxes (M1.05)          | done   | Walk, jump, crouch and wall contact in the soak                                         |
| Skeletal rig (M1.06)                    | done   | Two `MANNEQUIN_RIG` instances                                                           |
| Rendering infrastructure (M1.07)        | gap    | Layers and renderables work. Hosts own the frame loop. Shared textures #222             |
| Skeletal animation (M1.08)              | done   | The character's clips sampled per snapshot through the public `poseFor` (M3.06)         |
| IK and pose constraints (M1.09)         | done   | Not part of the composition; covered by its own lab and tests                           |
| Skeletal rendering (M1.10)              | gap    | Draws both mannequins. Two renderables cannot share a manifest #222                     |
| Camera (M1.11)                          | done   | Frames both fighters; zooms out to keep a jumping fighter in frame (headroom)           |
| Arena and parallax (M1.12)              | done   | The game draws `arena-training-hall` through the camera; the labs draw the placeholder  |
| Visual effects (M1.13)                  | done   | Spawned once per event, live and in playback                                            |
| Audio (M1.14)                           | done   | Cues trigger once per event; `clear()` restarts a timeline on one player                |
| Replay (M1.15)                          | done   | Records and replays without desync, with every `createInitialState` option (#216)       |
| Mesh deformation and skinning (M1.16)   | done   | Not part of the composition; covered by the Skeleton Lab                                |
| Arena consistency (gameplay vs. visual) | done   | `integration-arena.test.ts` (placeholder); `arena-training-hall` tests                  |
| Determinism (soak, restore)             | done   | `integration-soak.test.ts`: 36,037 frames, 24 seeded restores, equal hashes and events  |
| Replay equality (camera, effects, cues) | done   | `integration-replay.test.ts`; in the browser, equal final frame, hash, effects and cues |
| Frame budget                            | done   | [development.md](development.md#m1-integration-2026-11-27-integration-lab)              |
| Game screen uses the composition        | done   | `apps/game` and the lab share `match-view` (#224); `e2e/game.spec.ts`                   |

Gaps, as orch tickets (`orch ticket show <id>`):

- **#222** Texture manifests: share one loaded manifest between several renderables. The lab
  hands one mannequin a non-releasing copy of the other's textures.
- **#219** (closed) Animation Lab: draw with the Pixi skeletal renderer (deferred from M1.18).
  The lab's canvas is the Skeleton Lab's, fed the pipeline pose every frame.
- **#216** (closed) Replay records and plays sessions created with `movement` or `arena`
  options. The lab's session still uses the default movement parameters and arena.

M2 combat work on the simulation side is not blocked by any of these. #222 should
land before the M2 sandbox draws hits on two mannequins. The game screen already runs the
composition (#224, `@mortal-doctrine/match-view`) in the Training Hall (#233).

## M3 readiness

Checked by M2.13 (#253) on 2026-11-29 through the Studio tests
`apps/studio/tests/integration-*.test.ts`, the Combat Sandbox (`/labs/sandbox`,
`e2e/studio-sandbox.spec.ts`) and the simulation benchmark, and for the extended combat
mechanics by M2b.08 (#328) on 2026-12-09 through the Combat Sandbox's composition
(`apps/studio/tests/sandbox-m2b-scenarios.test.ts`, `sandbox-counterplay.test.ts`,
`sandbox-coverage.test.ts`) and an axe pass of the sandbox (`e2e/studio-sandbox-axe.spec.ts`).
"Done" means M3 can rely on it as built; a gap names the ticket that closes it. M2 is done: the
combat engine runs as one system. M2b is done: the extended mechanics run together in it.

| Item                                     | Status | Evidence or gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Combat data format and validation        | done   | `fighterCombatDataSchema`; [content-conventions.md](content-conventions.md#moves-and-boxes)                                                                                                                                                                                                                                                                                                                                                                                                    |
| Moves, hits, reactions, blocking, combos | done   | `packages/simulation/tests/*` per mechanic; every move-set move starts in the soak                                                                                                                                                                                                                                                                                                                                                                                                             |
| Determinism with combat (soak, restore)  | done   | `integration-soak.test.ts`: 36,037 frames, 7,938 events (8,912 since the lunge, #321; 9,743 since knockdown, #322; 10,165 since throws, #323; 10,625 since counter-hit and bounces, #324; 10,514 since resources and the reordered script, #326; 12,260 since actions out of stun and the reordered script, #339; 12,402 since projectiles, #327; 12,879 since named state, #542: 477 `state-change` events, the other 12,402 unchanged), 24 seeded restores, replay to the same hash          |
| Mirror symmetry of a whole fight         | done   | `integration-mirror.test.ts`: 7,800 frames, hits, blocks and combos, players swapped                                                                                                                                                                                                                                                                                                                                                                                                           |
| Replay equality (HUD included)           | done   | `integration-replay.test.ts`; `e2e/studio-integration.spec.ts` (whole-match replay in the browser)                                                                                                                                                                                                                                                                                                                                                                                             |
| Combat Sandbox record and playback       | done   | `e2e/studio-sandbox.spec.ts`: a recorded player 2 fight plays back to the same health and combo                                                                                                                                                                                                                                                                                                                                                                                                |
| Frame budget with combat                 | done   | [development.md](development.md#m2-integration-2026-11-29-combat-sandbox)                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Character package layout and boundaries  | done   | `characters/README.md`; layer `content` enforced by `pnpm check:boundaries`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Pose mapping for a character's clips     | done   | `ClipTable`, `clipFor`, `poseFor`, `clipCoverage` of `match-view`; `tests/clip-table.test.ts`, `clip-table.types.test.ts`                                                                                                                                                                                                                                                                                                                                                                      |
| Animation authoring view                 | done   | The Animation Lab draws its pose with `skeleton-renderer` beside the bone view (#219); `e2e/studio-animation.spec.ts`                                                                                                                                                                                                                                                                                                                                                                          |
| Character art                            | done   | [content-conventions.md](content-conventions.md#character-art); placeholder part textures `characters/mannequin/art/` #319                                                                                                                                                                                                                                                                                                                                                                     |
| Extended combat mechanics                | done   | Lunges #321, knockdown #322, throws #323, counter-hit and bounces #324, air block and proximity guard #325, resources #326, actions out of stun #339, projectiles #327, together in the sandbox #328: `sandbox-m2b-scenarios.test.ts` (combined scenarios, each deterministic, restorable mid-mechanic and replayed), `sandbox-counterplay.test.ts` (counterplay for each core option), `sandbox-coverage.test.ts` (every action and stun kind through the sandbox, HUD, overlay and readouts) |

Gaps, as orch tickets (`orch ticket show <id>`):

- None open. **#219** (closed) Animation Lab: draw with the Pixi skeletal renderer.

What the character format now has to describe, beyond M2's moves, boxes, reactions, guard
levels and cancels (each as `fighterCombatDataSchema` validates it; the sections named are the
[combat README](../packages/combat/README.md)'s):

- **Motion**: a move's `motion` (velocity per move-frame range). Move motion (#321).
- **Knockdown data**: a hitbox's `knockdown` (`on`, `frames`) and `launchGrounded`. Knockdown
  and launchers (#322).
- **Throws**: a move's `throw` (box, sequence length, damage frame and damage, placement,
  knockdown, tech window, recovery and pushback) and the fighter's `throwProtection`. Throws
  (#323).
- **Counter-hit and bounce data**: a hitbox's `counter` (reaction overrides) and `bounce`
  (`surface`, `vx`, `vy`, `max`). Counter-hits and bounces (#324).
- **Guard rules**: a move's `proximity` box and `airUnblockable` flag, and the fighter's
  `airBlock` switch. Proximity guard and Air blocking (#325).
- **Named resources with costs and gains**: the fighter's `resources` (`id`, `max`, `start`) and
  `gainOnBeingHit`, a move's `cost` and `gainOnWhiff`, a cancel's `cost`, a hitbox's
  `gainOnHit` and `gainOnBlock`. Resources (#326).
- **Actions out of stun**: a move's `fromStun` (`hitstun`, `blockstun`; `cost`, `after`,
  `limit`). Actions out of stun (#339).
- **Projectiles**: a move's `projectile` (spawn frame, offset, velocity, hitbox, lifetime, hits,
  limit). Projectiles (#327).

Out of scope and not an M3 gap: the Combat Sandbox records and plays back player 2 only; the
Integration Lab covers whole-match record and playback.

## M4 readiness

Checked by M3.09 (#549) on 2026-12-22 through the Studio tests
`apps/studio/tests/integration-*.test.ts` (fighters from `SESSION`, the loaded `MANNEQUIN`), the
second-character dry run (`packages/match-view/tests/second-character.test.ts`), the Character
Lab's e2e specs and the frame budget measurement. "Done" means M4 can rely on it as built; a gap
names the ticket that closes it. M3 is done: a character is one validated definition that the
game and the labs load.

| Item                                    | Status | Evidence or gap                                                                                                                                                                                                                                                           |
| --------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition format and loader            | done   | `fullCharacterDefinitionSchema`, `loadCharacter` (#541); `packages/match-view/tests/character.test.ts`; the second character loads the same from JSON text                                                                                                                |
| Named state                             | done   | Flags, counters and timed modes (#542); `state-change` in the soak (477 events), the mirror and the replay test                                                                                                                                                           |
| Conditions and availability             | done   | `requires`, `moveAvailability` (#543); the mannequin's conditional `fury-jab` starts in the soak, the mirror and the replay test                                                                                                                                          |
| Content serving                         | done   | `/content/<package>/` in the Studio and the game (#544); texture and manifest edits need a page reload (M3.08)                                                                                                                                                            |
| Mannequin package                       | done   | `characters/mannequin` exports `MANNEQUIN` (#545) and owns its data (#558): commands, moves, rig and clips in `characters/mannequin/src`, no `./testing` import; `MANNEQUIN_RIG` stays the engine's reference test rig; what a new character starts from: #564            |
| Game and labs loading from a definition | done   | `apps/game/src/match.ts`, `apps/studio/src/labs/fighters.ts` load `MANNEQUIN` (#546); `e2e/game.spec.ts`, `e2e/studio-sandbox.spec.ts`                                                                                                                                    |
| Mixed match of two different characters | done   | `sessionOptions` merges the two command lists by id (#557); `packages/match-view/tests/mixed-match.test.ts`: the mannequin against the second character, each starts its own moves, restored mid-run equal                                                                |
| Character Lab (axe)                     | done   | #547; `e2e/studio-character-axe.spec.ts`, `e2e/studio-character.spec.ts` (screenshots); polish #563                                                                                                                                                                       |
| Authoring workflow                      | done   | Edits of a package's definition show live in the Character and Animation Labs, selection in the URL (#548); [Adding a character](development.md#adding-a-character)                                                                                                       |
| Second-character dry run                | done   | `second-character.test.ts`: a non-mannequin definition (12 bones vs the mannequin's 14, a tail chain, own commands, three moves) loads, starts every move, hits, replays and restores mid-move equal, is posed over every bone; drawn in `e2e/studio-match-stage.spec.ts` |
| Engine free of the mannequin package    | done   | `pnpm check:boundaries`: `Dependency boundaries OK (21 workspace packages).`; `git grep -n "character-mannequin" -- "packages/*/src/**"` prints only comments in `packages/match-view/src/testing.ts` and `packages/simulation/src/testing.ts`                            |
| Determinism through the definition      | done   | `integration-soak.test.ts` (36,037 frames, 24 seeded restores plus one in a timed mode, replay to the same hash), `integration-mirror.test.ts`, `integration-replay.test.ts`, all run from `SESSION`                                                                      |
| Frame budget                            | done   | [development.md](development.md#m3-integration-2026-12-22-combat-sandbox): 60 FPS, frame CPU median 1.35 ms; the bench fight row doubled since M2, not investigated: #561                                                                                                 |

State-dependent overrides of universal rules were not built in M3. The per-fighter rule fields
`maxAirHits`, `scaling`, `throwProtection`, `airBlock` and `buffer` exist in
`fighterCombatDataSchema`; a further override (or one that depends on named state) is added when
an M4 fighter needs one, as a typed, bounded field (see
[M3 planning input: character state and rules](#m3-planning-input-character-state-and-rules)).

Gaps, as orch tickets (`orch ticket show <id>`):

- **#564** What a new character starts from. (The mannequin's data moved out of the engine
  fixtures into `characters/mannequin` with #558, which covers #560.)
- **#561** Re-baseline (or explain) the `pnpm bench` move-set fight row.
- **#563** Character Lab polish.

## M5 readiness

Checked by M4.16 (#592) on 2026-12-25 through `apps/studio/tests/m4-*.test.ts`, the e2e game
flow and the docs. "Done" means M5 can rely on it as built; a gap names the ticket that closes
it. M4 is done: two fighters with two scripted plans each play whole matches in the church under
the game's rules, deterministically.

| Item                           | Status  | Evidence or gap                                                                                                                                                               |
| ------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fighters as content packages   | done    | `characters/bishop`, `characters/dervish`: one definition each, loaded by the game and the labs; package tests per fighter                                                    |
| Match rules with real fighters | done    | `m4-matches.test.ts`: three-round matches with KO wins for each player, a time-out and a double KO                                                                            |
| Determinism under match rules  | done    | `m4-matches.test.ts` (per-tick hashes, replay, a restore in each phase), `m4-soak.test.ts` (20 matches, 40 restores, replays)                                                 |
| Mirror symmetry                | done    | `m4-mirror.test.ts` in the church                                                                                                                                             |
| Plans and match statistics     | done    | `checkMatch` (`@mortal-doctrine/analysis/testing`), `m4-playstyles.test.ts`; findings #679 (with #619, #634) for #641                                                         |
| Counterplay across fighters    | done    | `m4-counterplay.test.ts`; the rows are written again with the other fighter answering: one home for the helpers is #632, #656, #668                                           |
| Soak move coverage             | gap     | #680: three Dervish moves never start in the plan-driven soak                                                                                                                 |
| Game flow and accessibility    | done    | `e2e/game-flow.spec.ts` (title, select, match, result, rematch, axe on each screen, `role="status"` announcements); open: #651 (loading not announced), #675 (Controls table) |
| Frame budget                   | done    | [M4.15 game, Bishop v Dervish in the church](development.md#m415-game-bishop-v-dervish-in-the-church-2026-12-25-game): median frame CPU 1.3 ms                                |
| Content rules                  | partial | Agent's review in #592's summary, no violation found; the owner's judgement of satire parity and the weapons: #682; `air-spin`'s hitboxes on the skirt: #655 (done)           |
| Playtest                       | pending | [playtest-m4.md](playtest-m4.md): the owner's step                                                                                                                            |
| Balance and expression tooling | gap     | Built: #635 to #639. Open: #640, #641 and M5's acceptance #747                                                                                                                |
| A third fighter                | on hold | Not part of M5 since 2026-12-27. Select layout, per-pair tests from the roster, shared command ids agreeing (`sessionOptions` throws otherwise): #681; the designs: #643      |
| A second arena                 | gap     | The game plays `ARENAS[0]` and `home` is data only. Decided 2026-12-27: a match uses the home arena of player 2's fighter, built with the mosque: #593                        |
| Docs                           | gap     | `docs/testing.md` names the mannequin and the Training Hall as the game's (#683); the match-view README too (#676)                                                            |

Gaps, as orch tickets (`orch ticket show <id>`): **#679** balance findings of the plans;
**#680** soak move coverage; **#681** what a third fighter needs (on hold);
**#682** the owner's content judgement; **#683** stale `docs/testing.md`.
Existing: #593, #632, #635 to #643, #651, #656, #668, #675, #676.

## M3 planning input: character artwork

Intent recorded for M3 planning. The binding convention is
[Character art](content-conventions.md#character-art) in the content conventions; the placeholder
part textures in `characters/mannequin/art/` (#319) are its worked example. The intent below informs
the art production of the M3 fighters.

Character artwork is designed for modular 2D skeletal animation and ragdoll movement: texture
atlases of independently articulated body parts, not complete character poses or frame-by-frame
sprite sheets. The artwork must be drawn for skeletal manipulation:

- Separate sprites for each articulated body segment.
- Enough overlap at joints that no gap shows during rotation.
- Joint geometry that keeps anatomy believable across a wide range of motion.
- Support for rotation, scaling, skewing and deformation where appropriate.
- Appropriate pivot points, layering and draw order.
- Independent clothing, hair, armor, weapons and accessories where necessary.
- Alternative sprites for a body part where one texture cannot convincingly cover the required
  range of motion or perspective.

The goal is visually cohesive characters that look natural in both authored skeletal animations
and physics-driven ragdoll movement, not disconnected paper cutouts.

Visual references:

- <https://www.google.com/search?q=2D+character+cutout+sprite+sheet&udm=2>
- <https://www.google.com/search?q=2D+skeletal+animation+body+parts&udm=2>
- <https://www.google.com/search?q=2D+puppet+animation+character+breakdown&udm=2>
- <https://beastgumstudio.itch.io/boxers2dpack-vol1>

## M3 planning input: character state and rules

Intent recorded for M3 planning, from the player-expression review of 2026-11-30
([design-principles.md](design-principles.md)). Nothing here is specified or scheduled yet. These
are requirements on the character format and the Character Lab, not a backlog.

- **Named per-fighter state.** Stances, temporary modes, counters, flags and character-specific
  mechanics are named values in simulation state, declared by the character's data. Built by M3.02
  (#542): the values, their effects and events; see the M3 backlog.
- **Conditions and controlled changes.** Moves and cancels can evaluate the relevant character
  state and resource conditions (M2b.06, #326) and apply controlled state changes: a closed set
  of typed conditions and effects. Built by M3.02 (#542, the effects) and M3.03 (#543, the
  conditions and the availability query); see the M3 backlog.
- **Typed, bounded overrides of universal rules**, where a character justifies one (for example
  its own juggle limit). No unrestricted callbacks, no arbitrary state mutation, and no
  character-specific exceptions embedded in the combat engine: engine packages still never
  reference a specific character.
- **Character Lab** exposes state, resources, conditional move availability, the cancel graph and
  frame-steppable animation poses, so routes and readability can be reviewed.
- **No generalized scripting language or rules engine** unless actual character requirements
  demonstrate that one is necessary.
- **Animation readability** is an authoring requirement (#240,
  [Character art](content-conventions.md#character-art)): recognizable anticipation,
  silhouettes and timing, with deliberate ambiguity distinguished from poor communication.

## Planning input for M4 and later

- **M4.** The universal mechanics and the resource economy are decided in
  [universal-mechanics.md](universal-mechanics.md) (#340); the M4 backlog follows from its last
  section. Each initial fighter needs evidence of at least two
  meaningfully different, potentially competitive playstyles. Actual competitive viability is a
  playtesting question; automated tests cannot establish it.
- **M4, owner decisions of 2026-12-23.** The two M4 fighters are a Christian and a Muslim
  fighter, designed in [bishop.md](characters/bishop.md) and [dervish.md](characters/dervish.md)
  (M4.01). The M4 arena is a church, the Christian fighter's home. Every character has a home
  arena; the Muslim fighter's, a mosque (#593), comes after M4. Match rules are the genre's
  standard set: first to two rounds, a 99-second timer. The content rules for the satire are
  [Content rules](content-conventions.md#content-rules).
- **M5 balance tooling** includes combo graph exploration, resource efficiency, move
  utilization, strategy diversity, replay analysis and scripted opponent comparisons. Automated
  analysis identifies potential dominant strategies and balance problems; it does not claim to
  prove strategic depth.

## Architectural decisions carried into M1

- **Input:** device capture (M1.02, presentation) is separate from command recognition (M1.03,
  simulation). Both consume the device-neutral input frame and the canonical SOCD rule from
  M1.01. Replay (M1.15) records those same authoritative frames, never device events.
- **Arena:** gameplay bounds and arena width belong to movement (M1.05). Presentation geometry
  and parallax belong to M1.12, which consumes the camera (M1.11).
- **Collision:** pushbox separation belongs to M1.05. Hitboxes and hurtboxes belong to M2.
- **Labs:** separate labs for Input (`input`) and Command Recognition (`commands`); IK gets
  `pose-constraints`; integration gets `integration`.
- **Rendering:** M1.07 provides the layer/renderable registration seam, so M1.10–M1.13 add
  packages instead of editing `packages/renderer`.
- **Events:** effects (M1.13), audio (M1.14) and camera shake (M1.11) consume simulation events
  and must stay idempotent when frames are re-simulated (restore, seek, future rollback).
- **Skeletons:** rig evaluation (M1.06), animation evaluation (M1.08), constraints (M1.09) and
  skinning evaluation (M1.16) are animation-layer and Pixi-free. Drawing is M1.10/M1.16.

## Planning notes

- **Dependency kinds.** Orch dependencies express architectural or delivery dependencies only.
  Shared-file contention is resolved by ownership boundaries (who owns which file or seam), not by
  serializing independent work.
- **M1.05 stays independent of rendering.** Its Movement Lab uses a lab-local view or an existing
  public renderer interface, never renderer internals.
- **Arena consistency is checked in M1.18.** M1.05 (gameplay bounds) and M1.12 (visual geometry)
  each follow the coordinate conventions on their own; M1.18 verifies they agree.
- **M1.04 is provisional.** Its spec challenge must confirm a meaningful capability with several
  consumers, or recommend folding it into M1.06.
- **Skeleton Lab** is extended in sequence by M1.10 and M1.16; the Animation Lab adopted Pixi
  rendering in #219 (deferred from M1.18), reusing the Skeleton Lab's canvas.
- **Shared-file hotspots:** `packages/simulation` composition (M1.03, M1.05, M1.15 add phases or
  hooks), `apps/studio/package.json` and `pnpm-lock.yaml` (every lab; see
  [build-system.md](build-system.md#lockfile-conflicts)), and `apps/game/src/match.ts` (the
  game's composition of `match-view`, since #224).
