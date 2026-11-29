// The input buffer on the combat slice alone (`updateCombatActions`): the boundary table, ageing,
// single use, frozen ticks and the schema. Through `step`: packages/simulation/tests/
// buffer-cancels.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  updateCombatActions,
  type CombatAction,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
} from '../src/index';
import { FIXTURE_COMBAT_DATA, JAB } from '../src/testing';

const STANDING: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
const FIGHTERS = [STANDING, { ...STANDING, x: 80_000, facing: -1 }] as const;
const NEUTRAL: CombatAction = { kind: 'neutral' };
type Buffered = CombatSlice[number]['buffered'];

/** Player 0 with `action` and a buffer of `buffer` frames; player 1 neutral. */
const slice = (
  action: CombatAction,
  buffer: number,
  buffered: Buffered = [],
  hitstop = 0,
): CombatSlice => {
  const data = { ...FIXTURE_COMBAT_DATA, buffer };
  const value: CombatSlice = [
    { data, action, health: 1000, hitstop, buffered, combo: null },
    { data, action: NEUTRAL, health: 1000, hitstop, buffered: [], combo: null },
  ];
  expect(combatSliceSchema.parse(value)).toEqual(value);
  return value;
};

/** Runs phase 3 for `ticks` ticks; `presses[t]` are player 0's command ids on tick `t`. */
function run(start: CombatSlice, presses: Record<number, readonly string[]>, ticks: number) {
  let current = start;
  const events: CombatEvent[] = [];
  const buffered: Buffered[] = [];
  for (let frame = 0; frame < ticks; frame++) {
    const commands = (presses[frame] ?? []).map((command) => ({ player: 0 as const, command }));
    const result = updateCombatActions(current, { frame, fighters: FIGHTERS, commands });
    expect(combatSliceSchema.parse(result.slice)).toEqual(result.slice);
    current = result.slice;
    events.push(...result.events);
    buffered.push(current[0].buffered);
  }
  const starts = events.flatMap((event) =>
    event.type === 'move-start' ? [`${event.move} ${event.frame}`] : [],
  );
  return { slice: current, events, buffered, starts };
}

const stun = (kind: 'hitstun' | 'blockstun' | 'landing', frames: number): CombatAction => ({
  kind: 'stun',
  stun: kind,
  frames,
  velocity: null,
});

describe('the buffer boundary', () => {
  // Each start action lets player 0 act again on tick A = 5.
  const A = 5;
  const CASES: [name: string, action: CombatAction][] = [
    // Jab frame 3 before tick 0: frames 4..8 on ticks 0..4, neutral on tick 5.
    ['recovery', { kind: 'move', move: JAB.id, frame: 3, connected: [], blocked: [] }],
    ['hitstun', stun('hitstun', A)],
    ['blockstun', stun('blockstun', A)],
    ['landing recovery', stun('landing', A)],
  ];

  it.each(CASES)(
    '%s: a command on tick A − B starts on A, one on A − B − 1 never',
    (_n, action) => {
      const table = [0, 1, 4].map((buffer) => {
        const inTime = run(slice(action, buffer), { [A - buffer]: ['kick'] }, 12);
        const early = run(slice(action, buffer), { [A - buffer - 1]: ['kick'] }, 12);
        if (buffer === 0) {
          expect(inTime.buffered.every((entries) => entries.length === 0)).toBe(true);
          expect(early.buffered.every((entries) => entries.length === 0)).toBe(true);
        }
        return [buffer, inTime.starts, early.starts];
      });
      // B | pressed on A − B | pressed on A − B − 1
      expect(table).toEqual([
        [0, [`flick ${A}`], []],
        [1, [`flick ${A}`], []],
        [4, [`flick ${A}`], []],
      ]);
    },
  );
});

describe('ageing and single use', () => {
  const frames = (buffered: readonly Buffered[]) =>
    buffered.map((entries) => entries.map((entry) => `${entry.command} ${entry.frames}`).join());

  it('an unused entry counts B..1 on unfrozen ticks and is then gone', () => {
    // Hitstun 8, buffer 3: pressed on tick 0, usable on ticks 1..3, control returns on tick 8.
    const result = run(slice(stun('hitstun', 8), 3), { 0: ['kick'] }, 12);
    expect(frames(result.buffered).slice(0, 5)).toEqual(['kick 3', 'kick 2', 'kick 1', '', '']);
    expect(result.starts).toEqual([]);
  });

  it('pressing again resets frames to B and keeps the entry’s place', () => {
    const result = run(slice(stun('hitstun', 8), 3), { 0: ['kick'], 1: ['punch'], 2: ['kick'] }, 7);
    expect(frames(result.buffered)).toEqual([
      'kick 3',
      'kick 2,punch 3',
      'kick 3,punch 2',
      'kick 2,punch 1',
      'kick 1',
      '',
      '',
    ]);
  });

  it('a buffered command starts exactly one move and empties the whole buffer', () => {
    // Punch and kick are both buffered; the jab is first in move-list order. The flick never
    // starts, although the jab (9 frames) ends well inside the run.
    const result = run(slice(stun('hitstun', 2), 5), { 0: ['kick'], 1: ['punch'] }, 30);
    expect(result.starts).toEqual(['jab 2']);
    expect(frames(result.buffered).slice(0, 4)).toEqual(['kick 5', 'kick 4,punch 5', '', '']);
    expect(result.events.map((event) => event.type)).toEqual([
      'stun-end',
      'move-start',
      'move-end',
    ]);
  });

  it('the other commands of the tick a move starts on are not buffered', () => {
    const result = run(slice(NEUTRAL, 5), { 0: ['punch', 'kick'] }, 30);
    expect(result.starts).toEqual(['jab 0']);
    expect(result.buffered[0]).toEqual([]);
  });

  it('a neutral fighter buffers a command that fits no move in its stance (ticket 0303)', () => {
    // No fixture move starts from `heavy` in the air; `two-hit` starts from it standing.
    const airborne: CombatFighter = { ...STANDING, y: 5000, grounded: false };
    const first = updateCombatActions(slice(NEUTRAL, 5), {
      frame: 0,
      fighters: [airborne, FIGHTERS[1]],
      commands: [{ player: 0, command: 'heavy' }],
    });
    expect(first.slice[0].buffered).toEqual([{ command: 'heavy', frames: 5 }]);
    expect(first.events).toEqual([]);
    expect(combatSliceSchema.parse(first.slice)).toEqual(first.slice);
    const landed = updateCombatActions(first.slice, { frame: 1, fighters: FIGHTERS, commands: [] });
    expect(landed.events).toEqual([{ type: 'move-start', frame: 1, player: 0, move: 'two-hit' }]);
    expect(landed.slice[0].buffered).toEqual([]);
  });

  it('player 1’s commands never enter player 0’s buffer', () => {
    const result = updateCombatActions(slice(stun('hitstun', 4), 5), {
      frame: 0,
      fighters: FIGHTERS,
      commands: [{ player: 1, command: 'kick' }],
    });
    expect(result.slice[0].buffered).toEqual([]);
  });
});

describe('frozen ticks', () => {
  const inJab: CombatAction = { kind: 'move', move: JAB.id, frame: 3, connected: [0], blocked: [] };

  it('record commands without ageing, and change nothing else', () => {
    const start = slice(inJab, 3, [{ command: 'heavy', frames: 2 }], 2);
    const first = updateCombatActions(start, {
      frame: 0,
      fighters: FIGHTERS,
      commands: [
        { player: 0, command: 'kick' },
        { player: 0, command: 'kick' },
      ],
    });
    expect(first.events).toEqual([]);
    expect(first.slice[0]).toEqual({
      ...start[0],
      buffered: [
        { command: 'heavy', frames: 2 },
        { command: 'kick', frames: 3 },
      ],
    });
    expect(first.slice[1]).toEqual(start[1]);
    const second = updateCombatActions(first.slice, { frame: 1, fighters: FIGHTERS, commands: [] });
    expect(second.slice).toEqual(first.slice);
  });

  it('record nothing with buffer 0', () => {
    const start = slice(inJab, 0, [], 2);
    const result = updateCombatActions(start, {
      frame: 0,
      fighters: FIGHTERS,
      commands: [{ player: 0, command: 'kick' }],
    });
    expect(result.slice).toEqual(start);
  });
});

describe('schema', () => {
  const paths = (value: unknown) =>
    combatSliceSchema.safeParse(value).error?.issues.map((issue) => issue.path.join('.'));
  const withBuffered = (buffered: unknown) => {
    const [p0, p1] = slice(NEUTRAL, 3);
    return [{ ...p0, buffered }, p1];
  };

  it('rejects a negative buffer', () => {
    const result = fighterCombatDataSchema.safeParse({ ...FIXTURE_COMBAT_DATA, buffer: -1 });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['buffer']);
  });

  it('rejects buffered frames of 0 or above the buffer, and a duplicate command', () => {
    expect(paths(withBuffered([{ command: 'kick', frames: 3 }]))).toBeUndefined();
    expect(paths(withBuffered([{ command: 'kick', frames: 0 }]))).toEqual(['0.buffered.0.frames']);
    expect(paths(withBuffered([{ command: 'kick', frames: 4 }]))).toEqual(['0.buffered.0.frames']);
    expect(
      paths(
        withBuffered([
          { command: 'kick', frames: 1 },
          { command: 'kick', frames: 2 },
        ]),
      ),
    ).toEqual(['0.buffered.1.command']);
    expect(paths(withBuffered(undefined))).toEqual(['0.buffered']);
  });
});
