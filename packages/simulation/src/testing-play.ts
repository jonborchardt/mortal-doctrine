// Scripted play for character tests (re-exported by `./testing`): policies, the run loop, a
// match to its end, routes through the cancel graph, the core of a plan's starts and the
// mirrored-match helpers. Character-independent: each character passes its own start inputs,
// moves and guard.
import { moveAvailability, type Move } from '@mortal-doctrine/combat';
import { mirrorEvent, mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { createInitialState, type InitialStateOptions, type SimulationState } from './state';
import { step, type SimulationEvent } from './step';

/** One player's input for the tick about to run, read from the state before it. */
export type Policy = (state: SimulationState, player: 0 | 1) => InputFrame;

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

/** A standing (or crouching) guard held from tick `first` on, whatever comes. */
export const guardFrom = (first: number, crouch = false): Policy =>
  scripted(hold(first, first + 2000, crouch ? InputBit.DOWN | InputBit.LEFT : InputBit.LEFT));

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

export interface MatchRun {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/**
 * Plays a session with match rules to `match-end` (or `maxTicks`), one policy per player.
 * Policies keep their own memory: pass fresh ones.
 */
export function playMatch(
  options: InitialStateOptions,
  policies: readonly [Policy, Policy],
  maxTicks = 40_000,
): MatchRun {
  let state = createInitialState(options);
  const events: SimulationEvent[] = [];
  for (let tick = 0; tick < maxTicks && state.match?.phase !== 'match-end'; tick++) {
    const result = step(state, [policies[0](state, 0), policies[1](state, 1)]);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

/** What a route needs of the character playing it. */
export interface RouteOptions {
  /** The inputs that start each move from neutral, facing right, the button on the last frame. */
  readonly start: Readonly<Record<string, readonly InputFrame[]>>;
  /** The character's move list. */
  readonly moves: readonly Move[];
  /** What the player plays once the route is over (its guard, say). */
  readonly after: Policy;
}

/**
 * The player plays a route: `steps[0]` from neutral, then each next move as soon as it can start
 * out of the one before: through a cancel entry once `moveAvailability` lists it open, or, when
 * the move before has no entry into it, as a link buffered into its last frames. A step that
 * does not start ends the route. Afterwards it plays `after`. `reached()` is the number of steps
 * that started.
 */
export function route(
  steps: readonly string[],
  { start, moves, after }: RouteOptions,
): Policy & { reached(): number } {
  let queue: InputFrame[] = [];
  /** Steps whose inputs are in, and steps that started. */
  let issued = 0;
  let started = 0;
  let over = false;
  const moveById = (id: string): Move => {
    const move = moves.find((entry) => entry.id === id);
    if (!move) throw new Error(`no move "${id}"`);
    return move;
  };
  const issue = (id: string) => {
    const frames = start[id];
    if (!frames) throw new Error(`no start inputs for "${id}"`);
    queue = [...frames];
    issued += 1;
  };
  const decide = (state: SimulationState, player: 0 | 1): void => {
    const { action } = state.combat[player];
    const current = action.kind === 'move' ? action : undefined;
    // State 1, waiting: the last step's inputs are in and it has not been seen to start.
    if (issued > started) {
      // It is in it: it started. Still in the move before: it is yet to come out, wait. In
      // neither (or it was the first step, with no move before): it did not start.
      if (current?.move === steps[issued - 1]) started = issued;
      else if (issued < 2 || current?.move !== steps[issued - 2]) over = true;
      if (issued > started) return;
    }
    // State 2, ready: every issued step started; look at the next one.
    const next = steps[issued];
    const before = steps[issued - 1];
    // State 3, over: no step is left, or it is no longer in the move the next one comes out of.
    if (next === undefined) over = true;
    else if (before === undefined) issue(next);
    else if (current?.move !== before) over = true;
    else {
      // Issue the step once its cancel entry is open, or, with no entry, as a link in the last
      // 3 frames of the move before.
      const { startup, active, recovery, cancels } = moveById(before);
      const entries = moveAvailability(state.combat, state.fighters, player).cancels.filter(
        ({ into }) => into === next,
      );
      const open = entries.some(({ reasons }) => reasons.length === 0);
      const link =
        !cancels.some(({ into }) => into === next) &&
        current.frame >= startup + active + recovery - 3;
      if (open || link) issue(next);
    }
  };
  const policy: Policy = (state, player) => {
    if (queue.length === 0 && !over) decide(state, player);
    const frame = queue.shift();
    if (frame === undefined) return over ? after(state, player) : 0;
    return state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
  };
  return Object.assign(policy, { reached: () => started });
}

/**
 * The moves that make up 80% of a plan's starts: the most started first (ties by id), until
 * their starts together reach that share of all of them.
 */
export function coreMoves(report: { readonly starts: Readonly<Record<string, number>> }): string[] {
  const ranked = Object.entries(report.starts).sort(
    ([a, countA], [b, countB]) => countB - countA || a.localeCompare(b),
  );
  const all = ranked.reduce((sum, [, count]) => sum + count, 0);
  const core: string[] = [];
  let covered = 0;
  for (const [move, count] of ranked) {
    if (covered >= 0.8 * all) break;
    core.push(move);
    covered += count;
  }
  return core;
}

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/** Steps recorded `inputs` from `from` (from its frame on), returning every tick's result. */
export function play(inputs: readonly FrameInputs[], from: SimulationState): Tick[] {
  let state = from;
  return inputs.slice(state.frame).map((frame) => {
    const result = step(state, frame);
    state = result.state;
    return result;
  });
}

const swap = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
const swapWinner = (winner: 0 | 1 | null) => (winner === null ? null : swap(winner));

/** `event` as the mirrored match emits it: players swapped, sides and x mirrored. */
export function mirrorOf(event: SimulationEvent, width: number): SimulationEvent {
  switch (event.type) {
    case 'hit':
    case 'block':
      return {
        ...event,
        attacker: swap(event.attacker),
        defender: swap(event.defender),
        contact: { x: width - event.contact.x, y: event.contact.y },
      };
    case 'combo':
    case 'combo-end':
    case 'throw':
      return { ...event, attacker: swap(event.attacker), defender: swap(event.defender) };
    case 'projectile-spawn':
      return { ...event, player: swap(event.player), x: width - event.x };
    case 'round-end':
    case 'match-end':
      return { ...event, winner: swapWinner(event.winner) };
    case 'round-start':
    case 'fight':
    case 'time-up':
      return event;
    default:
      return { ...mirrorEvent(event), player: swap(event.player) };
  }
}

/** A fighter's combat entry as the mirrored match has it, without its (unchanged) data. */
export function mirrorCombat(fighter: SimulationState['combat'][number], width: number) {
  const projectiles = fighter.projectiles?.map((projectile) => ({
    ...projectile,
    x: width - projectile.x,
    vx: 0 - projectile.vx,
    facing: projectile.facing === 1 ? -1 : 1,
  }));
  return { ...fighter, data: null, ...(projectiles && { projectiles }) };
}

/** A tick's events in a canonical order: same-tick events of the two players may swap order. */
export const sorted = (events: readonly SimulationEvent[]) =>
  events.map((event) => JSON.stringify(Object.fromEntries(Object.entries(event).sort()))).sort();
