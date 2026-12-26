// Named per-fighter state through `step` (ticket 0542) with the fixture move set: the flag
// `marked` (the low sets it, the sweep clears it, on start), the counter `streak` (0..3; the lunge
// adds 1 on hit and takes 1 on block) and the timed mode `stance` (`fury` for 90 ticks after the
// overhead starts). Frame tables for each effect point, the timer and the hitstop rule, the event
// order, what does not reset the state, mirror symmetry, determinism and restore, and the version.
// On the combat slice alone: packages/combat/tests/state.test.ts.
import {
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_LOW,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  serializeState,
  SCHEMA_VERSION,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';
import { sorted } from './sorted-events';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_LOW,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SWEEP,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, DOWN, A1, A2, A3, A4 } = InputBit;
const WIDTH = 96_000;

const OPTIONS = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

const moveOf = (id: string) => FIGHTER.moves.find((move) => move.id === id)!;
const OVERHEAD = moveOf('overhead');
/** The timed mode's length: 90 ticks. */
const FURY = 90;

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

/** The start positions (48000 apart: nothing connects). */
const apart = () => createInitialState(OPTIONS);
/** Mid-screen, player 0 at 40000 and player 1 7000 in front of it. */
function mid(): SimulationState {
  const initial = apart();
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: 40_000 },
      { ...p1, x: 47_000 },
    ],
  };
}
/** `state` with `values` over `player`'s named state. */
function withState(
  state: SimulationState,
  player: 0 | 1,
  values: Record<string, number>,
): SimulationState {
  const combat = [state.combat[0], state.combat[1]] as [
    SimulationState['combat'][0],
    SimulationState['combat'][1],
  ];
  combat[player] = { ...combat[player], state: { ...combat[player].state, ...values } };
  return { ...state, combat };
}

/** Player 0's `inputs`; player 1 holds `p1`. */
const solo =
  (inputs: (frame: number) => InputFrame, p1: InputFrame = 0): InputProvider =>
  (frame): FrameInputs => [inputs(frame), p1];
const press =
  (button: InputFrame, at = 0) =>
  (frame: number) =>
    frame === at ? button : 0;
/** Crouches from `at - 1` and presses `button` on `at`: a crouching move starts on `at`. */
const crouching = (button: InputFrame, at: number) => (frame: number) =>
  frame === at ? DOWN | button : frame === at - 1 ? DOWN : 0;

/** Each player's named state after tick `tick`. */
const after = (ticks: readonly Tick[], tick: number) =>
  ticks[tick]!.state.combat.map((fighter) => fighter.state);
const stanceOf = (ticks: readonly Tick[], tick: number, player: 0 | 1 = 0) =>
  ticks[tick]!.state.combat[player].state?.stance;
const timerOf = (ticks: readonly Tick[], tick: number, player: 0 | 1 = 0) =>
  ticks[tick]!.state.combat[player].stateTimers?.stance ?? null;
const changes = (ticks: readonly Tick[]) =>
  ticks.flatMap(({ events }) => events.filter((event) => event.type === 'state-change'));
const types = (tick: Tick | undefined) => tick!.events.map((event) => event.type);
const change = (frame: number, player: 0 | 1, state: string, value: number) => ({
  type: 'state-change',
  frame,
  player,
  state,
  value,
});
const START = { marked: 0, streak: 0, stance: 0 };

describe('the state', () => {
  it('starts counters at start and modes at their default, with no timers', () => {
    const initial = apart();
    expect(initial.combat.map((fighter) => fighter.state)).toEqual([START, START]);
    expect(initial.combat.some((fighter) => 'stateTimers' in fighter)).toBe(false);
    // Without combat data: no `state` entry.
    expect('state' in createInitialState().combat[0]).toBe(false);
  });

  it('round-trips at version 12, mid-timer, and refuses version 8', () => {
    const state = trace(apart(), solo(press(A2)), 10)[9]!.state;
    expect(state.combat[0].state).toEqual({ ...START, stance: 1 });
    expect(state.combat[0].stateTimers).toEqual({ stance: FURY - 9 });
    const json = serializeState(state);
    expect(SCHEMA_VERSION).toBe(12);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 12 });
    expect(deserializeState(json)).toEqual(state);
    expect(serializeState(deserializeState(json))).toBe(json);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 8, state }))).toThrow(
      'Unsupported simulation state schemaVersion 8; supported: 12',
    );
  });

  it('rejects invalid data and slice state, naming the path from the state root', () => {
    const data = (patch: object) => () =>
      createInitialState({
        ...OPTIONS,
        combat: [{ ...FIGHTER, ...patch }, FIGHTER],
      });
    const [marked, streak, stance] = FIGHTER.state!;
    expect(data({ state: [marked, { ...marked }, streak, stance] })).toThrow(
      'state.combat.0.data.state.1.id: duplicate id "marked"',
    );
    // Without `marked` the low's effect names nothing.
    const low = FIGHTER.moves.findIndex(({ id }) => id === 'low');
    expect(data({ state: [streak, stance] })).toThrow(
      `state.combat.0.data.moves.${low}.onStart.0.state: undeclared state "marked"`,
    );
    const state = trace(apart(), solo(press(A2)), 1)[0]!.state;
    const [c0, c1] = state.combat;
    const slice = (patch: object) => () =>
      deserializeState(
        JSON.stringify({
          schemaVersion: 12,
          state: { ...state, combat: [{ ...c0, ...patch }, c1] },
        }),
      );
    expect(slice({})).not.toThrow();
    expect(slice({ state: { ...c0.state, streak: 4 } })).toThrow(
      'state.combat.0.state.streak: must be in 0..3',
    );
    expect(slice({ state: { marked: 0, stance: 1 } })).toThrow(
      'state.combat.0.state.streak: is missing',
    );
    expect(slice({ state: { ...c0.state, rage: 0 } })).toThrow(
      'state.combat.0.state.rage: unknown state "rage"',
    );
    expect(slice({ stateTimers: { stance: FURY + 1 } })).toThrow(
      'state.combat.0.stateTimers.stance: must be at most frames (90)',
    );
    expect(slice({ state: START })).toThrow(
      'state.combat.0.stateTimers.stance: "stance" is at its default',
    );
    expect(slice({ stateTimers: { stance: 5, streak: 5 } })).toThrow(
      'state.combat.0.stateTimers.streak: "streak" is not a timed mode',
    );
    expect(slice({ stateTimers: undefined })).toThrow(
      'state.combat.0.stateTimers.stance: is missing',
    );
  });
});

describe('effects on their ticks', () => {
  it('onStart: the change is in the snapshot of the move-start tick, its event after it', () => {
    // The low starts on tick 1.
    const ticks = trace(apart(), solo(crouching(A1, 1)), 20);
    expect(after(ticks, 0)[0]).toEqual(START);
    expect(after(ticks, 1)).toEqual([{ ...START, marked: 1 }, START]);
    expect(ticks[1]!.events.slice(-2)).toEqual([
      { type: 'move-start', frame: 1, player: 0, move: 'low' },
      change(1, 0, 'marked', 1),
    ]);
    expect(changes(ticks)).toHaveLength(1);
  });

  it('set to the value it has and clear at the start emit nothing; the sweep clears the flag', () => {
    // Low on 1 (16 frames), low again on 20, sweep on 40, sweep again on 70.
    const script = (frame: number) =>
      crouching(A1, 1)(frame) |
      crouching(A1, 20)(frame) |
      crouching(A3, 40)(frame) |
      crouching(A3, 70)(frame);
    const ticks = trace(apart(), solo(script), 80);
    const starts = ticks.flatMap(({ events }) =>
      events.flatMap((e) => (e.type === 'move-start' ? [`${e.frame} ${e.move}`] : [])),
    );
    expect(starts).toEqual(['1 low', '20 low', '40 sweep', '70 sweep']);
    expect(changes(ticks)).toEqual([change(1, 0, 'marked', 1), change(40, 0, 'marked', 0)]);
    expect([39, 40].map((tick) => after(ticks, tick)[0]?.marked)).toEqual([1, 0]);
  });

  it('onHit: the change is in the snapshot of the hit tick, after every other event', () => {
    // The lunge (A4 on 0) connects on tick 4, its first active frame.
    const ticks = trace(mid(), solo(press(A4)), 8);
    expect(types(ticks[4])).toEqual([
      'hit',
      'resource-change',
      'resource-change',
      'stun-start',
      'combo',
      'state-change',
    ]);
    expect(after(ticks, 3)).toEqual([START, START]);
    expect(after(ticks, 4)).toEqual([{ ...START, streak: 1 }, START]);
    expect(changes(ticks)).toEqual([change(4, 0, 'streak', 1)]);
  });

  it('onBlock: the change is in the snapshot of the block tick', () => {
    // Player 1 is on the right and holds back: it blocks the lunge on tick 4.
    const ticks = trace(withState(mid(), 0, { streak: 2 }), solo(press(A4), RIGHT), 8);
    expect(types(ticks[4])).toEqual(['block', 'resource-change', 'stun-start', 'state-change']);
    expect(after(ticks, 3)[0]).toEqual({ ...START, streak: 2 });
    expect(after(ticks, 4)[0]).toEqual({ ...START, streak: 1 });
    expect(changes(ticks)).toEqual([change(4, 0, 'streak', 1)]);
  });

  it('add clamps at max and at min, and emits no event once at the bound', () => {
    const hit = (streak: number) => trace(withState(mid(), 0, { streak }), solo(press(A4)), 8);
    expect(changes(hit(2))).toEqual([change(4, 0, 'streak', 3)]);
    const atMax = hit(3);
    expect(types(atMax[4])).toEqual([
      'hit',
      'resource-change',
      'resource-change',
      'stun-start',
      'combo',
    ]);
    expect(after(atMax, 7)[0]?.streak).toBe(3);
    const block = (streak: number) =>
      trace(withState(mid(), 0, { streak }), solo(press(A4), RIGHT), 8);
    expect(changes(block(1))).toEqual([change(4, 0, 'streak', 0)]);
    const atMin = block(0);
    expect(types(atMin[4])).toEqual(['block', 'resource-change', 'stun-start']);
    expect(after(atMin, 7)[0]?.streak).toBe(0);
  });
});

describe('the timed mode', () => {
  it('entered on tick E, it shows through tick E + frames − 1 and is back after E + frames', () => {
    for (const E of [0, 7]) {
      const ticks = trace(apart(), solo(press(A2, E)), E + FURY + 5);
      expect(ticks[E]!.events.slice(-2)).toEqual([
        { type: 'move-start', frame: E, player: 0, move: 'overhead' },
        change(E, 0, 'stance', 1),
      ]);
      const table = ticks.map((_, tick) => [stanceOf(ticks, tick), timerOf(ticks, tick)]);
      expect(table).toEqual([
        ...Array.from({ length: E }, () => [0, null]),
        ...Array.from({ length: FURY }, (_, k) => [1, FURY - k]),
        ...Array.from({ length: 5 }, () => [0, null]),
      ]);
      expect(changes(ticks)).toEqual([change(E, 0, 'stance', 1), change(E + FURY, 0, 'stance', 0)]);
      expect('stateTimers' in ticks[E + FURY]!.state.combat[0]).toBe(false);
    }
  });

  it('re-entered while it runs, the timer restarts and no event is emitted', () => {
    // The overhead (30 frames) on 0 and again on 40: fury until 40 + 90.
    const ticks = trace(
      apart(),
      solo((frame) => press(A2, 0)(frame) | press(A2, 40)(frame)),
      135,
    );
    expect([39, 40, 41].map((tick) => timerOf(ticks, tick))).toEqual([FURY - 39, FURY, FURY - 1]);
    expect(changes(ticks)).toEqual([change(0, 0, 'stance', 1), change(130, 0, 'stance', 0)]);
    expect([129, 130].map((tick) => stanceOf(ticks, tick))).toEqual([1, 0]);
  });

  it('hitstop: a hit with hitstop h during the mode ends it exactly h ticks later', () => {
    const h = OVERHEAD.hitboxes[0]!.boxes[0]!.hitstop;
    expect(h).toBe(5);
    // Far apart the overhead whiffs: no freeze.
    const whiff = trace(apart(), solo(press(A2)), FURY + h + 3);
    // 7000 apart it hits on tick 12, its first active frame: h frozen ticks follow.
    const hit = trace(mid(), solo(press(A2)), FURY + h + 3);
    expect(types(hit[12])).toContain('hit');
    expect(hit[12]!.state.combat[0].hitstop).toBe(h);
    const end = (ticks: readonly Tick[]) =>
      changes(ticks).flatMap((event) => (event.value === 0 ? [event.frame] : []));
    expect(end(whiff)).toEqual([FURY]);
    expect(end(hit)).toEqual([FURY + h]);
    expect([FURY - 1, FURY].map((tick) => stanceOf(whiff, tick))).toEqual([1, 0]);
    expect([FURY + h - 1, FURY + h].map((tick) => stanceOf(hit, tick))).toEqual([1, 0]);
    // The timer stands still on exactly the frozen ticks, 13..17.
    expect([12, 13, 17, 18].map((tick) => timerOf(hit, tick))).toEqual([
      FURY - 12,
      FURY - 12,
      FURY - 12,
      FURY - 13,
    ]);
  });
});

describe('event order', () => {
  it('phase 3: a timer expiry, then the move-start, then its onStart change, per player', () => {
    // Both overheads on 0 (fury until 90); both crouch on 89 and start the low on 90.
    const both = (frame: number): FrameInputs => {
      const input = press(A2)(frame) | crouching(A1, FURY)(frame);
      return [input, input];
    };
    const ticks = trace(apart(), both, FURY + 1);
    const combat = ticks[FURY]!.events.filter(
      (event) => event.type === 'state-change' || event.type === 'move-start',
    );
    expect(combat).toEqual([
      change(FURY, 0, 'stance', 0),
      { type: 'move-start', frame: FURY, player: 0, move: 'low' },
      change(FURY, 0, 'marked', 1),
      change(FURY, 1, 'stance', 0),
      { type: 'move-start', frame: FURY, player: 1, move: 'low' },
      change(FURY, 1, 'marked', 1),
    ]);
    const marked = { ...START, marked: 1 };
    expect(after(ticks, FURY)).toEqual([marked, marked]);
  });

  it('phase 6: in a trade the changes come last, player 0 first', () => {
    // Both lunges on 0: each hits the other on tick 4.
    const ticks = trace(mid(), (frame) => (frame === 0 ? [A4, A4] : [0, 0]), 6);
    expect(types(ticks[4])).toEqual([
      'hit',
      'hit',
      'resource-change',
      'resource-change',
      'move-end',
      'stun-start',
      'resource-change',
      'resource-change',
      'move-end',
      'stun-start',
      'combo',
      'combo',
      'state-change',
      'state-change',
    ]);
    expect(ticks[4]!.events.slice(-2)).toEqual([
      change(4, 0, 'streak', 1),
      change(4, 1, 'streak', 1),
    ]);
    const one = { ...START, streak: 1 };
    expect(after(ticks, 4)).toEqual([one, one]);
  });
});

describe('no implicit reset', () => {
  it('state survives an interrupted move, a knockdown, the wake-up and control returning', () => {
    // Player 1 (marked, streak 2) starts its overhead on 0: fury. Player 0's sweep on 1 hits it
    // in its startup on tick 7 and knocks it down.
    const start = withState(mid(), 1, { marked: 1, streak: 2 });
    const withOverhead = trace(start, (frame) => [crouching(A3, 1)(frame), press(A2)(frame)], 100);
    const events = withOverhead.flatMap((tick) => tick.events);
    expect(events).toContainEqual({
      type: 'move-end',
      frame: 7,
      player: 1,
      move: 'overhead',
      reason: 'interrupted',
    });
    const kinds = events.flatMap((e) =>
      e.type === 'stun-start' && e.player === 1 ? [e.kind] : [],
    );
    expect(kinds).toEqual(['down', 'wakeup']);
    const free = events.find((e) => e.type === 'stun-end' && e.player === 1)!.frame;
    // The sweep's hitstop (4) pushes the end of the fury back to tick 94.
    expect(free).toBeLessThan(FURY);
    const fury = { marked: 1, streak: 2, stance: 1 };
    withOverhead.forEach((tick, index) => {
      const expected = index < FURY + 4 ? fury : { ...fury, stance: 0 };
      expect(tick.state.combat[1].state, `tick ${index}`).toEqual(expected);
    });
    expect(changes(withOverhead)).toEqual([
      change(0, 1, 'stance', 1),
      change(FURY + 4, 1, 'stance', 0),
    ]);
  });

  it('state survives the move that set it ending, and a hitstun', () => {
    // Player 0's low on 1 completes on tick 17; player 1's lunge on 30 then hits player 0.
    const ticks = trace(mid(), (frame) => [crouching(A1, 1)(frame), press(A4, 30)(frame)], 70);
    const events = ticks.flatMap((tick) => tick.events);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'move-end', player: 0, move: 'low' }),
    );
    expect(events).toContainEqual({ type: 'stun-start', frame: 34, player: 0, kind: 'hitstun' });
    expect(events.some((e) => e.type === 'stun-end' && e.player === 0)).toBe(true);
    for (let tick = 1; tick < 70; tick++) {
      expect(after(ticks, tick)[0]?.marked, `tick ${tick}`).toBe(1);
    }
  });
});

/**
 * Player 0: the overhead on 0 (fury; it hits on 12), a fireball (quarter-circle forward + A3) on
 * 40..43 (it hits point blank), a lunge on 100, a low on 130 and a sweep on 220.
 * Player 1: a lunge on 102, the overhead on 150 (it starts on 154) and holds back on 165..180.
 */
const SESSION: InputProvider = (frame) => {
  const qcf = ({ 40: DOWN, 41: DOWN | RIGHT, 42: RIGHT, 43: RIGHT | A3 } as const)[frame] ?? 0;
  const p0 =
    press(A2, 0)(frame) |
    qcf |
    press(A4, 100)(frame) |
    crouching(A1, 130)(frame) |
    crouching(A3, 220)(frame);
  const p1 =
    press(A4, 102)(frame) | press(A2, 150)(frame) | (frame >= 165 && frame <= 180 ? RIGHT : 0);
  return [p0, p1];
};
const COUNT = 260;

describe('mirror symmetry, determinism and restore', () => {
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  type Fighter = SimulationState['combat'][number];
  /** `fighter` with its projectiles in flight mirrored. */
  const mirrorShots = (fighter: Fighter): Fighter =>
    fighter.projectiles
      ? {
          ...fighter,
          projectiles: fighter.projectiles.map((shot) => ({
            ...shot,
            x: WIDTH - shot.x,
            vx: 0 - shot.vx,
            facing: shot.facing === 1 ? -1 : 1,
          })),
        }
      : fighter;
  const mirrorState = (state: SimulationState): SimulationState => {
    const [p0, p1] = state.fighters;
    const [c0, c1] = state.combat;
    return {
      ...state,
      fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)],
      combat: [mirrorShots(c1), mirrorShots(c0)],
    };
  };
  /** A strike's contact mirrors to W − x or W − x − 1 by parity, so it is left out. */
  const mirrorOf = (event: SimulationEvent): SimulationEvent => {
    if (event.type === 'hit' || event.type === 'block') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
        contact: { x: 0, y: event.contact.y },
      };
    }
    if (event.type === 'combo' || event.type === 'combo-end' || event.type === 'throw') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (event.type === 'projectile-spawn') {
      return { ...event, player: swapPlayer(event.player), x: WIDTH - event.x };
    }
    if (!('player' in event)) throw new Error('free play has no match event');
    return { ...mirrorEvent(event), player: swapPlayer(event.player) };
  };
  const noContact = (event: SimulationEvent): SimulationEvent =>
    event.type === 'hit' || event.type === 'block'
      ? { ...event, contact: { x: 0, y: event.contact.y } }
      : event;
  const ticks = trace(mid(), SESSION, COUNT);

  it('covers every state and both players', () => {
    const seen = changes(ticks).map((e) => `${e.frame} P${e.player + 1} ${e.state} ${e.value}`);
    expect(seen).toEqual([
      '0 P1 stance 1',
      '95 P1 stance 0',
      '104 P1 streak 1',
      '130 P1 marked 1',
      '154 P2 stance 1',
      '220 P1 marked 0',
      '253 P2 stance 0',
    ]);
  });

  it('mirrors exactly with the players swapped', () => {
    const mirrored = trace(
      mirrorState(mid()),
      (frame) => {
        const [p0, p1] = mirrorInputs(SESSION(frame));
        return [p1, p0];
      },
      COUNT,
    );
    ticks.forEach((tick, i) => {
      const { fighters, combat } = mirrorState(tick.state);
      expect(mirrored[i]!.state.fighters, `tick ${i}`).toEqual(fighters);
      expect(mirrored[i]!.state.combat, `tick ${i}`).toEqual(combat);
      expect(sorted(mirrored[i]!.events.map(noContact)), `tick ${i}`).toEqual(
        sorted(tick.events.map(mirrorOf)),
      );
    });
  });

  // A second full trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    () => {
      expect(trace(mid(), SESSION, COUNT).map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      let state = mid();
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

  // An 80-tick trace, then a serialize, validated restore and step on every tick of it: longer
  // than Vitest's 5 s default on a loaded runner.
  it(
    'with a projectile in flight during a timed mode, restores to the same text',
    { timeout: 60_000 },
    () => {
      // Far apart: the overhead on 0 whiffs, and the fireball of 40..43 flies from tick 55.
      const script = solo(
        (frame) =>
          press(A2)(frame) |
          (({ 40: DOWN, 41: DOWN | RIGHT, 42: RIGHT, 43: RIGHT | A3 } as const)[frame] ?? 0),
      );
      const flight = trace(apart(), script, 80);
      // Every optional key of the slice entry at once, in the order a parse gives.
      expect(
        flight.filter(({ state: { combat } }) => combat[0].projectiles && combat[0].stateTimers)
          .length,
      ).toBeGreaterThan(20);
      let state = apart();
      flight.forEach((tick, i) => {
        const restored = deserializeState(serializeState(state));
        expect(serializeState(restored), `tick ${i}`).toBe(serializeState(state));
        const result = step(restored, script(state.frame));
        expect(serializeState(result.state), `tick ${i}`).toBe(serializeState(tick.state));
        state = tick.state;
      });
    },
  );

  it('restored in the middle of a timed mode, the rest of the run is the live one', () => {
    const at = 30;
    expect(ticks[at - 1]!.state.combat[0].stateTimers).toBeDefined();
    let state = deserializeState(serializeState(ticks[at - 1]!.state));
    for (let i = at; i < COUNT; i++) {
      const result = step(state, SESSION(state.frame));
      state = result.state;
      expect(serializeState(state), `tick ${i}`).toBe(serializeState(ticks[i]!.state));
      expect(result.events, `tick ${i}`).toEqual(ticks[i]!.events);
    }
  });
});
