// Resources through `step` (ticket 0326) with the fixture move set: `meter` (0 of 100) and
// `focus` (1 of 3). The gains on hit, on block, on whiff and on being hit on their ticks and the
// clamp; the super's cost (direct, and buffered until the meter is there); the special → super
// cancel and the heavy's costed cancel drawing on the same meter, enough for one but not both; and
// a session that gains, spends and takes the costed cancel, deterministic and equal when restored.
// On the combat slice alone: packages/combat/tests/resources.test.ts.
import { setResource } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_RESOURCES,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  createSimulationRunner,
  deserializeState,
  serializeState,
  SCHEMA_VERSION,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, DOWN, A1, A2, A3, A4 } = InputBit;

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

/** The start positions (20000 apart: nothing connects), player 0 with `meter`. */
function apart(meter = 0): SimulationState {
  const initial = createInitialState(OPTIONS);
  return { ...initial, combat: setResource(initial.combat, 0, 'meter', meter) };
}
/** Player 1 against the right wall and player 0 7000 away, player 0 with `meter`. */
function close(meter = 0): SimulationState {
  const initial = apart(meter);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: 86_000 },
      { ...p1, x: 93_000 },
    ],
  };
}

/** Quarter-circle forward (player 0 faces right) with `button` on `at`. */
const qcf =
  (at: number, button: InputFrame) =>
  (frame: number): InputFrame =>
    ({ [at - 3]: DOWN, [at - 2]: DOWN | RIGHT, [at - 1]: RIGHT, [at]: RIGHT | button })[frame] ?? 0;
/** Player 0's `inputs`; player 1 holds `p1`. */
const solo =
  (inputs: (frame: number) => InputFrame, p1: InputFrame = 0): InputProvider =>
  (frame): FrameInputs => [inputs(frame), p1];

/** Each player's resources after tick `tick`. */
const after = (ticks: readonly Tick[], tick: number) =>
  ticks[tick]!.state.combat.map((fighter) => fighter.resources);
const typed = (ticks: readonly Tick[], ...types: string[]) =>
  ticks.flatMap(({ events }) => events.filter((event) => types.includes(event.type)));
const starts = (ticks: readonly Tick[]) =>
  typed(ticks, 'move-start').map((event) => 'move' in event && `${event.frame} ${event.move}`);

describe('the state', () => {
  it('starts both fighters at the declared starts and round-trips at version 11', () => {
    const initial = createInitialState(OPTIONS);
    expect(initial.combat.map((fighter) => fighter.resources)).toEqual([
      { meter: 0, focus: 1 },
      { meter: 0, focus: 1 },
    ]);
    expect(MOVE_SET_RESOURCES.map(({ id }) => id)).toEqual(['meter', 'focus']);
    // Mid-session, with amounts that moved: a lunge hit.
    const state = trace(
      close(),
      solo((f) => (f === 0 ? A4 : 0)),
      6,
    )[5]!.state;
    expect(state.combat.map((fighter) => fighter.resources)).toEqual([
      { meter: 20, focus: 1 },
      { meter: 5, focus: 1 },
    ]);
    const json = serializeState(state);
    expect(SCHEMA_VERSION).toBe(11);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 11 });
    expect(deserializeState(json)).toEqual(state);
    expect(serializeState(deserializeState(json))).toBe(json);
  });

  it('refuses version 5, the shape before resources, and an amount above max', () => {
    const state = createInitialState(OPTIONS);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 5, state }))).toThrow(
      'Unsupported simulation state schemaVersion 5; supported: 11',
    );
    const over = {
      ...state,
      combat: [{ ...state.combat[0], resources: { meter: 101, focus: 1 } }, state.combat[1]],
    };
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 11, state: over }))).toThrow(
      'state.combat.0.resources.meter: must be at most max (100)',
    );
  });
});

describe('gains', () => {
  // The lunge (A4 on 0) connects on tick 4, its first active frame.
  const LUNGE = (frame: number) => (frame === 0 ? A4 : 0);

  it('on hit: the attacker gains 20 meter and the defender 5 for being hit, on the hit tick', () => {
    const ticks = trace(close(), solo(LUNGE), 6);
    expect(typed(ticks, 'hit')).toEqual([expect.objectContaining({ frame: 4, move: 'lunge' })]);
    expect(after(ticks, 3)).toEqual([
      { meter: 0, focus: 1 },
      { meter: 0, focus: 1 },
    ]);
    expect(after(ticks, 4)).toEqual([
      { meter: 20, focus: 1 },
      { meter: 5, focus: 1 },
    ]);
  });

  it('on block: the attacker gains 10 meter and the defender nothing', () => {
    // Player 1 faces left: back is RIGHT.
    const ticks = trace(close(), solo(LUNGE, RIGHT), 6);
    expect(typed(ticks, 'block')).toEqual([expect.objectContaining({ frame: 4, move: 'lunge' })]);
    expect(after(ticks, 3)[0]).toEqual({ meter: 0, focus: 1 });
    expect(after(ticks, 4)).toEqual([
      { meter: 10, focus: 1 },
      { meter: 0, focus: 1 },
    ]);
  });

  it('on whiff: the overhead gains 1 focus on the tick it completes without connecting', () => {
    // 12 / 3 / 15: A2 on 0, completed on 30.
    const ticks = trace(
      apart(),
      solo((f) => (f === 0 ? A2 : 0)),
      32,
    );
    expect(typed(ticks, 'move-end')).toEqual([
      expect.objectContaining({ frame: 30, move: 'overhead', reason: 'completed' }),
    ]);
    expect(after(ticks, 29)[0]).toEqual({ meter: 0, focus: 1 });
    expect(after(ticks, 30)[0]).toEqual({ meter: 0, focus: 2 });
  });

  it('a gain that would pass max leaves exactly max', () => {
    const ticks = trace(close(90), solo(LUNGE), 6);
    expect(after(ticks, 4)[0]).toEqual({ meter: 100, focus: 1 });
  });
});

describe('the second resource', () => {
  it('changes independently of meter, with its own max', () => {
    // Three whiffed overheads (A2 on 0, 40 and 80).
    const ticks = trace(
      apart(),
      solo((f) => (f === 0 || f === 40 || f === 80 ? A2 : 0)),
      112,
    );
    expect([30, 70, 110].map((tick) => after(ticks, tick)[0])).toEqual([
      { meter: 0, focus: 2 },
      { meter: 0, focus: 3 },
      // At its max of 3: the third whiff changes nothing.
      { meter: 0, focus: 3 },
    ]);
    // The lunge hit raises meter only.
    const hit = trace(
      { ...close(), combat: setResource(close().combat, 0, 'focus', 3) },
      solo((f) => (f === 0 ? A4 : 0)),
      6,
    );
    expect(after(hit, 4)[0]).toEqual({ meter: 20, focus: 3 });
  });
});

describe('costs', () => {
  it('the super (50 meter) does not start with 49: the same input starts the light', () => {
    const ticks = trace(apart(49), solo(qcf(3, A1)), 5);
    expect(starts(ticks)).toEqual(['3 light']);
    expect(after(ticks, 4)[0]).toEqual({ meter: 49, focus: 1 });
  });

  it('with 50 it starts and the cost is gone in the state after its move-start tick', () => {
    const ticks = trace(apart(50), solo(qcf(3, A1)), 5);
    expect(starts(ticks)).toEqual(['3 super']);
    expect(after(ticks, 2)[0]).toEqual({ meter: 50, focus: 1 });
    expect(after(ticks, 3)[0]).toEqual({ meter: 0, focus: 1 });
  });

  it('a buffered super starts once the meter is there when the fighter can act', () => {
    // 45 meter. The lunge (A4 on 0) is blocked on 4 (+10: 55); the super's input on 17..20 waits
    // in the buffer and starts when the lunge ends on 23.
    const blocked = trace(
      close(45),
      solo((f) => (f === 0 ? A4 : 0) | qcf(20, A1)(f), RIGHT),
      25,
    );
    expect(starts(blocked)).toEqual(['0 lunge', '23 super']);
    expect(after(blocked, 22)[0]).toEqual({ meter: 55, focus: 1 });
    expect(after(blocked, 23)[0]).toEqual({ meter: 5, focus: 1 });
    // A whiffed lunge gains nothing: the same buffered input starts the light when it ends (19).
    const whiffed = trace(
      apart(45),
      solo((f) => (f === 0 ? A4 : 0) | qcf(16, A1)(f)),
      21,
    );
    expect(starts(whiffed)).toEqual(['0 lunge', '19 light']);
    expect(after(whiffed, 20)[0]).toEqual({ meter: 45, focus: 1 });
  });
});

describe('the super cancel and the costed cancel', () => {
  /**
   * The heavy (A3 on 0) hits on 4; the special's motion with A2 on 16 is on heavy frame 11, past
   * the free window (5..9): only the costed entry (10..16, 30 meter) opens it. The special hits
   * on 22; the super's motion with A1 on 33 is on special frame 11, inside its cancel window
   * (7..14).
   */
  const HEAVY_FIRST = solo((f) => (f === 0 ? A3 : 0) | qcf(16, A2)(f) | qcf(33, A1)(f));
  /**
   * The super (A1 on 3) hits on 11, the heavy pressed on 48 starts when it ends on 49 and hits
   * on 53, and the special's motion with A2 on 67 is on heavy frame 13: the costed entry only.
   */
  const SUPER_FIRST = solo((f) => qcf(3, A1)(f) | (f === 48 ? A3 : 0) | qcf(67, A2)(f));
  const cancels = (ticks: readonly Tick[]) =>
    typed(ticks, 'move-end')
      .filter((event) => 'reason' in event && event.reason === 'cancelled')
      .map((event) => event.frame);

  it('with 100 meter both are taken, both drawing on meter', () => {
    const heavyFirst = trace(close(100), HEAVY_FIRST, 40);
    expect(starts(heavyFirst)).toEqual(['0 heavy', '16 special', '33 super']);
    expect(cancels(heavyFirst)).toEqual([16, 33]);
    expect([15, 16, 32, 33].map((tick) => after(heavyFirst, tick)[0]?.meter)).toEqual([
      100, 70, 70, 20,
    ]);
    expect(typed(heavyFirst, 'hit').map((event) => 'move' in event && event.move)).toEqual([
      'heavy',
      'special',
    ]);

    const superFirst = trace(close(100), SUPER_FIRST, 70);
    expect(starts(superFirst)).toEqual(['3 super', '49 heavy', '67 special']);
    expect(cancels(superFirst)).toEqual([67]);
    expect([2, 3, 66, 67].map((tick) => after(superFirst, tick)[0]?.meter)).toEqual([
      100, 50, 50, 20,
    ]);
  });

  it('without enough for the costed cancel the heavy is not cancelled', () => {
    const ticks = trace(close(29), HEAVY_FIRST, 25);
    expect(starts(ticks)).toEqual(['0 heavy']);
    expect(typed(ticks, 'move-end')).toEqual([
      expect.objectContaining({ frame: 24, move: 'heavy', reason: 'completed' }),
    ]);
    expect(after(ticks, 24)[0]).toEqual({ meter: 29, focus: 1 });
  });

  it('with 50, enough for one: the costed cancel makes the super unavailable', () => {
    const ticks = trace(close(50), HEAVY_FIRST, 40);
    expect(starts(ticks)).toEqual(['0 heavy', '16 special']);
    expect(after(ticks, 16)[0]).toEqual({ meter: 20, focus: 1 });
    // The super's input in the special's window: refused, the special runs on.
    expect(ticks[33]!.state.combat[0].action).toMatchObject({ move: 'special', frame: 11 });
    expect(after(ticks, 39)[0]).toEqual({ meter: 20, focus: 1 });
  });

  it('with 50, enough for one: the super makes the costed cancel unavailable', () => {
    const ticks = trace(close(50), SUPER_FIRST, 75);
    expect(starts(ticks)).toEqual(['3 super', '49 heavy']);
    expect(cancels(ticks)).toEqual([]);
    expect(ticks[67]!.state.combat[0].action).toMatchObject({ move: 'heavy', frame: 13 });
    expect(after(ticks, 74)[0]).toEqual({ meter: 0, focus: 1 });
  });
});

describe('determinism and restore', () => {
  /** Player 0 starts with 60 meter. */
  const RICH = {
    ...FIGHTER,
    resources: [
      { id: 'meter', max: 100, start: 60 },
      { id: 'focus', max: 3, start: 1 },
    ],
  };
  const SESSION_OPTIONS = {
    seed: 326,
    commands: COMMANDS,
    combat: [RICH, FIGHTER],
  } satisfies InitialStateOptions;
  /**
   * Player 1 walks back to the wall (0..24) and player 0 walks in (0..126). Its lunge (A4 on 130)
   * hits on 134 (+20: 80), the heavy pressed on 150 starts on 153 and hits on 157, the special's
   * motion with A2 on 171 takes the costed cancel (heavy frame 11: 50 left), the special hits on
   * 177 and the super's motion with A1 on 188 cancels it (0 left); the super hits on 196.
   */
  const SESSION: InputProvider = (frame) => {
    const p0 =
      frame < 127
        ? RIGHT
        : (frame === 130 ? A4 : frame === 150 ? A3 : 0) | qcf(171, A2)(frame) | qcf(188, A1)(frame);
    return [p0, frame < 25 ? RIGHT : 0];
  };
  const COUNT = 240;
  const initial = () => createInitialState(SESSION_OPTIONS);
  const ticks = trace(initial(), SESSION, COUNT);

  it('gains, spends and takes the costed cancel', () => {
    expect(starts(ticks)).toEqual(['130 lunge', '153 heavy', '171 special', '188 super']);
    expect([133, 134, 170, 171, 187, 188].map((tick) => after(ticks, tick)[0]?.meter)).toEqual([
      60, 80, 80, 50, 50, 0,
    ]);
    // Player 1 gains 5 for each of the four hits it takes.
    expect(typed(ticks, 'hit')).toHaveLength(4);
    expect(after(ticks, COUNT - 1)[1]).toEqual({ meter: 20, focus: 1 });
  });

  // A second full trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    () => {
      expect(trace(initial(), SESSION, COUNT).map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      let state = initial();
      ticks.forEach((tick, i) => {
        const restored = deserializeState(serializeState(state));
        expect(restored, `tick ${i}`).toEqual(state);
        const result = step(restored, SESSION(state.frame));
        expect(serializeState(result.state), `tick ${i}`).toBe(serializeState(tick.state));
        expect(result.events, `tick ${i}`).toEqual(tick.events);
        state = tick.state;
      });
    },
  );
});

describe('the runner', () => {
  it('sets and refills a resource between ticks, clamped, and rejects an unknown one', () => {
    const runner = createSimulationRunner(OPTIONS);
    runner.setResource(0, 'meter', 50);
    runner.setResource(1, 'focus', 99);
    expect(runner.state.combat.map((fighter) => fighter.resources)).toEqual([
      { meter: 50, focus: 1 },
      { meter: 0, focus: 3 },
    ]);
    expect(() => runner.setResource(0, 'rage', 1)).toThrow('Player 0 has no resource "rage"');
    // The set state is a valid snapshot, and the super it pays for starts and spends it.
    expect(deserializeState(serializeState(runner.state))).toEqual(runner.state);
    const events = [0, 1, 2, 3].flatMap(() => runner.stepOnce(solo(qcf(3, A1))));
    expect(events).toContainEqual(expect.objectContaining({ type: 'move-start', move: 'super' }));
    expect(runner.state.combat[0].resources).toEqual({ meter: 0, focus: 1 });
    // Refill: back to max; a reset returns to the declared starts.
    runner.setResource(0, 'meter', MOVE_SET_RESOURCES[0]!.max);
    expect(runner.state.combat[0].resources).toEqual({ meter: 100, focus: 1 });
    runner.reset();
    expect(runner.state.combat[0].resources).toEqual({ meter: 0, focus: 1 });
  });
});
