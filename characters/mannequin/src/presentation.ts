// The mannequin's own presentation: what its fireball shows and plays, and the art its
// projectile is drawn with. Everything it does not map here uses the match's core defaults.
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/**
 * The fireball's own look and sound: a pale mint flash and a low tone where the projectile leaves
 * the hand, and a pale mint burst where it hits (with the core hit cue; a blocked one is all
 * core). The effects take the pale mint of the orb's wisps (`art/fireball.svg`), not the orb's
 * own mint, so the projectile stays distinct from them (the sandbox e2e test counts the orb's
 * pixels). `fireball` under `projectiles` is the texture id in `assets/manifest.json`.
 */
export const PRESENTATION = {
  effects: [
    { id: 'mannequin/fireball-flash', kind: 'sprite', lifetimeMs: 350, colour: 0xb9f2de, size: 44 },
    {
      id: 'mannequin/fireball-burst',
      kind: 'particles',
      lifetimeMs: 450,
      colour: 0xb9f2de,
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
  // Player 2 of a mirror match: the blue tunic (the body, plain and robe, and its skirt on the
  // hips) multiplied down to indigo, darker than the blue and not only another hue. The limbs
  // and the face stay as they are.
  alternate: { 'body-plain': 0xc070ff, 'body-robe': 0xc070ff, 'hips-plain': 0xc070ff },
} satisfies Pick<Presentation, 'effects' | 'cues' | 'mapping' | 'projectiles' | 'alternate'>;
