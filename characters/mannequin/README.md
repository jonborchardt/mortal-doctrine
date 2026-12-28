# @mortal-doctrine/character-mannequin

**Layer:** `content` · **May depend on:** `match-view` (the `FullCharacterDefinitionData` type),
`combat` and `commands` (the `Move`, `FighterCombatData` and `CommandDefinition` types), `rig`
(the `RigData` type) and `animation` (`defineClip`, `key`); its `./testing` entry also uses
`sim-core` (`InputBit`) and the `NamedStart` type of `analysis`: public entry points only. Tests
also use `camera` (`visibleSpan`), `renderer`
(`parseTextureManifest`, `worldToScreen`), `simulation` (`parseCharacterDefinition`,
`createInitialState`, `step`), `sim-core` (`InputBit`), the fixtures `CAMERA_CONFIG`
(`@mortal-doctrine/match-view/testing`) and `MANNEQUIN_RIG` (`@mortal-doctrine/rig/testing`), and
Node `fs` to read the package's own assets.

The Mannequin, the placeholder fighter, as the first character package (M3.05): one character
definition in the format of [content-conventions.md](../../docs/content-conventions.md#character-definition)
and its asset manifest. The package's tests prove the format end to end.

**Used by:** the Studio's Combat Sandbox, Integration Lab and
Match Flow Lab (`apps/studio/src/labs/fighters.ts`), which serve `assets/` at
`/content/character-mannequin/` and load the definition for both players (M3.06), the Studio's
Character Lab (`/labs/character`), which reviews it (M3.07), and the Studio's Animation Lab
(`/labs/animation`, "Rig" entry `character-mannequin`), which plays its clips (M3.08).

## API

| Export      | Meaning                                                                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MANNEQUIN` | The full character definition (`id` `mannequin`): 18 moves with two resources and three named states, 19 commands (seven generic ones first), movement parameters, the rig with its drawn limbs, the clips, and its own presentation (its specials' seven effects and seven cues, and the fireball's projectile texture). |

Load it with `loadCharacter(MANNEQUIN)` (`@mortal-doctrine/match-view`); the manifest URL is
`/content/character-mannequin/manifest.json`.

`./testing` (`@mortal-doctrine/character-mannequin/testing`) is the combo explorer's entry, as the
Bishop's and the Dervish's: `START`, the inputs that start each move from neutral (facing right,
the button last; none for `guard-cancel` and `burst`, which start only out of a stun), and
`COMBO_STARTS`, its named-state starts (`neutral`, then `fury` with its 90-tick timer, which the
`fury-jab` needs). The Character Lab's Routes panel uses them (ticket 0640);
`tests/start-inputs.test.ts` proves each input starts its move.

## The data

The package is the one home of the mannequin's data (ticket 0558; until then it was built on
engine test fixtures). `src/` holds it as plain data, one file per part:

| File                  | Export         | Holds                                                                                                      |
| --------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/commands.ts`     | `COMMANDS`     | The commands, in priority order: seven generic motions, charges and chords, then the twelve its moves use. |
| `src/moves.ts`        | `COMBAT`       | The combat data: the 18 moves in priority order, the resources, the named states, the hurtboxes.           |
| `src/rig.ts`          | `RIG`          | The rig: 15 bones, 13 slots (body, face, held staff and ten drawn limbs behind the body), 15 attachments.  |
| `src/clips.ts`        | `CLIPS`        | The clip table as authored data: a clip per move and throw sequence, the stun, neutral and match clips.    |
| `src/presentation.ts` | `PRESENTATION` | Its own presentation: its specials' effects, cues and event mapping, and the projectile texture id.        |
| `src/index.ts`        | `MANNEQUIN`    | The definition: the five parts and the movement parameters.                                                |

The move list's order decides which move an input starts (the first that can start wins); the
comment on `COMBAT` gives the rules. The `fury-jab` (M3.07) is a standing `punch` (A1) that
requires the `stance` mode at `fury` (the overhead enters it for 90 ticks), with the light's
frame data (3 / 2 / 6), hitbox and clip, directly before the light: in fury A1 starts it instead
of the light. On move frames 4..7 it cancels into the `heavy`, hit or not, but only while the
`marked` flag (set by the low) is 1.

The engine's test fixtures are separate data: `@mortal-doctrine/combat/testing` keeps move-set
pieces that began as these moves, and `@mortal-doctrine/rig/testing` keeps `MANNEQUIN_RIG`, the
engine's reference test skeleton (this rig without the drawn limbs). They may diverge from the
character; no test compares them, and engine packages may not import this package.

The match clips (M4.04): `intro` (30 frames, a bow with the staff, back upright at the end),
`win` (20 frames, the staff raised in front), `timeOutLoss` (`time-out-loss`, 20 frames,
slumping forward with the arms hanging) and `ko` (one held pose lying on the back on the floor,
as `down`, the face blank). `match-view`'s `clipFor` shows them in `intro`, `round-end` and
`match-end`.

`alternate` in `src/presentation.ts` is player 2's colours in a mirror match: the tunic (the body,
plain and robe, and the hips) multiplied by `0xc070ff`, blue to a darker indigo (`tests/alternate.test.ts`).

The rest of `src/presentation.ts` is the mannequin's own presentation (M4.05, ticket 0684), all
of it its three specials' (the motion moves). Every effect is pale mint; a start's burst is
drawn from the chest (11000 above the feet), a hit's at the contact point; every cue is on bus
`sfx`:

| Move       | Event              | Effect                                                               | Cue (tone)                                 |
| ---------- | ------------------ | -------------------------------------------------------------------- | ------------------------------------------ |
| `special`  | `move-start`       | `mannequin/special-rush`: 16 particles out to 125, 450 ms            | `mannequin/special-rush` (`jump-voice`)    |
| `special`  | `hit`              | `mannequin/special-crash`: 14 particles out to 85, 400 ms            | `mannequin/special-crash` (`land-thud`)    |
| `super`    | `move-start`       | `mannequin/super-flare`: 24 particles out to 150, 600 ms             | `mannequin/super-flare` (`round-bell`)     |
| `super`    | `hit`              | `mannequin/super-crash`: 20 particles out to 110, 600 ms             | `mannequin/super-crash` (`ko-boom`)        |
| `fireball` | `move-start`       | `mannequin/fireball-charge`: 14 particles out to 120, 450 ms         | `mannequin/fireball-charge` (`jump-voice`) |
| `fireball` | `projectile-spawn` | `mannequin/fireball-flash`: a flash where it leaves the hand, 350 ms | `mannequin/fireball-cast` (`wall-sting`)   |
| `fireball` | `hit`              | `mannequin/fireball-burst`: 14 particles out to 70, 450 ms           | `mannequin/fireball-burst` (`land-thud`)   |

Its projectile is drawn with the manifest texture `fireball` (a plain mint orb with a gold rim
and three trailing wisps, `art/fireball.svg`), mirrored when thrown to the left. Everything else
(every other move's start and hit, blocks, a blocked fireball, the movement events) uses the
match's core defaults. The art, the effects and the cue are neutral: no symbol, object or text of any
religion ([content rules](../../docs/content-conventions.md#content-rules)).

It follows [Specials and normals](../../docs/content-conventions.md#specials-and-normals)
(`tests/specials.test.ts`). Its normals map no start, effect or cue of their own, so each starts
with the match's command flash and tone only (ticket 0671). Its specials (ticket 0684) have the
start and hit above, on tones no normal plays, and in `src/clips.ts` a finishing pose on the
first recovery frame, held 10 frames (`FINISH`) inside the unchanged clip length, bigger than
the standing normals on the same button: the `special` rises on its front leg, the staff level,
the left arm up and the back leg trailing; the `super` throws the left arm up and back with the
staff out in front; the `fireball` throws both arms wide. Frame data, hitboxes and the strike
poses are unchanged. The moves on A4 (`lunge`, `wall-bounce`) are outside the rule.

`src/clips.ts` is data only: `loadCharacter` checks each clip and reports an invalid one at its
definition path (`character.presentation.clips.moves.light: Invalid clip "light": ...`).

## Editing it live

With `pnpm dev:studio` running, a saved edit of a file in `src/` shows in the Character Lab
(`/labs/character?character=mannequin&move=fury-jab`) and the Animation Lab
(`/labs/animation?rig=character-mannequin&clip=moves.fury-jab`) without a reload, with the
selection kept; an invalid edit shows its problems there. The workflow, the table of where each
kind of mannequin data lives and the error forms are in
[docs/development.md](../../docs/development.md#adding-a-character). An edit also changes what
the Combat Sandbox and the Integration Lab play.

## Assets

`assets/manifest.json` (`schemaVersion: 1`) maps each of the 15 rig attachment ids, and the
projectile texture `fireball`, to `textures/<id>@2x.png`. All but `body-robe` are rasterized from the SVG sources in `art/` by
`node scripts/content-art.ts characters/mannequin`, as `art/parts.json` maps them
([docs/development.md](../../docs/development.md#content-art)); `body-robe` is a byte copy of the
Studio skeleton fixture's, declared in `parts.json` as committed by hand (`"source": null`). The
PNGs are committed; no build step runs the script.

## Tests

- `tests/mannequin.test.ts`: the definition loads with no clip gap, also from a JSON round trip;
  its 18 moves and 19 commands are in their documented order and the fury-jab shares the light's
  clip; the four match clips exist and load, and `clipCoverage` reports none missing; the manifest
  covers the rig and the fireball's projectile texture and names files that exist; its own
  effects and cues are declared under `mannequin/` and mapped to the start and hit of its three
  specials and the fireball's spawn only, and no normal maps a start of its own (Specials and
  normals); each of the 18 moves starts in a
  scripted run (the fury-jab from the fury stance), and the fury-jab's cancel into the heavy is
  taken only while `marked` is set.
- `tests/specials.test.ts`: Specials and normals (ticket 0684), with the classes derived from
  the definition: each special starts and hits with an effect and a cue of its own, on no effect,
  cue or tone a normal has; its start is at least twice the core hit spark and outlasts every
  normal's effect; it holds its finishing pose 10 frames, longer than any grounded normal, and
  its key pose is bigger than the standing normals' on its button; clip lengths and the strike
  pose through the active frames are kept. `tests/poses.ts` holds its helpers.
- `tests/limbs.test.ts`: a slot on every arm and leg bone, behind the body, and in every move
  clip the right forearm ends where the held staff begins (ticket 0304).
- `tests/grounded.test.ts`: the drawn mannequin stands on its origin, standing and crouching,
  and its top is still the bare skeleton's (ticket 0302); knocked out by a scripted light under
  match rules, its KO pose lies on the floor like `down` (ticket 0580).
- `tests/headroom.test.ts`: under the production camera defaults over the placeholder arena (`CAMERA_CONFIG`) the crown, the raised
  hand and the staff's far end (the end of the 56-unit sprite in `held-right`) stay below the HUD
  bars (y 66 px) on the ground and below the viewport top in the air, through jumps and the
  jumping attack. Near a jump's apex the HUD may draw over the staff on purpose (ticket 0646).
