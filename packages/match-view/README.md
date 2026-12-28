# @mortal-doctrine/match-view

**Layer:** `presentation` · **May depend on:** `renderer`, `skeleton-renderer`, `arena`, `effects`,
`camera` (the systems it composes), `simulation`, `movement`, `animation`, `rig` (types only),
`combat` (with `movement`, the box queries `combatBoxes`, `projectileBoxes`, `pushboxOf`; `moveFrames` for the clip-coverage check), `sim-core` (`SUBUNITS_PER_UNIT`), `pixi.js` (the overlay, the HUD and the projectile sprites),
`audio` (the cue type, the core cues, the synthesized tones and their sound ids),
`zod` (to build the full character definition schema, which composes the simulation, rig, clip and effect schemas; see "Character definition");
`./testing` also uses the other packages' `./testing` fixtures. The main entry imports no `./testing` entry.

The match as it is shown: the one composition of the M1 presentation systems, used by
`apps/game`, by the Studio Integration Lab (`/labs/integration`, this package's lab) and by the
Combat Sandbox (`/labs/sandbox`). It fixes
the order of a display frame: per-tick capture → `step` → camera and audio per tick → one draw
through the camera's view. It names no rig, arena or character: callers pass them in. It does
hold the match's production defaults (the core effects and cues, the camera framing, the stage
viewport and the seed; see "Production defaults"), which the game uses, and it routes each
event to its fighter's own effects and cues (see "Per-character presentation"). The placeholder
match (a small placeholder fighter on the rig fixture, placeholder arena) is the `./testing`
fixture, built on those defaults; the mannequin is the character package
`@mortal-doctrine/character-mannequin`.

**Non-goals:** owning the simulation runner, input capture or the audio player (the app creates
them); recording, playback, pause and step (Integration Lab); an animation state machine (the
package provides a snapshot-to-clip mapping over a clip table the caller supplies; the table and
its clips remain the caller's, content); portraits, voice and music in the HUD; content.

## API

| Export                                                                           | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTickSource(getState, inputs)`                                             | Splits a runner batch into ticks. Give `source.inputs` to the runner; `source.run(() => runner.advance(ms, source.inputs).events)` returns `Tick[]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `Tick`                                                                           | `{ state, events }`: the snapshot after one tick and the events it emitted (an event's `frame` is the frame its tick started from).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `createPresenter({ camera, initial, pose, audio, draw })`                        | One timeline's presentation. `present(state, ticks)` returns the camera output. `pose(state, player)` gives a fighter's pose for a snapshot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `DrawFrame`                                                                      | What `draw` receives: `{ state, events, view, poses }`, with the events of every tick since the previous draw.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `mountMatchStage(host, options)`, `MatchStageOptions`                            | Builds the Pixi stage in `host` from `{ viewport, arena, arenaManifest, characters, effects }`; `characters` is player 0's and player 1's `LoadedCharacter`. Returns `{ ready, dispose }` at once; `ready` resolves to the `MatchStage`, or `undefined` when disposed first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `MatchStage`                                                                     | `{ renderer, effects, draw }`. `draw(frame)` sets the view and both fighters' poses, then renders. Pass it to `createPresenter`. Register extra renderables (the overlay) on `renderer`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `createBoxOverlay()`                                                             | The combat debug overlay: a renderable on the `overlay` layer with a `visible` toggle (getter and setter, hidden by default). Register it with `stage.renderer.register(...)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `createProjectileRenderable(textures?)`, `ProjectileTextures`                    | The projectiles: a renderable on the `fighters` layer, one per projectile in the snapshot. `textures[player]` is that player's `ProjectileTextures`, a map from spawning move id to texture: a projectile with one is drawn as that texture, centred on its hitbox, as wide as it and mirrored when it faces left, inside an owner marker (an outline in the owner's tint whose shape says the owner without relying on colour: a ring for player 1, a diamond for player 2, never mirrored); any other is a disc tinted by its owner, with no marker. The textures stay the caller's. `mountMatchStage` registers it with each character's projectile textures.                                                                                                                                                                                                                                                                                |
| `screenBoxes(state, view)`, `ScreenBox`, `BoxKind`                               | Pixi-free: every fighter's boxes in screen space, `{ kind, player, x, y, width, height }` (top-left, logical pixels, y down), per player pushbox, the projected proximity guard box if any, hurtboxes, hitboxes, then the throw box on its active frames or connect tick, if any, then its projectiles' hitboxes (kind `hitbox`, the owner's `player`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `BOX_COLOURS`                                                                    | The outline colours by kind: pushbox `#b8b0c8`, proximity `#e6c84a`, hurtbox `#5aa9ff`, hitbox `#ff7a66`, throw `#ff9cf0` (pushbox, hurtbox and hitbox are the Combat Lab's hues).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `createHud(viewportWidth, names?)`, `Hud`                                        | The combat HUD: a renderable on the `overlay` layer in screen space, with both health bars, their trailing segments, each player's resource bars and each attacker's combo readout; with `names` (`[player 1's, player 2's]`, e.g. the `LoadedCharacter.name`s) each name above its bar; with a `match` slice the round timer, the round-win markers and the announcement (`matchHud`). `hud.view` is the `HudView` it last drew and `hud.match` the `MatchHudView` (read-only; `undefined` before the first draw). Register it after the box overlay.                                                                                                                                                                                                                                                                                                                                                                                          |
| `matchHud(state)`, `MatchHudView`                                                | Pixi-free: the HUD's match part as a pure function of the snapshot, `{ timer, markers, announcement }`: the displayed seconds `ceil(timer / 60)` as text or `null`, `roundsToWin` booleans per player (`wins[p]` lit; `[[], []]` without a match), and the announcement or `null` (see "Combat HUD").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `hudStep(memory, state, events)`                                                 | Pixi-free HUD view model: from the previous draw's `HudMemory` (or `undefined`), the drawn snapshot and the events since the previous draw, returns `{ memory, view }`. Pure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `HudView`, `HudPlayerView`, `HudCombo`, `HudResource`, `HudState`, `HudMemory`   | `HudView` is one `{ health, trail, combo, resources, state }` per player: fractions of max health, that player's combo as attacker, `{ hits, damage }` or `null`, its resources `{ id, amount, max }` in data order (`[]` without any), and its named state in data order (`[]` without any): a counter `{ id, kind: 'counter', value, min, max }` or a mode `{ id, kind: 'mode', value, framesLeft? }`, `value` the value's name. `HudMemory` is plain data.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `HUD_TRAIL_HOLD_FRAMES`, `HUD_TRAIL_DRAIN_FRAMES`, `HUD_COMBO_LINGER_FRAMES`     | The HUD's timing constants: `H = 30`, a drain of `1 / 60` of max health per frame, `L = 60`. Not options.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ClipTable`, `StanceClips`                                                       | A character's loaded clips by the state they show: `moves` (a map by move id) and, all required, `hitstun` and `blockstun` (each `{ standing, crouching }`), `airStun`, `landing`, `falling`, `down`, `wakeup`, `throws` (a map by throw move id: the paired sequence), `thrown`, `idle`, `walk`, `crouch`, `air`; the match clips `intro`, `win`, `timeOutLoss`, `ko`, optional in the type (M4.04); and the optional `neutral: { state, values }`, the neutral clips (`NeutralClips`: `{ idle, walk, crouch, air }`) by the value name of one mode (#599); and the optional `stateAttachment: { state, slot, values }`, one rig slot's attachment by the value of one counter (#664), and the optional `attachmentsByMode: { state, values }`, rig slots' attachments by the value name of one mode (#666; both: see "Pose mapping"). A table missing a stun or neutral clip does not typecheck; `clipCoverage` reports a missing match clip. |
| `clipFor(table, state, player)`, `poseFor(table, state, player)`                 | The pose mapping over a clip table: `clipFor` is `{ clip, frame }` for a fighter in a snapshot, `poseFor` that clip sampled there, with the table's `attachmentsByMode` and `stateAttachment` applied (see "Pose mapping"). Pure. Give `(state, player) => poseFor(table, state, player)` to `createPresenter` as `pose`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `clipCoverage(moves, table)`                                                     | The problems (strings naming the move or the clip) that keep a clip table from covering a move set, empty when covered: a move with no clip, a move clip whose duration is not `moveFrames(move)`, the same for a throw move's `throws` clip against its `throw.frames`, then each missing match clip (`No match clip "win"`). Stun and neutral coverage is the `ClipTable` type's; a clip for a move outside the set is not a problem.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fullCharacterDefinitionSchema`, `FullCharacterDefinitionData`                   | The full character definition (see "Character definition"): the simulation base schema with `presentation` required: `rig`, `clips` and, optionally, `effects`, `cues`, `mapping`, `projectiles` and `alternate`; strict; its input type.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `loadCharacter(data)`, `LoadedCharacter`, `CharacterPresentation`                | Validates and loads a definition: `{ id, name, gameplay, rig, clips, presentation, manifestUrl }`, the definition's `id` and display `name`, the parsed gameplay part, the runtime `Rig`, the `ClipTable`, the character's own `CharacterPresentation` (`{ effects, cues, mapping: { events, moves }, projectiles, alternate }`, every part present and empty when not authored) and `/content/character-<id>/manifest.json`. Throws naming the path of every problem.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `checkCharacterTextures(character, textures)`                                    | Checks a loaded character against its parsed asset manifest (the record `parseTextureManifest` returns): throws naming each rig attachment that has no texture of its id and each projectile texture the manifest lacks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ownPresentation(character, type, move?)`                                        | What a character itself maps an event type (of one of its moves) to: `{ effect?, cue? }`, `effect` being `{ effect, offset? }`. The move's entry first, then the character's entry for the type, each of the two parts on its own; a part it maps nowhere is absent. The types a character can map: `hit`, `block`, `move-start`, `projectile-spawn`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `matchEffects(core, characters)`                                                 | Per-owner routing (see "Per-character presentation"): `createEffectsRenderable` options for player 0's and player 1's `LoadedCharacter` over the core definitions. `mountMatchStage` uses it; `toneAudio` does the same for the cues.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `EFFECTS`, `EFFECT_MAPPING`, `CUES`, `CAMERA_DEFAULTS`, `STAGE_DEFAULTS`, `SEED` | The production defaults (see "Production defaults"): the core effect definitions, the event → effect mapping and the audio cues, `hit`, `block`, `ko` and `round-start` among them; the camera configuration without `bounds`; `{ viewport, effects }` for `mountMatchStage`; the seed a match starts from.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `toneAudio(context, characters?)`                                                | `createAudioPlayer` options (add `gestureTarget`): `CUES` on the audio package's synthesized tones and, with `characters`, their own cues routed per owner.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `sessionOptions(characters)`                                                     | `{ commands, movement, combat }` for `createInitialState` from player 0's and player 1's `LoadedCharacter`: each player's movement and combat data, and the one command list, merged by id (see "Character definition"). Throws when both characters define one command id differently. Add `seed`, `arena` and any training flags. Pure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `SESSION_OPTIONS`, `ARENA`, `CAMERA_CONFIG` (`./testing`)                        | The placeholder match: seeded (`SEED`) initial-state options with the commands and combat data of the simulation fixture `GAMEPLAY_CHARACTER` (a small placeholder fighter) for both players, the parsed placeholder arena, and `CAMERA_DEFAULTS` with that arena's visual bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `CLOSEST_VIEW` (`./testing`)                                                     | The closest framing `CAMERA_CONFIG` gives, as a renderer `View`: the production camera's view of both fighters on the ground (x origin arbitrary). The headroom tests measure a pose's top in it against the HUD rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `fighterActivity` (`./testing`)                                                  | Placeholder movement-state names (`idle`, `walk`, `crouch`, `air`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `CLIPS` (`./testing`)                                                            | The placeholder `ClipTable`: `PLACEHOLDER_CHARACTER`'s clips, loaded, the match clips included.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `PLACEHOLDER_CHARACTER` (`./testing`)                                            | The full placeholder character definition (`id` `placeholder`): the simulation fixture `GAMEPLAY_CHARACTER` plus the rig fixture `MANNEQUIN_RIG` (no drawn limbs) and, as authored data, one generated placeholder clip per move and per throw sequence with the `@mortal-doctrine/animation/testing` stun clips, walk cycle and raised staff, and the four match clips (`intro`, `win`, `time-out-loss`, and `ko`, the knocked-down pose under its own id). `loadCharacter` accepts it. Engine test data, not a character: the mannequin is `@mortal-doctrine/character-mannequin`, and no test compares the two.                                                                                                                                                                                                                                                                                                                              |
| `fighterClip`, `fighterPose` (`./testing`)                                       | The placeholder pose mapping: `clipFor` and `poseFor` over `CLIPS`, as `(state, player)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PRESENTATION`, `STAGE` (`./testing`)                                            | Ready-made options for `createPresenter` (add `audio`, `draw`) and `mountMatchStage`: `STAGE_DEFAULTS` plus the placeholder arena, its manifest and `characters`, which is `PLACEHOLDER_CHARACTER` loaded, which has no assets: a caller that draws passes `{ ...STAGE, characters }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `SECOND_CHARACTER` and its run (`./testing`)                                     | The M3 dry-run character that is not the mannequin (id `tailed`, test data): a 12-bone rig with a tail (`TAIL_BONES`), slots `tail`, `body`, `head`, three moves (`SECOND_MOVES`), a scripted run (`SECOND_SCRIPT`, `SECOND_FRAMES`), and its own four match clips. The Studio serves its textures at `/content/character-tailed/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `EFFECTS`, `EFFECT_MAPPING`, `CUES`, `SEED`, `toneAudio` (`./testing`)           | The production exports of the same names, re-exported for the tests and labs that import them from here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `hudRowsBottom` (`./testing`)                                                    | The bottom, in logical pixels, of `rows` persistent HUD rows (resources and named states) under the health bars, from the HUD's own constants: `hudRowsBottom(3)` is 80. The headroom tests keep grounded fighters below it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Rules

**Presenter.** For each tick in order, the camera is updated with the tick's snapshot and events
and `audio.play` receives the tick's events; then `draw` is called once. The camera therefore
sees every tick, so its output does not depend on how ticks are batched into display frames.
The camera is first updated with `initial`, so its path does not depend on which snapshot is
drawn first. `present(state, [])` redraws: the same frame again returns the camera's last
output. A presenter is one timeline; create a new one when the simulation restarts.

**Pose.** `pose(state, player)` receives the drawn snapshot and the player index (until ticket
0248 it received the fighter's movement state and the frame), so a mapping can follow the
fighter's combat action. It must be a function of its arguments only: the presenter calls it once
per fighter per draw and keeps nothing between draws.

**Pose mapping.** `clipFor(table, state, player)` is a pure function of the snapshot and the
caller's `ClipTable`, not an animation state machine:

- in a move, `table.moves.get(move id)` at the action's own `frame`; a move without a clip throws
  `No clip for move "<id>"` (a throw's whiff is its move clip);
- in a connected throw (`throw` action), `table.throws.get(move id)` at the sequence `frame`; a
  throw without one throws `No throw clip for move "<id>"`;
- stunned: an `air` stun is `table.airStun` at frame 0, `falling`, `down` and `thrown` are
  `table.falling`, `table.down` and `table.thrown` at frame 0 (held poses); `landing` and
  `wakeup` are `table.landing` and `table.wakeup`; `hitstun` and `blockstun` are that entry's
  `crouching` clip when the fighter's `crouching` flag is set, else its `standing` clip (an
  airborne fighter too); `air-blockstun` is `table.blockstun.standing`;
  all six at `max(0, clip.duration − frames left)`;
- `guarding` (combat's proximity guard flag): `table.blockstun` by the `crouching` flag, held at
  frame 0, also while the fighter still slides;
- otherwise neutral, the movement state: `table.walk` at `state.frame % duration`, `table.air`
  at its last frame (`duration`), `table.crouch` or `table.idle` at frame 0. With
  `table.neutral` (#599), a fighter whose combat data declares the mode `neutral.state` and
  whose current value's name is a key of `neutral.values` uses that value's four clips
  instead, sampled by the same rule; any other value, a fighter without that mode, and every
  rule above (moves, throws, stuns, the guard, the match clips) use the plain table. One mode
  only; no callback decides a clip.

`poseFor` samples that clip and then, with `table.stateAttachment` (#664), sets one slot's
attachment from one counter: a fighter whose combat data declares the counter
`stateAttachment.state` and whose current value, as a decimal string, is a key of
`stateAttachment.values` shows that attachment in `stateAttachment.slot`, in every pose (neutral,
moves, throws, stuns, the guard, the match clips), over whatever the clip keys for that slot.
Any other value, a fighter without that counter (or with a mode of that id) and a table without
the entry get the sampled pose unchanged. One counter and one slot only; `clipFor` does not read
the entry.

Before that, with `table.attachmentsByMode` (#666), `poseFor` sets slots' attachments from one
mode: a fighter whose combat data declares the mode `attachmentsByMode.state` and whose current
value's name is a key of `attachmentsByMode.values` shows, in each slot that value lists (slot id
to attachment id), the listed attachment, in every pose (neutral, moves, throws, stuns, the
guard, the match clips), over whatever the clip keys for those slots. Any other value, a fighter
without that mode (or with a counter of that id) and a table without the entry get the sampled
pose unchanged. One mode only; several slots per value. With both entries, `stateAttachment` is
applied last: on a slot both name, the counter's attachment is shown. `clipFor` does not read the
entry.

With a `match` slice (M4.04), before the rules above:

- in `intro`, both fighters are `table.intro` at `min(match.elapsed, duration)`;
- in `round-end` and `match-end`: a fighter with `ko` in a `down` stun holds `table.ko` at
  frame 0; a neutral fighter (no move, throw or stun) without `ko` is `table.win` when
  `match.roundWinner` is its player, else `table.timeOutLoss` (both fighters after a drawn
  time-out, `roundWinner: null`), at `min(match.elapsed, duration)` in `round-end` and at the
  clip's last frame (`duration`) in `match-end`. A `falling` or `thrown` KO, a fighter in a stun
  or a move (a stun from a hit on the time-up tick, or a move still running after a time-out)
  maps by the rules above.

The winner is `match.roundWinner`, never health: nothing connects after a time-out, so health
holds in `round-end`, but the round's winner is still read from `roundWinner`. A match clip the table lacks throws `No match clip "<key>"` when it is needed;
`fight` and free play never need one.

Move frames and stun counts do not change during hitstop, and the walk clip is held on frame 0
while the fighter's `hitstop > 0`, so both poses hold for as long as the simulation is frozen.
`poseFor` is `sample(clip, frame)` of that result. `clipCoverage` is for a character's own test:
run it on the character's moves and table and expect no problems.

**Placeholder pose mapping (`./testing`).** `fighterClip` and `fighterPose` are `clipFor` and
`poseFor` over `CLIPS`, the placeholder table; its move clips are generated in `./testing`, one
per move of the placeholder fighter, by move id and as long as the move.

**Production defaults.** `src/defaults.ts`, exported from the main entry: what the game shows
and plays for every fighter that maps nothing of its own. Data only, matched on the event type;
the engines are `@mortal-doctrine/effects`, `audio` and `camera`. `EFFECTS` and
`EFFECT_MAPPING` are the effects package's `CORE_EFFECTS` and `CORE_MAPPING`, `CUES` the audio
package's `CORE_CUES` (cue ids `command`, `jump`, `land`, `wall`, unchanged), each with the two
additions below. `CAMERA_DEFAULTS` is a 960×540 viewport, visible width 48000 to 104000
sub-units, margin 8000, headroom 29100 (standing and neutral poses below the HUD rows, ticket 0677), ground margin 80, smoothing 0.15, with `land` (12 px, 12
frames) and `wall-contact` (6 px, 8 frames) shakes and the two below. The headroom also keeps a
grounded fighter below the HUD bars: at the closest zoom any top up to about 249 world units above
the feet is drawn below y 66 px, the HUD bars band's bottom as measured for ticket 0646 (not a
constant of `hud.ts`).
Near a jump's apex a raised staff, pole or hat may be drawn under the HUD bars, which draw over
the stage; that is deliberate, because keeping it clear would need a view wider than the arena
(ticket 0646). It has no `bounds`: they
are an arena's, so `CameraConfig` makes the caller add them
(`{ ...CAMERA_DEFAULTS, bounds: arena.visualBounds }`). `STAGE_DEFAULTS` is the viewport and
the effects; the caller adds `arena`, `arenaManifest` and `characters`. `SEED` is the seed.
`./testing` builds `CAMERA_CONFIG` and `STAGE` from them with the placeholder arena.

| Event         | Effect (`EFFECTS`, `EFFECT_MAPPING`), at the event's `contact` point                                                                            | Cue (`CUES`), bus `sfx`                     | Shake (`CAMERA_DEFAULTS.shake`) |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------- |
| `hit`         | `core/hit-spark`: orange particle burst, 300 ms (overrides the core `hit` entry)                                                                | `hit`: `hit-thump`, 150 Hz, 140 ms          | amplitude 9 px, 8 frames        |
| `block`       | `core/block-spark`: pale blue flash, 250 ms                                                                                                     | `block`: `block-clack`, 880 Hz, 70 ms       | amplitude 3 px, 5 frames        |
| `ko`          | `core/ko-burst`: red particle burst, 700 ms, at the knocked-out fighter, 90 up                                                                  | `ko`: `ko-boom`, 80 Hz, 600 ms              | none                            |
| `round-start` | `core/round-flash`: large gold flash, 500 ms, at the fighters' midpoint, 220 up (the `effects` rule for an event with no `player` or `contact`) | `round-start`: `round-bell`, 990 Hz, 350 ms | none                            |

One spark and one cue per event identity, so replaying, seeking or restoring shows and plays each
once (the effects' and the audio player's own rules). Two hits on one tick give two sparks and two
cues. The spark stays at its world position through hitstop while the view shakes. Strength is
per event type, not per hit: damage does not scale the shake, the spark or the cue.

**Per-character presentation.** A character's definition may carry its own effects and cues, a
mapping of its events to them and the art of its projectiles (see "Character definition"). At
run time an event belongs to one fighter: a `hit` or `block` to its `attacker`, a `move-start`
or `projectile-spawn` to its `player`. For such an event the owner's character decides, by
`ownPresentation`: the entry of the event's move (`mapping.moves.<move>.<type>`) first, then the
character's entry for the type (`mapping.events.<type>`), the effect and the cue each on its
own; whatever it maps nowhere is the core default of the event type (`EFFECT_MAPPING`, `CUES`).
An owner's cue replaces the core cues of that type for that event. Every other event type uses
the core defaults only. `matchEffects` and `toneAudio` express this as the effects renderable's
and the audio player's `select` option, over the core definitions plus both characters' (the
same character on both sides counts once). Selection happens after the event's identity is
taken, so each event still spawns one effect and plays one cue per timeline, in live play and in
a replay. `mountMatchStage` applies `matchEffects` to `options.effects`; for audio the caller
passes the characters: `toneAudio(context, characters)`. An effect of a `projectile-spawn` is
drawn where the projectile appears. The camera is not per character.

**Stage.** The renderer is created without placeholders. The arena renderable owns the arena
manifest's textures. Fighter `i` is drawn with `characters[i].rig` and the textures of
`loadTextureManifest(characters[i].manifestUrl)`, loaded once per skeleton; after loading, the
stage runs `checkCharacterTextures` on them, so a missing attachment texture rejects `ready`.
Each skeleton owns its own handle, so the manifest is fetched once per fighter, but the
renderer keeps one texture per URL across handles: the same character twice loads its textures
once, and they are unloaded when the last handle is released
(`packages/renderer/tests/texture-sharing.test.ts`).
In a mirror match (both characters have the same `id`) player 2's skeleton is created with its
character's `presentation.alternate` as the skeleton renderer's `tints`, so the two fighters
can be told apart; in any other match both are drawn as authored.
After the skeletons it registers the projectiles (`createProjectileRenderable`, on
the `fighters` layer, so they draw over the fighters): one per projectile in the drawn
snapshot, centred on its hitbox and as wide as it, read from `frame.state` through `frame.view`
with no interpolation. A projectile whose owner's character names a texture for its spawning
move (`presentation.projectiles`) is that texture, scaled evenly to the hitbox's width and
mirrored when the projectile faces left (art is authored facing right), inside an owner marker:
an outline around the sprite, a ring for player 1 and a diamond for player 2, in the owner's tint
over a dark rim, so the owner reads by shape as well as colour, also in a mirror match and when
two projectiles cross; the marker is never mirrored with the sprite. Any other is a disc tinted
per owner (warm for player 1, cool for player 2), with no marker. The stage runs `checkCharacterTextures`
first, so a projectile texture missing from the manifest rejects `ready`. Sprites, markers and
discs are kept for reuse and hidden when there are fewer projectiles; a removed projectile is not drawn
from the snapshot after its removal tick. A projectile's `hit` and `block` are ordinary events,
so the sparks, cues and shakes fire for them. It owns no textures (they are the fighter's
skeleton handle's); its destroy destroys its container, every sprite, marker and disc.
The effects renderable is built from `matchEffects(options.effects, characters)`.
`dispose()` destroys the renderer, which destroys every renderable and releases the textures.

**Mount queue.** Mounts are queued in this module, so a stage being torn down and the one
replacing it never interleave: a mount starts building only after the previous mount finished building (or gave up) and
every texture release it started has finished. A mount disposed while waiting builds nothing; one
disposed while loading registers nothing further on a live renderer and releases what it loaded.
This is what makes a React StrictMode mount, unmount and remount safe; callers keep no chain of
their own. If loading fails, `ready` rejects and `dispose()` still releases the renderer.

**Combat debug overlay.** `screenBoxes` composes `combatBoxes(state.combat, state.fighters)`
(hurtboxes, active hitboxes, the proximity guard box of a move on the frames it projects, as
its own kind `proximity`, and a throw move's throw box on its active frames and on the tick it
connects, as its own kind `throw`), `projectileBoxes(state.combat)` (each projectile's hitbox, drawn as its owner's
`hitbox`, after that fighter's own boxes), `pushboxOf(fighter)` (world rectangle: left `fighter.x - width / 2`,
bottom `fighter.y`) and the renderer's `worldToScreen`: a world box maps to its top-left corner
`worldToScreen(view, x, y + height)` and its size in sub-units / `SUBUNITS_PER_UNIT` × `view.scale`.
The overlay draws each box as an opaque 3 px outline in its `BOX_COLOURS` colour, from
`frame.state` through `frame.view` (no interpolation: the boxes are the simulation's). It reads
snapshots only. Every box has a dark casing (`#15131c`, a 7 px stroke of the same rectangle, so
2 px on each side of the coloured line): all the casings are drawn first, then all the coloured
lines, so no casing covers another box's line. Each line is judged against its casing (at least
7.2:1 for every `BOX_COLOURS` value), whatever is behind it, including the green mid-block prop,
where no box colour alone reaches 3:1. The throw box is not told apart by colour alone: it is drawn last (on top),
only on a throw move's active frames and on the tick the throw connects (where it overlaps no
drawn hurtbox: the thrown fighter has none), as one box just in front of the thrower at chest height,
and the lab legends name it. The placeholder throw poses (the thrower's swing, the thrown
fighter's lifted body) can overlap the HUD band; M3's character clips replace them. The caller
registers it; `mountMatchStage` and `MatchStage.draw` do not. While
hidden its container is invisible and `update` draws nothing; toggling reuses the same container.
The renderer's destroy destroys it (idempotent). The **Combat boxes** button of the Integration
Lab, the Combat Sandbox and the game toggles it.

**Combat HUD.** `createHud(viewportWidth, names?)` draws, on the `overlay` layer and in screen
space (it ignores `frame.view`, so pan and zoom do not move it), a health bar per player with a
trailing "recent damage" segment behind it, each player's resource bars under its health bar, and
a combo readout (`P1 · 3 hits · 220 damage`) under the attacker's bar. With `names` (player 1's,
player 2's) it writes each name above its bar's outer end. With a `match` slice it also draws the
round timer between the bars, the round-win markers under each bar's inner end and the
announcement centred on the stage, the timer and the announcement each on a dark plate (see
**Names and match** below); `hud.match` is the last `matchHud` view it drew. In free play (no
`match` slice) it draws no timer, markers, announcement or plates. It reads the drawn snapshot
and the frame's events only, through `hudStep` and `matchHud`, and writes nothing back. The
caller registers it, after the box overlay so it draws on top; `mountMatchStage` does not. The
bars span `viewportWidth` (the stage's `viewport.width`, logical pixels), less a margin and a gap
at the centre. The renderer's destroy destroys its container and everything in it (idempotent).
The Integration Lab registers it and shows `hud.view` in its `hud-*` readouts; the Combat Sandbox
and the game register it too, and the sandbox's health and combo readouts are its `hud.view`.

All HUD timing comes from the events' `frame` (the frame the tick started from) and the drawn
`state.frame`, never from the number of draws, so any split of the same ticks into draws shows the
same values:

- **Health** is `state.combat[p].health / data.maxHealth`.
- **Trail.** With no damage yet it equals the health fraction. A `hit` or `block` event on the
  player (the damage events) holds the trail at the value it had at that event's frame, before the
  damage; a new one during a hold or a drain restarts the hold at the trail's current value, so
  it never jumps up. It stays unchanged for `H = 30` frames (`HUD_TRAIL_HOLD_FRAMES`) after the
  last damage event's frame, then falls by `1 / 60` of max health per frame
  (`HUD_TRAIL_DRAIN_FRAMES = 60` for a whole bar) and stops at the health fraction. The value is
  computed in closed form from the held value, the last damage frame and `state.frame`. The
  health before each damage event of a batch is rebuilt forward from the previously drawn health
  and the batch's damage events in order, clamped at 0 (on a first draw, backward from the drawn
  health). A `combo-end` on a player whose data has `refillOnComboEnd` puts that rebuilt health
  back at `maxHealth`, as the simulation does, so a refill and a new hit in one batch hold the
  trail where one tick per draw holds it. After a refill the bar and the trail are both full.
- **Combo.** While `state.combat[attacker].combo` is non-null (from one hit) the readout shows
  its `{ hits, damage }`. Otherwise, after a `combo-end` with frame `e` (the last one of a
  batch), it shows that event's totals on drawn frames `e + 1 .. e + L`, `L = 60`
  (`HUD_COMBO_LINGER_FRAMES`). A new live combo replaces a lingering readout.
- **Resources** are `state.combat[p].resources` against `data.resources`, one
  `{ id, amount, max }` per declared resource in data order, as the snapshot has them (no
  memory, no easing).
  Each is drawn as a thin bar half as long as the health bar, filled `amount / max` from the
  bar's outer end and outlined in the frame colour (so an empty track still shows its extent),
  in rows under the health bar (a light and a dark fill by position), with the resource id
  written beside the bar's inner end; the combo readout moves down one row per resource. The
  label texts are created on first need and are children of the HUD container.
- **Named state** (#599) is `state.combat[p].state` and `stateTimers` against `data.state`,
  one entry per declared state in data order, as the snapshot has them (no memory, no easing;
  values are read as own keys, a missing one reads 0): a counter
  `{ id, kind: 'counter', value, min, max }`, a mode `{ id, kind: 'mode', value }` with its
  value's name, plus `framesLeft` only while `stateTimers` has the mode (a timed mode away from
  its default). Each is drawn on its own row under the resource rows, from the bar's outer
  end, with a text labelled `state-p<1|2>-<index>` (created on first need, hidden when
  unused): a counter as `max - min` square pips, the first `value - min` filled in the health
  colour and the rest in the bar's back colour, each outlined in the frame colour, with its id
  beside them; a counter whose range exceeds 10 as the text `<id> <value>/<max>` with no pips;
  a mode as `<id> <value name>`, followed by the whole seconds left, `ceil(framesLeft / 60)`,
  while it has `framesLeft` (`stance fury 2`). The texts use the resource labels' style (the
  frame colour on a casing of the back colour, 14.97:1). The combo readout moves down one row
  per named state too.
- **Reset.** A drawn `state.frame` earlier than the previous one starts over (trail = health, no
  linger): that is a restart, a new recording or a replay. Drawing the same frame again changes
  nothing, so the HUD is frozen while the simulation is paused.

**Names and match (M4.04).** With `names`, each name is drawn above its bar's outer end (13 px,
bold). With a `match` slice, `matchHud(state)` gives the rest, a function of the drawn snapshot
alone (the same after a restore or a seek):

- **Timer**: `ceil(timer / 60)` in the 40 px gap between the bars; none without `timerFrames`.
- **Markers**: `roundsToWin` circles per player under each bar's inner end, from the centre
  outward, the first `wins[p]` filled in the health colour, the rest in the bar's back colour,
  each outlined in the frame colour.
- **Announcement**, 48 px, centred horizontally at y 104 (its plate clears the fighters'
  heads): in `intro` `Round N`, or `Final round` when both players have `roundsToWin − 1` wins;
  `Fight` for the first 60 frames of `fight`;
  in the first half of `round-end` (`elapsed < roundEndFrames / 2`) `Double KO` (both fighters
  `ko`), `KO` or `Time up` (`timer` 0, nobody `ko`); in its second half `P1 wins`, `P2 wins` or
  `Draw` from `match.roundWinner`, or, once `result` is set, `P1 wins the match`,
  `P2 wins the match` or `Draw`; in `match-end` the match line; otherwise none. Texts use
  `P1`/`P2`, not names, so a mirror match is unambiguous.

The names, timer and announcement are written in the frame colour (`#f2efe6`) with a casing
stroke in the back colour (`#1c1a22`), 14.97:1, judged against the casing whatever is behind.
The timer and the announcement also sit on a plate of the back colour at 90% alpha, sized to the
text from its monospace character count (1 em high plus the casing) and redrawn when it changes,
so their fill is at least 11.16:1 even over a white light fixture behind the stage centre. The
timer's plate has 2 px of side padding (the announcement's 6 px), so a two-digit timer's plate
ends 4.84 px short of each bar's inner end. The combo readouts are hidden while an announcement
shows (a wide plate reaches them); `hud.view` still reports the combo, and a readout still
showing when the announcement clears is drawn again. Without names and a match (free play)
nothing of this is drawn; the plates, timer and announcement are created on the first draw with
a match.

## Character definition

A character definition is the one value a character package exports: plain, JSON-serializable
data. Its base format (`schemaVersion: 1`, `id`, `name`, `gameplay: { combat, commands,
movement }`) belongs to `@mortal-doctrine/simulation` (its README, "Character definition"). This
package adds the presentation part and loads the whole value. That is why it depends on `zod`: the
full schema is built here from the simulation, rig and clip schemas.

| Field                      | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `presentation.rig`         | The authored rig (`rigDataSchema`, `@mortal-doctrine/rig`), rotations in degrees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `presentation.clips`       | The authored clips (`clipDataSchema`, `@mortal-doctrine/animation`, rotations in degrees), inline, under exactly the keys of `ClipTable`: `hitstun` and `blockstun` are `{ standing, crouching }`; `moves` and `throws` are records keyed by move id; the optional `neutral` is `{ state, values }`, a mode id of `gameplay.combat.state` and a record from a value name of it to all four of `{ idle, walk, crouch, air }` (a value not listed uses the plain clips); the optional `stateAttachment` is `{ state, slot, values }`, a counter id of `gameplay.combat.state`, a slot id of `rig` and a record from a value of the counter (a decimal string) to an attachment id of that slot (a value not listed leaves the pose as sampled); the optional `attachmentsByMode` is `{ state, values }`, a mode id of `gameplay.combat.state` and a record from a value name of it to a record from a slot id of `rig` to an attachment id of that slot (a value not listed leaves the pose as sampled). |
| `presentation.effects`     | Optional. The character's own effect definitions (the effects package's `effectDefinitionSchema`), ids `<character>/<name>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `presentation.cues`        | Optional. The character's own cues: `{ id, bus, variations }`, ids `<character>/<name>`; `variations` are sound ids of the audio package's `TONES` (cues are synthesized tones; there are no recorded sounds). A cue has no `events`: the mapping triggers it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `presentation.mapping`     | Optional. `{ events?, moves? }`: `events` maps an event type (`hit`, `block`, `move-start`, `projectile-spawn`) to `{ effect?, offset?, cue? }`, ids of the character's own effects and cues, `offset` in sub-units from the effect's anchor; `moves` is a record by move id of the same, for that move's events.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `presentation.projectiles` | Optional. A record from a projectile-spawning move's id to the texture id, in the character's manifest, its projectile is drawn with, authored facing right. A move without an entry gets the tinted disc.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `presentation.alternate`   | Optional. Player 2's colours in a mirror match: a record from a rig attachment id to a 24-bit colour (`0..0xffffff`) that attachment's texture is multiplied by; an attachment not listed is drawn unchanged. Applied by `mountMatchStage` to player 2 only, and only when both characters have the same `id`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

The full schema is strict where the definition adds a level (top level, `gameplay`,
`presentation`, `clips`, the stance pairs, the cues, the mapping and its targets): an unknown
key is an error, and so is an event type a character cannot map. There is no separate
clip list, no constraints or meshes, and no manifest field. The asset manifest location is
derived from `id`, never authored: `/content/character-<id>/manifest.json`, where the composing
app serves the package's `assets/` (ADR 0008). An authored field could only repeat or contradict
the id, so a `manifest` key is rejected like any unknown key.

`loadCharacter(data)` runs, in this order, and throws one error listing every problem of the
first stage that fails, each with its definition path:

1. The gameplay parse, `parseCharacterDefinition`: the version, the base schema and "every move's
   command exists" (`character.gameplay.combat.moves.<i>.command: unknown command "x"`).
2. The full schema (`character.presentation.rig.bones.0.id: ...`).
3. `loadRig` and `loadClip` for every clip. They do the one degrees-to-radians conversion; the
   loader adds none. What they reject is reported under `character.presentation.rig` or the
   clip's path. Then the cross-checks:
   - every bone channel of every clip names a bone of the rig:
     `character.presentation.clips.walk.bones.tail: unknown bone "tail" in clip "walk-cycle"`.
     Bones only: a clip's slot ids are not checked here (`evaluate` rejects an unknown slot);
   - `clipCoverage` reports nothing for `gameplay.combat.moves`. A problem is reported with
     `clipCoverage`'s own text under `character.presentation.clips.moves.<moveId>`, or under
     `character.presentation.clips.throws.<moveId>` for a throw's sequence clip;
   - `clips.neutral` names a mode of `gameplay.combat.state` and values of it:
     `character.presentation.clips.neutral.state: unknown state "testament"`,
     `...neutral.state: state "whirl" is a counter, not a mode`,
     `character.presentation.clips.neutral.values.rage: unknown value "rage"`. Its clips are
     loaded and bone-checked like every other clip, under
     `character.presentation.clips.neutral.values.<value>.<idle|walk|crouch|air>`;
   - `clips.stateAttachment` names a counter of `gameplay.combat.state`, a slot of the rig,
     integer values inside the counter's `min` to `max` and attachments of that slot:
     `character.presentation.clips.stateAttachment.state: unknown state "testament"`,
     `...stateAttachment.state: state "trance" is a mode, not a counter`,
     `...stateAttachment.slot: unknown slot "tail"`,
     `...stateAttachment.values.4: "4" is not an integer from 0 to 3`,
     `...stateAttachment.values.2: unknown attachment "sword"`,
     `...stateAttachment.values.2: attachment "face-angry" belongs to slot "face"`;
   - `clips.attachmentsByMode` names a mode of `gameplay.combat.state`, values of it, slots of
     the rig and for each an attachment of that slot:
     `character.presentation.clips.attachmentsByMode.state: unknown state "testament"`,
     `...attachmentsByMode.state: state "whirl" is a counter, not a mode`,
     `...attachmentsByMode.values.rage: unknown value "rage"`,
     `...attachmentsByMode.values.on.tail: unknown slot "tail"`,
     `...attachmentsByMode.values.on.head: unknown attachment "sword"`,
     `...attachmentsByMode.values.on.head: attachment "face-angry" belongs to slot "face"`;
   - the presentation data: an own effect or cue id is `<id>/<name>` in kebab-case and unique
     (`character.presentation.effects.0.id: effect id "core/spark" must be "monk/<name>" in kebab-case`,
     `...cues.1.id: duplicate cue id "monk/chant"`); a cue variation is a sound of `TONES`
     (`character.presentation.cues.0.variations.1: unknown sound "gong"`); the mapping names
     moves of the definition and the character's own effects and cues
     (`character.presentation.mapping.moves.no-such-move: unknown move "no-such-move"`,
     `character.presentation.mapping.events.hit.effect: unknown effect "monk/missing"`,
     `character.presentation.mapping.moves.palm.hit.cue: unknown cue "monk/hum"`); and
     `projectiles` names moves that spawn a projectile
     (`character.presentation.projectiles.jab: move "jab" spawns no projectile`, or
     `unknown move`); and `alternate` names attachments of the rig
     (`character.presentation.alternate.cape: unknown attachment "cape"`).

`checkCharacterTextures(character, textures)` is the one check that needs the manifest, so it is
separate: call it once the manifest is loaded. It reads only texture ids, so it takes the record
of `parseTextureManifest` (or the keys of loaded textures):
`Invalid character textures (/content/character-monk/manifest.json): rig attachment "halo" has no texture "halo"`.
It also checks each projectile texture id: `projectile of move "fireball" has no texture "orb"`.

```ts
const character = loadCharacter(definition);
const initial = createInitialState({
  commands: character.gameplay.commands,
  movement: [character.gameplay.movement, character.gameplay.movement],
  combat: [character.gameplay.combat, character.gameplay.combat],
});
const pose = (state: SimulationState, player: 0 | 1) => poseFor(character.clips, state, player);
const stageOptions = { ...rest, characters: [character, character] };
```

`sessionOptions([one, two])` builds those `createInitialState` options for two characters:
`movement` and `combat` per player, and the command list. The simulation keeps one list per
match, so the two characters' lists are merged by id: player 0's commands in their own order, then
player 1's commands whose id player 0 does not have, in player 1's order. A mirror match, or two
equal lists, gives exactly player 0's list. The order depends on which character is player 0. An
id both characters define must have the same definition in both (compared as parsed, so authored
key order does not matter); otherwise `sessionOptions` throws
`sessionOptions: characters "a" and "b" define command "x" differently`. Every merged command
fires for both players: a command no move of a fighter uses starts nothing for that fighter, but
presentation that lists command events (the command and input overlays) can show the other
character's commands. The game loads the two characters picked from its roster this way; the
Combat Sandbox and the Integration Lab load `@mortal-doctrine/character-mannequin` this way for
both players (M3.06).

**Public API change (M3.06).** `MatchStageOptions.rig` and `.skeletonManifest` are replaced by
`characters: readonly [LoadedCharacter, LoadedCharacter]`; `sessionOptions` is new.

**Public API change (#557).** `LoadedCharacter` has a new `id` field, the definition's `id`, and
`sessionOptions` merges two different command lists instead of throwing.

**Public API change (M4.04).** New: `matchHud` and `MatchHudView`. `createHud` takes optional
`names`, and `Hud` has `match`, the last `MatchHudView`. `LoadedCharacter` has `name`, the
definition's display name. `ClipTable` (and the definition's `presentation.clips`) has the
optional match clips `intro`, `win`, `timeOutLoss` and `ko`; `clipFor` maps them in a match,
`clipCoverage` reports each missing one, so `loadCharacter` rejects a definition without them
under `character.presentation.clips.<key>`. The production `EFFECTS`, `EFFECT_MAPPING` and
`CUES` (re-exported by `./testing`) have an effect and a tone cue for `ko` and `round-start`
(the audio package's `TONES` gain `ko-boom` and `round-bell`), and `PLACEHOLDER_CHARACTER` and `SECOND_CHARACTER` have match clips. Callers that pass no names and
draw free play see no change.

**Public API change (#664).** `ClipTable` and the definition's `presentation.clips` accept the
optional `stateAttachment` entry; `poseFor` applies it to the pose it returns (`clipFor` is
unchanged) and `loadCharacter` checks it. A definition without it loads to a table without the
key, and `poseFor` returns the sampled pose as before.

**Public API change (#666).** `ClipTable` and the definition's `presentation.clips` accept the
optional `attachmentsByMode` entry; `poseFor` applies it to the pose it returns, before
`stateAttachment` (`clipFor` is unchanged), and `loadCharacter` checks it. A definition without
it loads to a table without the key, and `poseFor` returns what it did before.

**Public API change (#599).** `HudPlayerView` has a new required field `state` (`HudState[]`,
`[]` for a fighter without named state), which `createHud` draws under the resources, moving
the combo readout down. `ClipTable` and the definition's `presentation.clips` accept the
optional `neutral` entry (new type `NeutralClips`); `clipFor` follows it and `loadCharacter`
checks it. A definition without it loads to a table without the key.

**Public API change (#581, M4.05).** The definition's `presentation` accepts `effects`, `cues`,
`mapping` and `projectiles`; `LoadedCharacter` has a new required `presentation` field
(`CharacterPresentation`); `checkCharacterTextures` also checks projectile textures;
`createProjectileRenderable` takes the players' `ProjectileTextures`; `mountMatchStage` draws
them and routes effects per owner. New exports: `ownPresentation`,
`matchEffects`, `CAMERA_DEFAULTS`, `STAGE_DEFAULTS`, and from the main entry
`EFFECTS`, `EFFECT_MAPPING`, `CUES`, `SEED` and `toneAudio` (which takes optional `characters`);
`./testing` re-exports those five and still exports `CAMERA_CONFIG` and `STAGE`. Core cue and
effect ids are unchanged.

## Usage

```ts
import { createPresenter, createTickSource, mountMatchStage } from '@mortal-doctrine/match-view';

const mount = mountMatchStage(host, stageOptions);
const stage = await mount.ready;
if (stage) {
  const runner = createSimulationRunner(sessionOptions);
  const ticks = createTickSource(
    () => runner.state,
    () => [p1.sample(), p2.sample()],
  );
  const presenter = createPresenter({ camera, initial, pose, audio, draw: stage.draw });
  stage.renderer.onFrame((elapsedMs) => {
    const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
    stage.effects.advance(elapsedMs);
    presenter.present(runner.state, advanced);
  });
}
// Later: dispose what you created (captures, audio player), then
mount.dispose();
```

## Testing and integration

- `tests/overlay.test.ts` covers the overlay's box tables (standing, crouching, airborne, a
  move's active frame, a projectile in flight for each owner; both facings), pan and zoom, the
  toggle and release. `tests/projectiles.test.ts` is described above.
- `tests/hud.test.ts` runs the chain fixture (light, heavy, special) through `hudStep`: health
  and trail frame by frame (hold, drain, a second hit during the drain), the combo readout and
  its linger, equal view models for one tick per draw and several batchings, the reset and the
  redraw; and the renderable's rectangles and texts, the same under two views, and its release;
  the names, timer, markers and announcement, their positions, nothing of them in free play,
  the 4.5:1 contrast of their text against its casing and of the timer and announcement against
  their plate (also composited over white), the plates following the text, the two-digit timer
  plate's clearance from the bars, the combo readouts hidden under an announcement, and their
  release;
  named state (#599): the view's entries in data order, equal after a state round trip, an id
  such as `constructor` read as an own key, the pips and texts drawn and hidden again, the
  whole seconds left, the combo readout's row, and a wide counter written as text.
  With the real renderer it runs in `e2e/studio-integration.spec.ts` and
  `e2e/studio-match.spec.ts`.
- `tests/match-hud.test.ts` runs a scripted three-round match (a KO, a time-out, the final round
  deciding it) through `matchHud`: the timer, markers and announcement on listed frames, the
  round winner equal to every `round-end` event's, the same after a state round trip and in a
  run continued from it, a double KO, a drawn time-out and a drawn match, the announcement and
  the `win` / `timeOutLoss` poses following `roundWinner` when health after a time-out says
  otherwise, and free play.
- `tests/clip-table.test.ts` covers the public pose mapping and `clipCoverage` over a clip table
  that is not the placeholder's (its own move id and clips): every rule under "Pose mapping"
  (the match clips: intro, win, time-out loss on both sides of a drawn time-out, the KO held in
  `down`, the unchanged `falling`, `thrown`, stuns, moves, `fight` and free play, a missing match
  clip), the neutral clips per mode value (#599: the listed value's four clips sampled as the
  plain ones; the plain ones for an unlisted value, no `neutral`, no such mode or a counter;
  moves, stuns, the guard and the match phases unchanged), the slot attachment per counter value
  (#664: the listed attachment in a neutral pose, a move and a stun for each listed value; the
  sampled pose for an unlisted value, no entry, no such counter or a mode, and for the other
  player; `clipFor` unchanged), the slot attachments per mode value (#666: exactly the listed
  slots replaced in a neutral pose, a move, a stun, the proximity guard, a throw and a
  `round-end` match clip, over a clip's own key; the sampled pose for an unlisted value, no
  entry, no such mode or a counter, an inherited property name as the value and for the other
  player; `clipFor` unchanged; with `stateAttachment` too each sets its slot and the counter
  wins a shared one), and the check's problems (each
  missing match clip included), the covered case and an extra move clip.
  `tests/clip-table.types.test.ts` is type-level, checked by the package's `tsc`: a table without
  the crouching hitstun clip and one without the walk clip are compile errors
  (`@ts-expect-error`).
- `tests/character.test.ts` covers the character definition through the public entry point: the
  full fixture's parse is stable over a JSON round trip; `loadCharacter` gives the placeholder's
  own rig and clip table (`CLIPS`, and `STAGE.characters`) with degrees converted once, a manifest
  URL that fits `MatchStageOptions`, and poses the rig evaluates for idle and every move; each
  rejection with its path (unknown command, move without a clip, wrong clip length, missing
  throw clip, unknown bone, a rig or clip its own loader rejects, unknown version, invalid id,
  unknown keys including `manifest`, missing match clips under
  `character.presentation.clips.<key>`; `clips.neutral` loaded, and rejected for an unknown
  state, a counter, an unknown value, an unknown bone and a value without all four clips;
  `clips.stateAttachment` loaded, and rejected for an unknown state, a mode, an unknown slot, a
  value outside the counter's range or not an integer, an unknown attachment, another slot's
  attachment and an unknown key; `clips.attachmentsByMode` loaded unchanged, and rejected for
  an unknown state, a counter, an unknown value, an unknown slot, an unknown attachment, another
  slot's attachment and an unknown key); `sessionOptions`: the placeholder character twice starts where
  `SESSION_OPTIONS` does, two characters' movement and combat land on their own players, two
  different lists merge in the documented order (both player orders, authored key order
  ignored), and one id defined differently throws naming both characters and the command;
  `LoadedCharacter.id` and `.name`; and the texture check, passing and naming two attachments. Presentation
  data (ticket 0581): a definition with it loads and carries it, `ownPresentation` resolves move
  entry then event entry per part, each broken mapping is rejected with its path (unknown move,
  effect, cue or sound, a projectile texture on a move without a projectile or on an unknown
  move, an id without the character's prefix, a duplicate id), and the texture check names a
  missing projectile texture.
- `tests/character-presentation.test.ts` is a mixed match of a character with its own
  presentation against one without, through `matchEffects`, `toneAudio` and `createPresenter`:
  each fighter's hit spawns its own effect and plays its own cue, a move's entries come first,
  unmapped events use the core defaults, and every effect and cue fires once per event when a
  frame is presented again and once more when the ticks are replayed as a new timeline.
- `tests/projectiles.test.ts` covers the projectile renderable: discs at the hitboxes, reuse and
  release, and a character's texture drawn for its move, mirrored for a projectile facing left,
  beside the other player's disc; in a mirror match each textured projectile's owner marker, a
  ring for player 1 and a diamond for player 2 in the owner's tint, at the projectile, not
  mirrored, reused and destroyed with the renderable.
- `tests/mixed-match.test.ts` is a mixed match: the placeholder character against the second
  character on the merged list. Each player starts only its own character's moves, and a run restored mid-way
  through its state JSON gives the same events and states.
- `tests/second-character.test.ts` is the M3 dry run with a character that is not the mannequin
  (`SECOND_CHARACTER` from `./testing`, in `src/second-character.ts`, test data only: 12 bones
  with a tail, two commands and three moves of its own): it loads, also from JSON text, starts every move and hits in a scripted
  run, replays and restores mid-move to the same states, is posed by `poseFor` and
  `createPresenter` over every bone (the tail moves) and passes the texture check.
- `tests/pose.test.ts` covers the placeholder fixture (valid move set, unique command ids) and
  the placeholder table through `fighterClip` and `fighterPose`: `clipCoverage` reports nothing
  for the placeholder fighter's moves, each move clip's id is its move id and there is no other
  move clip, every stun kind in every stance, the movement states, and the hold through hitstop.
  Replay and restore equivalence of the poses is in
  `apps/studio/tests/integration-poses.test.ts`.
- The mannequin's own look is tested in its package (`characters/mannequin/tests`, moved there
  with its data, ticket 0558): `headroom.test.ts` (the airborne mannequin, jumping attack
  included, stays below the HUD bars on the ground and the viewport top in the air under
  `CAMERA_CONFIG`, the production camera defaults), `grounded.test.ts` (it stands on
  its origin, standing and crouching) and `limbs.test.ts` (a slot on every arm and leg bone, the
  right forearm ending where the held staff begins in every move clip).
- `tests/combat-presentation.test.ts` covers the core combat presentation (the production defaults) with a real
  hit and a real block, by a strike and by a fireball's projectile: the mappings are valid and
  keep the inherited entries, one spark and one cue each (different ids and sounds), the hit shaking harder than the block and both settling
  exactly, and the spark held at the contact point through hitstop. Replay equivalence (camera,
  effects, cues, poses and the `hudStep` view of every presented frame) is in
  `apps/studio/tests/integration-replay.test.ts`; in the browser, `e2e/studio-integration.spec.ts`
  and, for a recorded player 2 fight played back in the Combat Sandbox, `e2e/studio-sandbox.spec.ts`.
- Node tests (`tests/match-view.test.ts`) cover the presenter order, batch independence of the
  camera and the tick split. The stage needs WebGL: its build, release and remount are covered in
  the browser by `e2e/game.spec.ts` and `e2e/studio-integration.spec.ts`.
- **Used by** `apps/game` (`src/match.ts` plays the match: its fighters are the Bishop and the
  Dervish from its roster, `src/roster.ts`; its arena is the church, `arena-church`; its
  select-screen portrait, `src/portrait.ts`, uses `loadCharacter`, `sessionOptions` and
  `poseFor`), the Integration Lab, whose Node tests
  (`apps/studio/tests/integration-*.test.ts`) run the presenter and the lab's fighters headless, and the
  Combat Sandbox (`/labs/sandbox`), which wires the same exports as the game with the
  mannequin's options plus the free-play flags (`apps/studio/src/labs/fighters.ts`; headless in `apps/studio/tests/sandbox-fight.test.ts`, in the
  browser in `e2e/studio-sandbox.spec.ts`), and the Match Flow Lab (`/labs/match`, M4.04): the
  same stage with the mannequin in the Training Hall under match rules, its HUD with names,
  timer, markers and announcements (headless with a replay in
  `apps/studio/tests/match-replay.test.ts`, in the browser in `e2e/studio-match.spec.ts`).
