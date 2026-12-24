// Hit reactions through `step`: hitstop and hitstun frame tables, frame advantage, pushback
// mid-screen and in both corners, air hits, interrupts, mirror symmetry, determinism, restore and
// validation. The pure phases are tested in packages/combat/tests/reactions.test.ts.
import {
  LANDING_RECOVERY,
  moveFrames,
  type BlockEvent,
  type HitEvent,
  type Move,
} from '@mortal-doctrine/combat';
import {
  combatBrawlScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  FLICK,
  JAB,
  TWO_HIT,
} from '@mortal-doctrine/combat/testing';
import {
  mirrorEvent,
  mirrorFighter,
  mirrorInputs,
  RAMPED_MOVEMENT_PARAMETERS,
} from '@mortal-doctrine/movement/testing';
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

const { LEFT, RIGHT, UP, A1, A2, A3 } = InputBit;

const OPTIONS = {
  commands: FIXTURE_COMMANDS,
  combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
} satisfies InitialStateOptions;
const WIDTH = 96_000;
/** Standing pushboxes are 6000 wide: the walls hold x in 3000..93000. */
const LEFT_WALL = 3000;
const RIGHT_WALL = WIDTH - 3000;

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

/** The default start with player 0 at `x0` and player 1 at `x1`, facing each other. */
function at(x0: number, x1: number, options: InitialStateOptions = OPTIONS): SimulationState {
  const initial = createInitialState(options);
  const [p0, p1] = initial.fighters;
  const facing = x0 < x1 ? 1 : -1;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0, facing },
      { ...p1, x: x1, facing: facing === 1 ? -1 : 1 },
    ],
  };
}

/** A script from a sparse table: `[frame, player 0, player 1]`, neutral elsewhere. */
const script =
  (...rows: [frame: number, p0: number, p1: number][]): InputProvider =>
  (frame) => {
    const row = rows.find(([f]) => f === frame);
    return row ? [row[1], row[2]] : [0, 0];
  };

const ofType = <T extends SimulationEvent['type']>(events: readonly SimulationEvent[], type: T) =>
  events.filter((event): event is Extract<SimulationEvent, { type: T }> => event.type === type);
/** Every event but `command`, as short text: `hit P1>P2`, `stun-start P2 hitstun`, … */
const names = (events: readonly SimulationEvent[]) =>
  events.flatMap((event) => {
    if (event.type === 'command') return [];
    if (event.type === 'hit' || event.type === 'block') {
      return [`${event.type} P${event.attacker + 1}>P${event.defender + 1}`];
    }
    if (event.type === 'combo' || event.type === 'combo-end') {
      return [`${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`];
    }
    if (event.type === 'throw') return [event.type];
    const detail = 'reason' in event ? ` ${event.reason}` : 'kind' in event ? ` ${event.kind}` : '';
    if (!('player' in event)) throw new Error('free play has no match event');
    return [`${event.type} P${event.player + 1}${detail}`];
  });
/** The action as short text: `neutral`, `jab 3`, `hitstun 8`, `air`, `landing 6`. */
const action = (state: SimulationState, player: 0 | 1) => {
  const current = state.combat[player].action;
  if (current.kind === 'neutral') return 'neutral';
  if (current.kind === 'move') return `${current.move} ${current.frame}`;
  if (current.kind === 'throw') return `throw ${current.move} ${current.frame}`;
  return current.stun === 'air' ? 'air' : `${current.stun} ${current.frames}`;
};
const stateAt = (ticks: readonly Tick[], index: number): SimulationState => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick.state;
};

describe('hitstop', () => {
  // Ramped parameters (friction 45) and a moving attacker, so that every unfrozen tick changes
  // both fighters: player 0 slides in with vx 300 and jabs on frame 0; the jab (hitstop 3,
  // hitstun 8, pushback 1000) hits on tick H = 3.
  const start = (() => {
    const state = at(40_000, 48_000, {
      ...OPTIONS,
      movement: [RAMPED_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS],
    });
    const [p0, p1] = state.fighters;
    return { ...state, fighters: [{ ...p0, vx: 300 }, p1] } as SimulationState;
  })();
  // Both press buttons during the hitstop: player 1 punches on frame 5, player 0 kicks on 6.
  const inputs = script([0, A1, 0], [5, 0, A1], [6, A2, UP | LEFT]);
  type Row = [
    tick: number,
    hitstop: number,
    p0: [x: number, y: number, vx: number, vy: number, action: string],
    p1: [x: number, y: number, vx: number, vy: number, action: string],
  ];
  const rows = (ticks: readonly Tick[]): Row[] =>
    ticks.map(({ state }, tick) => [
      tick,
      state.combat[0].hitstop,
      ...([0, 1] as const).map((player) => {
        const { x, y, vx, vy } = state.fighters[player];
        return [x, y, vx, vy, action(state, player)];
      }),
    ]) as Row[];

  it('holds x, y, vx, vy and both action counters for exactly `hitstop` ticks after the hit', () => {
    const ticks = trace(start, inputs, 9);
    expect(rows(ticks)).toEqual([
      [0, 0, [40_255, 0, 255, 0, 'jab 0'], [48_000, 0, 0, 0, 'neutral']],
      [1, 0, [40_465, 0, 210, 0, 'jab 1'], [48_000, 0, 0, 0, 'neutral']],
      [2, 0, [40_630, 0, 165, 0, 'jab 2'], [48_000, 0, 0, 0, 'neutral']],
      // H = 3: the hit. Hitstop 3 is stored; the stun and its pending velocity wait.
      [3, 3, [40_750, 0, 120, 0, 'jab 3'], [48_000, 0, 0, 0, 'hitstun 8']],
      // H + 1 .. H + 3: frozen. Only the hitstop counter changes.
      [4, 2, [40_750, 0, 120, 0, 'jab 3'], [48_000, 0, 0, 0, 'hitstun 8']],
      [5, 1, [40_750, 0, 120, 0, 'jab 3'], [48_000, 0, 0, 0, 'hitstun 8']],
      [6, 0, [40_750, 0, 120, 0, 'jab 3'], [48_000, 0, 0, 0, 'hitstun 8']],
      // H + 4: everything moves again; the pushback is applied in full (1000).
      [7, 0, [40_825, 0, 75, 0, 'jab 4'], [49_000, 0, 1000, 0, 'hitstun 7']],
      [8, 0, [40_855, 0, 30, 0, 'jab 5'], [49_955, 0, 955, 0, 'hitstun 6']],
    ]);
    // The frozen states are the hit state, hitstop counter aside.
    const hit = stateAt(ticks, 3);
    for (const frozen of [4, 5, 6]) {
      const { state } = ticks[frozen] as Tick;
      expect(state.fighters).toEqual(hit.fighters);
      expect(state.combat.map((fighter) => fighter.action)).toEqual(
        hit.combat.map((fighter) => fighter.action),
      );
      expect(state.frame).toBe(frozen + 1);
    }
  });

  it('commands pressed during hitstop fire on their tick and start nothing', () => {
    const ticks = trace(start, inputs, 9);
    expect(ticks.map((tick) => tick.events)).toEqual([
      [
        { type: 'command', frame: 0, player: 0, command: 'punch' },
        { type: 'move-start', frame: 0, player: 0, move: 'jab' },
      ],
      [],
      [],
      [
        {
          type: 'hit',
          frame: 3,
          attacker: 0,
          defender: 1,
          move: 'jab',
          damage: 50,
          // Hitbox x 43750..48750 against hurtbox x 45000..50000; y 8000..10000.
          contact: { x: 46_875, y: 9000 },
        },
        { type: 'stun-start', frame: 3, player: 1, kind: 'hitstun' },
        { type: 'combo', frame: 3, attacker: 0, defender: 1, hits: 1, damage: 50 },
      ],
      [],
      [{ type: 'command', frame: 5, player: 1, command: 'punch' }],
      [{ type: 'command', frame: 6, player: 0, command: 'kick' }],
      [],
      [],
    ]);
    // The input history kept recording through the freeze.
    expect(stateAt(ticks, 6).input.history[1].slice(-2)).toEqual([A1, UP | LEFT]);
  });
});

describe('hitstun', () => {
  // Jab from 8000 away: hit on tick 3, hitstop on ticks 4..6, hitstun 8 on ticks 7..14, and
  // control back on tick 15. Player 1 mashes walk, jump and attacks from tick 4 through tick 14.
  const mash = (frame: number) => (frame % 2 === 0 ? UP | LEFT | A2 : RIGHT | A3);
  const stunned =
    (last: number): InputProvider =>
    (frame) => [
      frame === 0 ? A1 : 0,
      frame >= 4 && frame <= 14 ? mash(frame) : frame === 15 ? last : 0,
    ];

  it('lasts exactly `hitstun` unfrozen ticks, during which inputs change nothing', () => {
    const ticks = trace(at(40_000, 48_000), stunned(A1), 17);
    const table = ticks.map(({ state, events }, tick) => {
      const { x, y, vx } = state.fighters[1];
      return [tick, action(state, 1), x, y, vx, names(events).join(', ')];
    });
    expect(table.slice(3)).toEqual([
      [3, 'hitstun 8', 48_000, 0, 0, 'hit P1>P2, stun-start P2 hitstun, combo P1 1 50'],
      [4, 'hitstun 8', 48_000, 0, 0, ''],
      [5, 'hitstun 8', 48_000, 0, 0, ''],
      [6, 'hitstun 8', 48_000, 0, 0, ''],
      // Pushback 1000, then ground friction 400 a tick: 1000 + 600 + 200.
      [7, 'hitstun 7', 49_000, 0, 1000, ''],
      [8, 'hitstun 6', 49_600, 0, 600, ''],
      [9, 'hitstun 5', 49_800, 0, 200, ''],
      [10, 'hitstun 4', 49_800, 0, 0, ''],
      [11, 'hitstun 3', 49_800, 0, 0, ''],
      [12, 'hitstun 2', 49_800, 0, 0, 'move-end P1 completed'],
      [13, 'hitstun 1', 49_800, 0, 0, ''],
      [14, 'hitstun 0', 49_800, 0, 0, ''],
      // Control returns: the punch pressed on this tick starts the jab.
      [15, 'jab 0', 49_800, 0, 0, 'stun-end P2, combo-end P1 1 50, move-start P2'],
      [16, 'jab 1', 49_800, 0, 0, ''],
    ]);
    // The mashed buttons were recognised all along: only `command` events, never a move or jump.
    const during = ticks.slice(4, 15).flatMap((tick) => tick.events);
    expect(ofType(during, 'command').filter((event) => event.player === 1).length).toBe(11);
    expect(ofType(during, 'move-start')).toEqual([]);
    expect(ofType(during, 'jump')).toEqual([]);
    expect(stateAt(ticks, 14).fighters[1]).toMatchObject({ grounded: true, crouching: false });
    expect(ticks[15]?.events).toEqual([
      { type: 'command', frame: 15, player: 1, command: 'punch' },
      { type: 'stun-end', frame: 15, player: 1 },
      { type: 'combo-end', frame: 15, attacker: 0, defender: 1, hits: 1, damage: 50 },
      { type: 'move-start', frame: 15, player: 1, move: 'jab' },
    ]);
  });

  it('gives movement back on the tick the stun ends', () => {
    const ticks = trace(at(40_000, 48_000), stunned(UP), 16);
    expect(names(ticks[15]?.events ?? [])).toEqual(['stun-end P2', 'combo-end P1 1 50', 'jump P2']);
    expect(stateAt(ticks, 15).fighters[1]).toMatchObject({ y: 1950, grounded: false });
  });
});

describe('frame advantage', () => {
  /**
   * Measured from the events: the tick the defender can act again (`stun-end`) minus the tick
   * the attacker can (`move-end`), for player 0 pressing `button` on frame 0.
   */
  const measure = (button: number, x1: number) => {
    const events = trace(at(40_000, x1), script([0, button, 0]), 40).flatMap((t) => t.events);
    const attackerFree = ofType(events, 'move-end').at(-1);
    const defenderFree = ofType(events, 'stun-end').at(-1);
    if (attackerFree?.player !== 0 || attackerFree.reason !== 'completed') throw new Error('p0');
    if (defenderFree?.player !== 1) throw new Error('p1');
    const hit = ofType(events, 'hit').at(-1);
    if (!hit) throw new Error('no hit');
    return { advantage: defenderFree.frame - attackerFree.frame, hitFrame: hit.frame };
  };
  /** `hitstun − (T − 1 − k)` from the move data, for the hit by `box` on move frame `k`. */
  const formula = (move: Move, range: number, k: number) => {
    const hitstun = move.hitboxes[range]?.boxes[0]?.hitstun ?? Number.NaN;
    return hitstun - (moveFrames(move) - 1 - k);
  };

  it.each([
    // [move, button, the range that hits last, its move frame k, advantage]
    ['jab', JAB, A1, 0, 3, 3], // hitstun 8 − (9 − 1 − 3)
    ['flick', FLICK, A2, 0, 0, -1], // hitstun 3 − (5 − 1 − 0)
    ['two-hit', TWO_HIT, A3, 1, 5, 8], // second hit: hitstun 12 − (10 − 1 − 5)
  ] as const)('%s on hit is %s → advantage %i', (_id, move, button, range, k, expected) => {
    const measured = measure(button, 46_000);
    expect(measured.advantage).toBe(expected);
    expect(formula(move, range, k)).toBe(expected);
  });

  it('does not depend on the hitstop: the hit tick moves, the advantage does not', () => {
    // The same jab with hitstop 0 and with hitstop 9.
    const withHitstop = (hitstop: number) => {
      const jab: Move = {
        ...JAB,
        hitboxes: JAB.hitboxes.map((range) => ({
          ...range,
          boxes: range.boxes.map((box) => ({ ...box, hitstop })),
        })),
      };
      const data = { ...FIXTURE_COMBAT_DATA, moves: [jab] };
      const state = at(40_000, 46_000, { commands: FIXTURE_COMMANDS, combat: [data, data] });
      const events = trace(state, script([0, A1, 0]), 40).flatMap((t) => t.events);
      return [ofType(events, 'move-end')[0]?.frame, ofType(events, 'stun-end')[0]?.frame];
    };
    expect(withHitstop(0)).toEqual([9, 12]);
    expect(withHitstop(9)).toEqual([18, 21]);
  });
});

describe('pushback', () => {
  /** Both x after player 0 (`attacker` 0) or player 1 presses `button` on frame 0, at rest. */
  const displacement = (x0: number, x1: number, attacker: 0 | 1, button: number) => {
    const ticks = trace(
      at(x0, x1),
      script([0, attacker === 0 ? button : 0, attacker === 1 ? button : 0]),
      40,
    );
    const end = stateAt(ticks, 39);
    expect(end.fighters.map((fighter) => fighter.vx)).toEqual([0, 0]);
    expect(end.combat.map((fighter) => fighter.action.kind)).toEqual(['neutral', 'neutral']);
    expect(
      ofType(
        ticks.flatMap((t) => t.events),
        'hit',
      ).length,
    ).toBeGreaterThan(0);
    return [end.fighters[0].x - x0, end.fighters[1].x - x1];
  };

  // Documented distance with ground friction 400: v + (v − 400) + … while positive.
  it.each([
    ['jab, pushback 1000: 1000 + 600 + 200', A1, 1800],
    ['flick, pushback 400: 400', A2, 400],
    // Group 0 (800 + 400), then group 1 (1600 + 1200 + 800 + 400).
    ['two-hit, pushback 800 then 1600', A3, 5200],
  ])('mid-screen: %s moves the defender only', (_name, button, distance) => {
    expect(displacement(40_000, 46_000, 0, button)).toEqual([0, distance]);
    // The other way round: player 1 attacks, player 0 is pushed left.
    expect(displacement(40_000, 46_000, 1, button)).toEqual([-distance, 0]);
  });

  it('right corner: the wall’s share of the pushback moves the attacker instead', () => {
    // Pinned: the defender cannot move, the attacker takes all 1800.
    expect(displacement(RIGHT_WALL - 6000, RIGHT_WALL, 0, A1)).toEqual([-1800, 0]);
    // 500 from the wall: the first step (1000) is split 500 / 500, the rest (600 + 200) goes
    // to the attacker.
    expect(displacement(RIGHT_WALL - 6500, RIGHT_WALL - 500, 0, A1)).toEqual([-1300, 500]);
    // 1700 from the wall: only the last 100 is transferred.
    expect(displacement(RIGHT_WALL - 7700, RIGHT_WALL - 1700, 0, A1)).toEqual([-100, 1700]);
    // 1800 or more from the wall: no transfer.
    expect(displacement(RIGHT_WALL - 7800, RIGHT_WALL - 1800, 0, A1)).toEqual([0, 1800]);
  });

  it('left corner: the same, mirrored', () => {
    expect(displacement(LEFT_WALL, LEFT_WALL + 6000, 1, A1)).toEqual([0, 1800]);
    expect(displacement(LEFT_WALL + 500, LEFT_WALL + 6500, 1, A1)).toEqual([-500, 1300]);
    expect(displacement(LEFT_WALL + 1700, LEFT_WALL + 7700, 1, A1)).toEqual([-1700, 100]);
    expect(displacement(LEFT_WALL + 1800, LEFT_WALL + 7800, 1, A1)).toEqual([-1800, 0]);
  });

  it('pinned in the corner, tick by tick: the defender keeps its decaying vx, the attacker moves', () => {
    const ticks = trace(at(RIGHT_WALL - 6000, RIGHT_WALL), script([0, A1, 0]), 12);
    const table = ticks
      .slice(6)
      .map(({ state }, i) => [
        i + 6,
        ...state.fighters.flatMap((fighter) => [fighter.x, fighter.vx]),
      ]);
    // [tick, attacker x, attacker vx, defender x, defender vx]; hit on tick 3, frozen to tick 6.
    expect(table).toEqual([
      [6, 87_000, 0, 93_000, 0],
      [7, 86_000, 0, 93_000, 1000],
      [8, 85_400, 0, 93_000, 600],
      [9, 85_200, 0, 93_000, 200],
      [10, 85_200, 0, 93_000, 0],
      [11, 85_200, 0, 93_000, 0],
    ]);
    // The defender was at the wall from the start: no new wall contact.
    expect(
      ofType(
        ticks.flatMap((t) => t.events),
        'wall-contact',
      ),
    ).toEqual([]);
  });
});

describe('air hits', () => {
  // Player 1 jumps on frame 0 and player 0 jabs on frame 0: the jab's first active frame (tick
  // 3) meets the rising fighter at y 7200. Launch { vx 300, vy 800 }, hitstop 3, gravity 100.
  type Row = [tick: number, x: number, y: number, vy: number, grounded: boolean, action: string];
  const rows = (ticks: readonly Tick[], from: number): Row[] =>
    ticks.slice(from).map(({ state }, i) => {
      const { x, y, vy, grounded } = state.fighters[1];
      return [from + i, x, y, vy, grounded, action(state, 1)];
    });
  const eventsOf = (ticks: readonly Tick[]) =>
    ticks.flatMap((tick, frame) => names(tick.events).map((name) => `${frame} ${name}`));

  it('launches on the first unfrozen tick, falls, lands into landing recovery and recovers', () => {
    const ticks = trace(at(40_000, 46_000), script([0, A1, UP]), 39);
    expect(rows(ticks, 2)).toEqual(AIR_HIT_TABLE);
    expect(eventsOf(ticks)).toEqual([
      '0 move-start P1',
      '0 jump P2',
      '3 hit P1>P2',
      '3 stun-start P2 air',
      '3 combo P1 1 50',
      '12 move-end P1 completed',
      '30 land P2',
      '30 stun-start P2 landing',
      `${30 + LANDING_RECOVERY + 1} stun-end P2`,
      `${30 + LANDING_RECOVERY + 1} combo-end P1 1 50`,
    ]);
    expect(LANDING_RECOVERY).toBe(6);
  });

  it('holding every input through the air stun and the landing recovery changes nothing', () => {
    const plain = trace(at(40_000, 46_000), script([0, A1, UP]), 39);
    const mashing = trace(
      at(40_000, 46_000),
      (frame) => [
        frame === 0 ? A1 : 0,
        frame === 0 ? UP : frame < 4 ? 0 : frame % 2 ? UP | LEFT | A1 : RIGHT | A2,
      ],
      39,
    );
    expect(rows(mashing, 3).slice(0, 34)).toEqual(rows(plain, 3).slice(0, 34));
    expect(eventsOf(mashing).slice(0, 7)).toEqual(eventsOf(plain).slice(0, 7));
  });

  it('a second hit during the fall registers and restarts the reaction', () => {
    // Player 0 walks in on frames 12..15 and jabs again on frame 18: active on tick 21, when
    // the falling fighter is back down at y 8700.
    const again: InputProvider = (frame) => [
      frame === 0 || frame === 18 ? A1 : frame >= 12 && frame <= 15 ? RIGHT : 0,
      frame === 0 ? UP : 0,
    ];
    const ticks = trace(at(40_000, 46_000), again, 60);
    expect(eventsOf(ticks)).toEqual([
      '0 move-start P1',
      '0 jump P2',
      '3 hit P1>P2',
      '3 stun-start P2 air',
      '3 combo P1 1 50',
      '12 move-end P1 completed',
      '18 move-start P1',
      '21 hit P1>P2',
      '21 stun-start P2 air',
      '21 combo P1 2 100',
      '30 move-end P1 completed',
      '49 land P2',
      '49 stun-start P2 landing',
      '56 stun-end P2',
      '56 combo-end P1 2 100',
    ]);
    expect(rows(ticks, 20).slice(0, 8)).toEqual([
      [20, 50_200, 9300, -500, false, 'air'],
      // The second hit: the fall stops for the hitstop, then the launch applies again.
      [21, 50_500, 8700, -600, false, 'air'],
      [22, 50_500, 8700, -600, false, 'air'],
      [23, 50_500, 8700, -600, false, 'air'],
      [24, 50_500, 8700, -600, false, 'air'],
      [25, 50_800, 9500, 800, false, 'air'],
      [26, 51_100, 10_200, 700, false, 'air'],
      [27, 51_400, 10_800, 600, false, 'air'],
    ]);
    expect(ticks.at(-1)?.state.combat[1]).toMatchObject({
      health: 900,
      action: { kind: 'neutral' },
    });
  });
});

// [tick, x, y, vy, grounded, action] of player 1. Rising at 1950 − 100 per tick; hit on tick 3;
// frozen on ticks 4..6; launched on tick 7 (no gravity on that tick); apex 11600 on ticks 14 and
// 15; on tick 30 the fall would reach y −400 and lands; vx 300 is kept on the landing tick and
// stopped by ground friction on the next; landing recovery on ticks 31..36; neutral on tick 37.
const AIR_HIT_TABLE = [
  [2, 46_000, 5550, 1750, false, 'neutral'],
  [3, 46_000, 7200, 1650, false, 'air'],
  [4, 46_000, 7200, 1650, false, 'air'],
  [5, 46_000, 7200, 1650, false, 'air'],
  [6, 46_000, 7200, 1650, false, 'air'],
  [7, 46_300, 8000, 800, false, 'air'],
  [8, 46_600, 8700, 700, false, 'air'],
  [9, 46_900, 9300, 600, false, 'air'],
  [10, 47_200, 9800, 500, false, 'air'],
  [11, 47_500, 10_200, 400, false, 'air'],
  [12, 47_800, 10_500, 300, false, 'air'],
  [13, 48_100, 10_700, 200, false, 'air'],
  [14, 48_400, 10_800, 100, false, 'air'],
  [15, 48_700, 10_800, 0, false, 'air'],
  [16, 49_000, 10_700, -100, false, 'air'],
  [17, 49_300, 10_500, -200, false, 'air'],
  [18, 49_600, 10_200, -300, false, 'air'],
  [19, 49_900, 9800, -400, false, 'air'],
  [20, 50_200, 9300, -500, false, 'air'],
  [21, 50_500, 8700, -600, false, 'air'],
  [22, 50_800, 8000, -700, false, 'air'],
  [23, 51_100, 7200, -800, false, 'air'],
  [24, 51_400, 6300, -900, false, 'air'],
  [25, 51_700, 5300, -1000, false, 'air'],
  [26, 52_000, 4200, -1100, false, 'air'],
  [27, 52_300, 3000, -1200, false, 'air'],
  [28, 52_600, 1700, -1300, false, 'air'],
  [29, 52_900, 300, -1400, false, 'air'],
  [30, 53_200, 0, 0, true, 'landing 6'],
  [31, 53_200, 0, 0, true, 'landing 5'],
  [32, 53_200, 0, 0, true, 'landing 4'],
  [33, 53_200, 0, 0, true, 'landing 3'],
  [34, 53_200, 0, 0, true, 'landing 2'],
  [35, 53_200, 0, 0, true, 'landing 1'],
  [36, 53_200, 0, 0, true, 'landing 0'],
  [37, 53_200, 0, 0, true, 'neutral'],
  [38, 53_200, 0, 0, true, 'neutral'],
];

describe('a hit interrupts the defender’s move', () => {
  // 11500 apart: player 0's two-hit whiffs with group 0 and hits with group 1 on tick 5; player
  // 1's own moves cannot reach on the ticks used here. Player 1 presses `button` on frame
  // `press`, so on the hit tick its move is on frame 5 − press: jab frame 1 (startup), jab frame
  // 3 (active) and flick frame 3 (recovery; 0 / 3 / 2). A hit in startup or active frames is a
  // counter-hit (`counter: true`, ticket 0324); one in recovery is not.
  it.each([
    ['startup', 4, A1, 'jab', 'jab 0', { counter: true }],
    ['active', 2, A1, 'jab', 'jab 2', { counter: true }],
    ['recovery', 2, A2, 'flick', 'flick 2', {}],
  ])(
    'during its %s: hit, move-end interrupted, stun-start',
    (_phase, press, button, move, before, counter) => {
      const ticks = trace(
        at(40_000, 51_500),
        (frame) => [frame === 0 ? A3 : 0, frame === press ? button : 0],
        7,
      );
      // The move frame after tick 4; the hit tick advances it once more before the hit.
      expect(action(stateAt(ticks, 4), 1)).toBe(before);
      expect(ticks[5]?.events).toEqual([
        {
          type: 'hit',
          frame: 5,
          attacker: 0,
          defender: 1,
          move: 'two-hit',
          damage: 60,
          // Hitbox x 43000..49000, y 5000..8000 against hurtbox x 48500..53500.
          contact: { x: 48_750, y: 6500 },
          ...counter,
        },
        { type: 'move-end', frame: 5, player: 1, move, reason: 'interrupted' },
        { type: 'stun-start', frame: 5, player: 1, kind: 'hitstun' },
        { type: 'combo', frame: 5, attacker: 0, defender: 1, hits: 1, damage: 60 },
      ]);
      expect(ticks[5]?.events.every((event) => Object.isFrozen(event))).toBe(true);
      expect(action(stateAt(ticks, 5), 1)).toBe('hitstun 12');
      // The interrupted move never completes.
      const later = trace(stateAt(ticks, 6), () => [0, 0], 30).flatMap((tick) => tick.events);
      expect(ofType(later, 'move-end').map((event) => [event.player, event.reason])).toEqual([
        [0, 'completed'],
      ]);
    },
  );

  it('a neutral defender has no move to end', () => {
    const ticks = trace(at(40_000, 51_500), script([0, A3, 0]), 7);
    expect(names(ticks[5]?.events ?? [])).toEqual([
      'hit P1>P2',
      'stun-start P2 hitstun',
      'combo P1 1 60',
    ]);
  });
});

describe('mirror symmetry', () => {
  /** The same setup with the arena mirrored and the players swapped. */
  const mirrorState = (state: SimulationState): SimulationState => {
    const [p0, p1] = state.fighters;
    return { ...state, fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)] };
  };
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  const mirrorOf = (event: SimulationEvent): SimulationEvent => {
    if (event.type === 'hit' || event.type === 'block') {
      const mirrored: HitEvent | BlockEvent = {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
        contact: { x: WIDTH - event.contact.x, y: event.contact.y },
      };
      return mirrored;
    }
    if (event.type === 'combo' || event.type === 'combo-end') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (event.type === 'throw') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (!('player' in event)) throw new Error('free play has no match event');
    return { ...mirrorEvent(event), player: swapPlayer(event.player) };
  };

  const CASES: [name: string, state: SimulationState, inputs: InputProvider, ticks: number][] = [
    ['a hit mid-screen', at(40_000, 46_000), script([0, A1, 0]), 20],
    [
      'a two-hit combo with a mashing defender',
      at(40_000, 46_000),
      (f) => [f === 0 ? A3 : 0, f % 3 ? LEFT | A1 : UP],
      40,
    ],
    ['a trade', at(40_000, 46_000), script([0, A1, 0], [1, 0, A3]), 30],
    ['a hit in the right corner', at(RIGHT_WALL - 6500, RIGHT_WALL - 500), script([0, A1, 0]), 20],
    ['a hit in the left corner', at(LEFT_WALL + 500, LEFT_WALL + 6500), script([0, 0, A1]), 20],
    [
      'an air hit and a second one during the fall',
      at(40_000, 46_000),
      (f) => [f === 0 || f === 18 ? A1 : f >= 12 && f <= 15 ? RIGHT : 0, f === 0 ? UP : 0],
      60,
    ],
  ];

  it.each(CASES)('%s mirrors exactly', (_name, state, inputs, count) => {
    const swapped: InputProvider = (frame) => {
      const [p0, p1] = mirrorInputs(inputs(frame));
      return [p1, p0];
    };
    const ticks = trace(state, inputs, count);
    const mirrored = trace(mirrorState(state), swapped, count);
    expect(
      ofType(
        ticks.flatMap((t) => t.events),
        'stun-start',
      ).length,
    ).toBeGreaterThan(0);
    ticks.forEach((tick, i) => {
      const other = mirrored[i] as Tick;
      const [f0, f1] = tick.state.fighters;
      const [c0, c1] = tick.state.combat;
      expect(other.state.fighters, `tick ${i}`).toEqual([
        mirrorFighter(f1, WIDTH),
        mirrorFighter(f0, WIDTH),
      ]);
      expect(other.state.combat, `tick ${i}`).toEqual([c1, c0]);
      expect(sorted(other.events), `tick ${i}`).toEqual(sorted(tick.events.map(mirrorOf)));
    });
  });
});

describe('determinism and restore', () => {
  const FRAMES = 3600;

  it('two runs of the brawl script are byte-identical and contain every grounded reaction', () => {
    const a = trace(createInitialState(OPTIONS), combatBrawlScript, FRAMES);
    const b = trace(createInitialState(OPTIONS), combatBrawlScript, FRAMES);
    expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
    expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
      JSON.stringify(b.flatMap((t) => t.events)),
    );
    // Not vacuous.
    const events = a.flatMap((t) => t.events);
    const stuns = ofType(events, 'stun-start');
    expect(new Set(stuns.map((event) => event.player))).toEqual(new Set([0, 1]));
    expect(ofType(events, 'stun-end').length).toBeGreaterThan(100);
    expect(
      ofType(events, 'move-end').filter((event) => event.reason === 'interrupted').length,
    ).toBeGreaterThan(30);
    // Re-hits during stun: more stuns begin than end.
    expect(stuns.length).toBeGreaterThan(ofType(events, 'stun-end').length);
    expect(a.filter((tick) => tick.state.combat[0].hitstop > 0).length).toBeGreaterThan(300);
    // Every state round-trips through its schema.
    for (const tick of a.filter((_, i) => i % 97 === 0)) {
      expect(deserializeState(serializeState(tick.state))).toEqual(tick.state);
    }
  });

  it.each([
    ['mid-hitstop', (state: SimulationState) => state.combat[0].hitstop === 2],
    [
      'mid-hitstun, with the pushback still to slide',
      ({ combat, fighters }: SimulationState) =>
        combat[0].hitstop === 0 && combat[1].action.kind === 'stun' && fighters[1].vx > 0,
    ],
    [
      'on the hit tick of a trade',
      ({ combat }: SimulationState) => combat.every((fighter) => fighter.action.kind === 'stun'),
    ],
  ])('restoring %s continues exactly as the uninterrupted run', (_name, when) => {
    const uninterrupted = trace(createInitialState(OPTIONS), combatBrawlScript, 400);
    const index = uninterrupted.findIndex((tick) => when(tick.state));
    expect(index).toBeGreaterThan(0);
    const middle = stateAt(uninterrupted, index);
    const restored = deserializeState(serializeState(middle));
    expect(restored).toEqual(middle);
    const rest = trace(restored, combatBrawlScript, 400 - index - 1);
    expect(rest.map((t) => serializeState(t.state))).toEqual(
      uninterrupted.slice(index + 1).map((t) => serializeState(t.state)),
    );
    expect(rest.map((t) => t.events)).toEqual(uninterrupted.slice(index + 1).map((t) => t.events));
  });

  it('restoring mid-air-stun and mid-landing-recovery continues exactly', () => {
    const uninterrupted = trace(at(40_000, 46_000), script([0, A1, UP]), 45);
    for (const index of [5, 10, 33]) {
      const middle = stateAt(uninterrupted, index);
      const restored = deserializeState(serializeState(middle));
      expect(restored).toEqual(middle);
      const rest = trace(restored, script([0, A1, UP]), 45 - index - 1);
      expect(rest).toEqual(uninterrupted.slice(index + 1));
    }
  });
});

describe('validation', () => {
  type Json = { state: { combat: Record<string, unknown>[] } };
  /** A state in hitstop with player 1 in hitstun, edited as JSON and deserialized. */
  const edited = (change: (combat: Record<string, unknown>[]) => void) => {
    const middle = stateAt(trace(at(40_000, 46_000), script([0, A1, 0]), 5), 4);
    expect(middle.combat[0].hitstop).toBe(2);
    const json = JSON.parse(serializeState(middle)) as Json;
    change(json.state.combat);
    return () => deserializeState(JSON.stringify(json));
  };
  /** Sets `field` of the first jab hitbox in player `player`'s data. */
  const hitboxField = (player: 0 | 1, field: string, value: unknown) =>
    edited((combat) => {
      const data = combat[player]?.data as { moves: { hitboxes: { boxes: object[] }[] }[] };
      Object.assign(data.moves[0]?.hitboxes[0]?.boxes[0] ?? {}, { [field]: value });
    });

  it('accepts the unedited state', () => {
    expect(edited(() => undefined)).not.toThrow();
  });

  it.each(['hitstop', 'hitstun', 'pushback'])('rejects a negative %s in a hitbox', (field) => {
    expect(hitboxField(0, field, -1)).toThrow(
      `state.combat.0.data.moves.0.hitboxes.0.boxes.0.${field}`,
    );
    expect(hitboxField(1, field, undefined)).toThrow(
      `state.combat.1.data.moves.0.hitboxes.0.boxes.0.${field}`,
    );
    expect(() =>
      createInitialState({
        ...OPTIONS,
        combat: [
          FIXTURE_COMBAT_DATA,
          {
            ...FIXTURE_COMBAT_DATA,
            moves: [
              {
                ...FLICK,
                hitboxes: FLICK.hitboxes.map((range) => ({
                  ...range,
                  boxes: range.boxes.map((box) => ({ ...box, [field]: -5 })),
                })),
              },
            ],
          },
        ],
      }),
    ).toThrow(`state.combat.1.data.moves.0.hitboxes.0.boxes.0.${field}`);
  });

  it('rejects an out-of-range stun counter, a bad stun and a bad hitstop, naming the path', () => {
    const action = (value: object) =>
      edited((combat) => {
        if (combat[1]) combat[1].action = { ...(combat[1].action as object), ...value };
      });
    expect(action({ frames: -1 })).toThrow('state.combat.1.action.frames');
    expect(action({ frames: 2 ** 31 })).toThrow('state.combat.1.action.frames');
    expect(action({ stun: 'landing', frames: LANDING_RECOVERY + 1, velocity: null })).toThrow(
      'state.combat.1.action.frames',
    );
    expect(action({ stun: 'air', frames: 1 })).toThrow('state.combat.1.action.frames');
    expect(action({ stun: 'knockdown' })).toThrow('state.combat.1.action.stun');
    expect(action({ velocity: { vx: 1000 } })).toThrow('state.combat.1.action.velocity.vy');
    const hitstop = (player: 0 | 1, value: unknown) =>
      edited((combat) => {
        if (combat[player]) combat[player].hitstop = value;
      });
    expect(hitstop(0, -1)).toThrow('state.combat.0.hitstop');
    expect(hitstop(1, 1.5)).toThrow('state.combat.1.hitstop');
    // Hitstop is one freeze for both fighters.
    expect(hitstop(0, 1)).toThrow('state.combat.1.hitstop: must equal player 0');
  });
});
