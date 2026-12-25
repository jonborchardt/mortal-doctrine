// The core effect definitions and their event mapping: production data, shared by the match
// (`@mortal-doctrine/match-view`) and this package's fixtures.
import type { EffectDefinition, EffectMapping } from './definitions';

/** Core placeholder effects: two sprites and one particle burst. */
export const CORE_EFFECTS: readonly EffectDefinition[] = [
  { id: 'core/land-ring', kind: 'sprite', lifetimeMs: 600, colour: 0xf2e6c8, size: 60 },
  { id: 'core/command-flash', kind: 'sprite', lifetimeMs: 400, colour: 0xffd84a, size: 40 },
  {
    id: 'core/dust-burst',
    kind: 'particles',
    lifetimeMs: 900,
    colour: 0xb8a07a,
    size: 10,
    count: 8,
    distance: 70,
  },
];

/**
 * Every current simulation event type that spawns an effect. Offsets in sub-units above the
 * fighter's feet, or from the contact point for `hit`.
 */
export const CORE_MAPPING: EffectMapping = {
  land: { effect: 'core/land-ring' },
  jump: { effect: 'core/dust-burst' },
  'wall-contact': { effect: 'core/dust-burst', offset: { x: 0, y: 7000 } },
  command: { effect: 'core/command-flash', offset: { x: 0, y: 12_000 } },
  hit: { effect: 'core/command-flash' },
};
