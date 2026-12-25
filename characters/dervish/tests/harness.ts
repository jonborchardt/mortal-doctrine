// Shared by the Dervish's tests: crafted start states, scripted inputs and the run loop. Player 0
// (on the left, facing right) is the Dervish under test; player 1 is a second Dervish, because a
// content package may not depend on another one.
import type { Move } from '@mortal-doctrine/combat';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  DEFAULT_MATCH_RULES,
  deserializeState,
  parseCharacterDefinition,
  serializeState,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { route as playRoute, type Policy } from '@mortal-doctrine/simulation/testing';
import { DERVISH } from '../src/index';
import { guard, SPECIAL_INPUTS, view } from '../src/testing';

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

export const { gameplay: GAMEPLAY } = parseCharacterDefinition(DERVISH);
export const MOVES: readonly Move[] = GAMEPLAY.combat.moves;
export const OPTIONS = {
  commands: GAMEPLAY.commands,
  combat: [GAMEPLAY.combat, GAMEPLAY.combat],
  movement: [GAMEPLAY.movement, GAMEPLAY.movement],
} satisfies InitialStateOptions;
/** `OPTIONS` as a match under the default rules. */
export const MATCH = { ...OPTIONS, match: DEFAULT_MATCH_RULES };

/** The trance's length in unfrozen ticks. */
export const TRANCE_FRAMES = 420;

export function moveById(id: string): Move {
  const move = MOVES.find((entry) => entry.id === id);
  if (!move) throw new Error(`no move "${id}"`);
  return move;
}

type Action = SimulationState['combat'][number]['action'];

export interface Setup {
  /** Distance between the origins; 6000 is point blank (the pushboxes touch). */
  readonly gap?: number;
  /** Each player's whirl. */
  readonly whirl?: readonly [number, number];
  /** Whether each player is in a trance (with its whole timer left). */
  readonly trance?: readonly [boolean, boolean];
  readonly meter?: readonly [number, number];
  /** Player 0's action, for a start out of a stun. */
  readonly action?: Action;
  /** Player 0 crouches. */
  readonly crouching?: boolean;
}

/** Point blank: the two 6000-wide pushboxes touch. */
export const POINT_BLANK = 6000;

/** A free-play session of two Dervishes, player 0 at x 40000, set up as asked. Validated. */
export function session(setup: Setup = {}): SimulationState {
  const { gap = POINT_BLANK, whirl = [0, 0], trance = [false, false], meter = [0, 0] } = setup;
  const { action } = setup;
  const crouching = setup.crouching ?? false;
  const initial = createInitialState(OPTIONS);
  const [f0, f1] = initial.fighters;
  const fighter = (player: 0 | 1) => ({
    ...initial.combat[player],
    resources: { meter: meter[player] },
    state: { whirl: whirl[player], trance: trance[player] ? 1 : 0 },
    ...(trance[player] && { stateTimers: { trance: TRANCE_FRAMES } }),
  });
  const p0 = fighter(0);
  return deserializeState(
    serializeState({
      ...initial,
      fighters: [
        { ...f0, x: 40_000, crouching },
        { ...f1, x: 40_000 + gap },
      ],
      combat: [action ? { ...p0, action } : p0, fighter(1)],
    }),
  );
}

const crouching = (button: InputFrame) => [DOWN, DOWN | button];

/** The inputs that start each move from neutral, facing right, the button on the last frame. */
export const START: Readonly<Record<string, readonly InputFrame[]>> = {
  palm: [A1],
  'toe-tap': crouching(A1),
  'streamer-snap': [A2],
  'streamer-skim': crouching(A2),
  'streamer-lash': [A3],
  'heel-sweep': crouching(A3),
  spin: [A4],
  'trance-spin': [A4],
  'low-spin': crouching(A4),
  // A neutral jump, the button on the next tick.
  'air-knee': [UP, A1],
  'air-heel': [UP, A2],
  'air-lash': [UP, A3],
  'air-spin': [UP, A4],
  throw: [A5],
  'back-throw': [LEFT | A5],
  ...SPECIAL_INPUTS,
};

/** A neutral jump, then air move `id`'s button `press` ticks after the jump input. */
export const jumpIn = (id: string, press: number): InputFrame[] => [
  UP,
  ...Array<InputFrame>(press - 1).fill(0),
  START[id]?.[1] ?? 0,
];

/** The start state a move's own conditions need: the trance, and the least whirl. */
export function needs(id: string): { trance: boolean | undefined; whirl: number } {
  let trance: boolean | undefined;
  let whirl = 0;
  for (const condition of moveById(id).requires ?? []) {
    if (condition.kind === 'mode') trance = condition.value === 'on';
    if (condition.kind === 'counter') whirl = condition.value;
  }
  return { trance, whirl };
}

/** A setup in which player 0 can start `id`: its trance value, its whirl, `meter` for its cost. */
export function setupFor(id: string, meter = 100): Setup {
  const { trance, whirl } = needs(id);
  return { trance: [trance ?? false, false], whirl: [whirl, 0], meter: [meter, 0] };
}

export const meterOf = (state: SimulationState, player: 0 | 1): number =>
  state.combat[player].resources?.meter ?? 0;
export const whirlOf = (state: SimulationState, player: 0 | 1 = 0): number =>
  state.combat[player].state?.whirl ?? 0;
export const inTrance = (state: SimulationState, player: 0 | 1 = 0): boolean =>
  state.combat[player].state?.trance === 1;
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
