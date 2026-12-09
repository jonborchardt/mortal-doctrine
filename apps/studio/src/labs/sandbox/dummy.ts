// The Combat Sandbox's training dummy: input sources for player 2, and the corner walk-in.
// Headless (no React, Pixi or DOM). A dummy only produces ordinary input frames, so a replay of
// a session stores what it pressed and never the dummy itself.
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { SimulationState } from '@mortal-doctrine/simulation';

const { LEFT, RIGHT, UP, DOWN } = InputBit;

export const DUMMY_BEHAVIOURS = [
  'stand',
  'crouch',
  'jump',
  'block',
  'block-after-first-hit',
  'playback',
] as const;
export type DummyBehaviour = (typeof DUMMY_BEHAVIOURS)[number];

/**
 * `block-after-first-hit` drops its guard again once the dummy has been neutral (not stunned)
 * for this many ticks in a row: one second, longer than any gap inside a string.
 */
export const REARM_FRAMES = 60;

/**
 * The guard for this tick: back (away from player 1's `x`, combat D10; away from the dummy's
 * facing when both are equal) while player 1 is in a move or has a projectile in flight, or the
 * dummy is in blockstun, with down when that move or a projectile has a `low` hitbox. Neutral
 * otherwise.
 *
 * Limits, all engine behaviour: back is read from the snapshot the tick starts from, so a
 * cross-up on the very tick it connects is not guarded; a standing guard walks backwards while
 * it is held outside blockstun, except inside the `proximity` box of player 1's move (the
 * engine's proximity guard; in the placeholder move set only the overhead has one); and guard
 * height cannot change during blockstun, so a high/low mix inside one blockstun gets through.
 */
function guard(state: SimulationState): InputFrame {
  const [attacker, self] = state.combat;
  const [p1, p2] = state.fighters;
  const back = p2.x > p1.x || (p2.x === p1.x && p2.facing === -1) ? RIGHT : LEFT;
  const { action, data, projectiles = [] } = attacker;
  const moveOf = (id: string) => data.moves.find((move) => move.id === id);
  const move = action.kind === 'move' ? moveOf(action.move) : undefined;
  if (move || projectiles.length > 0) {
    const levels = [
      ...(move?.hitboxes.flatMap(({ boxes }) => boxes.map(({ level }) => level)) ?? []),
      ...projectiles.flatMap(({ move: id }) => moveOf(id)?.projectile?.hitbox.level ?? []),
    ];
    return levels.includes('low') ? back | DOWN : back;
  }
  return self.action.kind === 'stun' && self.action.stun === 'blockstun' ? back : 0;
}

export interface Dummy {
  /**
   * Player 2's input for the tick that starts from `state`. Call once per tick. `recording` is
   * what `playback` loops (neutral when empty).
   */
  input(
    behaviour: DummyBehaviour,
    state: SimulationState,
    recording?: readonly InputFrame[],
  ): InputFrame;
  /** Forgets the first hit and restarts the playback loop. Call on every reset. */
  reset(): void;
}

export function createDummy(): Dummy {
  // Lab-local memory, outside simulation state.
  let guarding = false;
  let idle = 0;
  let cursor = 0;
  return {
    input(behaviour, state, recording = []) {
      switch (behaviour) {
        case 'stand':
          return 0;
        case 'crouch':
          return DOWN;
        case 'jump':
          return UP;
        case 'block':
          return guard(state);
        case 'block-after-first-hit': {
          const { action } = state.combat[1];
          if (action.kind !== 'neutral') {
            idle = 0;
            // Any stun but blockstun is a hit that landed.
            if (action.kind === 'stun' && action.stun !== 'blockstun') guarding = true;
          } else if (guarding && ++idle >= REARM_FRAMES) {
            guarding = false;
          }
          return guarding ? guard(state) : 0;
        }
        case 'playback':
          return recording.length ? (recording[cursor++ % recording.length] ?? 0) : 0;
      }
    },
    reset() {
      guarding = false;
      idle = 0;
      cursor = 0;
    },
  };
}

// More than the 158 ticks the far fighter needs to cross the default arena.
const WALK_IN_LIMIT = 1000;

/**
 * The corner reset's walk-in, from a freshly reset session: both players hold the direction of
 * the `side` wall until neither moves any more, then let go until both stand still. `stepWith`
 * runs one tick with the given inputs and returns the snapshot after it. These are ordinary
 * ticks, so a recorded session still begins at `createInitialState(options)`.
 */
export function walkToCorner(
  side: 'left' | 'right',
  initial: SimulationState,
  stepWith: (inputs: FrameInputs) => SimulationState,
): SimulationState {
  const direction = side === 'left' ? LEFT : RIGHT;
  let state = initial;
  let walking = true;
  for (let tick = 0; tick < WALK_IN_LIMIT; tick++) {
    const before = state;
    state = stepWith(walking ? [direction, direction] : [0, 0]);
    if (walking) walking = state.fighters.some((fighter, i) => fighter.x !== before.fighters[i]?.x);
    else if (state.fighters.every(({ vx, grounded }) => vx === 0 && grounded)) return state;
  }
  throw new Error(`Corner reset did not come to rest within ${WALK_IN_LIMIT} ticks`);
}
