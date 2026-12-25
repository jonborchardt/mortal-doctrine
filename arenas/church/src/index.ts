// The Church: the Christian fighter's home arena. The gameplay arena rules a match is created
// with and the presentation data drawn for it, in one definition. Their consistency is checked
// by this package's tests.
import type { Arena } from '@mortal-doctrine/arena';
import type { ArenaRules } from '@mortal-doctrine/movement';

/** An arena's two halves: gameplay rules (simulation state) and presentation data (drawing). */
export interface ChurchDefinition {
  /** Pass as `createInitialState({ arena: rules })`. */
  readonly rules: ArenaRules;
  /** Pass to `createArenaRenderable`; `visualBounds` is the camera's `bounds`. */
  readonly arena: Arena;
}

const row = (texture: string, xs: readonly number[]) => xs.map((x) => ({ texture, x, y: 10_000 }));

/**
 * Width 96000 sub-units (equal to the default gameplay arena), no separation limit. Visual
 * bounds 4000 sub-units beyond each wall, centred on the gameplay range. Layers back to front:
 * `wall` 0.25 (stone and lancet windows), `arcade` 0.5 (columns and arches), `nave` 0.75 (pews
 * and candle stands), `floor` 1. The wall and the floor each cover the view at every camera
 * position and zoom. The near pillar edges and candle stands of `floor` stand outside the
 * gameplay walls (x < 0, x > 96000), where no fighter can be. Textures: `assets/manifest.json`.
 */
export const CHURCH: ChurchDefinition = {
  rules: { width: 96_000 },
  arena: {
    schemaVersion: 1,
    id: 'church',
    groundLine: 10_000,
    visualBounds: { left: -4000, right: 100_000 },
    layers: [
      { id: 'wall', parallax: 0.25, images: [{ texture: 'wall', x: -6000, y: 10_000 }] },
      {
        id: 'arcade',
        parallax: 0.5,
        images: row('arcade-bay', [-6000, 21_000, 48_000, 75_000]),
      },
      {
        id: 'nave',
        parallax: 0.75,
        images: [
          ...row('pew', [-9000, 21_000, 51_000, 81_000]),
          ...row('candle-stand', [17_200, 47_200, 77_200]),
        ],
      },
      {
        id: 'floor',
        parallax: 1,
        images: [
          { texture: 'floor', x: -6000, y: 0 },
          ...row('pillar-edge', [-4000, 97_200]),
          ...row('candle-stand', [-1800, 96_200]),
        ],
      },
    ],
  },
};
