// One long scripted match (default rules) in which the Bishop starts every one of his 27 moves:
// two runs give the same hashes, a restore in the middle of a move continues identically, the
// recording plays back without a desync, and the mirrored match (sides swapped) mirrors exactly.
import { mirrorEvent, mirrorFighter, mirrorFrame } from '@mortal-doctrine/movement/testing';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  serializeReplay,
} from '@mortal-doctrine/replay';
import type { FrameInputs, InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  DEFAULT_MATCH_RULES,
  deserializeState,
  serializeState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  A1,
  A3,
  A4,
  DOWN,
  LEFT,
  meterOf,
  modeOf,
  moveById,
  MOVES,
  OPTIONS,
  RIGHT,
  START,
  type Mode,
} from './harness';

const MATCH = { ...OPTIONS, match: DEFAULT_MATCH_RULES };

/** One thing player 0 has to do: the frames of both players, written facing right. */
interface Task {
  readonly move: string;
  readonly mode?: Mode;
  readonly meter?: number;
  readonly frames: readonly [readonly InputFrame[], readonly InputFrame[]];
}

const held = (input: InputFrame, ticks: number) => Array<InputFrame>(ticks).fill(input);
/** The moves player 1 takes unguarded: a hit, a launch, knockdowns, the purse, the throws. */
const UNGUARDED = [
  'open-hand',
  'leg-sweep',
  'hoist',
  'collection',
  'air-knee',
  'throw',
  'back-throw',
];

/**
 * A task per move, in move-list order: its start inputs for player 0, while player 1 guards it
 * (crouching against a low) or, for the `UNGUARDED` ones, takes it. The guard cancels answer
 * player 1's `open-hand` out of a standing and a crouching guard, for 50 `meter`.
 */
const TASKS: readonly Task[] = MOVES.map(({ id }): Task => {
  if (id.startsWith('guard-cancel')) {
    const low = id === 'guard-cancel-low' ? DOWN : 0;
    return { move: id, meter: 50, frames: [[...held(low | LEFT, 6), low | A3 | A4], [A1]] };
  }
  const low = moveById(id).hitboxes[0]?.boxes[0]?.level === 'low';
  const mode = modeOf(id);
  return {
    move: id,
    ...(mode && { mode }),
    ...(id === 'final-appeal' && { meter: 50 }),
    frames: [START[id] ?? [], UNGUARDED.includes(id) ? [] : held(low ? DOWN | LEFT : LEFT, 70)],
  };
});

/**
 * Plays the match with a director that reads the state: when both fighters are free it walks
 * player 0 in, fixes his Testament, builds the `meter` the next task needs (a guarded heavy) and
 * then plays the task; with every move started, player 0's unguarded heavies end the rounds.
 * Returns the inputs it fed, tick by tick: the script of every run below.
 */
function direct(): FrameInputs[] {
  let state = createInitialState(MATCH);
  const inputs: FrameInputs[] = [];
  const started = new Set<string>();
  let queue: [InputFrame[], InputFrame[]] = [[], []];
  let settled = 0;
  const turn = (player: 0 | 1, frame: InputFrame) =>
    state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);
  while (state.match?.phase !== 'match-end' && inputs.length < 40_000) {
    const [c0, c1] = state.combat;
    const [f0, f1] = state.fighters;
    const free =
      state.match?.phase === 'fight' &&
      [c0, c1].every(
        (c) => c.action.kind === 'neutral' && c.hitstop === 0 && !c.projectiles?.length,
      ) &&
      f0.grounded &&
      f1.grounded;
    settled = free ? settled + 1 : 0;
    if (queue[0].length === 0 && queue[1].length === 0 && settled > 8) {
      const task = TASKS.find(({ move }) => !started.has(move));
      const old = c0.state?.testament === 1;
      if (Math.abs(f0.x - f1.x) > 6200) queue = [[RIGHT], []];
      else if (task?.mode !== undefined && (task.mode === 'old') !== old) queue = [[A4], []];
      else if (task && meterOf(state, 0) < (task.meter ?? 0)) queue = [[A3], held(LEFT, 30)];
      else queue = task ? [[...task.frames[0]], [...task.frames[1]]] : [[A3], []];
    }
    const frame: FrameInputs = [turn(0, queue[0].shift() ?? 0), turn(1, queue[1].shift() ?? 0)];
    const result = step(state, frame);
    inputs.push(frame);
    state = result.state;
    for (const event of result.events) {
      if (event.type === 'move-start' && event.player === 0) started.add(event.move);
    }
  }
  return inputs;
}

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

function play(inputs: readonly FrameInputs[], from = createInitialState(MATCH)): Tick[] {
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
function mirrorOf(event: SimulationEvent, width: number): SimulationEvent {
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
function mirrorCombat(fighter: SimulationState['combat'][number], width: number) {
  const projectiles = fighter.projectiles?.map((projectile) => ({
    ...projectile,
    x: width - projectile.x,
    vx: 0 - projectile.vx,
    facing: projectile.facing === 1 ? -1 : 1,
  }));
  return { ...fighter, data: null, ...(projectiles && { projectiles }) };
}

/** A tick's events in a canonical order: same-tick events of the two players may swap order. */
const sorted = (events: readonly SimulationEvent[]) =>
  events.map((event) => JSON.stringify(Object.fromEntries(Object.entries(event).sort()))).sort();

// A few passes over a match of some thousand ticks, with serializing and deep comparisons.
describe('one long scripted match', { timeout: 120_000 }, () => {
  const inputs = direct();
  const ticks = play(inputs);
  const events = ticks.flatMap((tick) => tick.events);
  const last = ticks.at(-1)?.state ?? createInitialState(MATCH);
  /** The state after every 25th tick, and the last. */
  const sampled = (run: readonly Tick[]) =>
    run
      .filter(({ state }) => state.frame % 25 === 0 || state.frame === inputs.length)
      .map(({ state }) => hashState(state));
  const hashes = sampled(ticks);

  it('reaches the end of the match with every one of the 27 moves started', () => {
    expect(last.match?.phase).toBe('match-end');
    const started = new Set(
      events.flatMap((e) => (e.type === 'move-start' && e.player === 0 ? [e.move] : [])),
    );
    expect(MOVES.map(({ id }) => id).filter((id) => !started.has(id))).toEqual([]);
    const types = new Set(events.map(({ type }) => type));
    for (const type of [
      'hit',
      'block',
      'combo',
      'throw',
      'projectile-spawn',
      'state-change',
      'ko',
    ]) {
      expect(types).toContain(type);
    }
  });

  it('gives identical hashes when it is run again', () => {
    expect(inputs).toEqual(direct());
    expect(sampled(play(inputs))).toEqual(hashes);
  });

  it('continues identically from a state restored in the middle of a move', () => {
    const middle = ticks.filter(({ state }) => {
      const { action } = state.combat[0];
      return action.kind === 'move' && action.frame === 5;
    });
    expect(middle.length).toBeGreaterThan(20);
    // Restores spread over the match, each in a different move.
    const restores = [...new Map(middle.map((tick) => [moveName(tick.state), tick])).values()];
    expect(restores.length).toBeGreaterThan(15);
    for (const { state } of restores.filter((_, index) => index % 4 === 0)) {
      const restored = deserializeState(serializeState(state));
      expect(restored).toEqual(state);
      const rest = play(inputs, restored);
      expect(hashState(rest.at(-1)?.state ?? restored)).toBe(hashes.at(-1));
      expect(sampled(rest)).toEqual(hashes.slice(hashes.length - sampled(rest).length));
    }
  });

  it('plays back from its recording without a desync', () => {
    const runner = createSimulationRunner(MATCH);
    const recorder = createReplayRecorder({
      options: MATCH,
      characters: ['bishop', 'bishop'],
      getState: () => runner.state,
    });
    const provider = recorder.provider((frame) => inputs[frame] ?? [0, 0]);
    for (let tick = 0; tick < inputs.length; tick++) runner.stepOnce(provider);
    const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect(player.frame).toBe(inputs.length);
    expect(hashState(player.state)).toBe(hashes.at(-1));
  });

  it('mirrors exactly with the sides swapped', () => {
    const initial = createInitialState(MATCH);
    const { width } = initial.arena;
    const [f0, f1] = initial.fighters;
    expect(initial.fighters).toEqual([mirrorFighter(f1, width), mirrorFighter(f0, width)]);
    const mirror = play(
      inputs.map(([one, two]): FrameInputs => [mirrorFrame(two), mirrorFrame(one)]),
    );
    ticks.forEach(({ state, events: original }, tick) => {
      const [p0, p1] = state.fighters;
      const [c0, c1] = state.combat;
      const other = mirror[tick];
      expect(other?.state.fighters, `fighters after tick ${tick}`).toEqual([
        mirrorFighter(p1, width),
        mirrorFighter(p0, width),
      ]);
      expect(
        other?.state.combat.map((fighter) => ({ ...fighter, data: null })),
        `combat after tick ${tick}`,
      ).toEqual([mirrorCombat(c1, width), mirrorCombat(c0, width)]);
      expect(sorted(other?.events ?? []), `events of tick ${tick}`).toEqual(
        sorted(original.map((event) => mirrorOf(event, width))),
      );
    });
    const { wins } = last.match ?? { wins: [0, 0] };
    expect(mirror.at(-1)?.state.match?.wins).toEqual([wins[1], wins[0]]);
  });
});

function moveName(state: SimulationState): string {
  const { action } = state.combat[0];
  return action.kind === 'move' ? action.move : '';
}
