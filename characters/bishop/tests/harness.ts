// Shared by the Bishop's tests: crafted start states, scripted inputs and the run loop. Player 0
// (on the left, facing right) is the Bishop under test; player 1 is a second Bishop, because a
// content package may not depend on another one.
import type { Move } from '@mortal-doctrine/combat';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  parseCharacterDefinition,
  serializeState,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { route as playRoute, type Policy } from '@mortal-doctrine/simulation/testing';
import { BISHOP } from '../src/index';
import { guard, START, view, type Mode } from '../src/testing';

export { modeOf, START, type Mode } from '../src/testing';

export {
  from,
  guardFrom,
  hold,
  idle,
  run,
  scripted,
  starts,
  type Frames,
  type Run,
} from '@mortal-doctrine/simulation/testing';

export const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

export const { gameplay: GAMEPLAY } = parseCharacterDefinition(BISHOP);
export const MOVES: readonly Move[] = GAMEPLAY.combat.moves;
export const OPTIONS = {
  commands: GAMEPLAY.commands,
  combat: [GAMEPLAY.combat, GAMEPLAY.combat],
  movement: [GAMEPLAY.movement, GAMEPLAY.movement],
} satisfies InitialStateOptions;

export function moveById(id: string): Move {
  const move = MOVES.find((entry) => entry.id === id);
  if (!move) throw new Error(`no move "${id}"`);
  return move;
}

type Action = SimulationState['combat'][number]['action'];

export interface Setup {
  /** Distance between the origins; 6000 is point blank (the pushboxes touch). */
  readonly gap?: number;
  readonly testament?: readonly [Mode, Mode];
  readonly meter?: readonly [number, number];
  /** Player 0's action, for a start out of a stun. */
  readonly action?: Action;
  /** Player 0 crouches. */
  readonly crouching?: boolean;
  /** Player 1 stands against the right wall, `gap` from player 0. */
  readonly corner?: boolean;
}

/** Point blank: the two 6000-wide pushboxes touch. */
export const POINT_BLANK = 6000;

/**
 * A free-play session of two Bishops, player 0 at x 40000 (or `gap` from a cornered player 1),
 * set up as asked. Validated.
 */
export function session(setup: Setup = {}): SimulationState {
  const { gap = POINT_BLANK, testament = ['new', 'new'], meter = [0, 0], action } = setup;
  const crouching = setup.crouching ?? false;
  const initial = createInitialState(OPTIONS);
  const x1 = setup.corner ? initial.arena.width - POINT_BLANK / 2 : 40_000 + gap;
  const [f0, f1] = initial.fighters;
  const fighter = (player: 0 | 1) => ({
    ...initial.combat[player],
    resources: { meter: meter[player] },
    state: { testament: testament[player] === 'old' ? 1 : 0 },
  });
  const p0 = fighter(0);
  return deserializeState(
    serializeState({
      ...initial,
      fighters: [
        { ...f0, x: x1 - gap, crouching },
        { ...f1, x: x1 },
      ],
      combat: [action ? { ...p0, action } : p0, fighter(1)],
    }),
  );
}

export const meterOf = (state: SimulationState, player: 0 | 1): number =>
  state.combat[player].resources?.meter ?? 0;
export const healthLost = (state: SimulationState, player: 0 | 1): number =>
  state.combat[player].data.maxHealth - state.combat[player].health;

/** Holds the right guard on every tick. */
export const guarding: Policy = (state, player) => {
  const frame = guard(view(state, player));
  return state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
};

/** Player 0 plays a route (`route` of `@mortal-doctrine/simulation/testing`); afterwards he guards. */
export const route = (steps: readonly string[]) =>
  playRoute(steps, { start: START, moves: MOVES, after: guarding });
