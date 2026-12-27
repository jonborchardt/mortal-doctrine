# @mortal-doctrine/arena-church

**Layer:** `content` · **May depend on:** `arena` (`Arena` type), `movement` (`ArenaRules` type).
Tests also use `arena` (`parallaxToScreen`), `camera` (`FIXTURE_CAMERA_CONFIG`), `renderer`
(`parseTextureManifest`), `simulation` (`createInitialState`) and Node `fs` to read the package's
own assets.

The Church arena, the Christian fighter's home (M4.14): one definition holding both the gameplay
arena rules a match is created with and the presentation data drawn for it. The package's tests
are the consistency check between the two halves.

**Used by** `apps/game`, which plays every match in it (`src/roster.ts`, M4.15), and
`apps/studio`: the Arena Lab (`/labs/arena`) and the Combat Sandbox (`/labs/sandbox`) draw it
when Church is chosen under Arena. `apps/studio` and `apps/game` both serve `assets/` at
`/content/arena-church/` (ADR 0008).

**Non-goals:** animated elements, lighting, weather, a crowd; stage hazards or non-standard
walls; a layer drawn over the fighters or parallax above 1 (an engine non-goal of
`@mortal-doctrine/arena`; orch ticket #612); an arena registry or selection in the game.

## Design notes

A stone nave seen from the side, drawn dark and low in saturation so that fighters, the debug
overlay and the HUD read in front of it. Back to front: the far wall with six tall lancet windows,
the nave arcade (columns and pointed arches), pews and candle stands, and the stone floor on the
gameplay plane.

- **Content rules** ([docs/content-conventions.md](../../docs/content-conventions.md#content-rules)).
  The glass is abstract lozenge geometry: no figure or face, no lettering, no scripture. There is
  no altar, cross, book or vessel anywhere in the art, and no sacred object is shown damaged or
  placed where a fighter could strike it. The window bars are two horizontal bars with no upright.
- **Readability.** Every colour has a relative luminance under 0.075, so each debug overlay
  outline colour (`BOX_COLOURS`) reaches at least 3:1 on the arena without its dark casing and the
  HUD text reaches 4.5:1. `e2e/studio-arena.spec.ts` measures this on a grid of canvas points at
  the left, centre and right of the arena (lowest measured: outlines 3.66:1, HUD text 8.15:1).
  The candle flames are dim for this reason. The glass, which runs behind the fighters, is tinted
  grey: each lozenge colour has an HSV saturation under 0.25, like the stone around it.
- **"Foreground" props.** The near pillar edges and candle stands are images of the `floor` layer
  (parallax 1) placed outside the gameplay walls (x < 0 and x > 96000, inside the visual bounds).
  No fighter can stand there and fighters are drawn after the arena, so they never hide one. A
  true foreground layer is ticket #612.
- **Coverage.** The wall and the floor are each one image 108000 sub-units wide (2000 beyond the
  visual bounds on each side) and cover the 960×540 view at every camera centre and zoom; the
  tests check this through `parallaxToScreen`.

## API

| Export             | Meaning                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `CHURCH`           | `{ rules, arena }`. Pass `rules` as `createInitialState({ arena })`; `arena` to `createArenaRenderable`, its bounds to the camera. |
| `ChurchDefinition` | The definition's type: `{ readonly rules: ArenaRules; readonly arena: Arena }`.                                                    |

## Values

| Field                 | Value                                                             |
| --------------------- | ----------------------------------------------------------------- |
| `rules.width`         | 96000 sub-units (equal to `DEFAULT_ARENA_RULES`)                  |
| `rules.maxSeparation` | none                                                              |
| `arena.id`            | `church`                                                          |
| `arena.groundLine`    | 10000                                                             |
| `arena.visualBounds`  | −4000 … 100000 (centre 48000 = `width / 2`)                       |
| `arena.layers`        | `wall` 0.25, `arcade` 0.5, `nave` 0.75, `floor` 1 (back to front) |

**Rules rationale.** The width equals the Training Hall's and there is no separation limit. The
fighter designs say the Bishop's and the Dervish's long tools reach about the same distance
([bishop.md](../../docs/characters/bishop.md), "The Bishop against the Dervish"), and the Bishop's
projectile already works across the standard width. That width was tuned with the existing
camera, which shows the whole arena at its widest zoom (`maxVisibleWidth` 104000), so both
fighters are always on screen and no separation limit is needed. Equal rules and bounds also let
the labs switch arenas without changing session or camera options. The rules were chosen from the
designs, not from data: M4.08 and M4.11 may retune them once the fighters have real reach and
walk speeds, as a data edit here.

Textures (`assets/manifest.json`; `@2x`, world units): `wall` 1080×520, `arcade-bay` 270×400,
`pew` 240×52, `candle-stand` 16×120, `floor` 1080×100, `pillar-edge` 28×520. Their SVG sources
are in `art/` (`art/parts.json`); after editing one, run `node scripts/content-art.ts arenas/church`
and commit the PNGs ([Content art](../../docs/development.md#content-art)).

## Consistency checks (`tests/`)

Rules pass `arenaRulesSchema` and the presentation data passes `parseArena` unchanged; visual
bounds contain `[0, width]` and are centred on it; the front-most layer has parallax 1; a match
created with `rules` carries them; every layer texture id is in the manifest and every manifest
path exists under `assets/`; every PNG has the size its SVG declares and no side over 4096 px; the
wall covers the view above the ground line and the floor below it, for camera centres across the
clamped range at the closest (48000) and widest (104000) visible widths.
