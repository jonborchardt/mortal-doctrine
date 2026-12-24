// The proximity guard through `step` (ticket 0325): the box boundary, friction instead of a
// stop, the frames the box projects on, up-back / down-back / forward / no input, the block that
// follows a guard, and the state round trip. The pure rule and the schema:
// packages/combat/tests/proximity.test.ts.
import {
  MOVE_SET_OVERHEAD,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { DEFAULT_MOVEMENT_PARAMETERS, type FighterState } from '@mortal-doctrine/movement';
import { mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  SCHEMA_VERSION,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(MOVE_SET_OVERHEAD);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, UP, DOWN, A2 } = InputBit;
const WIDTH = 96_000;
/** Player 0, the attacker, faces right from here; player 1's back is RIGHT. */
const X0 = 40_000;
/**
 * The overhead's proximity box is 16000 wide from the attacker's origin and the standing and
 * crouching hurtboxes reach 2000 toward it: they overlap while the fighters are less than 18000
 * apart. Its hitbox ends 10500 in front, so it hits below 12500.
 */
const REACH = 18_000;
/** Move frames 0..14 are the overhead's startup and active frames; 15 is its first recovery. */
const LAST_PROJECTING = 14;

const OPTIONS = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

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

/** Player 0 at `X0`, player 1 `distance` to its right (patched by `p1`). */
function apart(
  distance: number,
  p1: Partial<FighterState> = {},
  options: InitialStateOptions = OPTIONS,
): SimulationState {
  const initial = createInitialState(options);
  const [a, b] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...a, x: X0 },
      { ...b, x: X0 + distance, ...p1 },
    ],
  };
}

/** Player 0 starts the overhead on frame 0; player 1 holds `held(frame)`. */
const overhead =
  (held: (frame: number) => number): InputProvider =>
  (frame) => [frame === 0 ? A2 : 0, held(frame)];

const guarding = ({ state }: Tick) => state.combat[1].guarding === true;
const tickAt = (ticks: readonly Tick[], index: number): Tick => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick;
};
const types = (events: readonly SimulationEvent[]) =>
  events.filter((event) => event.type !== 'command').map((event) => event.type);

describe('the box boundary', () => {
  it('guards with a 1 sub-unit overlap: vx stays 0 and x does not change', () => {
    const [tick] = trace(
      apart(REACH - 1),
      overhead(() => RIGHT),
      1,
    );
    expect(tick?.state.combat[0].action).toMatchObject({ move: 'overhead', frame: 0 });
    expect(tick?.state.combat[1].guarding).toBe(true);
    expect(tick?.state.fighters[1]).toMatchObject({ x: X0 + REACH - 1, vx: 0 });
  });

  it('does not guard when the boxes only touch: the defender walks back', () => {
    const [tick] = trace(
      apart(REACH),
      overhead(() => RIGHT),
      1,
    );
    expect(tick?.state.combat[1]).not.toHaveProperty('guarding');
    // -facing · min(walkAcceleration, walkBackSpeed), facing -1.
    const { walkAcceleration, walkBackSpeed } = DEFAULT_MOVEMENT_PARAMETERS;
    const vx = Math.min(walkAcceleration, walkBackSpeed);
    expect(tick?.state.fighters[1]).toMatchObject({ x: X0 + REACH + vx, vx });
  });

  it('a defender already walking back slides on: vx drops by ground friction, not to 0', () => {
    const slippery = { ...DEFAULT_MOVEMENT_PARAMETERS, groundFriction: 150 };
    const start = apart(
      REACH - 5000,
      { vx: slippery.walkBackSpeed },
      { ...OPTIONS, movement: [DEFAULT_MOVEMENT_PARAMETERS, slippery] },
    );
    const ticks = trace(
      start,
      overhead(() => RIGHT),
      4,
    );
    expect(ticks.map(guarding)).toEqual([true, true, true, true]);
    // 400 → 250 → 100 → 0, each tick's x moving by the new vx.
    expect(ticks.map(({ state }) => state.fighters[1].vx)).toEqual([250, 100, 0, 0]);
    const x = X0 + REACH - 5000;
    expect(ticks.map(({ state }) => state.fighters[1].x)).toEqual([
      x + 250,
      x + 350,
      x + 350,
      x + 350,
    ]);
  });

  it('mirrors: player 0 guards player 1 the same way', () => {
    const run = (distance: number) => {
      const start = apart(distance);
      const mirrored: SimulationState = {
        ...start,
        fighters: [
          mirrorFighter(start.fighters[1], WIDTH),
          mirrorFighter(start.fighters[0], WIDTH),
        ],
      };
      const script = overhead(() => RIGHT);
      const [tick] = trace(
        mirrored,
        (frame) => {
          const [p0, p1] = mirrorInputs(script(frame));
          return [p1, p0];
        },
        1,
      );
      return tick?.state;
    };
    expect(run(REACH - 1)?.combat[0].guarding).toBe(true);
    expect(run(REACH - 1)?.fighters[0]).toMatchObject({ x: WIDTH - X0 - REACH + 1, vx: 0 });
    expect(run(REACH)?.combat[0]).not.toHaveProperty('guarding');
    expect(run(REACH)?.fighters[0]).toMatchObject({ x: WIDTH - X0 - REACH - 400, vx: -400 });
  });
});

describe('timing', () => {
  /** Inside the proximity box, outside the hitbox. */
  const DISTANCE = 15_000;
  const X1 = X0 + DISTANCE;

  it('guards from move frame 0 through the last active frame, then walks again', () => {
    const ticks = trace(
      apart(DISTANCE),
      overhead(() => RIGHT),
      18,
    );
    const table = ticks.map((tick, index) => [
      index,
      tick.state.combat[0].action.kind === 'move' ? tick.state.combat[0].action.frame : null,
      guarding(tick),
      tick.state.fighters[1].x,
    ]);
    expect(table).toEqual([
      ...Array.from({ length: LAST_PROJECTING + 1 }, (_, frame) => [frame, frame, true, X1]),
      // The first recovery frame: no box, so back walks.
      [15, 15, false, X1 + 400],
      [16, 16, false, X1 + 800],
      [17, 17, false, X1 + 1200],
    ]);
    // The overhead's `onStart` enters the `fury` stance on its start tick (#542).
    expect(ticks.flatMap(({ events }) => types(events))).toEqual(['move-start', 'state-change']);
  });

  it('does not guard without back input', () => {
    const ticks = trace(
      apart(DISTANCE),
      overhead(() => 0),
      16,
    );
    expect(ticks.some(guarding)).toBe(false);
    expect(ticks.every(({ state }) => state.fighters[1].x === X1)).toBe(true);
  });

  it('up-back jumps back and never sets the flag on that tick', () => {
    const ticks = trace(
      apart(DISTANCE),
      overhead((frame) => (frame === 5 ? UP | RIGHT : RIGHT)),
      8,
    );
    expect(ticks.map(guarding)).toEqual([true, true, true, true, true, false, false, false]);
    const jump = tickAt(ticks, 5);
    expect(types(jump.events)).toEqual(['jump']);
    const { jumpBackSpeed, jumpVelocity } = DEFAULT_MOVEMENT_PARAMETERS;
    expect(jump.state.fighters[1]).toMatchObject({
      grounded: false,
      vx: jumpBackSpeed,
      vy: jumpVelocity,
      x: X1 + jumpBackSpeed,
    });
  });

  it('down-back crouches and guards', () => {
    const ticks = trace(
      apart(DISTANCE),
      overhead(() => DOWN | RIGHT),
      16,
    );
    expect(ticks.map(guarding)).toEqual([...Array<boolean>(15).fill(true), false]);
    expect(ticks.every(({ state }) => state.fighters[1].crouching)).toBe(true);
    expect(ticks.every(({ state }) => state.fighters[1].x === X1)).toBe(true);
  });

  it('forward walks forward as without the box', () => {
    const ticks = trace(
      apart(DISTANCE),
      overhead(() => LEFT),
      3,
    );
    expect(ticks.some(guarding)).toBe(false);
    expect(ticks.map(({ state }) => state.fighters[1].x)).toEqual([X1 - 400, X1 - 800, X1 - 1200]);
    // Back and forward together are not back either.
    const both = trace(
      apart(DISTANCE),
      overhead(() => LEFT | RIGHT),
      3,
    );
    expect(both.some(guarding)).toBe(false);
  });
});

describe('a guard that is then hit', () => {
  it('blocks with the grounded rules: the block event, chip and blockstun of the hitbox', () => {
    // 9000 apart: the hitbox (5500..10500 in front) reaches the hurtbox on move frame 12.
    const ticks = trace(
      apart(9000),
      overhead(() => RIGHT),
      14,
    );
    expect(ticks.slice(0, 12).map(guarding)).toEqual(Array<boolean>(12).fill(true));
    const hit = tickAt(ticks, 12);
    expect(hit.state.fighters[1].x).toBe(X0 + 9000);
    expect(hit.events.filter((event) => event.type !== 'command')).toEqual([
      {
        type: 'block',
        frame: 12,
        attacker: 0,
        defender: 1,
        move: 'overhead',
        damage: 6,
        contact: { x: X0 + 8750, y: 10_000 },
      },
      { type: 'stun-start', frame: 12, player: 1, kind: 'blockstun' },
    ]);
    expect(hit.state.combat[1]).toMatchObject({
      action: { kind: 'stun', stun: 'blockstun', frames: 10, velocity: { vx: 800, vy: 0 } },
      health: FIGHTER.maxHealth - 6,
    });
    // The stun replaces the flag, and hitstop leaves it off.
    expect(hit.state.combat[1]).not.toHaveProperty('guarding');
    expect(guarding(tickAt(ticks, 13))).toBe(false);
  });
});

describe('state', () => {
  it('round-trips a guarding state and rejects the flag outside neutral', () => {
    const [tick] = trace(
      apart(15_000),
      overhead(() => RIGHT),
      1,
    );
    if (!tick) throw new Error('no tick');
    expect(tick.state.combat[1].guarding).toBe(true);
    const json = serializeState(tick.state);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 11 });
    expect(deserializeState(json)).toEqual(tick.state);
    expect(serializeState(deserializeState(json))).toBe(json);

    const withP0 = (patch: object) =>
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        state: {
          ...tick.state,
          combat: [{ ...tick.state.combat[0], ...patch }, tick.state.combat[1]],
        },
      });
    // Player 0 is in the overhead: it cannot be guarding. The flag is `true` or absent.
    expect(() => deserializeState(withP0({ guarding: true }))).toThrow(
      'state.combat.0.guarding: needs a neutral action',
    );
    expect(() => deserializeState(withP0({ guarding: false }))).toThrow('state.combat.0.guarding');
  });

  it('rejects a version-1 envelope', () => {
    const state = createInitialState(OPTIONS);
    expect(SCHEMA_VERSION).toBe(11);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 1, state }))).toThrow(
      'Unsupported simulation state schemaVersion 1; supported: 11',
    );
  });
});
