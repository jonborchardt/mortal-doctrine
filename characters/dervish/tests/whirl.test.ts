// The Whirl (A4): the `whirl` counter and the timed `trance`, and the three uses of `meter`:
// the guard cancel, `grand-finale` and the advancing cancel.
import { moveAvailability } from '@mortal-doctrine/combat';
import { createInitialState, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  A1,
  A3,
  A4,
  DOWN,
  from,
  guardFrom,
  hold,
  idle,
  inTrance,
  LEFT,
  meterOf,
  moveById,
  OPTIONS,
  route,
  run,
  scripted,
  session,
  START,
  starts,
  TRANCE_FRAMES,
  UP,
  whirlOf,
  type Run,
  type Setup,
} from './harness';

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

/** Player 0's whirl changes, as `state-change` values. */
const whirlChanges = ({ events }: Run): number[] =>
  events.flatMap((e) =>
    e.type === 'state-change' && e.player === 0 && e.state === 'whirl' ? [e.value] : [],
  );

/** `id` by player 0 against a defender that takes it, guards it or is out of reach. */
function play(id: string, outcome: 'hit' | 'block' | 'whiff', setup: Setup = {}): Run {
  const air = moveById(id).stance === 'airborne';
  const low = moveById(id).hitboxes[0]?.boxes[0]?.level === 'low';
  // A jump-in: the button 22 ticks after the jump.
  const frames = air ? [UP, ...Array<number>(21).fill(0), START[id]?.[1] ?? 0] : (START[id] ?? []);
  return run(
    session({ ...setup, gap: outcome === 'whiff' ? 40_000 : 6000 }),
    scripted(from(0, frames)),
    // The guard from the tick the move starts: held earlier, it would walk away from a jump.
    outcome === 'block' ? guardFrom(frames.length - 1, low) : idle,
    100,
  );
}

/** `moveAvailability`'s reasons for `move`, from neutral, standing. */
function reasons(setup: Setup, move: string) {
  const state = session({ ...setup, gap: 30_000 });
  return moveAvailability(state.combat, state.fighters, 0).moves.find(
    (entry) => entry.move === move,
  )?.reasons;
}
const unmet = (index: number) => ({ kind: 'requires', list: 'move', index });

describe('building whirl', () => {
  it.each(['spin', 'low-spin'])('%s adds 1 when it starts, also on a whiff', (id) => {
    for (const outcome of ['whiff', 'hit', 'block'] as const) {
      const result = play(id, outcome);
      expect(starts(result.events), outcome).toEqual([id]);
      const start = result.events.find((e) => e.type === 'move-start');
      // On the tick the move starts, whatever follows.
      expect(result.events, outcome).toContainEqual({
        type: 'state-change',
        frame: start?.frame,
        player: 0,
        state: 'whirl',
        value: 1,
      });
      expect(whirlChanges(result), outcome).toEqual([1]);
    }
  });

  it.each(['air-spin', 'reel', 'updraft'])('%s adds 1 on hit and nothing on block', (id) => {
    const hit = play(id, 'hit');
    expect(hit.events).toContainEqual(expect.objectContaining({ type: 'hit', move: id }));
    expect(whirlChanges(hit)).toEqual([1]);
    const blocked = play(id, 'block');
    expect(blocked.events).toContainEqual(expect.objectContaining({ type: 'block', move: id }));
    expect(blocked.events.filter((e) => e.type === 'hit')).toEqual([]);
    expect(whirlChanges(blocked)).toEqual([]);
    expect(whirlChanges(play(id, 'whiff'))).toEqual([]);
  });

  it('reel builds on its first hit only', () => {
    const { events } = play('reel', 'hit');
    const hits = events.filter((e) => e.type === 'hit' && e.move === 'reel');
    expect(hits).toHaveLength(2);
    expect(events.filter((e) => e.type === 'state-change')).toEqual([
      { type: 'state-change', frame: hits[0]?.frame, player: 0, state: 'whirl', value: 1 },
    ]);
  });

  it('stops at 3', () => {
    // Four whiffed spins from 0: 1, 2, 3 and then no change.
    const four = run(
      session({ gap: 40_000 }),
      scripted({ 0: A4, 40: A4, 80: A4, 120: A4 }),
      idle,
      160,
    );
    expect(starts(four.events)).toEqual(['spin', 'spin', 'spin', 'spin']);
    expect(whirlChanges(four)).toEqual([1, 2, 3]);
    expect(whirlOf(four.state)).toBe(3);
    // And a hit that builds, at 3.
    const hit = play('reel', 'hit', { whirl: [3, 0] });
    expect(hit.events).toContainEqual(expect.objectContaining({ type: 'hit', move: 'reel' }));
    expect(whirlOf(hit.state)).toBe(3);
  });
});

describe('the follow-ups', () => {
  it.each([
    ['over-turn', 'streamer-lash'],
    ['under-turn', 'palm'],
  ] as const)('%s is unavailable at 0 whirl: the input starts %s', (id, button) => {
    expect(reasons({}, id)).toEqual([unmet(0)]);
    const { events, state } = run(
      session({ gap: 30_000 }),
      scripted(from(0, START[id] ?? [])),
      idle,
      12,
    );
    expect(starts(events)).toEqual([button]);
    expect(whirlOf(state)).toBe(0);
  });

  it.each(['over-turn', 'under-turn'])('%s is available at 1 whirl and spends 1', (id) => {
    for (const whirl of [1, 2, 3]) {
      expect(reasons({ whirl: [whirl, 0] }, id)).toEqual([]);
      const result = run(
        session({ whirl: [whirl, 0], gap: 30_000 }),
        scripted(from(0, START[id] ?? [])),
        idle,
        12,
      );
      expect(starts(result.events)).toEqual([id]);
      expect(whirlChanges(result)).toEqual([whirl - 1]);
    }
  });
});

describe('the trance', () => {
  it('enter-trance is available only at 3 whirl with the trance off', () => {
    expect(reasons({ whirl: [3, 0] }, 'enter-trance')).toEqual([]);
    for (const whirl of [0, 1, 2]) {
      expect(reasons({ whirl: [whirl, 0] }, 'enter-trance'), `${whirl}`).toEqual([unmet(0)]);
      // The input then starts spin (quarter-circle back + A4 also fires A4).
      const { events } = run(
        session({ whirl: [whirl, 0], gap: 30_000 }),
        scripted(from(0, START['enter-trance'] ?? [])),
        idle,
        12,
      );
      expect(starts(events), `${whirl}`).toEqual(['spin']);
    }
    // In a trance, at 3 whirl (built during it): the trance condition fails.
    expect(reasons({ whirl: [3, 0], trance: [true, false] }, 'enter-trance')).toEqual([unmet(1)]);
    expect(reasons({ whirl: [2, 0], trance: [true, false] }, 'enter-trance')).toEqual([
      unmet(0),
      unmet(1),
    ]);
  });

  it('it clears the whirl and enters the trance on the tick it starts', () => {
    const { events, state } = run(
      session({ whirl: [3, 0], gap: 30_000 }),
      scripted(from(0, START['enter-trance'] ?? [])),
      idle,
      12,
    );
    expect(events.filter((e) => e.type !== 'command')).toEqual([
      { type: 'move-start', frame: 3, player: 0, move: 'enter-trance' },
      { type: 'state-change', frame: 3, player: 0, state: 'whirl', value: 0 },
      { type: 'state-change', frame: 3, player: 0, state: 'trance', value: 1 },
    ]);
    expect(whirlOf(state)).toBe(0);
    expect(inTrance(state)).toBe(true);
  });

  it('he cannot block during enter-trance', () => {
    // Player 1's palm, pressed on sight, hits him although he holds back.
    const { events, state } = run(
      session({ whirl: [3, 0] }),
      scripted(from(0, START['enter-trance'] ?? []), hold(4, 30, LEFT)),
      scripted({ 6: A1 }),
      30,
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'hit', attacker: 1, defender: 0, move: 'palm' }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'move-end', move: 'enter-trance', reason: 'interrupted' }),
    );
    // The trance was entered at the start, so it runs all the same.
    expect(inTrance(state)).toBe(true);
  });

  const PAIRS = [
    ['A4', 'spin', 'trance-spin'],
    ['quarter-circle forward + A2', 'reel', 'trance-reel'],
    ['quarter-circle back + A3', 'over-turn', 'trance-over-turn'],
    ['quarter-circle back + A1', 'under-turn', 'trance-under-turn'],
  ] as const;

  it.each(PAIRS)('%s starts %s outside a trance and %s in one', (_input, plain, enhanced) => {
    // One whirl banked, so that the plain follow-up's own condition holds in both.
    const off = { whirl: [1, 0] } as const;
    const on = { whirl: [1, 0], trance: [true, false] } as const;
    expect(reasons(off, enhanced)).toEqual([unmet(0)]);
    expect(reasons(on, enhanced)).toEqual([]);
    for (const [setup, move] of [
      [off, plain],
      [on, enhanced],
    ] as const) {
      const played = run(
        session({ ...setup, gap: 30_000 }),
        scripted(from(0, START[plain] ?? [])),
        idle,
        8,
      );
      expect(starts(played.events)).toEqual([move]);
    }
  });

  it('in a trance the four trance moves are available; spin, reel and enter-trance are not', () => {
    const on = { whirl: [3, 0], trance: [true, false] } as const;
    const off = { whirl: [3, 0] } as const;
    for (const [, , enhanced] of PAIRS) {
      expect(reasons(on, enhanced), enhanced).toEqual([]);
      expect(reasons(off, enhanced), enhanced).toEqual([unmet(0)]);
    }
    for (const plain of ['spin', 'reel']) {
      expect(reasons(on, plain), plain).toEqual([unmet(0)]);
      expect(reasons(off, plain), plain).toEqual([]);
    }
    expect(reasons(on, 'enter-trance')).toEqual([unmet(1)]);
    expect(reasons(off, 'enter-trance')).toEqual([]);
  });

  it('in a trance the plain follow-ups never start, with whirl or without: no whirl is spent', () => {
    // `over-turn` and `under-turn` carry no trance condition (dervish.md): `moveAvailability`,
    // which answers per move, lists them by their whirl alone. They are unavailable in a trance
    // because the trance move of the same command is first in the list and always starts.
    for (const whirl of [0, 1, 3]) {
      const setup = { whirl: [whirl, 0], trance: [true, false] } as const;
      for (const plain of ['over-turn', 'under-turn']) {
        expect(reasons(setup, plain)).toEqual(whirl === 0 ? [unmet(0)] : []);
        const { events, state } = run(
          session({ ...setup, gap: 30_000 }),
          scripted(from(0, START[plain] ?? [])),
          idle,
          8,
        );
        expect(starts(events)).toEqual([`trance-${plain}`]);
        expect(whirlOf(state)).toBe(whirl);
      }
    }
  });

  it('low-spin, air-spin and updraft work the same in a trance and still build whirl', () => {
    const on = { trance: [true, false] } as const;
    for (const id of ['low-spin', 'air-spin', 'updraft']) {
      expect(
        reasons(on, id)?.filter(({ kind }) => kind === 'requires'),
        id,
      ).toEqual([]);
      const result = play(id, 'hit', on);
      expect(starts(result.events), id).toEqual([id]);
      expect(whirlChanges(result), id).toEqual([1]);
    }
  });

  it(`returns to off after its ${TRANCE_FRAMES} unfrozen ticks, with no move`, () => {
    const initial = session({ whirl: [3, 0], gap: 30_000 });
    const inputs = START['enter-trance'] ?? [];
    const { events, states } = run(initial, scripted(from(0, inputs)), idle, TRANCE_FRAMES + 20);
    const entered = inputs.length - 1;
    const changes = events.filter((e) => e.type === 'state-change' && e.state === 'trance');
    expect(changes).toEqual([
      { type: 'state-change', frame: entered, player: 0, state: 'trance', value: 1 },
      {
        type: 'state-change',
        frame: entered + TRANCE_FRAMES,
        player: 0,
        state: 'trance',
        value: 0,
      },
    ]);
    // On: after the tick it was entered on, up to the tick before the change.
    expect(inTrance(states[entered] ?? initial)).toBe(true);
    expect(inTrance(states[entered + TRANCE_FRAMES - 1] ?? initial)).toBe(true);
    expect(inTrance(states[entered + TRANCE_FRAMES] ?? initial)).toBe(false);
    // No move ended it: the only move of the run is enter-trance, long over.
    expect(starts(events)).toEqual(['enter-trance']);
    expect(events.find((e) => e.type === 'move-end')?.frame).toBeLessThan(entered + 40);
  });

  it('hitstop does not count toward its timer', () => {
    // In a trance from tick 0; a landed palm freezes both fighters for its hitstop.
    const hitstop = moveById('palm').hitboxes[0]?.boxes[0]?.hitstop ?? 0;
    expect(hitstop).toBeGreaterThan(0);
    const end = (result: Run) =>
      result.events.find((e) => e.type === 'state-change' && e.state === 'trance')?.frame;
    const whiff = run(
      session({ trance: [true, false], gap: 30_000 }),
      scripted({ 0: A1 }),
      idle,
      TRANCE_FRAMES + 20,
    );
    const landed = run(
      session({ trance: [true, false] }),
      scripted({ 0: A1 }),
      idle,
      TRANCE_FRAMES + 20,
    );
    expect(landed.events).toContainEqual(expect.objectContaining({ type: 'hit', move: 'palm' }));
    expect(end(whiff)).toBe(TRANCE_FRAMES - 1);
    expect(end(landed)).toBe(TRANCE_FRAMES - 1 + hitstop);
  });

  it('a round reset returns whirl to 0 and the trance to off, and keeps the meter', () => {
    // A short match in a narrow arena: 5 ticks of intro, a 95-tick round. Three spins would not
    // fit in it, so player 0 starts the match with 3 whirl (a crafted state).
    const base = createInitialState({
      ...OPTIONS,
      arena: { width: 40_000, maxSeparation: 7000 },
      match: { roundsToWin: 2, introFrames: 5, roundEndFrames: 7, timerFrames: 95 },
    });
    const [c0, c1] = base.combat;
    const initial: SimulationState = {
      ...base,
      combat: [{ ...c0, state: { whirl: 3, trance: 0 } }, c1],
    };
    // A landed palm (3 meter), then enter-trance, then a landed low-spin (5 meter; 1 whirl inside the trance,
    // where A4 standing is trance-spin). Round 1 is his on time.
    const { events, states } = run(
      initial,
      scripted({ 5: A1 }, from(22, START['enter-trance'] ?? []), from(62, [DOWN, DOWN | A4])),
      idle,
      130,
    );
    expect(starts(events)).toEqual(['palm', 'enter-trance', 'low-spin']);
    const after = (frame: number) => states[frame] ?? initial;
    const end = events.find(({ type }) => type === 'round-end');
    const next = events.find((e) => e.type === 'round-start' && e.round === 2);
    expect(end).toMatchObject({ round: 1, winner: 0 });
    expect(next).toBeDefined();
    const before = after(end?.frame ?? 0);
    expect([whirlOf(before), inTrance(before), meterOf(before, 0)]).toEqual([1, true, 8]);
    // The reset is on the last tick of the round end: the state before round 2's first tick.
    const reset = after((next?.frame ?? 0) - 1);
    expect(reset.match?.round).toBe(2);
    expect([whirlOf(reset), inTrance(reset), meterOf(reset, 0)]).toEqual([0, false, 8]);
    expect(reset.combat[0].stateTimers).toBeUndefined();
  });
});

describe('the guard cancel', () => {
  /**
   * Player 1's palm on tick 0, guarded by player 0 (the block is on tick 4, its hitstop until
   * tick 8), who presses A3 + A4 on tick 6.
   */
  function blocked(meter: number, crouch = false, trance = false) {
    const low = crouch ? DOWN : 0;
    const initial = session({ meter: [meter, 0], trance: [trance, false] });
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
    for (const trance of [false, true]) {
      const { initial, result } = blocked(50, crouch, trance);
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

  it('does not start from neutral: A3 + A4 there starts spin', () => {
    for (const [trance, move] of [
      [false, 'spin'],
      [true, 'trance-spin'],
    ] as const) {
      const { events, state } = run(
        session({ meter: [100, 0], trance: [trance, false], gap: 30_000 }),
        scripted({ 0: A3 | A4 }),
        idle,
        40,
      );
      expect(starts(events)).toEqual([move]);
      expect(meterOf(state, 0)).toBe(100);
    }
  });

  it('does not start out of hitstun', () => {
    // Player 1's palm hits on tick 4; the hitstun lasts until tick 21.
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
    expect(starts(events)).toEqual(['palm']);
    expect(meterOf(state, 0)).toBe(100);
  });
});

describe('grand-finale', () => {
  const start = (meter: number, trance: boolean) => {
    const initial = session({ meter: [meter, 0], trance: [trance, false], gap: 30_000 });
    return {
      initial,
      result: run(initial, scripted(from(0, START['grand-finale'] ?? [])), idle, 20),
    };
  };

  it.each([false, true])('starts with 50 meter and spends exactly 50 (in a trance: %s)', (on) => {
    const { initial, result } = start(50, on);
    expect(starts(result.events)).toEqual(['grand-finale']);
    expect(spent(result, 'grand-finale', initial)).toEqual([50, 0]);
  });

  it('does not start with 49: the same input is streamer-lash', () => {
    const { result } = start(49, false);
    expect(starts(result.events)).toEqual(['streamer-lash']);
    expect(meterOf(result.state, 0)).toBe(49);
  });
});

describe('the costed advancing cancel', () => {
  // Every 25-meter entry, with the outcome its `on` needs and what the source's own hits gain
  // before the window opens.
  const CANCELS = [
    ['spin', 'reel', 'hit', 6],
    ['over-turn', 'reel', 'hit', 7],
    ['under-turn', 'reel', 'block', 3],
    ['trance-spin', 'trance-reel', 'hit', 8],
    ['trance-over-turn', 'trance-reel', 'hit', 7],
    ['trance-under-turn', 'trance-reel', 'block', 3],
  ] as const;

  function cancelled(source: string, into: string, outcome: 'hit' | 'block', meter: number) {
    const low = moveById(source).hitboxes[0]?.boxes[0]?.level === 'low';
    const initial = session({
      trance: [source.startsWith('trance-'), false],
      whirl: [1, 0],
      meter: [meter, 0],
    });
    const defender = outcome === 'block' ? guardFrom(0, low) : idle;
    return { initial, result: run(initial, route([source, into]), defender, 120) };
  }

  it.each(CANCELS)(
    '%s into %s is taken with 25 meter and spends exactly 25',
    (source, into, outcome, gained) => {
      const { initial, result } = cancelled(source, into, outcome, 25 - gained);
      expect(starts(result.events)).toEqual([source, into]);
      expect(spent(result, into, initial)).toEqual([25, 0]);
    },
  );

  it.each(CANCELS)('%s into %s is not taken with 24', (source, into, outcome, gained) => {
    const { result } = cancelled(source, into, outcome, 24 - gained);
    expect(starts(result.events)).toEqual([source]);
    expect(meterOf(result.state, 0)).toBe(24);
  });
});
