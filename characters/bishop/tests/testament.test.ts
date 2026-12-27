// The Testament (A4) and the three uses of `meter`: the guard cancel, the costed Testament
// cancels and `final-appeal`.
import { moveAvailability } from '@mortal-doctrine/combat';
import { createInitialState, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { view } from '../src/testing';
import {
  A1,
  A2,
  A3,
  A4,
  DOWN,
  from,
  hold,
  idle,
  LEFT,
  meterOf,
  OPTIONS,
  RIGHT,
  route,
  run,
  scripted,
  session,
  START,
  starts,
  type Mode,
  type Run,
} from './harness';

const testament = (state: SimulationState): Mode => view(state, 0).testament;

/** Player 0's `meter` before and after the tick `move` started on. */
function spent(result: Run, move: string, initial: SimulationState): [number, number] {
  const start = result.events.find(
    (e) => e.type === 'move-start' && e.player === 0 && e.move === move,
  );
  if (!start) throw new Error(`"${move}" did not start`);
  const before = result.states[start.frame - initial.frame - 1] ?? initial;
  const after = result.states[start.frame - initial.frame];
  if (!after) throw new Error('the run ended on the start tick');
  return [meterOf(before, 0), meterOf(after, 0)];
}

describe('the Testament', () => {
  it('A4 switches New to Old and back', () => {
    const { events, state } = run(session(), scripted({ 0: A4, 20: A4 }), idle, 40);
    expect(starts(events)).toEqual(['turn-old', 'turn-new']);
    expect(events.filter(({ type }) => type === 'state-change')).toEqual([
      { type: 'state-change', frame: 0, player: 0, state: 'testament', value: 1 },
      { type: 'state-change', frame: 20, player: 0, state: 'testament', value: 0 },
    ]);
    expect(testament(state)).toBe('new');
  });

  it('the switch is 15 frames in which he cannot block', () => {
    // Player 1's open-hand, pressed on sight of the switch, hits him although he holds back.
    const { events } = run(
      session(),
      scripted({ 0: A4 }, hold(1, 20, LEFT)),
      scripted({ 3: A1 }),
      20,
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'hit', attacker: 1, defender: 0, move: 'open-hand' }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'move-end', move: 'turn-old', reason: 'interrupted' }),
    );
  });

  // The same command and stance start a different move in each Testament.
  const PAIRS: readonly (readonly [
    inputs: string,
    crouching: boolean,
    inNew: string,
    inOld: string,
  ])[] = [
    ['A1', false, 'open-hand', 'pole-jab'],
    ['down + A1', true, 'knuckle-rap', 'pole-skim'],
    ['A2', false, 'usher', 'banner-swing'],
    ['down + A2', true, 'shin-kick', 'pole-prod'],
    ['A3', false, 'glad-hand', 'hoist'],
    ['down + A3', true, 'leg-sweep', 'box-drag'],
    ['forward + A3', false, 'finger-wag', 'box-drop'],
    ['A4', false, 'turn-old', 'turn-new'],
  ];

  /** `moveAvailability`'s reasons for `move`, from neutral in `mode`, standing or crouching. */
  function reasons(mode: Mode, crouching: boolean, move: string) {
    const { state } = run(
      session({ testament: [mode, 'new'], gap: 30_000 }),
      scripted(hold(0, 1, crouching ? DOWN : 0)),
      idle,
      2,
    );
    expect(state.fighters[0].crouching).toBe(crouching);
    return moveAvailability(state.combat, state.fighters, 0).moves.find(
      (entry) => entry.move === move,
    )?.reasons;
  }
  const unmet = [{ kind: 'requires', list: 'move', index: 0 }];

  it.each(PAIRS)('%s starts %s in New and %s in Old', (_inputs, crouching, inNew, inOld) => {
    expect(reasons('new', crouching, inNew)).toEqual([]);
    expect(reasons('new', crouching, inOld)).toEqual(unmet);
    expect(reasons('old', crouching, inOld)).toEqual([]);
    expect(reasons('old', crouching, inNew)).toEqual(unmet);
    // And the scripted press starts that one.
    for (const [mode, move] of [
      ['new', inNew],
      ['old', inOld],
    ] as const) {
      const played = run(
        session({ testament: [mode, 'new'], gap: 30_000 }),
        scripted(from(0, START[move] ?? [])),
        idle,
        8,
      );
      expect(starts(played.events)).toEqual([move]);
    }
  });

  it('the specials belong to one Testament: outreach to New, the other three to Old', () => {
    expect(reasons('new', false, 'outreach')).toEqual([]);
    expect(reasons('old', false, 'outreach')).toEqual(unmet);
    for (const move of ['collection', 'chain-swing']) {
      expect(reasons('old', false, move), move).toEqual([]);
      expect(reasons('new', false, move), move).toEqual(unmet);
    }
    // Without the 50 meter, the cost is named too.
    expect(reasons('new', false, 'final-appeal')).toEqual([
      ...unmet,
      { kind: 'cost', resource: 'meter' },
    ]);
  });

  it('the moves of both Testaments are available in each', () => {
    for (const mode of ['new', 'old'] as const) {
      for (const move of ['throw', 'back-throw']) {
        expect(reasons(mode, false, move), move).toEqual([]);
      }
    }
  });

  it('a round reset returns the Testament to New and keeps the meter', () => {
    // A short match in a narrow arena: 5 ticks of intro, a 60-tick round. Player 0 lands an
    // open-hand (3 meter), switches to Old and wins round 1 on time.
    const initial = createInitialState({
      ...OPTIONS,
      arena: { width: 40_000, maxSeparation: 7000 },
      match: { roundsToWin: 2, introFrames: 5, roundEndFrames: 7, timerFrames: 60 },
    });
    const { events, states } = run(initial, scripted({ 5: A1, 30: A4 }), idle, 90);
    const after = (frame: number) => states[frame] ?? initial;
    const end = events.find(({ type }) => type === 'round-end');
    const next = events.find((e) => e.type === 'round-start' && e.round === 2);
    expect(end).toMatchObject({ round: 1, winner: 0 });
    expect(next).toBeDefined();
    expect(testament(after(end?.frame ?? 0))).toBe('old');
    // The reset is on the last tick of the round end: the state before round 2's first tick.
    const reset = after((next?.frame ?? 0) - 1);
    expect(reset.match?.round).toBe(2);
    expect(testament(reset)).toBe('new');
    expect(meterOf(after(end?.frame ?? 0), 0)).toBe(3);
    expect(meterOf(reset, 0)).toBe(3);
  });
});

describe('the costed Testament cancels', () => {
  const CANCELS = [
    ['outreach', 'turn-old', 9],
    ['chain-swing', 'turn-new', 12],
    ['collection', 'turn-new', 0],
  ] as const;

  /** The cancel against a defender that takes the hit (out of reach for the purse's move). */
  function play(
    source: string,
    into: string,
    meter: number,
  ): { initial: SimulationState; result: Run } {
    const initial = session({
      gap: source === 'collection' ? 40_000 : 6000,
      testament: [source === 'outreach' ? 'new' : 'old', 'new'],
      meter: [meter, 0],
    });
    return { initial, result: run(initial, route([source, into]), idle, 120) };
  }

  // `gained` is what the special's own hits gain before the window opens.
  it.each(CANCELS)(
    '%s into %s is taken with 25 meter and spends exactly 25',
    (source, into, gained) => {
      const { initial, result } = play(source, into, 25 - gained);
      expect(starts(result.events)).toEqual([source, into]);
      expect(spent(result, into, initial)).toEqual([25, 0]);
    },
  );

  it.each(CANCELS)('%s into %s is not taken with 24', (source, into, gained) => {
    const { result } = play(source, into, 24 - gained);
    expect(starts(result.events)).toEqual([source]);
    // Nothing was spent. (The purse lands after its move's window has closed: 5 more.)
    expect(meterOf(result.state, 0)).toBe(source === 'collection' ? 29 : 24);
  });
});

describe('the guard cancel', () => {
  /**
   * Player 1's open-hand on tick 0, guarded by player 0 (the block is on tick 4, its hitstop
   * until tick 8), who presses A3 + A4 on tick 6.
   */
  function blocked(meter: number, crouch = false, mode: Mode = 'new') {
    const low = crouch ? DOWN : 0;
    const initial = session({ meter: [meter, 0], testament: [mode, 'new'] });
    return {
      initial,
      result: run(
        initial,
        scripted(hold(0, 5, low | LEFT), { 6: low | A3 | A4 }),
        scripted({ 0: A1 }),
        60,
      ),
    };
  }

  it.each([
    ['guard-cancel', false],
    ['guard-cancel-low', true],
  ] as const)('%s starts out of blockstun with 50 meter and spends exactly 50', (move, crouch) => {
    for (const mode of ['new', 'old'] as const) {
      const { initial, result } = blocked(50, crouch, mode);
      expect(starts(result.events)).toEqual([move]);
      expect(spent(result, move, initial)).toEqual([50, 0]);
      // It ends the pressure: player 1, still recovering, is hit.
      expect(result.events).toContainEqual(
        expect.objectContaining({ type: 'hit', attacker: 0, defender: 1, move }),
      );
    }
  });

  it('does not start with 49', () => {
    for (const crouch of [false, true]) {
      const { result } = blocked(49, crouch);
      expect(starts(result.events)).toEqual([]);
      expect(meterOf(result.state, 0)).toBe(49);
    }
  });

  it('does not start from neutral: A3 + A4 switches the Testament instead', () => {
    for (const [mode, move] of [
      ['new', 'turn-old'],
      ['old', 'turn-new'],
    ] as const) {
      const { events, state } = run(
        session({ meter: [100, 0], testament: [mode, 'new'], gap: 30_000 }),
        scripted({ 0: A3 | A4 }),
        idle,
        40,
      );
      expect(starts(events)).toEqual([move]);
      expect(meterOf(state, 0)).toBe(100);
    }
  });

  it('does not start out of hitstun', () => {
    // Player 1's open-hand hits on tick 4; the hitstun lasts until tick 21.
    const { events, state } = run(
      session({ meter: [97, 0] }),
      scripted({ 6: A3 | A4, 12: A3 | A4 }),
      scripted({ 0: A1 }),
      21,
    );
    expect(events).toContainEqual(expect.objectContaining({ type: 'hit', defender: 0 }));
    expect(starts(events)).toEqual([]);
    // 97 and the 3 for being hit: nothing was spent.
    expect(meterOf(state, 0)).toBe(100);
  });

  it('does not start during a move', () => {
    const { events, state } = run(
      session({ meter: [100, 0], gap: 30_000 }),
      scripted({ 0: A1, 3: A3 | A4 }),
      idle,
      13,
    );
    expect(starts(events)).toEqual(['open-hand']);
    expect(meterOf(state, 0)).toBe(100);
  });
});

// Ticket 0633: only a crouch-motion special holds a crouching tick for its standing move.
describe('from a crouch', () => {
  const play = (frames: readonly number[], mode: Mode = 'new') =>
    starts(
      run(session({ testament: [mode, 'new'], gap: 30_000 }), scripted(from(0, frames)), idle, 12)
        .events,
    );

  it('A3 + A4 is leg-sweep on the press tick, not a Testament switch (unchanged)', () => {
    const { events } = run(
      session({ gap: 30_000 }),
      scripted(from(0, [DOWN, DOWN | A3 | A4])),
      idle,
      12,
    );
    expect(starts(events)).toEqual(['leg-sweep']);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'move-start', frame: 1, move: 'leg-sweep' }),
    );
  });

  it('forward + A3 on the next tick is leg-sweep on the press tick, not finger-wag (unchanged)', () => {
    const { events } = run(
      session({ gap: 30_000 }),
      scripted(from(0, [DOWN, RIGHT | A3])),
      idle,
      12,
    );
    expect(starts(events)).toEqual(['leg-sweep']);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'move-start', frame: 1, move: 'leg-sweep' }),
    );
  });

  it('a motion special pressed on its first forward or back tick is that special', () => {
    // Before #633 the crouching normal of the button started instead.
    expect(play([DOWN, DOWN | RIGHT, RIGHT | A2])).toEqual(['outreach']);
    expect(play([DOWN, DOWN | RIGHT, RIGHT | A1], 'old')).toEqual(['collection']);
    expect(play([DOWN, DOWN | LEFT, LEFT | A3], 'old')).toEqual(['chain-swing']);
  });
});

describe('final-appeal', () => {
  const play = (meter: number) => {
    const initial = session({ meter: [meter, 0], testament: ['old', 'new'], gap: 30_000 });
    return {
      initial,
      result: run(initial, scripted(from(0, START['final-appeal'] ?? [])), idle, 20),
    };
  };

  it('starts with 50 meter and spends exactly 50', () => {
    const { initial, result } = play(50);
    expect(starts(result.events)).toEqual(['final-appeal']);
    expect(spent(result, 'final-appeal', initial)).toEqual([50, 0]);
  });

  it('does not start with 49: the same input is the overhead', () => {
    const { result } = play(49);
    expect(starts(result.events)).toEqual(['box-drop']);
    expect(meterOf(result.state, 0)).toBe(49);
  });
});
