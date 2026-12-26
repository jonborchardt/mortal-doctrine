// The character test helpers of `./testing` (ticket 0632) on the placeholder fighter: scripted
// policies and the run loop, a match to its end, a route through the cancel graph, the
// frame-data measurer and the README table check, the mirrored-match helpers and `coreMoves`.
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  compareFrameDataTable,
  coreMoves,
  frameDataTable,
  from,
  GAMEPLAY_CHARACTER,
  guardFrom,
  idle,
  MATCH_ARENA,
  measure,
  mirrorCombat,
  mirrorOf,
  play,
  playMatch,
  route,
  run,
  scripted,
  SHORT_MATCH_RULES,
  sorted,
  starts,
  type FrameDataOptions,
  type Policy,
} from '../src/testing';
import { createInitialState, FIGHTER_WIDTH, type SimulationState } from '../src/index';

const { LEFT, RIGHT, DOWN, A1, A2, A3 } = InputBit;
const { gameplay } = GAMEPLAY_CHARACTER;
const OPTIONS = {
  commands: gameplay.commands,
  combat: [gameplay.combat, gameplay.combat],
  movement: [gameplay.movement, gameplay.movement],
} as const;
const START: Readonly<Record<string, readonly InputFrame[]>> = {
  light: [A1],
  heavy: [A3],
  special: [DOWN, DOWN | RIGHT, RIGHT | A2],
};

/** The two fighters `gap` apart (point blank: the pushboxes touch), player 0 at x 40000. */
function session(gap = FIGHTER_WIDTH): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [f0, f1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...f0, x: 40_000 },
      { ...f1, x: 40_000 + gap },
    ],
  };
}

const FRAME_DATA: FrameDataOptions = {
  moves: gameplay.combat.moves,
  start: START,
  startState: (_id, { far }) => session(far ? 40_000 : FIGHTER_WIDTH),
  airPress: {},
  blockedMove: 'light',
};

describe('character test helpers', () => {
  it('scripted plays its frames by tick, mirrored for player 1; run steps them', () => {
    const policy = scripted(from(0, [RIGHT]));
    const state = session();
    expect([policy(state, 0), policy(state, 1)]).toEqual([RIGHT, LEFT]);
    const result = run(session(), scripted(from(2, [A1])), idle, 20);
    expect(result.states).toHaveLength(20);
    expect(result.state.frame).toBe(20);
    expect(starts(result.events)).toEqual(['light']);
    expect(starts(result.events, 1)).toEqual([]);
  });

  it('guardFrom blocks what comes', () => {
    const { events } = run(session(), scripted(from(0, [A3])), guardFrom(0), 30);
    expect(events.some((e) => e.type === 'block' && e.attacker === 0 && e.move === 'heavy')).toBe(
      true,
    );
    expect(events.some((e) => e.type === 'hit')).toBe(false);
  });

  it('playMatch plays to match-end', () => {
    const pressing: Policy = (state) => (state.frame % 20 === 0 ? A3 : 0);
    const { state, events } = playMatch(
      { ...OPTIONS, match: SHORT_MATCH_RULES, arena: MATCH_ARENA },
      [pressing, idle],
    );
    expect(state.match?.phase).toBe('match-end');
    expect(events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
  });

  it('route plays each step out of the one before and then the after policy', () => {
    const after: Policy = () => LEFT;
    const steps = route(['light', 'heavy', 'special'], {
      start: START,
      moves: gameplay.combat.moves,
      after,
    });
    const { events, states } = run(session(), steps, idle, 120);
    expect(steps.reached()).toBe(3);
    expect(starts(events)).toEqual(['light', 'heavy', 'special']);
    // Over: it plays `after` (player 0 faces right, so the frame is not mirrored).
    expect(steps(states.at(-1) ?? session(), 0)).toBe(LEFT);
    // A step that cannot start ends the route.
    const whiffed = route(['light', 'heavy'], {
      start: START,
      moves: gameplay.combat.moves,
      after,
    });
    run(session(40_000), whiffed, idle, 60);
    expect(whiffed.reached()).toBe(1);
  });

  it('measure reads a move from its scripted runs', () => {
    expect(measure('light', FRAME_DATA)).toMatchObject({
      move: 'light',
      startup: 3,
      active: 2,
      recovery: 6,
      total: 11,
      damage: [30],
      level: 'mid',
      reference: '',
    });
  });

  it('the README table check passes on the measured table and fails on an altered cell', () => {
    const rows = [measure('light', FRAME_DATA), measure('heavy', FRAME_DATA)];
    const readme = (table: string) =>
      `# Fighter\n\n<!-- frame-data:start -->\n\n${table}\n\n<!-- frame-data:end -->\n`;
    const table = frameDataTable(rows);
    const same = compareFrameDataTable(readme(table), rows);
    expect(same.matches).toBe(true);
    expect(same.readme).toEqual(same.measured);
    expect(same.table).toBe(table);
    const altered = compareFrameDataTable(readme(table.replace('| 3 |', '| 4 |')), rows);
    expect(altered.matches).toBe(false);
    expect(altered.readme).not.toEqual(altered.measured);
  });

  it('mirrorOf, mirrorCombat and sorted match a run with the sides swapped', () => {
    const match = { ...OPTIONS, arena: MATCH_ARENA };
    const inputs = Array.from({ length: 120 }, (_, tick): FrameInputs => [
      tick < 30 ? RIGHT : tick % 15 === 0 ? A1 : 0,
      tick % 25 === 0 ? A3 : 0,
    ]);
    const swapped = inputs.map(([one, two]): FrameInputs => [mirrorFrame(two), mirrorFrame(one)]);
    const ticks = play(inputs, createInitialState(match));
    const mirror = play(swapped, createInitialState(match));
    const width = createInitialState(match).arena.width;
    expect(ticks.flatMap((tick) => tick.events).some((e) => e.type === 'hit')).toBe(true);
    ticks.forEach(({ state, events }, tick) => {
      const other = mirror[tick];
      expect(
        other?.state.combat.map((fighter) => ({ ...fighter, data: null })),
        `combat after tick ${tick}`,
      ).toEqual([mirrorCombat(state.combat[1], width), mirrorCombat(state.combat[0], width)]);
      expect(sorted(other?.events ?? []), `events of tick ${tick}`).toEqual(
        sorted(events.map((event) => mirrorOf(event, width))),
      );
    });
  });

  it('mirrorOf swaps the player of a resource-change and keeps the rest', () => {
    const change = {
      type: 'resource-change',
      frame: 9,
      player: 0,
      resource: 'meter',
      amount: -25,
      value: 25,
      cause: 'cancel-cost',
      move: 'super',
    } as const;
    expect(mirrorOf(change, 100_000)).toEqual({ ...change, player: 1 });
    expect(mirrorOf({ ...change, player: 1 }, 100_000)).toEqual(change);
  });

  it('coreMoves keeps the most started moves up to 80% of the starts, ties by id', () => {
    expect(coreMoves({ starts: { a: 5, b: 3, c: 1, d: 1 } })).toEqual(['a', 'b']);
    expect(coreMoves({ starts: { b: 2, a: 2, c: 1 } })).toEqual(['a', 'b']);
    expect(coreMoves({ starts: {} })).toEqual([]);
  });
});
