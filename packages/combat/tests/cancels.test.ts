// Cancels on the combat slice alone: the window and condition tables for every `on`, the mixed
// hit-and-block row, the cancel's events, target selection and the schema. Phases 3 and 6 run
// in a loop with fighters that never move. Through `step`: packages/simulation/tests/
// buffer-cancels.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  moveSchema,
  updateCombatActions,
  updateCombatHits,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import { CHAIN_COMBAT_DATA, CHAIN_HEAVY, CHAIN_LIGHT, CHAIN_SPECIAL } from '../src/testing';

const { RIGHT, DOWN } = InputBit;
type On = Move['cancels'][number]['on'];
type Outcome = 'hit' | 'block' | 'whiff';
const ONS: readonly On[] = ['hit', 'block', 'either', 'always'];

const fighter = (x: number, facing: 1 | -1, crouching = false): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching,
  facing,
});
const P0 = fighter(40_000, 1);
/** In range of the light (8000 away) and out of range. Back is RIGHT for player 1. */
const NEAR = fighter(48_000, -1);
const FAR = fighter(80_000, -1);

/** The chain data with these moves and no buffer, so only the window decides. */
const dataOf = (...moves: Move[]): FighterCombatData => ({
  ...CHAIN_COMBAT_DATA,
  buffer: 0,
  moves,
});
/** The light with one cancel into the heavy on move frames 5..6. */
const light = (on: On): Move => ({
  ...CHAIN_LIGHT,
  cancels: [{ into: 'heavy', from: 5, to: 6, on }],
});

interface Tick {
  readonly slice: CombatSlice;
  readonly events: readonly CombatEvent[];
}

/** Phases 3 and 6 per tick; `presses[t]` are player 0's commands, `guard` player 1's input. */
function run(
  data: FighterCombatData,
  defender: CombatFighter,
  guard: number,
  presses: Record<number, readonly string[]>,
  ticks: number,
): Tick[] {
  let slice = initialCombat([data, data]);
  const fighters = [P0, defender] as const;
  const result: Tick[] = [];
  for (let frame = 0; frame < ticks; frame++) {
    const commands = (presses[frame] ?? []).map((command) => ({ player: 0 as const, command }));
    const actions = updateCombatActions(slice, { frame, fighters, commands });
    const hits = updateCombatHits(actions.slice, { frame, fighters, inputs: [0, guard] });
    expect(combatSliceSchema.parse(hits.slice)).toEqual(hits.slice);
    slice = hits.slice;
    result.push({ slice, events: [...actions.events, ...hits.events] });
  }
  return result;
}

const SETUPS: Record<Outcome, { defender: CombatFighter; guard: number }> = {
  hit: { defender: NEAR, guard: 0 },
  block: { defender: NEAR, guard: RIGHT },
  whiff: { defender: FAR, guard: 0 },
};

/**
 * The light starts on tick 0 and `heavy` is pressed on the tick the light would show move frame
 * `k`: tick `k` on a whiff; on a hit or block (tick 3, hitstop 3) tick `k + 3`.
 */
function attempt(move: Move, outcome: Outcome, k: number) {
  const { defender, guard } = SETUPS[outcome];
  const pressTick = outcome === 'whiff' ? k : k + 3;
  const presses = { 0: ['punch'], [pressTick]: ['heavy'] };
  const data = dataOf(move, CHAIN_HEAVY, CHAIN_SPECIAL);
  const ticks = run(data, defender, guard, presses, pressTick + 1);
  const before = ticks.slice(0, pressTick).flatMap((tick) => tick.events);
  // The outcome is real: a `hit`, a `block` from a defender holding back, or neither.
  expect(before.filter((event) => event.type === 'hit' || event.type === 'block')).toEqual(
    outcome === 'whiff' ? [] : [expect.objectContaining({ type: outcome, frame: 3 })],
  );
  const tick = ticks[pressTick] as Tick;
  const cancelled = tick.events.some(
    (event) => event.type === 'move-end' && event.reason === 'cancelled',
  );
  return { tick, pressTick, cancelled };
}

describe('cancel window and condition', () => {
  // Window 5..6; columns are the move frames 4 (from − 1), 5 (from), 6 (to), 7 (to + 1).
  const EXPECTED: Record<On, Record<Outcome, string>> = {
    hit: { hit: '-XX-', block: '----', whiff: '----' },
    block: { hit: '----', block: '-XX-', whiff: '----' },
    either: { hit: '-XX-', block: '-XX-', whiff: '----' },
    always: { hit: '-XX-', block: '-XX-', whiff: '-XX-' },
  };

  it.each(ONS)('on: %s cancels only inside the window and only when it holds', (on) => {
    const row = (outcome: Outcome) =>
      [4, 5, 6, 7].map((k) => (attempt(light(on), outcome, k).cancelled ? 'X' : '-')).join('');
    expect({ hit: row('hit'), block: row('block'), whiff: row('whiff') }).toEqual(EXPECTED[on]);
  });

  it('a cancel emits move-end cancelled, then move-start, and starts the new move clean', () => {
    const { tick, pressTick } = attempt(light('hit'), 'hit', 5);
    expect(tick.events).toEqual([
      { type: 'move-end', frame: pressTick, player: 0, move: 'light', reason: 'cancelled' },
      { type: 'move-start', frame: pressTick, player: 0, move: 'heavy' },
    ]);
    expect(tick.slice[0].action).toEqual({
      kind: 'move',
      move: 'heavy',
      frame: 0,
      connected: [],
      blocked: [],
    });
  });

  it('outside the window or condition the move just runs on and the command is lost', () => {
    const { tick } = attempt(light('hit'), 'block', 5);
    expect(tick.events).toEqual([]);
    expect(tick.slice[0].action).toEqual({
      kind: 'move',
      move: 'light',
      frame: 5,
      connected: [0],
      blocked: [0],
    });
  });

  it('a move with one group hit and one blocked satisfies hit, block and either', () => {
    const box = CHAIN_LIGHT.hitboxes[0]?.boxes[0];
    if (!box) throw new Error('no light box');
    // Both boxes lowered to reach a crouching hurtbox: the overhead (group 0) hits a crouching
    // guard, the mid (group 1) is blocked.
    const mixed = (on: On): Move => ({
      ...light(on),
      hitboxes: [
        {
          from: 3,
          to: 4,
          boxes: [
            { ...box, y: 1000, group: 0, level: 'high' },
            { ...box, y: 1000, group: 1, level: 'mid' },
          ],
        },
      ],
    });
    const cancelsOn = (on: On) => {
      const ticks = run(
        dataOf(mixed(on), CHAIN_HEAVY, CHAIN_SPECIAL),
        fighter(48_000, -1, true),
        RIGHT | DOWN,
        { 0: ['punch'], 8: ['heavy'] },
        9,
      );
      expect(ticks[3]?.events.map((event) => event.type)).toEqual([
        'hit',
        'block',
        'stun-start',
        'combo',
      ]);
      expect(ticks[7]?.slice[0].action).toEqual({
        kind: 'move',
        move: 'light',
        frame: 4,
        connected: [0, 1],
        blocked: [1],
      });
      return ticks[8]?.events.map((event) => event.type);
    };
    for (const on of ONS) expect(cancelsOn(on), on).toEqual(['move-end', 'move-start']);
  });
});

describe('cancel targets', () => {
  const hitThenPress = (data: FighterCombatData, commands: readonly string[]) => {
    // The light hits on tick 3 (hitstop 3) and shows move frame 5 on tick 8.
    const ticks = run(data, NEAR, 0, { 0: ['punch'], 8: commands }, 9);
    return ticks[8]?.slice[0].action;
  };

  it('only the listed moves are candidates: the move’s own command does not restart it', () => {
    expect(hitThenPress(dataOf(CHAIN_LIGHT, CHAIN_HEAVY, CHAIN_SPECIAL), ['punch'])).toMatchObject({
      move: 'light',
      frame: 5,
    });
  });

  it('several targets: the first in move-list order whose command fired starts', () => {
    const commands = ['heavy', 'special'];
    expect(hitThenPress(dataOf(CHAIN_SPECIAL, CHAIN_HEAVY, CHAIN_LIGHT), commands)).toMatchObject({
      move: 'special',
      frame: 0,
    });
    expect(hitThenPress(dataOf(CHAIN_HEAVY, CHAIN_SPECIAL, CHAIN_LIGHT), commands)).toMatchObject({
      move: 'heavy',
      frame: 0,
    });
  });

  it('a target of another stance does not start', () => {
    // Airborne, not crouching: the schema rejects a standing move's cancel into a crouching one.
    const airborneHeavy: Move = { ...CHAIN_HEAVY, stance: 'airborne' };
    expect(
      hitThenPress(dataOf(CHAIN_LIGHT, airborneHeavy, CHAIN_SPECIAL), ['heavy']),
    ).toMatchObject({ move: 'light', frame: 5 });
  });
});

describe('schema', () => {
  const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
    result.error?.issues.map((issue) => issue.path.join('.'));
  const withCancel = (cancel: unknown): unknown => ({ ...CHAIN_LIGHT, cancels: [cancel] });

  it('accepts the chain data', () => {
    expect(fighterCombatDataSchema.parse(CHAIN_COMBAT_DATA)).toEqual(CHAIN_COMBAT_DATA);
  });

  it('rejects a cancel into an unknown move', () => {
    const data = {
      ...CHAIN_COMBAT_DATA,
      moves: [withCancel({ into: 'nope', from: 4, to: 7, on: 'hit' })],
    };
    expect(pathsOf(fighterCombatDataSchema.safeParse(data))).toEqual(['moves.0.cancels.0.into']);
  });

  describe('a cancel between a standing and a crouching move (ticket 0600)', () => {
    const CANCEL = { into: 'heavy', from: 5, to: 6, on: 'hit' } as const;
    const parse = (source: Partial<Move>, target: Move['stance']) =>
      fighterCombatDataSchema.safeParse(
        dataOf(
          CHAIN_SPECIAL,
          { ...CHAIN_LIGHT, ...source, cancels: [CANCEL] },
          { ...CHAIN_HEAVY, stance: target, cancels: [] },
        ),
      );
    const issuesOf = (source: Partial<Move>, target: Move['stance']) =>
      parse(source, target).error?.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
    const HOP = [{ from: 0, to: 1, vx: 0, vy: 2000 }];

    it('rejects a standing move into a crouching one', () => {
      expect(issuesOf({ stance: 'standing' }, 'crouching')).toEqual([
        {
          path: 'moves.1.cancels.0.into',
          message: 'standing move "light" can never cancel into crouching move "heavy"',
        },
      ]);
    });

    it('rejects a crouching move with no upward motion into a standing one', () => {
      const expected = [
        {
          path: 'moves.1.cancels.0.into',
          message: 'crouching move "light" can never cancel into standing move "heavy"',
        },
      ];
      expect(issuesOf({ stance: 'crouching' }, 'standing')).toEqual(expected);
      // A slide forward or a push down never leaves the ground.
      const flat = [{ from: 0, to: 1, vx: 2000, vy: -500 }];
      expect(issuesOf({ stance: 'crouching', motion: flat }, 'standing')).toEqual(expected);
    });

    it('accepts a crouching move that leaves the ground into a standing one', () => {
      expect(parse({ stance: 'crouching', motion: HOP }, 'standing').success).toBe(true);
    });

    it('accepts a standing move into an airborne one, and entries inside one stance', () => {
      expect(parse({ stance: 'standing' }, 'airborne').success).toBe(true);
      expect(parse({ stance: 'standing' }, 'standing').success).toBe(true);
      expect(parse({ stance: 'crouching' }, 'crouching').success).toBe(true);
      // The upward motion does not make a standing move's fighter crouch.
      expect(issuesOf({ stance: 'standing', motion: HOP }, 'crouching')).toHaveLength(1);
    });
  });

  it('rejects from > to, to ≥ T and an unknown condition', () => {
    const paths = (cancel: unknown) => pathsOf(moveSchema.safeParse(withCancel(cancel)));
    // The light has T = 11 frames: 0..10.
    expect(paths({ into: 'heavy', from: 0, to: 10, on: 'always' })).toBeUndefined();
    expect(paths({ into: 'heavy', from: 6, to: 5, on: 'hit' })).toEqual(['cancels.0.to']);
    expect(paths({ into: 'heavy', from: 4, to: 11, on: 'hit' })).toEqual(['cancels.0.to']);
    expect(paths({ into: 'heavy', from: -1, to: 5, on: 'hit' })).toEqual(['cancels.0.from']);
    expect(paths({ into: 'heavy', from: 4, to: 7, on: 'counter' })).toEqual(['cancels.0.on']);
    expect(pathsOf(moveSchema.safeParse({ ...CHAIN_LIGHT, cancels: undefined }))).toEqual([
      'cancels',
    ]);
  });

  it('rejects a blocked group that is not connected, unsorted or duplicated', () => {
    const two: Move = {
      ...CHAIN_LIGHT,
      hitboxes: CHAIN_LIGHT.hitboxes.map((range) => ({
        ...range,
        boxes: [0, 1].map((group) => ({ ...(range.boxes[0] as (typeof range.boxes)[0]), group })),
      })),
    };
    const paths = (connected: number[], blocked: unknown) => {
      const [p0, p1] = initialCombat([dataOf(two, CHAIN_HEAVY, CHAIN_SPECIAL), CHAIN_COMBAT_DATA]);
      const action = { kind: 'move', move: 'light', frame: 4, connected, blocked };
      return pathsOf(combatSliceSchema.safeParse([{ ...p0, action }, p1]));
    };
    expect(paths([0, 1], [0, 1])).toBeUndefined();
    expect(paths([0, 1], [1])).toBeUndefined();
    expect(paths([0], [1])).toEqual(['0.action.blocked.0']);
    expect(paths([0, 1], [1, 0])).toEqual(['0.action.blocked.1']);
    expect(paths([0, 1], [1, 1])).toEqual(['0.action.blocked.1']);
    expect(paths([0, 1], undefined)).toEqual(['0.action.blocked']);
  });
});
