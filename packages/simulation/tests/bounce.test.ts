// Wall and ground bounces through `step` with the fixture move set (ticket 0324): the wall bounce
// away from the corner and at it, a follow-up air hit, the ground bounce and both surfaces in one
// combo, the juggle limit, the phase-5 event order, the state round trip and version 10, mirror
// symmetry, and determinism with restore on every tick. The pure rules and the schema are in
// packages/combat/tests/bounce.test.ts.
import type { FighterCombatData } from '@mortal-doctrine/combat';
import {
  MOVE_SET_GROUND_BOUNCE,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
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
  SCHEMA_VERSION,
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
  MOVE_SET_OVERHEAD,
  MOVE_SET_WALL_BOUNCE,
  MOVE_SET_GROUND_BOUNCE,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { DOWN, A2, A3, A4, A6 } = InputBit;
const WIDTH = 96_000;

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

/** Player 0 at `x0` and player 1 at `x1`, standing. */
function at(x0: number, x1: number, options: InitialStateOptions = OPTIONS): SimulationState {
  const initial = createInitialState(options);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0 },
      { ...p1, x: x1 },
    ],
  };
}
/** 12000 from the right wall: the wall bounce's launch carries player 1 to it in the air. */
const OPEN = () => at(75_000, 82_000);
/** Player 1 against the right wall. */
const CORNER = () => at(86_000, 93_000);
/** Mid-screen. */
const MID = () => at(40_000, 47_000);

/**
 * Player 0 crouches on 0 and presses down + `button` on 1, then `more` decides. The wall bounce
 * (A4) hits on tick 8 with 6 frames of hitstop (ticks 9..14 frozen), the ground bounce (A6) on
 * tick 9 with 5 (ticks 10..14 frozen).
 */
const crouchPress =
  (button: number, more: (frame: number) => number = () => 0): InputProvider =>
  (frame) => [frame === 1 ? DOWN | button : frame < 3 ? DOWN : more(frame), 0];

/** `type` (with `kind` / `surface` and `P<n>`) of the events of one tick, commands left out. */
const labels = (events: readonly SimulationEvent[]) =>
  events
    .filter((event) => event.type !== 'command')
    .map((event) => {
      const detail =
        'kind' in event ? ` ${event.kind}` : 'surface' in event ? ` ${event.surface}` : '';
      const who = 'player' in event ? ` P${event.player + 1}` : '';
      return `${event.type}${detail}${who}`;
    });
/** Every tick with a `bounce`, `hit`, `combo-end` or player 2 `stun-start`, as its labels. */
const timeline = (ticks: readonly Tick[]) =>
  ticks.flatMap((tick, frame) => {
    const shown = labels(tick.events).filter(
      (label) => /^(bounce|hit|combo-end)/.test(label) || /^stun-start .* P2$/.test(label),
    );
    return shown.length ? [`${frame}: ${shown.join(', ')}`] : [];
  });
const p1 = (tick: Tick | undefined) => tick!.state.fighters[1];
const comboOf = (tick: Tick | undefined) => tick!.state.combat[0].combo;

describe('wall bounce away from the corner', () => {
  it('flies to the wall, rebounds away with the authored velocity and ends down, then up', () => {
    const ticks = trace(OPEN(), crouchPress(A4), 80);
    expect(timeline(ticks)).toEqual([
      '8: hit, stun-start falling P2',
      '26: bounce wall P2',
      '55: stun-start down P2, combo-end',
      '76: stun-start wakeup P2',
    ]);
    // The contact tick: at the wall, `wall-contact` (movement) then `bounce` (phase 5).
    expect(labels(ticks[26]!.events)).toEqual(['wall-contact P2', 'bounce wall P2']);
    expect(p1(ticks[25]).x).toBe(93_000);
    expect(p1(ticks[26]).x).toBe(94_000);
    expect(ticks[26]!.state.combat[1].action).toMatchObject({ stun: 'falling', down: 20 });
    expect(ticks[26]!.state.combat[1].action).not.toHaveProperty('bounce');
    expect(comboOf(ticks[26])).toEqual({
      hits: 1,
      damage: 50,
      airHits: 0,
      bounces: { wall: 1, ground: 0 },
    });
    // The next tick it leaves the wall at the bounce's 700 back and 1300 up.
    expect(p1(ticks[27])).toMatchObject({ x: 93_300, vx: -700, vy: 1300, grounded: false });
    // Landing ends the combo: `land`, `stun-start down` and `combo-end` on one tick.
    expect(labels(ticks[55]!.events)).toEqual(['land P2', 'stun-start down P2', 'combo-end']);
  });

  it('can be hit again in the air: a ground bounce follows (both surfaces in one combo)', () => {
    // Player 0 holds down from 31 and presses down + A6 on 41: the ground bounce hits on 49.
    const more = (frame: number) =>
      frame === 41 ? DOWN | A6 : frame > 30 && frame < 71 ? DOWN : 0;
    const ticks = trace(OPEN(), crouchPress(A4, more), 130);
    expect(timeline(ticks)).toEqual([
      '8: hit, stun-start falling P2',
      '26: bounce wall P2',
      '49: hit, stun-start falling P2',
      '80: bounce ground P2',
      '105: stun-start down P2, combo-end',
      '122: stun-start wakeup P2',
    ]);
    expect(comboOf(ticks[49])).toEqual({
      hits: 2,
      damage: 105,
      airHits: 1,
      bounces: { wall: 1, ground: 0 },
    });
    expect(comboOf(ticks[80])).toEqual({
      hits: 2,
      damage: 105,
      airHits: 1,
      bounces: { wall: 1, ground: 1 },
    });
  });
});

describe('wall bounce at the corner', () => {
  it('rebounds on the first unfrozen tick after the hit and ends down, then up', () => {
    const ticks = trace(CORNER(), crouchPress(A4), 70);
    expect(timeline(ticks)).toEqual([
      '8: hit, stun-start falling P2',
      '15: bounce wall P2',
      '43: stun-start down P2, combo-end',
      '64: stun-start wakeup P2',
    ]);
    // Still against the wall (no new `wall-contact`); the launch moved it nowhere but up.
    expect(labels(ticks[15]!.events)).toEqual(['bounce wall P2']);
    expect(p1(ticks[15])).toMatchObject({ x: 94_000, y: 700 });
    expect(p1(ticks[16])).toMatchObject({ x: 93_300, vx: -700, vy: 1300 });
    // Only once: from the wall it never rebounds again.
    expect(ticks.flatMap((tick) => tick.events.filter((e) => e.type === 'bounce'))).toHaveLength(1);
  });

  it('can be hit again in the air', () => {
    // Player 0's heavy on 38 meets player 1 on its way down from the rebound.
    const ticks = trace(
      CORNER(),
      crouchPress(A4, (f) => (f === 38 ? A3 : 0)),
      50,
    );
    expect(timeline(ticks)).toEqual([
      '8: hit, stun-start falling P2',
      '15: bounce wall P2',
      '42: hit, stun-start air P2',
    ]);
    expect(comboOf(ticks[42])).toMatchObject({ hits: 2, airHits: 1 });
  });
});

describe('ground bounce', () => {
  it('lands into a rebound: `land` and `bounce`, no landing stun, no `combo-end`', () => {
    const ticks = trace(MID(), crouchPress(A6), 85);
    expect(timeline(ticks)).toEqual([
      '9: hit, stun-start falling P2',
      '35: bounce ground P2',
      '60: stun-start down P2, combo-end',
      '77: stun-start wakeup P2',
    ]);
    expect(labels(ticks[35]!.events)).toEqual(['land P2', 'bounce ground P2']);
    expect(p1(ticks[35])).toMatchObject({ y: 0, grounded: true });
    expect(ticks[35]!.state.combat[1].action).toMatchObject({ stun: 'falling', down: 16 });
    // It leaves the ground on the next tick, the combo still live.
    expect(p1(ticks[36])).toMatchObject({ y: 1200, grounded: false, vy: 1200 });
    expect(comboOf(ticks[36])).toEqual({
      hits: 1,
      damage: 55,
      airHits: 0,
      bounces: { wall: 0, ground: 1 },
    });
  });

  it('keeps the combo live: a follow-up hit counts', () => {
    const ticks = trace(
      MID(),
      crouchPress(A6, (f) => (f === 37 ? A3 : 0)),
      45,
    );
    expect(timeline(ticks)).toEqual([
      '9: hit, stun-start falling P2',
      '35: bounce ground P2',
      '41: hit, stun-start air P2',
    ]);
    expect(comboOf(ticks[41])).toMatchObject({ hits: 2, airHits: 1 });
  });
});

describe('juggle limit', () => {
  /** The wall bounce, the ground bounce on 41, and an overhead on 69 after the ground bounce. */
  const more = (frame: number) =>
    frame === 41 ? DOWN | A6 : frame > 30 && frame < 68 ? DOWN : frame === 69 ? A2 : 0;
  it('the rebounding defender is hit again while the combo has air hits left', () => {
    const ticks = trace(OPEN(), crouchPress(A4, more), 90);
    expect(timeline(ticks).slice(3)).toEqual([
      '80: bounce ground P2',
      '86: hit, stun-start air P2',
    ]);
  });

  it('with `maxAirHits` reached it still rebounds, is not hit again and lands into down', () => {
    const limited: FighterCombatData = { ...FIGHTER, maxAirHits: 1 };
    const state = at(75_000, 82_000, { ...OPTIONS, combat: [limited, FIGHTER] });
    const ticks = trace(state, crouchPress(A4, more), 110);
    expect(timeline(ticks)).toEqual([
      '8: hit, stun-start falling P2',
      '26: bounce wall P2',
      '49: hit, stun-start falling P2',
      '80: bounce ground P2',
      '105: stun-start down P2, combo-end',
    ]);
  });
});

describe('state', () => {
  const ticks = trace(OPEN(), crouchPress(A4), 40);

  it('round-trips a pending rebound and bounce counts, at version 10', () => {
    const pending = ticks[20]!.state;
    expect(pending.combat[1].action).toMatchObject({ bounce: { surface: 'wall' } });
    const counted = ticks[30]!.state;
    expect(counted.combat[0].combo?.bounces).toEqual({ wall: 1, ground: 0 });
    for (const state of [pending, counted]) {
      const json = serializeState(state);
      expect(JSON.parse(json)).toMatchObject({ schemaVersion: 10 });
      expect(deserializeState(json)).toEqual(state);
      expect(serializeState(deserializeState(json))).toBe(json);
    }
  });

  it('rejects a pending rebound on another stun kind, with its path', () => {
    const { state } = ticks[20]!;
    const [c0, c1] = state.combat;
    const action = { ...c1.action, stun: 'hitstun', frames: 3 };
    const json = serializeState({
      ...state,
      combat: [c0, { ...c1, action }],
    } as unknown as SimulationState);
    expect(() => deserializeState(json)).toThrow('state.combat.1.action.bounce');
  });

  it('rejects a version-4 envelope, naming the found and supported versions', () => {
    expect(SCHEMA_VERSION).toBe(10);
    expect(() =>
      deserializeState(JSON.stringify({ schemaVersion: 4, state: ticks[20]!.state })),
    ).toThrow('Unsupported simulation state schemaVersion 4; supported: 10');
  });
});

describe('mirror symmetry, determinism and restore', () => {
  /** The open-space session: wall bounce, ground bounce on 41, down and wake-up. */
  const SESSION = crouchPress(A4, (frame) =>
    frame === 41 ? DOWN | A6 : frame > 30 && frame < 71 ? DOWN : 0,
  );
  const COUNT = 130;
  const ticks = trace(OPEN(), SESSION, COUNT);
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

  it('mirrors exactly with the players swapped: the rebound leaves the left wall', () => {
    const mirrored = trace(
      mirrorState(OPEN()),
      (frame) => {
        const [p0, p1] = mirrorInputs(SESSION(frame));
        return [p1, p0];
      },
      COUNT,
    );
    expect(p1(ticks[27]).vx).toBe(-700);
    expect(mirrored[27]!.state.fighters[0].vx).toBe(700);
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
      expect(trace(OPEN(), SESSION, COUNT).map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      let state = OPEN();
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
