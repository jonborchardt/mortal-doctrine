/// <reference types="node" />
// Every move starts from each start state the design gives it, every entry of the cancel graph
// is taken (and refused, with its reason, when a condition fails), and the README's frame-data
// table is what scripted runs measure, inside the design's ranges. Node only to read the README.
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
  A2,
  A3,
  A4,
  DOWN,
  from,
  guardFrom,
  hold,
  idle,
  LEFT,
  meterOf,
  moveById,
  MOVES,
  needs,
  RIGHT,
  route,
  run,
  scripted,
  session,
  setupFor,
  START,
  starts,
  UP,
  whirlOf,
  type Run,
} from './harness';

const guardCancels = ['guard-cancel', 'guard-cancel-low'];

/**
 * One scripted run per move and start state: the trance value its table gives it (both for a
 * move with no trance condition), the whirl its `requires` needs, the stance and the air through
 * its inputs, 50 `meter` for `grand-finale`, and blockstun (of player 1's `palm`, guarded
 * standing or crouching) for the guard cancels.
 */
const STARTS = MOVES.flatMap(({ id }) => {
  const { trance, whirl } = needs(id);
  // The plain follow-ups carry no trance condition, but in a trance the trance version, first
  // in the list, starts instead: their start state is no trance.
  const replaced = ['over-turn', 'under-turn'].includes(id);
  return (trance === undefined && !replaced ? [false, true] : [trance ?? false]).map((on) => {
    const setup = { trance: [on, false], whirl: [whirl, 0], meter: [50, 0] } as const;
    const state = on ? 'a trance' : 'no trance';
    if (!guardCancels.includes(id)) {
      const frames = START[id] ?? [];
      return {
        id,
        state,
        tick: frames.length - 1,
        play: () => run(session({ ...setup, gap: 30_000 }), scripted(from(0, frames)), idle, 12),
      };
    }
    const low = id === 'guard-cancel-low' ? DOWN : 0;
    return {
      id,
      state,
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
  });
});

describe('every move starts', () => {
  it('has a script for every move, in and out of a trance where the move has no condition', () => {
    expect([...new Set(STARTS.map(({ id }) => id))]).toEqual(MOVES.map(({ id }) => id));
    // Seven moves name a trance value (the four trance moves, spin, reel, enter-trance) and the
    // two plain follow-ups are replaced in a trance.
    expect(STARTS).toHaveLength(9 + 2 * 17);
  });

  it.each(STARTS)('$id starts in $state', ({ id, tick, play }) => {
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

  it('updraft pressed on down-forward holds the tick and starts once he stands, not heel-sweep', () => {
    // Ticket 0633: the motion's last step is a crouch, so on the press tick he still crouches;
    // updraft's crouch-motion command holds the tick instead of letting heel-sweep (crouching,
    // `heavy`) start, and updraft starts on the first standing tick inside the buffer.
    const play = (frames: readonly number[]) =>
      starts(run(session({ gap: 30_000 }), scripted(from(0, frames)), idle, 12).events);
    expect(play([RIGHT, DOWN, DOWN | RIGHT, DOWN | RIGHT | A3])).toEqual(['updraft']);
    expect(play([RIGHT, DOWN, DOWN | RIGHT, RIGHT | A3])).toEqual(['updraft']);
    expect(play([RIGHT, DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3])).toEqual(['updraft']);
    // The same for any crouch-motion special: quarter-circle forward + A2 on the first forward
    // tick is reel, not streamer-skim (crouching A2).
    expect(play([DOWN, DOWN | RIGHT, RIGHT | A2])).toEqual(['reel']);
  });
});

type On = 'hit' | 'block' | 'either';
type Outcome = 'hit' | 'block' | 'whiff';

/**
 * dervish.md's cancel graph: the 21 plain entries, the 10 trance entries and the 4 entries it
 * does not draw (`palm` and `streamer-snap` into the trance version of each special), each with
 * the `meter` it takes in all and the whirl the target needs. `reel` and `trance-reel` have two
 * entries into each follow-up: on block a string, on hit, later, a reset (ticket 0696).
 */
const EDGES: readonly (readonly [source: string, into: string, on: On, meter: number])[] = [
  ['palm', 'streamer-snap', 'either', 0],
  ['palm', 'spin', 'either', 0],
  ['palm', 'reel', 'either', 0],
  ['streamer-snap', 'spin', 'either', 0],
  ['streamer-snap', 'reel', 'hit', 0],
  ['streamer-lash', 'reel', 'hit', 0],
  ['streamer-lash', 'enter-trance', 'hit', 0],
  ['spin', 'over-turn', 'either', 0],
  ['spin', 'under-turn', 'either', 0],
  ['spin', 'enter-trance', 'hit', 0],
  ['spin', 'reel', 'either', 25],
  ['reel', 'over-turn', 'block', 0],
  ['reel', 'over-turn', 'hit', 0],
  ['reel', 'under-turn', 'block', 0],
  ['reel', 'under-turn', 'hit', 0],
  ['reel', 'grand-finale', 'hit', 50],
  ['over-turn', 'reel', 'either', 25],
  ['under-turn', 'reel', 'block', 25],
  ['toe-tap', 'streamer-skim', 'either', 0],
  ['toe-tap', 'low-spin', 'either', 0],
  ['streamer-skim', 'heel-sweep', 'hit', 0],
  ['trance-spin', 'trance-over-turn', 'either', 0],
  ['trance-spin', 'trance-under-turn', 'either', 0],
  ['trance-spin', 'trance-reel', 'either', 25],
  ['trance-reel', 'trance-over-turn', 'block', 0],
  ['trance-reel', 'trance-over-turn', 'hit', 0],
  ['trance-reel', 'trance-under-turn', 'block', 0],
  ['trance-reel', 'trance-under-turn', 'hit', 0],
  ['trance-reel', 'grand-finale', 'hit', 50],
  ['trance-over-turn', 'trance-reel', 'either', 25],
  ['trance-under-turn', 'trance-reel', 'block', 25],
  ['palm', 'trance-spin', 'either', 0],
  ['palm', 'trance-reel', 'either', 0],
  ['streamer-snap', 'trance-spin', 'either', 0],
  ['streamer-snap', 'trance-reel', 'hit', 0],
];

const HOLDS: Readonly<Record<On, readonly Outcome[]>> = {
  hit: ['hit'],
  block: ['block'],
  either: ['hit', 'block'],
};
const OUTCOMES: readonly Outcome[] = ['hit', 'block', 'whiff'];

/** The trance value and the whirl with which both `source` and `into` can start. */
function stateFor(source: string, into: string): { trance: boolean; whirl: number } {
  const [a, b] = [needs(source), needs(into)];
  return { trance: a.trance ?? b.trance ?? false, whirl: Math.max(a.whirl, b.whirl) };
}

interface CancelSetup {
  readonly meter?: number;
  /** Player 0's whirl at the start, when not what the two moves need. */
  readonly whirl?: number;
  readonly trance?: boolean;
}

/**
 * Player 0 plays `source` and cancels into `into` as soon as the entry is open, against a
 * defender that takes the hit, guards it (crouching against a low) or is out of reach.
 */
function cancelRun(source: string, into: string, outcome: Outcome, setup: CancelSetup = {}): Run {
  const low = moveById(source).hitboxes[0]?.boxes[0]?.level === 'low';
  const state = stateFor(source, into);
  return run(
    session({
      gap: outcome === 'whiff' ? 40_000 : 6000,
      trance: [setup.trance ?? state.trance, false],
      whirl: [setup.whirl ?? state.whirl, 0],
      meter: [setup.meter ?? 100, 0],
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

interface WindowTick {
  readonly reasons: AvailabilityReason[];
  readonly meter: number;
  readonly whirl: number;
}

/**
 * The entry's reasons and player 0's `meter` and whirl on each tick its window covers the move
 * frame. With `on`, the entry into `into` with that `on` (`reel` has two into each follow-up).
 */
function inWindow({ states }: Run, source: string, into: string, on?: On): WindowTick[] {
  const cancels = moveById(source).cancels;
  return states.flatMap((state) => {
    const { action } = state.combat[0];
    if (action.kind !== 'move' || action.move !== source) return [];
    const entry = moveAvailability(state.combat, state.fighters, 0).cancels.find(
      (cancel) => cancel.into === into && (on === undefined || cancels[cancel.index]?.on === on),
    );
    return !entry || entry.reasons.some(({ kind }) => kind === 'window')
      ? []
      : [{ reasons: [...entry.reasons], meter: meterOf(state, 0), whirl: whirlOf(state) }];
  });
}

/** The index of `into`'s own condition of `kind`. */
const conditionIndex = (into: string, kind: 'mode' | 'counter') =>
  moveById(into).requires?.findIndex((condition) => condition.kind === kind) ?? -1;

describe('the cancel graph', () => {
  it('is the 35 entries of the design, with their conditions and costs', () => {
    const authored = MOVES.flatMap((move) =>
      move.cancels.map(
        ({ into, on, cost, requires }) =>
          `${move.id} > ${into} on ${on} for ${(cost?.amount ?? 0) + (moveById(into).cost?.amount ?? 0)}` +
          (requires ? ' with a condition of its own' : ''),
      ),
    );
    const designed = EDGES.map(
      ([source, into, on, meter]) => `${source} > ${into} on ${on} for ${meter}`,
    );
    expect(designed).toHaveLength(21 + 10 + 4);
    expect(authored.sort()).toEqual([...designed].sort());
  });

  it('keeps every route inside one stance', () => {
    for (const move of MOVES) {
      for (const { into } of move.cancels) {
        expect(moveById(into).stance, `${move.id} > ${into}`).toBe(move.stance);
      }
    }
  });

  describe.each(EDGES)('%s into %s (on %s, %i meter)', (source, into, on, meter) => {
    it.each(HOLDS[on])('is taken on %s', (outcome) => {
      const result = cancelRun(source, into, outcome);
      expect(cancelFrame(result, source, into)).toBeDefined();
      expect(result.events).toContainEqual(
        expect.objectContaining({ type: outcome, attacker: 0, move: source }),
      );
    });

    // An outcome another entry into the same target holds (`reel`'s other follow-up entry) takes
    // that entry instead: the reel-reset tests time the two.
    const sibling = (outcome: Outcome) =>
      EDGES.some(
        ([s, i, o]) => s === source && i === into && o !== on && HOLDS[o].includes(outcome),
      );
    it.each(OUTCOMES.filter((outcome) => !HOLDS[on].includes(outcome) && !sibling(outcome)))(
      'is closed on %s: its `on` does not hold',
      (outcome) => {
        const result = cancelRun(source, into, outcome);
        const ticks = inWindow(result, source, into, on);
        expect(ticks.length).toBeGreaterThan(0);
        for (const { reasons } of ticks) expect(reasons).toEqual([{ kind: 'on' }]);
        expect(cancelFrame(result, source, into)).toBeUndefined();
      },
    );

    if (meter === 0) return;
    it(`is closed with ${meter - 1} meter`, () => {
      const outcome = HOLDS[on][0] ?? 'hit';
      // What the source's own hits gain him before the window, so that he holds one too little
      // when it opens.
      const gained = inWindow(cancelRun(source, into, outcome, { meter: 0 }), source, into)[0];
      const result = cancelRun(source, into, outcome, { meter: meter - 1 - (gained?.meter ?? 0) });
      const ticks = inWindow(result, source, into);
      expect(ticks.length).toBeGreaterThan(0);
      for (const { reasons, meter: held } of ticks) {
        expect(reasons).toEqual([{ kind: 'cost', resource: 'meter' }]);
        expect(held).toBe(meter - 1);
      }
      expect(cancelFrame(result, source, into)).toBeUndefined();
    });
  });

  // The whirl condition is the target's own: `requires` on `over-turn`, `under-turn` and
  // `enter-trance`. `whirl` is what he starts the source with; `held` what he holds in the window.
  describe.each([
    // A blocked reel builds nothing: with none banked, no follow-up.
    ['reel', 'over-turn', 'block', 0, 0],
    ['reel', 'under-turn', 'block', 0, 0],
    // A blocked spin still built 1 at its start, but the trance needs 3 (and a hit).
    ['streamer-lash', 'enter-trance', 'hit', 2, 2],
    ['spin', 'enter-trance', 'hit', 1, 2],
  ] as const)('%s into %s on %s, started with %i whirl', (source, into, outcome, whirl, held) => {
    it(`is closed with ${held} whirl in the window: \`requires\` names the whirl condition`, () => {
      const result = cancelRun(source, into, outcome, { whirl });
      const ticks = inWindow(result, source, into);
      expect(ticks.length).toBeGreaterThan(0);
      for (const tick of ticks) {
        expect(tick.reasons).toEqual([
          { kind: 'requires', list: 'move', index: conditionIndex(into, 'counter') },
        ]);
        expect(tick.whirl).toBe(held);
      }
      expect(cancelFrame(result, source, into)).toBeUndefined();
    });
  });

  it('a landed reel has built the whirl of its follow-up; a landed spin, started at 0, too', () => {
    for (const source of ['reel', 'spin']) {
      for (const into of ['over-turn', 'under-turn']) {
        const result = cancelRun(source, into, 'hit', { whirl: 0 });
        expect(cancelFrame(result, source, into), `${source} > ${into}`).toBeDefined();
        // Built 1 and spent it.
        expect(whirlOf(result.state)).toBe(0);
      }
    }
  });

  // The entries the trance picks between: the target's own `trance` condition.
  describe.each([
    ['palm', 'spin'],
    ['palm', 'reel'],
    ['streamer-snap', 'spin'],
    ['streamer-snap', 'reel'],
  ] as const)('%s into %s or its trance version', (source, plain) => {
    it.each([
      [false, plain, `trance-${plain}`],
      [true, `trance-${plain}`, plain],
    ] as const)(
      'with the trance on: %s, %s is open and %s names `requires`',
      (on, open, closed) => {
        const result = cancelRun(source, open, 'hit', { trance: on });
        const ticks = inWindow(result, source, closed);
        expect(ticks.length).toBeGreaterThan(0);
        for (const { reasons } of ticks) {
          expect(reasons).toEqual([
            { kind: 'requires', list: 'move', index: conditionIndex(closed, 'mode') },
          ]);
        }
        // The same input starts the open one.
        expect(starts(result.events)).toEqual([source, open]);
      },
    );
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
  hits = 1,
): Designed => ({ startup, active, recovery, onBlock, level, damage, hits });
const air = (startup: Range, active: Range | 'landing', damage: Range): Designed => ({
  startup,
  active,
  recovery: 'landing',
  damage,
  level: 'high',
});

/** The ranges of dervish.md's three move tables. */
const DESIGN: Readonly<Record<string, Designed>> = {
  palm: strike([4, 5], [2, 3], [6, 8], [1, 2], 'mid', [25, 35]),
  'toe-tap': strike([5, 6], [2, 3], [7, 9], [-1, 1], 'low', [20, 30]),
  'air-knee': air([5, 6], 'landing', [30, 40]),
  'streamer-snap': strike([9, 11], [3, 3], [14, 16], [-6, -4], 'mid', [50, 60]),
  'streamer-skim': strike([10, 12], [3, 3], [16, 18], [-8, -6], 'low', [45, 55]),
  'air-heel': air([7, 9], [6, 8], [50, 60]),
  'streamer-lash': strike([14, 17], [4, 4], [22, 26], [-10, -8], 'mid', [80, 95]),
  'heel-sweep': strike([9, 11], [3, 3], [22, 26], [-12, -10], 'low', [65, 75]),
  'air-lash': air([12, 14], [4, 6], [70, 85]),
  throw: THROW,
  'back-throw': THROW,
  'guard-cancel': GUARD_CANCEL,
  'guard-cancel-low': GUARD_CANCEL,
  spin: strike([10, 12], [4, 4], [14, 18], [-6, -4], 'mid', [55, 65]),
  'low-spin': strike([11, 13], [4, 4], [18, 22], [-10, -8], 'low', [50, 60]),
  'air-spin': air([8, 10], [6, 8], [50, 60]),
  reel: strike([12, 14], [8, 10], [16, 20], [-8, -6], 'mid', [40, 50], 2),
  updraft: strike([5, 7], [8, 10], [28, 36], [-30, -20], 'mid', [90, 110]),
  'over-turn': strike([18, 22], [3, 3], [14, 18], [-6, -4], 'high', [70, 80]),
  'under-turn': strike([12, 14], [3, 3], [18, 22], [-10, -8], 'low', [60, 70]),
  'enter-trance': { total: [30, 40] },
  'grand-finale': {
    startup: [8, 12],
    active: [14, 18],
    recovery: [30, 40],
    onBlock: [-30, -20],
    level: 'mid',
    hits: 5,
    damageInAll: [220, 260],
  },
  'trance-spin': strike([7, 9], [6, 6], [10, 14], [-1, 1], 'mid', [35, 40], 2),
  'trance-reel': strike([10, 12], [10, 12], [14, 18], [-4, -2], 'mid', [35, 40], 3),
  'trance-over-turn': strike([16, 20], [3, 3], [14, 18], [-4, -2], 'high', [70, 80]),
  'trance-under-turn': strike([11, 13], [3, 3], [18, 22], [-8, -6], 'low', [60, 70]),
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

  it('a spin is a 28 to 34 frame commitment that moves him forward', () => {
    const total = rows.find(({ move }) => move === 'spin')?.total ?? 0;
    expect(total).toBeGreaterThanOrEqual(28);
    expect(total).toBeLessThanOrEqual(34);
    const initial = session({ gap: 40_000 });
    const { state } = run(initial, scripted({ 0: A4 }), idle, total + 1);
    expect(state.fighters[0].x).toBeGreaterThan(initial.fighters[0].x);
  });

  it('reel advances and then stops; trance-reel travels further', () => {
    const travel = (id: string) => {
      const initial = session({ ...setupFor(id), gap: 40_000 });
      const { states } = run(initial, scripted(from(0, START[id] ?? [])), idle, 60);
      const at = (frame: number) =>
        states.find(({ combat }) => {
          const { action } = combat[0];
          return action.kind === 'move' && action.move === id && action.frame === frame;
        })?.fighters[0].x ?? NaN;
      const { startup, active } = moveById(id);
      // He does not move between its first and its last active frame.
      expect(at(startup + active - 1), id).toBe(at(startup));
      return at(startup) - initial.fighters[0].x;
    };
    expect(travel('reel')).toBeGreaterThan(0);
    expect(travel('trance-reel')).toBeGreaterThan(travel('reel'));
  });

  it('updraft rises, and its startup is hit by a low but not by a high poke', () => {
    const rise = run(session({ gap: 40_000 }), scripted(from(0, START.updraft ?? [])), idle, 60);
    expect(Math.max(...rise.states.map(({ fighters }) => fighters[0].y))).toBeGreaterThan(0);
    expect(starts(rise.events)).toEqual(['updraft']);
    // Player 1 presses on tick 0; the Dervish's updraft starts on tick 10. `streamer-snap` is
    // out on ticks 10..12, inside updraft's startup, and passes through; `toe-tap` hits it.
    const against = (poke: readonly number[]) =>
      run(session(), scripted(from(6, START.updraft ?? [])), scripted(from(0, poke)), 60).events;
    const high = against([A2]);
    expect(starts(high, 1)).toEqual(['streamer-snap']);
    expect(high.filter((e) => e.type === 'hit' && e.attacker === 1)).toEqual([]);
    expect(high).toContainEqual(expect.objectContaining({ type: 'hit', move: 'updraft' }));
    const low = run(
      session(),
      scripted(from(0, START.updraft ?? [])),
      scripted(from(0, [DOWN, DOWN | A1])),
      60,
    ).events;
    expect(low).toContainEqual(
      expect.objectContaining({ type: 'hit', attacker: 1, move: 'toe-tap', counter: true }),
    );
    expect(low).toContainEqual(
      expect.objectContaining({ type: 'move-end', move: 'updraft', reason: 'interrupted' }),
    );
  });

  it('air-spin also hits behind him: a cross-up', () => {
    // A forward jump over player 1 from close; the button 15 ticks after the jump, the earliest
    // press whose raised (forearm-height) boxes still reach a standing defender, on the way down.
    const frames = [UP | RIGHT, ...Array<number>(14).fill(0), A4];
    const { events, states } = run(session({ gap: 7000 }), scripted(from(0, frames)), idle, 60);
    const hit = events.find((e) => e.type === 'hit' && e.attacker === 0);
    expect(hit).toMatchObject({ move: 'air-spin' });
    const [attacker, defender] = states[hit?.frame ?? 0]?.fighters ?? [];
    // He has passed player 1 and still faces away from it: only the box behind him reaches.
    expect(attacker?.facing).toBe(1);
    expect(attacker?.x).toBeGreaterThan(defender?.x ?? Infinity);
  });

  it('the hard knockdowns are longer than the soft ones', () => {
    const frames = (id: string) =>
      Math.max(
        ...moveById(id).hitboxes.flatMap(({ boxes }) => boxes.map((b) => b.knockdown?.frames ?? 0)),
      );
    const soft = Math.max(frames('under-turn'), frames('trance-under-turn'), frames('updraft'));
    expect(soft).toBeGreaterThan(0);
    expect(frames('heel-sweep')).toBeGreaterThan(soft);
    expect(frames('grand-finale')).toBeGreaterThan(soft);
  });

  it('grand-finale from a landed reel is one combo of seven hits', () => {
    const { events } = run(session({ meter: [50, 0] }), route(['reel', 'grand-finale']), idle, 160);
    const combos = events.flatMap((e) => (e.type === 'combo' ? [e.hits] : []));
    expect(Math.max(...combos)).toBe(7);
  });
});
