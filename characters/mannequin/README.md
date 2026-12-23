# @mortal-doctrine/character-mannequin

**Layer:** `content` · **May depend on:** `match-view` (`./testing`, for `MANNEQUIN_CHARACTER`;
see below). Tests also use `match-view` (`loadCharacter`, `clipCoverage`,
`checkCharacterTextures`), `simulation` (`parseCharacterDefinition`, `createInitialState`,
`step`), `renderer` (`parseTextureManifest`), `sim-core` (`InputBit`) and Node `fs` to read the
package's own assets.

The Mannequin, the placeholder fighter, as the first character package (M3.05): one character
definition in the format of [content-conventions.md](../../docs/content-conventions.md#character-definition)
and its asset manifest. The package's tests prove the format end to end.

**Used by:** `apps/game` (`src/match.ts`) and the Studio's Combat Sandbox and Integration Lab
(`apps/studio/src/labs/fighters.ts`), which serve `assets/` at `/content/character-mannequin/`
and load the definition for both players (M3.06), the Studio's Character Lab
(`/labs/character`), which reviews it (M3.07), and the Studio's Animation Lab (`/labs/animation`,
"Rig" entry `character-mannequin`), which plays its clips (M3.08).

## API

| Export      | Meaning                                                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MANNEQUIN` | The full character definition (`id` `mannequin`): the fixture move set plus the `fury-jab` (18 moves), its commands after the generic ones, the default movement, the mannequin rig with its drawn limbs, and the clips. Plain data. |

Load it with `loadCharacter(MANNEQUIN)` (`@mortal-doctrine/match-view`); the manifest URL is
`/content/character-mannequin/manifest.json`.

## One copy of the data

`MANNEQUIN` is `MANNEQUIN_CHARACTER` from `@mortal-doctrine/match-view/testing` (its parts are
the same objects) extended by one conditional move; `src/` holds only this extension (M3.07),
no other move, rig or clip data:

- `fury-jab`: standing `punch` (A1) that requires the `stance` mode at `fury` (the overhead
  enters it for 90 ticks), with the light's frame data (3 / 2 / 6), hitbox and clip, directly
  before the light. In fury A1 starts it instead of the light; otherwise nothing changes. On move
  frames 4..7 it cancels into the `heavy`, hit or not, but only while the `marked` flag (set by
  the low) is 1.

The engine tests (`STAGE`, `CLIPS`, `SESSION_OPTIONS`) are built on the unextended fixtures,
and engine packages may not import a character package. The apps and labs load this
package (M3.06); moving the data here still needs the engine tests rewritten onto small
fixtures (#560); copying it is not allowed. Until then this package imports `./testing`: a
mannequin-only exception ([docs/testing.md](../../docs/testing.md#fixtures)). Real fighters do
not.

## Editing it live

With `pnpm dev:studio` running, a saved edit of `src/index.ts`, or of an engine fixture it is
built from, shows in the Character Lab (`/labs/character?character=mannequin&move=fury-jab`) and
the Animation Lab (`/labs/animation?rig=character-mannequin&clip=moves.fury-jab`) without a
reload, with the selection kept; an invalid edit shows its problems there. The workflow, the
table of where each kind of mannequin data lives and the error forms are in
[docs/development.md](../../docs/development.md#adding-a-character). The engine fixtures are
shared with the engine tests and the game: edit them to try the workflow, not to keep the change.

## Assets

`assets/manifest.json` (`schemaVersion: 1`) maps each of the 15 rig attachment ids to
`textures/<id>@2x.png`. All but `body-robe` are written by `scripts/mannequin-art.ts`
into both this package and the Studio skeleton fixture
([docs/development.md](../../docs/development.md#placeholder-mannequin-art)); `body-robe` is a
byte copy of the Studio fixture's. The PNGs are committed; no build step runs the script.

The checks are in `tests/mannequin.test.ts`: the definition loads with no clip gap and extends
the fixture by the fury-jab only, the manifest covers the rig, each of the 18 moves starts in a
scripted run (the fury-jab from the fury stance), and the fury-jab's cancel into the heavy is
taken only while `marked` is set.
