// Air blocking through `step` (ticket 0325): the rule switch off and on, the air blockstun
// frame table, a second block inside it, the wall (air blockstun is not `pushed`), landing
// inside it, an air-unblockable move and the state round trip. The pure rules:
// packages/combat/tests/air-block.test.ts.
import {
  LANDING_RECOVERY,
  type CombatAction,
  type FighterCombatData,
} from '@mortal-doctrine/combat';
import {
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import type { FighterState } from '@mortal-doctrine/movement';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(MOVE_SET_SUPER, MOVE_SET_SPECIAL, MOVE_SET_HEAVY, MOVE_SET_OVERHEAD);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, A2, A3 } = InputBit;
const WIDTH = 96_000;
/** Player 0, the attacker, faces right from here; player 1's back is RIGHT. */
const X0 = 40_000;
const AIR_BLOCK: FighterCombatData = { ...FIGHTER, airBlock: true };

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

/**
 * Player 0 at `x0`; player 1 `distance` to its right, in the air at height `y` with no velocity
 * (it falls 100 faster every tick) and `data` as its combat data.
 */
function falling(
  y: number,
  data: FighterCombatData = AIR_BLOCK,
  {
    x0 = X0,
    distance = 6000,
    action,
  }: { x0?: number; distance?: number; action?: CombatAction } = {},
): SimulationState {
  const initial = createInitialState({
    commands: COMMANDS,
    combat: [FIGHTER, data],
  });
  const [a, b] = initial.fighters;
  const airborne: FighterState = { ...b, x: x0 + distance, y, grounded: false };
  const [c0, c1] = initial.combat;
  return {
    ...initial,
    fighters: [{ ...a, x: x0 }, airborne],
    combat: [c0, action ? { ...c1, action } : c1],
  };
}

/** Player 0 presses `button` on frame 0; player 1 holds `held`. */
const attack =
  (button: number, held: number): InputProvider =>
  (frame) => [frame === 0 ? button : 0, held];

const names = (events: readonly SimulationEvent[]) =>
  events.flatMap((event) => {
    if (event.type === 'command' || event.type === 'move-start') return [];
    if (event.type === 'hit' || event.type === 'block') return [`${event.type} ${event.damage}`];
    if (event.type === 'combo' || event.type === 'combo-end') return [event.type];
    if (event.type === 'throw') return [event.type];
    const detail = 'reason' in event ? ` ${event.reason}` : 'kind' in event ? ` ${event.kind}` : '';
    if (!('player' in event)) throw new Error('free play has no match event');
    return [`${event.type} P${event.player + 1}${detail}`];
  });
const stun = (state: SimulationState) => {
  const { action } = state.combat[1];
  if (action.kind !== 'stun') return action.kind;
  return `${action.stun} ${action.frames}`;
};
const tickAt = (ticks: readonly Tick[], index: number): Tick => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick;
};
/** Per tick: index, hitstop, player 1's action, `vx`, `y`, health and the events. */
const table = (ticks: readonly Tick[]) =>
  ticks.map(({ state, events }, tick) => [
    tick,
    state.combat[0].hitstop,
    stun(state),
    state.fighters[1].vx,
    state.fighters[1].y,
    state.combat[1].health,
    names(events).join(', '),
  ]);

// The heavy (A3): 4 startup, a `mid` box 3000..10000 in front and 6000..9000 up, hitstop 5,
// blockstun 10, block pushback 600, chip 5, damage 70. It connects on tick H = 4; the hitstop
// freezes ticks 5..9, so the first unfrozen tick is U = 10.

describe('the rule switch', () => {
  it('off: an airborne defender holding back is hit as before', () => {
    const ticks = trace(falling(8000, FIGHTER), attack(A3, RIGHT), 5);
    const hit = tickAt(ticks, 4);
    expect(names(hit.events)).toEqual([
      'hit 70',
      'resource-change P2',
      'stun-start P2 air',
      'combo',
    ]);
    expect(hit.state.combat[1]).toMatchObject({
      action: { kind: 'stun', stun: 'air', frames: 0, velocity: { vx: 400, vy: 900 } },
      health: 930,
    });
  });

  it('on, without back: hit; on, with back and forward together: hit', () => {
    for (const held of [0, InputBit.LEFT | RIGHT]) {
      const ticks = trace(falling(8000), attack(A3, held), 5);
      expect(names(tickAt(ticks, 4).events)).toEqual([
        'hit 70',
        'resource-change P2',
        'stun-start P2 air',
        'combo',
      ]);
    }
  });
});

describe('air blockstun', () => {
  it('blocks, takes chip, is pushed back once and ends after `blockstun` unfrozen ticks', () => {
    const ticks = trace(falling(8000), attack(A3, RIGHT), 22);
    expect(table(ticks).slice(3)).toEqual([
      [3, 0, 'neutral', 0, 7000, 1000, ''],
      [4, 5, 'air-blockstun 10', 0, 6500, 995, 'block 5, stun-start P2 air-blockstun'],
      [5, 4, 'air-blockstun 10', 0, 6500, 995, ''],
      [6, 3, 'air-blockstun 10', 0, 6500, 995, ''],
      [7, 2, 'air-blockstun 10', 0, 6500, 995, ''],
      [8, 1, 'air-blockstun 10', 0, 6500, 995, ''],
      [9, 0, 'air-blockstun 10', 0, 6500, 995, ''],
      // U: the block pushback, away from the attacker, with vy 0; gravity resumes after it.
      [10, 0, 'air-blockstun 9', 600, 6500, 995, ''],
      [11, 0, 'air-blockstun 8', 600, 6400, 995, ''],
      [12, 0, 'air-blockstun 7', 600, 6200, 995, ''],
      [13, 0, 'air-blockstun 6', 600, 5900, 995, ''],
      [14, 0, 'air-blockstun 5', 600, 5500, 995, ''],
      [15, 0, 'air-blockstun 4', 600, 5000, 995, ''],
      [16, 0, 'air-blockstun 3', 600, 4400, 995, ''],
      [17, 0, 'air-blockstun 2', 600, 3700, 995, ''],
      [18, 0, 'air-blockstun 1', 600, 2900, 995, ''],
      [19, 0, 'air-blockstun 0', 600, 2000, 995, ''],
      // U + blockstun: neutral again, still in the air.
      [20, 0, 'neutral', 600, 1000, 995, 'stun-end P2'],
      [21, 0, 'neutral', 600, 0, 995, 'land P2'],
    ]);
    expect(tickAt(ticks, 4).events).toContainEqual({
      type: 'block',
      frame: 4,
      attacker: 0,
      defender: 1,
      move: 'heavy',
      damage: 5,
      contact: { x: X0 + 6000, y: 8750 },
    });
    expect(tickAt(ticks, 4).state.combat[1].action).toEqual({
      kind: 'stun',
      stun: 'air-blockstun',
      frames: 10,
      velocity: { vx: 600, vy: 0 },
    });
    expect(tickAt(ticks, 20).state.fighters[1].grounded).toBe(false);
    // No combo: a block is not a hit.
    expect(ticks.every(({ state }) => state.combat[0].combo === null)).toBe(true);
    // The attacker never moves, and its move records the blocked group.
    expect(ticks.every(({ state }) => state.fighters[0].x === X0)).toBe(true);
    expect(tickAt(ticks, 4).state.combat[0].action).toMatchObject({ connected: [0], blocked: [0] });
  });

  it('blocks a second hit while it lasts, but an `air` stun cannot block', () => {
    const blocking: CombatAction = {
      kind: 'stun',
      stun: 'air-blockstun',
      frames: 10,
      velocity: null,
    };
    const again = trace(falling(8000, AIR_BLOCK, { action: blocking }), attack(A3, RIGHT), 5);
    expect(stun(tickAt(again, 3).state)).toBe('air-blockstun 6');
    expect(names(tickAt(again, 4).events)).toEqual(['block 5', 'stun-start P2 air-blockstun']);
    expect(stun(tickAt(again, 4).state)).toBe('air-blockstun 10');

    const hurt: CombatAction = { kind: 'stun', stun: 'air', frames: 0, velocity: null };
    const juggled = trace(falling(8000, AIR_BLOCK, { action: hurt }), attack(A3, RIGHT), 5);
    expect(names(tickAt(juggled, 4).events)).toEqual([
      'hit 70',
      'resource-change P2',
      'stun-start P2 air',
      'combo',
    ]);
  });

  it('is not pushed: at the wall the defender is clamped and the attacker does not move', () => {
    // The airborne pushbox is 4000 wide: the right wall holds x at 94000.
    const wall = WIDTH - 2000;
    const cornered = { x0: wall - 6000, distance: 6000 };
    const blocked = trace(falling(8000, AIR_BLOCK, cornered), attack(A3, RIGHT), 12);
    const unblocked = trace(falling(8000, AIR_BLOCK, cornered), attack(A3, 0), 12);
    expect(names(tickAt(blocked, 4).events)).toEqual(['block 5', 'stun-start P2 air-blockstun']);
    expect(names(tickAt(unblocked, 4).events)).toEqual([
      'hit 70',
      'resource-change P2',
      'stun-start P2 air',
      'combo',
    ]);
    // U = 10, the pushback tick: the wall takes the defender's 600 and drops its vx.
    expect(tickAt(blocked, 10).state.fighters[1]).toMatchObject({ x: wall, vx: 0 });
    expect(tickAt(blocked, 10).state.fighters[0].x).toBe(wall - 6000);
    expect(tickAt(blocked, 10).state.fighters[0].x).toBe(tickAt(unblocked, 10).state.fighters[0].x);
    expect(tickAt(blocked, 11).state.fighters[0].x).toBe(wall - 6000);
  });
});

describe('landing in air blockstun', () => {
  it('becomes landing recovery on the landing tick, tick by tick', () => {
    // 4000 up: 2500 on the block tick, so the fall after U lasts 7 ticks (100 + … + 700).
    const ticks = trace(falling(4000), attack(A3, RIGHT), 26);
    expect(LANDING_RECOVERY).toBe(6);
    expect(table(ticks).slice(4, 5)).toEqual([
      [4, 5, 'air-blockstun 10', 0, 2500, 995, 'block 5, stun-start P2 air-blockstun'],
    ]);
    expect(table(ticks).slice(10)).toEqual([
      [10, 0, 'air-blockstun 9', 600, 2500, 995, ''],
      [11, 0, 'air-blockstun 8', 600, 2400, 995, ''],
      [12, 0, 'air-blockstun 7', 600, 2200, 995, ''],
      [13, 0, 'air-blockstun 6', 600, 1900, 995, ''],
      [14, 0, 'air-blockstun 5', 600, 1500, 995, ''],
      [15, 0, 'air-blockstun 4', 600, 1000, 995, ''],
      [16, 0, 'air-blockstun 3', 600, 400, 995, ''],
      // Movement lands it (phase 4), then phase 5 starts the landing recovery.
      [17, 0, 'landing 6', 600, 0, 995, 'land P2, stun-start P2 landing'],
      [18, 0, 'landing 5', 200, 0, 995, ''],
      [19, 0, 'landing 4', 0, 0, 995, ''],
      [20, 0, 'landing 3', 0, 0, 995, ''],
      [21, 0, 'landing 2', 0, 0, 995, ''],
      [22, 0, 'landing 1', 0, 0, 995, ''],
      [23, 0, 'landing 0', 0, 0, 995, ''],
      // Landing tick + LANDING_RECOVERY + 1: control returns (and the held back walks).
      [24, 0, 'neutral', 400, 0, 995, 'move-end P1 completed, stun-end P2'],
      [25, 0, 'neutral', 400, 0, 995, ''],
    ]);
  });
});

describe('an air-unblockable move', () => {
  it('hits an airborne defender holding back, with air blocking on', () => {
    // The overhead (A2): `airUnblockable`, active from move frame 12, 5500..10500 in front and
    // 7500..12500 up. From 14000 the defender has fallen to 4900 by then.
    const ticks = trace(falling(14_000, AIR_BLOCK, { distance: 8000 }), attack(A2, RIGHT), 13);
    const hit = tickAt(ticks, 12);
    expect(hit.state.fighters[1]).toMatchObject({ y: 4900, grounded: false });
    expect(names(hit.events)).toEqual([
      'hit 80',
      'resource-change P2',
      'stun-start P2 air',
      'combo',
    ]);
    expect(hit.state.combat[1].health).toBe(920);
  });
});

describe('state', () => {
  it('round-trips air blockstun, pending velocity included', () => {
    const ticks = trace(falling(8000), attack(A3, RIGHT), 12);
    for (const { state } of ticks) {
      const json = serializeState(state);
      expect(deserializeState(json)).toEqual(state);
      expect(serializeState(deserializeState(json))).toBe(json);
    }
    expect(stun(tickAt(ticks, 4).state)).toBe('air-blockstun 10');
  });
});
