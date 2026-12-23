// Move motion through `step` (ticket 0321): the lunge in open space for both players and
// mirrored, into a pinned opponent, into its own wall and against the separation limit, motion
// across hitstop, an interrupted lunge, completion and cancels, the hop's take-off and landing,
// an airborne move with motion, and replay / restore equivalence. The schema and `moveMotion`
// alone: packages/combat/tests/motion.test.ts.
import { moveFrames, type FighterCombatData, type Move } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  MOTION_COMBAT_DATA,
  MOTION_COMMANDS,
  MOTION_HOP,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_LUNGE,
} from '@mortal-doctrine/combat/testing';
import type { FighterState } from '@mortal-doctrine/movement';
import { mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

const { UP, A1, A2, A4, A5 } = InputBit;
const WIDTH = 96_000;
/** Standing pushboxes are 6000 wide (`DEFAULT_MOVEMENT_PARAMETERS`). */
const HALF = 3000;

const OPTIONS = {
  commands: MOTION_COMMANDS,
  combat: [MOTION_COMBAT_DATA, MOTION_COMBAT_DATA],
} satisfies InitialStateOptions;

/** Combat data with no hurtboxes: nothing hits it, so only movement decides positions. */
const UNHITTABLE: FighterCombatData = {
  ...MOTION_COMBAT_DATA,
  hurtboxes: { standing: [], crouching: [], airborne: [] },
};

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

function trace(state: SimulationState, script: InputProvider, count: number): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

/** The initial state with the fighters patched. */
function placed(
  patch: readonly [Partial<FighterState>, Partial<FighterState>],
  options: InitialStateOptions = OPTIONS,
): SimulationState {
  const initial = createInitialState(options);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, ...patch[0] },
      { ...p1, ...patch[1] },
    ],
  };
}

const press =
  (frames: Record<number, FrameInputs>): InputProvider =>
  (frame) =>
    frames[frame] ?? [0, 0];

const typed = (ticks: readonly Tick[], ...types: string[]) =>
  ticks.flatMap(({ events }) => events.filter((event) => types.includes(event.type)));

/** Per tick, how far `player` moved on that tick. */
const steps = (start: SimulationState, ticks: readonly Tick[], player: 0 | 1) =>
  ticks.map(({ state }, tick) => {
    const before = tick === 0 ? start : ticks[tick - 1]!.state;
    return state.fighters[player].x - before.fighters[player].x;
  });

/**
 * The lunge (`MOVE_SET_LUNGE`) started on tick 0: move frame k on tick k. No motion on frame 0
 * (friction on a standing fighter), 1000 forward on frames 1..6, then friction (400): 600, 200.
 */
const LUNGE_STEPS = [0, 1000, 1000, 1000, 1000, 1000, 1000, 600, 200, 0, 0, 0];

describe('the lunge in open space', () => {
  it('moves each player by exactly the authored vx × facing on its motion frames', () => {
    const start = createInitialState(OPTIONS);
    for (const [inputs, player] of [
      [[A4, 0], 0],
      [[0, A4], 1],
    ] as const) {
      const ticks = trace(start, press({ 0: inputs }), LUNGE_STEPS.length);
      const facing = start.fighters[player].facing;
      expect(steps(start, ticks, player), `player ${player}`).toEqual(
        LUNGE_STEPS.map((dx) => dx * facing || 0),
      );
      // vx is the authored velocity inside the range, ground friction outside it.
      expect(ticks.map(({ state }) => state.fighters[player].vx * facing || 0)).toEqual([
        0, 1000, 1000, 1000, 1000, 1000, 1000, 600, 200, 0, 0, 0,
      ]);
      // A standing move: the fighter stays grounded, and no jump or land event occurs.
      for (const { state } of ticks) expect(state.fighters[player]).toMatchObject({ y: 0 });
      expect(typed(ticks, 'jump', 'land')).toEqual([]);
      expect(typed(ticks, 'move-start')).toEqual([
        { type: 'move-start', frame: 0, player, move: 'lunge' },
      ]);
    }
  });

  it('is the exact mirror for player 1, and both lunging at once each move as alone', () => {
    const start = createInitialState(OPTIONS);
    const one = trace(start, press({ 0: [A4, 0] }), 30);
    const mirrored = trace(start, press({ 0: mirrorInputs([0, A4]) }), 30);
    one.forEach(({ state }, tick) => {
      const [m0, m1] = mirrored[tick]!.state.fighters;
      expect(state.fighters, `tick ${tick}`).toEqual([
        mirrorFighter(m1, WIDTH),
        mirrorFighter(m0, WIDTH),
      ]);
    });
    const both = trace(start, press({ 0: [A4, A4] }), 30);
    expect(steps(start, both, 0)).toEqual(steps(start, one, 0));
    expect(steps(start, both, 1)).toEqual(steps(start, one, 0).map((dx) => -dx || 0));
  });
});

describe('the lunge and the walls', () => {
  it('stops at the pushbox of an opponent pinned against the wall', () => {
    // Player 1 against the right wall, player 0 9000 away (3000 between the pushboxes). Player
    // 1 has no hurtboxes, so the lunge's hit cannot push anyone.
    const options = { ...OPTIONS, combat: [MOTION_COMBAT_DATA, UNHITTABLE] } as const;
    const start = placed([{ x: 84_000 }, { x: WIDTH - HALF }], options);
    const ticks = trace(start, press({ 0: [A4, 0] }), 20);
    // 1000 a tick until the pushboxes touch at 87000; every further step is pushed back by the
    // full overlap, because player 1 cannot give way.
    expect(ticks.map(({ state }) => state.fighters[0].x)).toEqual([
      84_000,
      85_000,
      86_000,
      87_000,
      ...Array.from({ length: 16 }, () => 87_000),
    ]);
    for (const { state } of ticks) {
      const [p0, p1] = state.fighters;
      expect(p1.x).toBe(WIDTH - HALF);
      expect(p1.x - p0.x).toBeGreaterThanOrEqual(2 * HALF);
      expect([p0.facing, p1.facing]).toEqual([1, -1]);
    }
    expect(typed(ticks, 'hit', 'block')).toEqual([]);
  });

  it('is clamped by its own wall, keeping its facing', () => {
    // Player 0 faces right with player 1 behind it: the lunge runs into the right wall.
    const start = placed([{ x: 88_000 }, { x: 20_000, facing: 1 }]);
    const ticks = trace(start, press({ 0: [A4, 0] }), 20);
    expect(ticks.map(({ state }) => state.fighters[0].x)).toEqual([
      88_000,
      89_000,
      90_000,
      91_000,
      92_000,
      93_000,
      ...Array.from({ length: 14 }, () => 93_000),
    ]);
    // The wall drops vx pointing into it on frame 6; frames 7.. have no motion and friction
    // keeps it at 0.
    expect(ticks.map(({ state }) => state.fighters[0].vx).slice(5, 10)).toEqual([1000, 0, 0, 0, 0]);
    // Locked for the move's 19 ticks: it keeps facing away from player 1. Neutral again on tick
    // 19, it turns to face player 1.
    expect(ticks.map(({ state }) => state.fighters[0].facing)).toEqual([
      ...Array.from({ length: 19 }, () => 1),
      -1,
    ]);
    expect(typed(ticks, 'wall-contact')).toEqual([
      { type: 'wall-contact', frame: 5, player: 0, side: 'right' },
    ]);
  });

  it('is held back by the separation limit when it lunges away from the opponent', () => {
    const options = { ...OPTIONS, arena: { width: WIDTH, maxSeparation: 70_000 } };
    const start = placed([{ x: 86_000 }, { x: 20_000, facing: 1 }], options);
    const ticks = trace(start, press({ 0: [A4, 0] }), 12);
    expect(ticks.map(({ state }) => state.fighters[0].x)).toEqual([
      86_000, 87_000, 88_000, 89_000, 90_000, 90_000, 90_000, 90_000, 90_000, 90_000, 90_000,
      90_000,
    ]);
    for (const { state } of ticks) {
      expect(state.fighters[0].x - state.fighters[1].x).toBeLessThanOrEqual(70_000);
      expect(state.fighters[0].facing).toBe(1);
    }
  });
});

describe('when motion stops', () => {
  it('freezes during hitstop and resumes the remaining motion frames afterwards', () => {
    // 9000 apart in open space: the pushboxes touch on tick 3, the lunge hits on tick 4 (move
    // frame 4, its first active frame) with 4 frames of hitstop.
    const start = placed([{ x: 40_000 }, { x: 49_000 }]);
    const ticks = trace(start, press({ 0: [A4, 0] }), 14);
    expect(typed(ticks, 'hit').map((event) => event.frame)).toEqual([4]);
    const at = (tick: number) => ticks[tick]!.state;
    // Ticks 5..8 are frozen: nothing moves and the move frame stays 4.
    for (let tick = 5; tick <= 8; tick++) {
      expect(at(tick).fighters).toEqual(at(4).fighters);
      expect(at(tick).combat[0].action).toMatchObject({ kind: 'move', frame: 4 });
    }
    // Then move frames 5 and 6 still carry the lunge, and frame 7 is friction.
    expect([9, 10, 11].map((tick) => at(tick).combat[0].action)).toMatchObject([
      { frame: 5 },
      { frame: 6 },
      { frame: 7 },
    ]);
    expect([9, 10, 11].map((tick) => at(tick).fighters[0].vx)).toEqual([1000, 1000, 600]);
  });

  it('a fighter hit during its motion frames gets its reaction velocity and no more motion', () => {
    // Player 1 lunges left on tick 0; player 0's light hits it on tick 3 (move frame 3 of the
    // lunge, inside its 1..6 motion).
    const start = placed([{ x: 40_000 }, { x: 49_000 }]);
    const ticks = trace(start, press({ 0: [A1, A4] }), 20);
    expect(typed(ticks, 'hit')).toMatchObject([{ frame: 3, attacker: 0, defender: 1 }]);
    expect(typed(ticks, 'move-end')).toContainEqual({
      type: 'move-end',
      frame: 3,
      player: 1,
      move: 'lunge',
      reason: 'interrupted',
    });
    const vx = ticks.map(({ state }) => state.fighters[1].vx);
    // Lunging left at 1000, frozen in the light's 3 frames of hitstop, then the light's 400
    // pushback away from player 0 and friction: never the lunge's -1000 again.
    expect(vx).toEqual([0, -1000, -1000, -1000, -1000, -1000, -1000, 400, 0, ...vx.slice(9)]);
    expect(vx.slice(9).every((v) => v === 0)).toBe(true);
  });

  it('a completed move applies no motion after its last frame', () => {
    const steady: Move = { ...MOVE_SET_LUNGE, motion: [{ from: 0, to: 18, vx: 500, vy: 0 }] };
    const data = { ...MOTION_COMBAT_DATA, moves: [steady] };
    const start = createInitialState({ ...OPTIONS, combat: [data, data] });
    const total = moveFrames(steady);
    const ticks = trace(start, press({ 0: [A4, 0] }), total + 3);
    expect(typed(ticks, 'move-end')).toEqual([
      { type: 'move-end', frame: total, player: 0, move: 'lunge', reason: 'completed' },
    ]);
    const vx = ticks.map(({ state }) => state.fighters[0].vx);
    expect(vx.slice(0, total)).toEqual(Array.from({ length: total }, () => 500));
    // Neutral from tick `total`: friction (400) decays what is left.
    expect(vx.slice(total)).toEqual([100, 0, 0]);
  });

  it("a cancelled move's motion stops; the cancel target's own motion applies", () => {
    // A light that drifts forward at 200 and cancels into the lunge on any of its frames 1..5.
    const drifting: Move = {
      ...CHAIN_LIGHT,
      motion: [{ from: 0, to: 10, vx: 200, vy: 0 }],
      cancels: [{ into: 'lunge', from: 1, to: 5, on: 'always' }],
    };
    const data = { ...MOTION_COMBAT_DATA, moves: [drifting, MOVE_SET_LUNGE] };
    const start = createInitialState({ ...OPTIONS, combat: [data, data] });
    const ticks = trace(start, press({ 0: [A1, 0], 2: [A4, 0] }), 6);
    expect(typed(ticks, 'move-end', 'move-start')).toEqual([
      { type: 'move-start', frame: 0, player: 0, move: 'light' },
      { type: 'move-end', frame: 2, player: 0, move: 'light', reason: 'cancelled' },
      { type: 'move-start', frame: 2, player: 0, move: 'lunge' },
    ]);
    // Light frames 0..1 drift; on tick 2 the lunge's frame 0 has no motion (friction takes the
    // 200); from tick 3 the lunge's own 1000.
    expect(ticks.map(({ state }) => state.fighters[0].vx)).toEqual([200, 200, 0, 1000, 1000, 1000]);
  });
});

describe('vertical motion', () => {
  it('a grounded move with vy > 0 leaves the ground, falls and lands at y 0', () => {
    const start = createInitialState(OPTIONS);
    const total = moveFrames(MOTION_HOP);
    const ticks = trace(start, press({ 0: [A5, 0] }), total + 2);
    const ys = ticks.map(({ state }) => state.fighters[0].y);
    // Frame 0: 1500 up (the motion); then gravity (100) on every tick without motion.
    expect(ys.slice(0, 4)).toEqual([1500, 2900, 4200, 5400]);
    // y after tick n is 1500(n + 1) − 50n(n + 1): 0 on tick 30, grounded again.
    expect(ys.slice(28, 32)).toEqual([2900, 1500, 0, 0]);
    expect(ticks[29]!.state.fighters[0].grounded).toBe(false);
    expect(ticks[30]!.state.fighters[0]).toMatchObject({ y: 0, vy: 0, grounded: true });
    expect(ticks.map(({ state }) => state.fighters[0].x - 24_000).slice(0, 3)).toEqual([
      300, 600, 900,
    ]);
    // A land event and no jump event; the standing move is not ended by landing.
    expect(typed(ticks, 'jump', 'land', 'move-end')).toEqual([
      { type: 'land', frame: 30, player: 0 },
      { type: 'move-end', frame: total, player: 0, move: 'hop', reason: 'completed' },
    ]);
  });

  it('an airborne-stance move with motion still ends by landing', () => {
    // The jumping attack with a dive: 600 forward and 1500 down on every frame.
    const dive: Move = {
      ...MOVE_SET_JUMP_ATTACK,
      motion: [{ from: 0, to: 24, vx: 600, vy: -1500 }],
    };
    const data = { ...MOTION_COMBAT_DATA, moves: [dive] };
    const start = createInitialState({ ...OPTIONS, combat: [data, data] });
    const ticks = trace(start, press({ 0: [UP, 0], 5: [A2, 0] }), 30);
    const y5 = ticks[4]!.state.fighters[0].y;
    const landed = 5 + Math.ceil(y5 / 1500) - 1;
    expect(typed(ticks, 'move-start', 'move-end', 'land')).toEqual([
      { type: 'move-start', frame: 5, player: 0, move: 'jump-attack' },
      { type: 'land', frame: landed, player: 0 },
      { type: 'move-end', frame: landed, player: 0, move: 'jump-attack', reason: 'landed' },
    ]);
  });
});

// An explicit budget (ticket 0562): both tests round-trip a full state on every one of 600
// ticks, which exceeds Vitest's 5 s default on a loaded machine.
describe('determinism', { timeout: 60_000 }, () => {
  /** Both players lunge, hop, lunge into each other and trade, in a 120-frame loop. */
  const script: InputProvider = (frame) => {
    const c = frame % 120;
    const p0 = { 0: A4, 30: A5, 80: A4 }[c] ?? (c >= 60 && c < 75 ? InputBit.RIGHT : 0);
    const p1 = { 10: A4, 45: A5, 82: A4, 100: A1 }[c] ?? 0;
    return [p0, p1];
  };

  // Split in two (ticket 0324): with two more moves in the fixture data each state
  // (de)serialization costs more, and the 1,200 round trips of one test neared Vitest's 5 s
  // default on a loaded runner.
  const count = 600;
  let uninterrupted: Tick[] = [];
  beforeAll(() => {
    uninterrupted = trace(createInitialState(OPTIONS), script, count);
  });

  // A serialize, validated restore and step on every tick of the run: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'a run with the lunge and the hop is identical uninterrupted and restored every tick',
    { timeout: 60_000 },
    () => {
      let state = createInitialState(OPTIONS);
      const restored: Tick[] = [];
      for (let i = 0; i < count; i++) {
        state = deserializeState(serializeState(state));
        const result = step(state, script(state.frame));
        state = result.state;
        restored.push(result);
      }
      expect(restored.map(({ state }) => serializeState(state))).toEqual(
        uninterrupted.map(({ state }) => serializeState(state)),
      );
      expect(restored.map(({ events }) => events)).toEqual(
        uninterrupted.map(({ events }) => events),
      );
    },
  );

  it('every state of that run round-trips exactly, -0 included, and it used both moves and hit', () => {
    for (const { state } of uninterrupted) {
      expect(deserializeState(serializeState(state))).toEqual(state);
    }
    const started = new Set(typed(uninterrupted, 'move-start').map((e) => 'move' in e && e.move));
    expect([...started].sort()).toEqual(['hop', 'lunge', 'light'].sort());
    expect(typed(uninterrupted, 'hit').length).toBeGreaterThan(0);
  });
});
