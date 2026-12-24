// Shared by the Bishop's tests: crafted start states, scripted inputs and the run loop. Player 0
// (on the left, facing right) is the Bishop under test; player 1 is a second Bishop, because a
// content package may not depend on another one.
import { moveAvailability, type Move } from '@mortal-doctrine/combat';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  parseCharacterDefinition,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { BISHOP } from '../src/index';
import { SPECIAL_INPUTS, type Policy } from '../src/testing';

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

export type Mode = 'new' | 'old';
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
}

/** Point blank: the two 6000-wide pushboxes touch. */
export const POINT_BLANK = 6000;

/** A free-play session of two Bishops, player 0 at x 40000, set up as asked. Validated. */
export function session(setup: Setup = {}): SimulationState {
  const { gap = POINT_BLANK, testament = ['new', 'new'], meter = [0, 0], action } = setup;
  const crouching = setup.crouching ?? false;
  const initial = createInitialState(OPTIONS);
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
        { ...f0, x: 40_000, crouching },
        { ...f1, x: 40_000 + gap },
      ],
      combat: [action ? { ...p0, action } : p0, fighter(1)],
    }),
  );
}

/** Frames by tick, written facing right. */
export type Frames = Readonly<Record<number, InputFrame>>;

/** `frames` played from tick `start`. */
export const from = (start: number, frames: readonly InputFrame[]): Frames =>
  Object.fromEntries(frames.map((frame, index) => [start + index, frame]));
/** `input` held on ticks `first..last`. */
export const hold = (first: number, last: number, input: InputFrame): Frames =>
  from(
    first,
    Array.from({ length: last - first + 1 }, () => input),
  );

/** A policy that plays `frames` by the state's frame; player 1's are mirrored (it faces left). */
export function scripted(...parts: readonly Frames[]): Policy {
  const frames: Frames = Object.assign({}, ...parts) as Frames;
  return (state, player) => {
    const frame = frames[state.frame] ?? 0;
    return player === 0 ? frame : mirrorFrame(frame);
  };
}
export const idle: Policy = () => 0;

const crouching = (button: InputFrame) => [DOWN, DOWN | button];

/** The inputs that start each move from neutral, facing right, the button on the last frame. */
export const START: Readonly<Record<string, readonly InputFrame[]>> = {
  'open-hand': [A1],
  'knuckle-rap': crouching(A1),
  usher: [A2],
  'shin-kick': crouching(A2),
  'glad-hand': [A3],
  'leg-sweep': crouching(A3),
  'finger-wag': [RIGHT | A3],
  'turn-old': [A4],
  'pole-jab': [A1],
  'pole-skim': crouching(A1),
  'banner-swing': [A2],
  'pole-prod': crouching(A2),
  hoist: [A3],
  'box-drag': crouching(A3),
  'box-drop': [RIGHT | A3],
  'turn-new': [A4],
  // A neutral jump, the button on the next tick.
  'air-knee': [UP, A1],
  'air-kick': [UP, A2],
  'air-stomp': [UP, A3],
  throw: [A5],
  'back-throw': [LEFT | A5],
  ...SPECIAL_INPUTS,
};

/** The Testament a move needs (`requires`), if any. */
export function modeOf(id: string): Mode | undefined {
  const condition = moveById(id).requires?.[0];
  return condition?.kind === 'mode' ? (condition.value as Mode) : undefined;
}

export interface Run {
  readonly state: SimulationState;
  /** The state after each tick. */
  readonly states: readonly SimulationState[];
  readonly events: readonly SimulationEvent[];
}

/** Steps `ticks` ticks, asking each policy for its frame. */
export function run(state: SimulationState, p0: Policy, p1: Policy, ticks: number): Run {
  const states: SimulationState[] = [];
  const events: SimulationEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const result = step(state, [p0(state, 0), p1(state, 1)]);
    state = result.state;
    states.push(state);
    events.push(...result.events);
  }
  return { state, states, events };
}

/** The move ids `player` started, in order. */
export const starts = (events: readonly SimulationEvent[], player: 0 | 1 = 0): string[] =>
  events.flatMap((event) =>
    event.type === 'move-start' && event.player === player ? [event.move] : [],
  );

export const meterOf = (state: SimulationState, player: 0 | 1): number =>
  state.combat[player].resources?.meter ?? 0;
export const healthLost = (state: SimulationState, player: 0 | 1): number =>
  state.combat[player].data.maxHealth - state.combat[player].health;

/** The guard against what the opponent is doing: back, crouching against a low. Facing right. */
function guardFrame(state: SimulationState, player: 0 | 1): InputFrame {
  const { action, data } = state.combat[player === 0 ? 1 : 0];
  const move = action.kind === 'move' ? data.moves.find(({ id }) => id === action.move) : undefined;
  return move?.hitboxes[0]?.boxes[0]?.level === 'low' ? DOWN | LEFT : LEFT;
}

/** Holds the right guard on every tick. */
export const guarding: Policy = (state, player) => {
  const frame = guardFrame(state, player);
  return state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
};

/** A standing (or crouching) guard held from tick `first` on, whatever comes. */
export const guardFrom = (first: number, crouch = false): Policy =>
  scripted(hold(first, first + 2000, crouch ? DOWN | LEFT : LEFT));

/**
 * Player 0 plays a route: `steps[0]` from neutral, then each next move as soon as it can start
 * out of the one before: through a cancel entry once `moveAvailability` lists it open, or, when
 * the move before has no entry into it, as a link buffered into its last frames. A step that
 * does not start ends the route. Afterwards he guards. `reached()` is the number of steps that
 * started.
 */
export function route(steps: readonly string[]): Policy & { reached(): number } {
  let queue: InputFrame[] = [];
  /** Steps whose inputs are in, and steps that started. */
  let issued = 0;
  let started = 0;
  let over = false;
  const issue = (id: string) => {
    const frames = START[id];
    if (!frames) throw new Error(`no start inputs for "${id}"`);
    queue = [...frames];
    issued += 1;
  };
  const decide = (state: SimulationState, player: 0 | 1): void => {
    const { action } = state.combat[player];
    const current = action.kind === 'move' ? action : undefined;
    if (issued > started) {
      // The step's inputs are in: it has started, or it is still to come out of the move before.
      if (current?.move === steps[issued - 1]) started = issued;
      else if (issued < 2 || current?.move !== steps[issued - 2]) over = true;
      if (issued > started) return;
    }
    const step = steps[issued];
    const before = steps[issued - 1];
    if (step === undefined) over = true;
    else if (before === undefined) issue(step);
    else if (current?.move !== before) over = true;
    else {
      const { startup, active, recovery, cancels } = moveById(before);
      const entries = moveAvailability(state.combat, state.fighters, player).cancels.filter(
        ({ into }) => into === step,
      );
      const open = entries.some(({ reasons }) => reasons.length === 0);
      const link =
        !cancels.some(({ into }) => into === step) &&
        current.frame >= startup + active + recovery - 3;
      if (open || link) issue(step);
    }
  };
  const policy: Policy = (state, player) => {
    if (queue.length === 0 && !over) decide(state, player);
    const frame = queue.shift() ?? (over ? guardFrame(state, player) : 0);
    return state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
  };
  return Object.assign(policy, { reached: () => started });
}
