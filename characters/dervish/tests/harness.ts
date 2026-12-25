// Shared by the Dervish's tests: crafted start states, scripted inputs and the run loop. Player 0
// (on the left, facing right) is the Dervish under test; player 1 is a second Dervish, because a
// content package may not depend on another one.
import { moveAvailability, type Move } from '@mortal-doctrine/combat';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  DEFAULT_MATCH_RULES,
  deserializeState,
  parseCharacterDefinition,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { DERVISH } from '../src/index';
import { guard, SPECIAL_INPUTS, view, type Policy } from '../src/testing';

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
    // State 1, waiting: the last step's inputs are in and it has not been seen to start.
    if (issued > started) {
      // He is in it: it started. Still in the move before: it is yet to come out, wait. In
      // neither (or it was the first step, with no move before): it did not start.
      if (current?.move === steps[issued - 1]) started = issued;
      else if (issued < 2 || current?.move !== steps[issued - 2]) over = true;
      if (issued > started) return;
    }
    // State 2, ready: every issued step started; look at the next one.
    const step = steps[issued];
    const before = steps[issued - 1];
    // State 3, over: no step is left, or he is no longer in the move the next one comes out of.
    if (step === undefined) over = true;
    else if (before === undefined) issue(step);
    else if (current?.move !== before) over = true;
    else {
      // Issue the step once its cancel entry is open, or, with no entry, as a link in the last
      // 3 frames of the move before.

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
    const frame = queue.shift() ?? (over ? guard(view(state, player)) : 0);
    return state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
  };
  return Object.assign(policy, { reached: () => started });
}
