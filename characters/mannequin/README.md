# @mortal-doctrine/character-mannequin

**Layer:** `content` · **May depend on:** `match-view` (`./testing`, for `MANNEQUIN_CHARACTER`;
see below). Tests also use `match-view` (`loadCharacter`, `clipCoverage`,
`checkCharacterTextures`), `simulation` (`parseCharacterDefinition`, `createInitialState`,
`step`), `renderer` (`parseTextureManifest`), `sim-core` (`InputBit`) and Node `fs` to read the
package's own assets.

The Mannequin, the placeholder fighter, as the first character package (M3.05): one character
definition in the format of [content-conventions.md](../../docs/content-conventions.md#character-definition)
and its asset manifest. The package's tests prove the format end to end.

**Used by:** nothing yet. Serving `assets/` at `/content/character-mannequin/` and loading the
definition in the game and the labs is M3.06.

## API

| Export      | Meaning                                                                                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MANNEQUIN` | The full character definition (`id` `mannequin`): the fixture move set (17 moves), its commands after the generic ones, the default movement, the mannequin rig with its drawn limbs, and the clips. Plain data. |

Load it with `loadCharacter(MANNEQUIN)` (`@mortal-doctrine/match-view`); the manifest URL is
`/content/character-mannequin/manifest.json`.

## One copy of the data

`MANNEQUIN` **is** `MANNEQUIN_CHARACTER` from `@mortal-doctrine/match-view/testing`, the same
object, re-exported; `src/` holds no move, rig or clip data. The engine tests, the placeholder
match (`STAGE`, `CLIPS`) and through it the game, the labs and the e2e specs are built on those
fixtures, and engine packages may not import a character package. Moving the data here needs
the apps and labs on this package first (M3.06), or a rewrite of the engine tests onto small
fixtures; copying it is not allowed. Until then this package imports `./testing`: a
mannequin-only exception ([docs/testing.md](../../docs/testing.md#fixtures)). Real fighters do
not.

## Assets

`assets/manifest.json` (`schemaVersion: 1`) maps each of the 15 rig attachment ids to
`textures/<id>@2x.png`. All but `body-robe` are written by `scripts/mannequin-art.ts`
into both this package and the Studio skeleton fixture
([docs/development.md](../../docs/development.md#placeholder-mannequin-art)); `body-robe` is a
byte copy of the Studio fixture's. The PNGs are committed; no build step runs the script.

The checks are in `tests/mannequin.test.ts`.
