// The mannequin's own presentation: what its fireball shows and plays, and the art its
// projectile is drawn with. Everything it does not map here uses the match's core defaults.
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/**
 * The fireball's own look and sound: a mint flash and a low tone where the projectile leaves the
 * hand, and a mint burst where it hits (with the core hit cue; a blocked one is all core).
 * `fireball` under `projectiles` is the texture id in `assets/manifest.json`.
 */
export const PRESENTATION = {
  effects: [
    { id: 'mannequin/fireball-flash', kind: 'sprite', lifetimeMs: 350, colour: 0x5cf2c0, size: 44 },
    {
      id: 'mannequin/fireball-burst',
      kind: 'particles',
      lifetimeMs: 450,
      colour: 0x5cf2c0,
      size: 7,
      count: 14,
      distance: 70,
    },
  ],
  cues: [{ id: 'mannequin/fireball-cast', bus: 'sfx', variations: ['wall-sting'] }],
  mapping: {
    moves: {
      fireball: {
        'projectile-spawn': { effect: 'mannequin/fireball-flash', cue: 'mannequin/fireball-cast' },
        hit: { effect: 'mannequin/fireball-burst' },
      },
    },
  },
  projectiles: { fireball: 'fireball' },
} satisfies Pick<Presentation, 'effects' | 'cues' | 'mapping' | 'projectiles'>;
