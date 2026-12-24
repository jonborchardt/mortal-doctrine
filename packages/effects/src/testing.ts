// Public test fixtures (`@mortal-doctrine/effects/testing`). For tests and labs; production code
// must not import this entry point.
import type { SimulationEvent } from '@mortal-doctrine/simulation';

export { CORE_EFFECTS, CORE_MAPPING } from './core';

/** One representative event per type, all on frame 10. */
export const FIXTURE_EVENTS = {
  land: { type: 'land', frame: 10, player: 0 },
  jump: { type: 'jump', frame: 10, player: 1 },
  wallContact: { type: 'wall-contact', frame: 10, player: 1, side: 'right' },
  command: { type: 'command', frame: 10, player: 0, command: 'quarter-circle' },
  // Between the fighters, above their feet: away from both fighter positions.
  hit: {
    type: 'hit',
    frame: 10,
    attacker: 0,
    defender: 1,
    move: 'jab',
    damage: 40,
    contact: { x: 48_000, y: 10_000 },
  },
} as const satisfies Record<string, SimulationEvent>;

/** Two identical same-frame events: two distinct identities, so two effects. */
export const TWIN_LAND_EVENTS: readonly SimulationEvent[] = [
  FIXTURE_EVENTS.land,
  FIXTURE_EVENTS.land,
];
