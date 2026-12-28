/// <reference types="node" />
// Every move starts from each start state the design gives it, every edge of the cancel graph is
// taken (and refused when its condition fails), the one link connects, and the README's
// frame-data table is what scripted runs measure, inside the design's ranges. Node only to read
// the README.
import { readFileSync } from 'node:fs';
import { moveAvailability, type AvailabilityReason } from '@mortal-doctrine/combat';
import { describe, expect, it } from 'vitest';
import {
  compareFrameDataTable,
  measureAll,
  type FrameData,
} from '@mortal-doctrine/simulation/testing';
import { FRAME_DATA } from './frame-data';
import {
  A1,
  A3,
  A4,
  DOWN,
  from,
  guardFrom,
  hold,
  idle,
  LEFT,
  meterOf,
  modeOf,
  moveById,
  MOVES,
  route,
  run,
  scripted,
  session,
  START,
  type Mode,
  type Run,
  type Setup,
} from './harness';

const MODES: readonly Mode[] = ['new', 'old'];
const guardCancels = ['guard-cancel', 'guard-cancel-low'];

/**
 * One scripted run per move and start state: the Testament its table gives it (both for a move
 * of both), the stance and the air through its inputs, 50 `meter` for `final-appeal`, and
 * blockstun (of player 1's `open-hand`, guarded standing or crouching) for the guard cancels.
 */
const STARTS = MOVES.flatMap(({ id }) =>
  (modeOf(id) ? [modeOf(id) ?? 'new'] : MODES).map((mode) => {
    const setup = { testament: [mode, 'new'], meter: [50, 0] } as const;
    if (!guardCancels.includes(id)) {
      const frames = START[id] ?? [];
      return {
        id,
        mode,
        tick: frames.length - 1,
        play: () => run(session({ ...setup, gap: 30_000 }), scripted(from(0, frames)), idle, 12),
      };
    }
    const low = id === 'guard-cancel-low' ? DOWN : 0;
    return {
      id,
      mode,
      // The block is on tick 4; its hitstop lasts until tick 8.
      tick: 9,
      play: () =>
        run(
          session(setup),
          scripted(hold(0, 5, low | LEFT), { 6: low | A3 | A4 }),
          scripted({ 0: A1 }),
          12,
        ),
    };
  }),
);

describe('every move starts', () => {
  it('has a script for every move, and for both Testaments where the move has no condition', () => {
    expect([...new Set(STARTS.map(({ id }) => id))]).toEqual(MOVES.map(({ id }) => id));
    expect(STARTS).toHaveLength(20 + 2 * 7);
  });

  it.each(STARTS)('$id starts in $mode', ({ id, tick, play }) => {
    expect(play().events).toContainEqual({ type: 'move-start', frame: tick, player: 0, move: id });
  });

  it('the guard cancels start out of blockstun', () => {
    for (const start of STARTS.filter(({ id }) => guardCancels.includes(id))) {
      const frames = start.play().events.map(({ type, frame }) => `${type} ${frame}`);
      expect(frames).toContain('block 4');
      // Out of the stun: its `stun-end` is on the tick the move starts.
      expect(frames).toContain(`stun-end ${start.tick}`);
    }
  });
});

type On = 'hit' | 'block' | 'either' | 'always';
type Outcome = 'hit' | 'block' | 'whiff';

/** bishop.md's cancel graph: the 21 solid edges, with the `meter` each takes in all. */
const EDGES: readonly (readonly [source: string, into: string, on: On, meter: number])[] = [
  ['open-hand', 'usher', 'either', 0],
  ['open-hand', 'glad-hand', 'either', 0],
  ['usher', 'glad-hand', 'either', 0],
  ['usher', 'outreach', 'either', 0],
  ['glad-hand', 'outreach', 'either', 0],
  ['glad-hand', 'finger-wag', 'block', 0],
  ['knuckle-rap', 'shin-kick', 'either', 0],
  ['shin-kick', 'leg-sweep', 'hit', 0],
  ['pole-jab', 'banner-swing', 'either', 0],
  ['pole-jab', 'collection', 'either', 0],
  ['pole-jab', 'chain-swing', 'hit', 0],
  ['banner-swing', 'collection', 'either', 0],
  ['banner-swing', 'chain-swing', 'hit', 0],
  ['hoist', 'chain-swing', 'hit', 0],
  ['hoist', 'final-appeal', 'hit', 50],
  ['box-drop', 'final-appeal', 'hit', 50],
  ['chain-swing', 'final-appeal', 'hit', 50],
  ['pole-skim', 'box-drag', 'hit', 0],
  ['outreach', 'turn-old', 'either', 25],
  ['chain-swing', 'turn-new', 'either', 25],
  ['collection', 'turn-new', 'always', 25],
];

const HOLDS: Readonly<Record<On, readonly Outcome[]>> = {
  hit: ['hit'],
  block: ['block'],
  either: ['hit', 'block'],
  always: ['hit', 'block', 'whiff'],
};
const OUTCOMES: readonly Outcome[] = ['hit', 'block', 'whiff'];

/**
 * Player 0 plays `source` and cancels into `into` as soon as the entry is open, against a
 * defender that takes the hit, guards it (crouching against a low) or is out of reach.
 */
function cancelRun(source: string, into: string, outcome: Outcome, meter: number): Run {
  const low = moveById(source).hitboxes[0]?.boxes[0]?.level === 'low';
  return run(
    session({
      gap: outcome === 'whiff' ? 40_000 : 6000,
      testament: [modeOf(source) ?? 'new', 'new'],
      meter: [meter, 0],
    }),
    route([source, into]),
    outcome === 'block' ? guardFrom((START[source]?.length ?? 1) - 1, low) : idle,
    120,
  );
}

/** The frame on which `into` started as a cancel out of `source`, if it did. */
function cancelFrame({ events }: Run, source: string, into: string): number | undefined {
  return events.find(
    (event, index) =>
      event.type === 'move-start' &&
      event.player === 0 &&
      event.move === into &&
      events
        .slice(Math.max(0, index - 3), index)
        .some(
          (before) =>
            before.type === 'move-end' &&
            before.frame === event.frame &&
            before.player === 0 &&
            before.move === source &&
            before.reason === 'cancelled',
        ),
  )?.frame;
}

/**
 * Why the entry from `source` into `into` is closed (`moveAvailability`) on each tick of the run
 * on which its window covers the move frame.
 */
function closedReasons(result: Run, source: string, into: string): AvailabilityReason[][] {
  return inWindow(result, source, into).map(({ reasons }) => reasons);
}

/** The entry's reasons and player 0's `meter` on each tick its window covers the move frame. */
function inWindow(
  { states }: Run,
  source: string,
  into: string,
): { reasons: AvailabilityReason[]; meter: number }[] {
  return states.flatMap((state) => {
    const { action } = state.combat[0];
    if (action.kind !== 'move' || action.move !== source) return [];
    const entry = moveAvailability(state.combat, state.fighters, 0).cancels.find(
      (cancel) => cancel.into === into,
    );
    return !entry || entry.reasons.some(({ kind }) => kind === 'window')
      ? []
      : [{ reasons: [...entry.reasons], meter: meterOf(state, 0) }];
  });
}

describe('the cancel graph', () => {
  it('is the 21 edges of the design, with their conditions and costs', () => {
    const authored = MOVES.flatMap((move) =>
      move.cancels.map(
        ({ into, on, cost }) =>
          `${move.id} > ${into} on ${on} for ${(cost?.amount ?? 0) + (moveById(into).cost?.amount ?? 0)}`,
      ),
    );
    const designed = EDGES.map(
      ([source, into, on, meter]) => `${source} > ${into} on ${on} for ${meter}`,
    );
    expect(designed).toHaveLength(21);
    expect(authored.sort()).toEqual([...designed].sort());
  });

  describe.each(EDGES)('%s into %s (on %s, %i meter)', (source, into, on, meter) => {
    it.each(HOLDS[on])('is taken on %s', (outcome) => {
      const result = cancelRun(source, into, outcome, 100);
      expect(cancelFrame(result, source, into)).toBeDefined();
      if (outcome !== 'whiff') {
        expect(result.events).toContainEqual(
          expect.objectContaining({ type: outcome, attacker: 0, move: source }),
        );
      }
    });

    it.each(OUTCOMES.filter((outcome) => !HOLDS[on].includes(outcome)))(
      'is closed on %s: its `on` does not hold',
      (outcome) => {
        const result = cancelRun(source, into, outcome, 100);
        const reasons = closedReasons(result, source, into);
        expect(reasons.length).toBeGreaterThan(0);
        for (const list of reasons) expect(list).toEqual([{ kind: 'on' }]);
        expect(cancelFrame(result, source, into)).toBeUndefined();
      },
    );

    if (meter === 0) return;
    it(`is closed with ${meter - 1} meter`, () => {
      const outcome = on === 'always' ? 'whiff' : (HOLDS[on][0] ?? 'hit');
      // What the source's own hits gain him before the window, so that he holds one too little
      // when it opens.
      const gained = inWindow(cancelRun(source, into, outcome, 0), source, into)[0]?.meter ?? 0;
      const result = cancelRun(source, into, outcome, meter - 1 - gained);
      const ticks = inWindow(result, source, into);
      expect(ticks.length).toBeGreaterThan(0);
      for (const tick of ticks) {
        expect(tick).toEqual({ reasons: [{ kind: 'cost', resource: 'meter' }], meter: meter - 1 });
      }
      expect(cancelFrame(result, source, into)).toBeUndefined();
    });
  });

  it('the purse has spawned before collection cancels into turn-new', () => {
    // #699: the window opens on move frame 24, 8 frames after the purse spawns on frame 16.
    const { events } = cancelRun('collection', 'turn-new', 'whiff', 25);
    const spawn = events.find(({ type }) => type === 'projectile-spawn')?.frame ?? Infinity;
    const start = events.find((e) => e.type === 'move-start' && e.move === 'collection')?.frame;
    const cancelled = cancelFrame({ events } as Run, 'collection', 'turn-new');
    expect(cancelled).toBeGreaterThan(spawn);
    expect(start).toBeDefined();
    expect(cancelled).toBe((start ?? Infinity) + 24);
  });
});

describe('the links', () => {
  /** The route against a defender that takes it; the combo count when `last` hits. */
  function linked(steps: readonly string[], last: string, setup: Setup = {}): number | undefined {
    const { events } = run(
      session({ ...setup, testament: [modeOf(steps[0] ?? '') ?? 'new', 'new'], meter: [25, 0] }),
      route(steps),
      idle,
      160,
    );
    const hit = events.find((e) => e.type === 'hit' && e.attacker === 0 && e.move === last);
    const combo = events.find((e) => e.type === 'combo' && e.frame === hit?.frame);
    return combo?.type === 'combo' ? combo.hits : undefined;
  }

  it('turn-old, cancelled into from a landed outreach, links into pole-jab', () => {
    // The second hit of one combo: player 1 is still in the outreach's hitstun.
    expect(linked(['outreach', 'turn-old', 'pole-jab'], 'pole-jab')).toBe(2);
  });

  it('turn-new, cancelled into from a landed chain-swing, does not link into open-hand', () => {
    // #695: the switch out of Old is one-way. open-hand, a New move, still hits (so turn-new was
    // taken), but player 1 is out of hitstun first, so it opens a fresh combo.
    expect(linked(['chain-swing', 'turn-new', 'open-hand'], 'open-hand')).toBe(1);
  });

  it('turn-new, cancelled into behind a point-blank purse that hit, does not link into open-hand', () => {
    // #699: the switch out of Old is one-way through collection too. open-hand, the fastest New
    // move, hits, but opens a fresh combo.
    expect(linked(['collection', 'turn-new', 'open-hand'], 'open-hand')).toBe(1);
  });

  it('turn-new, cancelled into behind a ranged purse that hit, does not link into outreach', () => {
    // #699: against the wall at 15000 the purse hits late, leaving the most hitstun that outreach,
    // the longest New reach, can still use without a step.
    expect(
      linked(['collection', 'turn-new', 'outreach'], 'outreach', { gap: 15_000, corner: true }),
    ).toBe(1);
  });
});

type Range = readonly [low: number, high: number];
interface Designed {
  readonly startup?: Range;
  readonly active?: Range | 'landing';
  readonly recovery?: Range | 'landing';
  readonly total?: Range;
  readonly onHit?: Range;
  readonly onBlock?: Range | 'unblockable';
  /** Per hit. */
  readonly damage?: Range;
  readonly hits?: number;
  readonly damageInAll?: Range;
  readonly level?: FrameData['level'];
}

const SWITCH: Designed = { total: [14, 16] };
const THROW: Designed = {
  startup: [4, 6],
  active: [2, 3],
  recovery: [20, 24],
  onBlock: 'unblockable',
  damage: [100, 120],
  level: 'throw',
};
const GUARD_CANCEL: Designed = {
  startup: [4, 4],
  active: [3, 3],
  recovery: [20, 20],
  onHit: [2, 2],
  onBlock: [-14, -14],
  damage: [40, 40],
  level: 'mid',
};
const strike = (
  startup: Range,
  active: Range,
  recovery: Range,
  onBlock: Range,
  level: NonNullable<FrameData['level']>,
  damage: Range,
): Designed => ({ startup, active, recovery, onBlock, level, damage });

/** The ranges of bishop.md's three move tables. */
const DESIGN: Readonly<Record<string, Designed>> = {
  'open-hand': strike([4, 5], [2, 3], [6, 8], [1, 2], 'mid', [25, 35]),
  'knuckle-rap': strike([5, 6], [2, 3], [7, 9], [0, 1], 'mid', [25, 35]),
  usher: strike([7, 8], [3, 3], [10, 12], [-2, 0], 'mid', [45, 60]),
  'shin-kick': strike([7, 9], [3, 3], [11, 13], [-3, -1], 'low', [40, 55]),
  'glad-hand': strike([10, 12], [3, 4], [16, 18], [-5, -3], 'mid', [70, 85]),
  'leg-sweep': strike([10, 12], [3, 3], [22, 26], [-12, -10], 'low', [70, 80]),
  'finger-wag': strike([20, 24], [3, 3], [14, 16], [-6, -4], 'high', [60, 75]),
  outreach: strike([12, 14], [4, 6], [16, 20], [-6, -4], 'mid', [80, 95]),
  'turn-old': SWITCH,
  'pole-jab': strike([7, 9], [3, 3], [12, 14], [-5, -3], 'mid', [45, 55]),
  'pole-skim': strike([9, 11], [3, 3], [14, 16], [-7, -5], 'low', [40, 50]),
  'banner-swing': strike([11, 13], [4, 4], [16, 20], [-8, -6], 'mid', [70, 85]),
  'pole-prod': strike([10, 12], [4, 4], [16, 20], [-8, -6], 'mid', [55, 70]),
  hoist: strike([9, 11], [4, 5], [26, 32], [-18, -14], 'mid', [80, 95]),
  'box-drag': strike([12, 14], [4, 4], [18, 22], [-9, -7], 'low', [65, 80]),
  'box-drop': strike([20, 24], [3, 4], [22, 26], [-10, -8], 'high', [110, 130]),
  // The purse spawns on frame 14 to 18 of 44 to 52; -6 at point blank.
  collection: {
    startup: [14, 18],
    total: [44, 52],
    onBlock: [-6, -6],
    damage: [50, 60],
    level: 'mid',
  },
  'chain-swing': { ...strike([16, 20], [6, 8], [22, 28], [-12, -8], 'mid', [50, 60]), hits: 2 },
  'final-appeal': {
    startup: [8, 12],
    active: [12, 16],
    recovery: [34, 44],
    onBlock: [-30, -20],
    level: 'mid',
    hits: 3,
    damageInAll: [220, 260],
  },
  'turn-new': SWITCH,
  'air-knee': { startup: [5, 6], active: 'landing', damage: [30, 40], level: 'high' },
  'air-kick': {
    startup: [7, 9],
    active: [6, 8],
    recovery: 'landing',
    damage: [50, 60],
    level: 'high',
  },
  'air-stomp': {
    startup: [10, 12],
    active: [4, 6],
    recovery: 'landing',
    damage: [70, 85],
    level: 'high',
  },
  throw: THROW,
  'back-throw': THROW,
  'guard-cancel': GUARD_CANCEL,
  'guard-cancel-low': GUARD_CANCEL,
};

describe('frame data', () => {
  const rows = measureAll(FRAME_DATA);

  it('the README table is what the scripted runs measure', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    const { readme: found, measured, table } = compareFrameDataTable(readme, rows);
    expect(
      found,
      `the README's frame-data table differs from the measured one:\n\n${table}\n`,
    ).toEqual(measured);
  });

  it('has a design range for every move', () => {
    expect(Object.keys(DESIGN).sort()).toEqual(MOVES.map(({ id }) => id).sort());
  });

  it.each(rows)('$move is inside the design ranges', (row) => {
    const designed = DESIGN[row.move] ?? {};
    const inside = (name: string, value: unknown, range: Range | string | undefined) => {
      if (range === undefined) return;
      if (typeof range === 'string') expect(value, name).toBe(range);
      else {
        expect(value, name).toBeGreaterThanOrEqual(range[0]);
        expect(value, name).toBeLessThanOrEqual(range[1]);
      }
    };
    inside('startup', row.startup, designed.startup);
    inside('active', row.active, designed.active);
    inside('recovery', row.recovery, designed.recovery);
    inside('total', row.total, designed.total);
    inside('on hit', row.onHit, designed.onHit);
    inside('on block', row.onBlock, designed.onBlock);
    expect(row.level, 'level').toBe(designed.level);
    expect(row.damage, 'hits').toHaveLength(
      designed.hits ?? (designed.damage || designed.damageInAll ? 1 : 0),
    );
    for (const damage of row.damage) inside('damage', damage, designed.damage);
    inside(
      'damage in all',
      row.damage.reduce((sum, damage) => sum + damage, 0),
      designed.damageInAll,
    );
  });

  it('a costed switch out of outreach leaves him +7 to +9 on hit and +1 to +3 on block', () => {
    // bishop.md, "Cancel routes": what the 25 meter buy.
    const advantage = (outcome: Outcome) => {
      const { events } = cancelRun('outreach', 'turn-old', outcome, 25);
      const end = events.find(
        (e) => e.type === 'move-end' && e.player === 0 && e.move === 'turn-old',
      );
      const free = events.find((e) => e.type === 'stun-end' && e.player === 1);
      return (free?.frame ?? NaN) - (end?.frame ?? NaN);
    };
    expect(advantage('hit')).toBeGreaterThanOrEqual(7);
    expect(advantage('hit')).toBeLessThanOrEqual(9);
    expect(advantage('block')).toBeGreaterThanOrEqual(1);
    expect(advantage('block')).toBeLessThanOrEqual(3);
  });

  it('pole-prod passes over a crouching defender', () => {
    const { events } = run(
      session({ testament: ['old', 'new'] }),
      scripted(from(0, START['pole-prod'] ?? [])),
      scripted(hold(0, 60, DOWN)),
      60,
    );
    expect(events.filter(({ type }) => type === 'hit' || type === 'block')).toEqual([]);
  });

  it('the third hit of final-appeal and the leg-sweep knock down for longer than the soft ones', () => {
    const frames = (id: string) =>
      Math.max(
        ...moveById(id).hitboxes.flatMap(({ boxes }) => boxes.map((b) => b.knockdown?.frames ?? 0)),
      );
    const soft = Math.max(frames('hoist'), frames('box-drag'), frames('box-drop'));
    expect(soft).toBeGreaterThan(0);
    expect(frames('leg-sweep')).toBeGreaterThan(soft);
    expect(frames('final-appeal')).toBeGreaterThan(soft);
  });

  it('hoist > chain-swing > final-appeal stays whole under the juggle limit: five hits, four in the air', () => {
    // chain-swing's inputs from tick 14, final-appeal's from tick 30: the timing that lands most.
    const { states } = run(
      session({ testament: ['old', 'new'], meter: [50, 0] }),
      scripted(
        from(0, START.hoist ?? []),
        from(14, START['chain-swing'] ?? []),
        from(30, START['final-appeal'] ?? []),
      ),
      idle,
      240,
    );
    const most = (key: 'hits' | 'airHits') =>
      Math.max(...states.map((state) => state.combat[0].combo?.[key] ?? 0));
    expect(most('hits')).toBe(5);
    expect(most('airHits')).toBe(4);
  });
});
