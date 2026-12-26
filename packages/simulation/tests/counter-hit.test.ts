// Counter-hits through `step` with the fixture move set (ticket 0324): the wall bounce's counter
// bonus on a defender in its overhead's startup, a light beating a throw in its startup, no flag
// on a neutral defender, a trade, mirror symmetry, and determinism with restore on every tick.
// The pure rules and the schema are in packages/combat/tests/counter-hit.test.ts.
import {
  CHAIN_LIGHT,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  MOVE_SET_WALL_BOUNCE,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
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
import { sorted } from './sorted-events';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
  MOVE_SET_THROW,
  MOVE_SET_WALL_BOUNCE,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { DOWN, RIGHT, A1, A2, A4, A5 } = InputBit;
const WIDTH = 96_000;

const OPTIONS = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

const WALL_BOUNCE = FIGHTER.moves.find(({ id }) => id === 'wall-bounce')!;
const WALL_BOX = WALL_BOUNCE.hitboxes[0]!.boxes[0]!;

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

/** Mid-screen, player 0 at 40000 and player 1 7000 in front of it. */
function mid(): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: 40_000 },
      { ...p1, x: 47_000 },
    ],
  };
}

const hitsOf = (ticks: readonly Tick[]) =>
  ticks.flatMap(({ events }) => events.filter((event) => event.type === 'hit'));

/**
 * Player 0 crouches on 0 and presses the wall bounce (down + A4) on 1: it hits on tick 8. Player 1
 * presses its overhead (A2, 12 frames of startup) on `press` (or nothing).
 */
const wallBounceInto =
  (press: number | null): InputProvider =>
  (frame) => [frame === 1 ? DOWN | A4 : frame < 3 ? DOWN : 0, frame === press ? A2 : 0];
const HIT = 1 + WALL_BOUNCE.startup;

describe('counter-hit', () => {
  it('the wall bounce on a defender in its startup: `counter`, its bonus damage and hitstop', () => {
    const ticks = trace(mid(), wallBounceInto(0), HIT + 1);
    expect(ticks[HIT]!.state.combat[1].action).toMatchObject({ kind: 'stun', stun: 'falling' });
    expect(hitsOf(ticks)).toEqual([
      expect.objectContaining({
        frame: HIT,
        attacker: 0,
        move: 'wall-bounce',
        damage: WALL_BOX.counter!.damage,
        counter: true,
      }),
    ]);
    // The overhead was on its move frame 8, in its startup, and was interrupted.
    expect(ticks[HIT - 1]!.state.combat[1].action).toMatchObject({ move: 'overhead', frame: 7 });
    const events = ticks[HIT]!.events.map((event) => event.type);
    expect(events).toEqual(['hit', 'resource-change', 'move-end', 'stun-start', 'combo']);
    const { combat } = ticks[HIT]!.state;
    expect(combat[1].health).toBe(1000 - 80);
    expect(combat[0].combo).toEqual({ hits: 1, damage: 80, airHits: 0 });
    expect(combat.map((fighter) => fighter.hitstop)).toEqual([10, 10]);
  });

  it('the same hit on a neutral defender: no flag, the hitbox’s own damage and hitstop', () => {
    const ticks = trace(mid(), wallBounceInto(null), HIT + 1);
    const [hit] = hitsOf(ticks);
    expect(hit).toMatchObject({ damage: WALL_BOX.damage });
    expect(hit).not.toHaveProperty('counter');
    expect(ticks[HIT]!.state.combat[0].hitstop).toBe(WALL_BOX.hitstop);
  });

  it('a light beats a throw in its startup as a counter-hit; the throw never connects', () => {
    // Player 0's light on 0 hits on 3; player 1's throw on 1 is on its move frame 2 (startup).
    const ticks = trace(mid(), (frame) => [frame === 0 ? A1 : 0, frame === 1 ? A5 : 0], 6);
    expect(hitsOf(ticks)).toEqual([
      expect.objectContaining({ frame: 3, attacker: 0, move: 'light', counter: true }),
    ]);
    expect(ticks.flatMap(({ events }) => events.filter((e) => e.type === 'throw'))).toEqual([]);
    expect(ticks[3]!.events.map((event) => event.type)).toContain('move-end');
  });

  it('a trade in active frames: both `hit` events are counter-hits', () => {
    // Both lights on 0: each hits the other on its first active frame, tick 3.
    const ticks = trace(mid(), (frame) => (frame === 0 ? [A1, A1] : [0, 0]), 4);
    expect(hitsOf(ticks).map((event) => [event.attacker, event.counter])).toEqual([
      [0, true],
      [1, true],
    ]);
  });
});

describe('mirror symmetry, determinism and restore', () => {
  /**
   * The wall bounce's counter-hit; once both are free player 0 walks in (70..109, to 6800
   * apart) and its light on 120 beats player 1's throw on 121.
   */
  const SESSION: InputProvider = (frame) => {
    const [p0, p1] = wallBounceInto(0)(frame);
    const walk = frame >= 70 && frame < 110 ? RIGHT : 0;
    return [p0 | walk | (frame === 120 ? A1 : 0), p1 | (frame === 121 ? A5 : 0)];
  };
  const COUNT = 130;
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  const mirrorState = (state: SimulationState): SimulationState => {
    const [p0, p1] = state.fighters;
    const [c0, c1] = state.combat;
    return {
      ...state,
      fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)],
      combat: [c1, c0],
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
    if (!('player' in event)) throw new Error('free play has no match event');
    return { ...mirrorEvent(event), player: swapPlayer(event.player) };
  };
  const noContact = (event: SimulationEvent): SimulationEvent =>
    event.type === 'hit' || event.type === 'block'
      ? { ...event, contact: { x: 0, y: event.contact.y } }
      : event;
  const ticks = trace(mid(), SESSION, COUNT);

  it('covers both counter-hits', () => {
    expect(hitsOf(ticks).map((event) => [event.frame, event.move, event.counter])).toEqual([
      [HIT, 'wall-bounce', true],
      [123, 'light', true],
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
});
