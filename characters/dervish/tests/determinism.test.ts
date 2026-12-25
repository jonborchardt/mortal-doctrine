// One long scripted match (default rules) in which the Dervish starts every one of his 26 moves:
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
  inTrance,
  LEFT,
  MATCH,
  meterOf,
  moveById,
  MOVES,
  needs,
  RIGHT,
  START,
  whirlOf,
} from './harness';

/** One thing player 0 has to do: the frames of both players, written facing right. */
interface Task {
  readonly move: string;
  /** The trance value it needs; `undefined`: either. */
  readonly trance: boolean | undefined;
  readonly whirl: number;
  readonly meter: number;
  readonly frames: readonly [readonly InputFrame[], readonly InputFrame[]];
}

const held = (input: InputFrame, ticks: number) => Array<InputFrame>(ticks).fill(input);
/** The moves player 1 takes unguarded: hits, a launch, knockdowns, a combo, the throws. */
const UNGUARDED = ['palm', 'reel', 'heel-sweep', 'updraft', 'air-knee', 'throw', 'back-throw'];

/**
 * A task per move, in move-list order: its start inputs for player 0, while player 1 guards it
 * (crouching against a low) or, for the `UNGUARDED` ones, takes it. The guard cancels answer
 * player 1's `palm` out of a standing and a crouching guard, for 50 `meter`.
 */
const TASKS: readonly Task[] = MOVES.map(({ id }): Task => {
  const { trance, whirl } = needs(id);
  if (id.startsWith('guard-cancel')) {
    const low = id === 'guard-cancel-low' ? DOWN : 0;
    return {
      move: id,
      trance,
      whirl,
      meter: 50,
      frames: [[...held(low | LEFT, 6), low | A3 | A4], [A1]],
    };
  }
  const low = moveById(id).hitboxes[0]?.boxes[0]?.level === 'low';
  return {
    move: id,
    // In a trance the trance version starts instead of a plain follow-up.
    trance: ['over-turn', 'under-turn'].includes(id) ? false : trance,
    whirl,
    meter: id === 'grand-finale' ? 50 : 0,
    frames: [START[id] ?? [], UNGUARDED.includes(id) ? [] : held(low ? DOWN | LEFT : LEFT, 70)],
  };
});

/** A guarded `low-spin`: 1 whirl at its start, in a trance or out of one. */
const BUILD_WHIRL: [InputFrame[], InputFrame[]] = [[DOWN, DOWN | A4], held(DOWN | LEFT, 45)];

/**
 * Plays the match with a director that reads the state: when both fighters are free it walks
 * player 0 in, picks the next move not yet started (one his trance value allows, if there is
 * one), builds what it needs (whirl with guarded `low-spin`s, the trance with `enter-trance`,
 * `meter` with a guarded heavy; a trance that must be off is waited out) and then plays the
 * task; with every move started, player 0's unguarded heavies end the rounds. Returns the
 * inputs it fed, tick by tick: the script of every run below.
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
      [c0, c1].every((c) => c.action.kind === 'neutral' && c.hitstop === 0) &&
      f0.grounded &&
      f1.grounded;
    settled = free ? settled + 1 : 0;
    if (queue[0].length === 0 && queue[1].length === 0 && settled > 8) {
      const on = inTrance(state);
      const open = TASKS.filter(({ move }) => !started.has(move));
      const task = open.find(({ trance }) => trance === undefined || trance === on) ?? open[0];
      const enter = START['enter-trance'] ?? [];
      let next: readonly [readonly InputFrame[], readonly InputFrame[]];
      if (Math.abs(f0.x - f1.x) > 6200) next = [[RIGHT], []];
      else if (!task) next = [[A3], []];
      else if (task.trance === false && on) next = [[0], []];
      else if (task.trance === true && !on) next = whirlOf(state) < 3 ? BUILD_WHIRL : [enter, []];
      else if (whirlOf(state) < task.whirl) next = BUILD_WHIRL;
      else if (meterOf(state, 0) < task.meter) next = [[A3], held(LEFT, 30)];
      else next = task.frames;
      // A copy: `shift()` below must not empty `BUILD_WHIRL` or a task's frames.
      queue = [[...next[0]], [...next[1]]];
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

/** A fighter's combat entry without its data (the same on both sides). */
const withoutData = (fighter: SimulationState['combat'][number]) => ({ ...fighter, data: null });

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

  it('reaches the end of the match with every one of the 26 moves started', () => {
    expect(last.match?.phase).toBe('match-end');
    const started = new Set(
      events.flatMap((e) => (e.type === 'move-start' && e.player === 0 ? [e.move] : [])),
    );
    expect(MOVES.map(({ id }) => id).filter((id) => !started.has(id))).toEqual([]);
    console.log(
      `the scripted match: ${inputs.length} ticks, rounds won ${JSON.stringify(last.match?.wins)}`,
    );
    const types = new Set(events.map(({ type }) => type));
    for (const type of ['hit', 'block', 'combo', 'throw', 'state-change', 'ko']) {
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
      characters: ['dervish', 'dervish'],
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
      expect(other?.state.combat.map(withoutData), `combat after tick ${tick}`).toEqual([
        withoutData(c1),
        withoutData(c0),
      ]);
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
