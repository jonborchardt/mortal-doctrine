// The mannequin's own presentation: what its three specials show and play, and the art its
// projectile is drawn with. Everything it does not map here uses the match's core defaults.
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/** The pale mint of the orb's wisps (`art/fireball.svg`): every effect of the mannequin's own. */
const MINT = 0xb9f2de;
/** Where a move start's effect is drawn, above the feet (sub-units): the chest. */
const CHEST = { x: 0, y: 11_000 };

/**
 * The specials' own look and sound (docs/content-conventions.md, "Specials and normals"); the
 * normals start with the match's command flash and tone alone and hit with the core spark and
 * thump. Each special starts with a burst from the chest at least twice the core hit spark
 * (120 across) and a cue, and hits with a burst and a cue, on tones no normal plays: the
 * `special` rushes and crashes, the `super` flares with a bell and lands with a boom, the
 * `fireball` charges, flashes with a low tone where the projectile leaves the hand, and bursts
 * where it hits (a blocked one is all core). The effects take the pale mint of the orb's wisps,
 * not the orb's own mint, so the projectile stays distinct from them (the sandbox e2e test counts
 * the orb's pixels). `fireball` under `projectiles` is the texture id in `assets/manifest.json`.
 */
export const PRESENTATION = {
  effects: [
    { id: 'mannequin/fireball-flash', kind: 'sprite', lifetimeMs: 350, colour: MINT, size: 44 },
    {
      id: 'mannequin/fireball-burst',
      kind: 'particles',
      lifetimeMs: 450,
      colour: MINT,
      size: 7,
      count: 14,
      distance: 70,
    },
    {
      id: 'mannequin/fireball-charge',
      kind: 'particles',
      lifetimeMs: 450,
      colour: MINT,
      size: 7,
      count: 14,
      distance: 120,
    },
    {
      id: 'mannequin/special-rush',
      kind: 'particles',
      lifetimeMs: 450,
      colour: MINT,
      size: 9,
      count: 16,
      distance: 125,
    },
    {
      id: 'mannequin/special-crash',
      kind: 'particles',
      lifetimeMs: 400,
      colour: MINT,
      size: 9,
      count: 14,
      distance: 85,
    },
    {
      id: 'mannequin/super-flare',
      kind: 'particles',
      lifetimeMs: 600,
      colour: MINT,
      size: 11,
      count: 24,
      distance: 150,
    },
    {
      id: 'mannequin/super-crash',
      kind: 'particles',
      lifetimeMs: 600,
      colour: MINT,
      size: 11,
      count: 20,
      distance: 110,
    },
  ],
  cues: [
    { id: 'mannequin/fireball-cast', bus: 'sfx', variations: ['wall-sting'] },
    { id: 'mannequin/fireball-charge', bus: 'sfx', variations: ['jump-voice'] },
    { id: 'mannequin/fireball-burst', bus: 'sfx', variations: ['land-thud'] },
    { id: 'mannequin/special-rush', bus: 'sfx', variations: ['jump-voice'] },
    { id: 'mannequin/special-crash', bus: 'sfx', variations: ['land-thud'] },
    { id: 'mannequin/super-flare', bus: 'sfx', variations: ['round-bell'] },
    { id: 'mannequin/super-crash', bus: 'sfx', variations: ['ko-boom'] },
  ],
  mapping: {
    moves: {
      fireball: {
        'move-start': {
          effect: 'mannequin/fireball-charge',
          offset: CHEST,
          cue: 'mannequin/fireball-charge',
        },
        'projectile-spawn': { effect: 'mannequin/fireball-flash', cue: 'mannequin/fireball-cast' },
        hit: { effect: 'mannequin/fireball-burst', cue: 'mannequin/fireball-burst' },
      },
      special: {
        'move-start': {
          effect: 'mannequin/special-rush',
          offset: CHEST,
          cue: 'mannequin/special-rush',
        },
        hit: { effect: 'mannequin/special-crash', cue: 'mannequin/special-crash' },
      },
      super: {
        'move-start': {
          effect: 'mannequin/super-flare',
          offset: CHEST,
          cue: 'mannequin/super-flare',
        },
        hit: { effect: 'mannequin/super-crash', cue: 'mannequin/super-crash' },
      },
    },
  },
  projectiles: { fireball: 'fireball' },
  // Player 2 of a mirror match: the blue tunic (the body, plain and robe, and its skirt on the
  // hips) multiplied down to indigo, darker than the blue and not only another hue. The limbs
  // and the face stay as they are.
  alternate: { 'body-plain': 0xc070ff, 'body-robe': 0xc070ff, 'hips-plain': 0xc070ff },
} satisfies Pick<Presentation, 'effects' | 'cues' | 'mapping' | 'projectiles' | 'alternate'>;
