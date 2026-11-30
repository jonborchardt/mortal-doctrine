// Move motion on the combat slice alone: the `motion` schema and `moveMotion`. Through `step`
// (lunges, the corner, hitstop, interrupts, cancels, the hop, restore):
// packages/simulation/tests/motion.test.ts.
import { describe, expect, it } from 'vitest';
import {
  fighterCombatDataSchema,
  initialCombat,
  moveMotion,
  moveSchema,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
} from '../src/index';
import { CHAIN_LIGHT, MOTION_COMBAT_DATA, MOVE_SET_LUNGE } from '../src/testing';

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

describe('motion schema', () => {
  // The lunge is 19 frames long: valid frames are 0..18.
  const paths = (motion: unknown) => pathsOf(moveSchema.safeParse({ ...MOVE_SET_LUNGE, motion }));

  it('accepts valid motion and a move without it', () => {
    expect(paths(undefined)).toBeUndefined();
    expect(paths([])).toBeUndefined();
    expect(paths([{ from: 0, to: 18, vx: -2_147_483_648, vy: 2_147_483_647 }])).toBeUndefined();
    expect(
      paths([
        { from: 0, to: 0, vx: 0, vy: 900 },
        { from: 1, to: 1, vx: 500, vy: 0 },
        { from: 5, to: 18, vx: 0, vy: 0 },
      ]),
    ).toBeUndefined();
    // Existing data without `motion` parses unchanged, with no `motion` key added.
    expect(moveSchema.parse(CHAIN_LIGHT)).toEqual(CHAIN_LIGHT);
    expect('motion' in moveSchema.parse(CHAIN_LIGHT)).toBe(false);
    expect(fighterCombatDataSchema.parse(MOTION_COMBAT_DATA)).toEqual(MOTION_COMBAT_DATA);
  });

  it('rejects each invalid range with its path', () => {
    const range = { from: 1, to: 6, vx: 1000, vy: 0 };
    expect(paths([{ ...range, vx: 1.5 }])).toEqual(['motion.0.vx']);
    expect(paths([{ ...range, vy: 2_147_483_648 }])).toEqual(['motion.0.vy']);
    expect(paths([{ ...range, from: -1 }])).toEqual(['motion.0.from']);
    expect(paths([{ ...range, to: 0.5 }])).toEqual(['motion.0.to']);
    expect(paths([{ ...range, extra: 1 }])).toEqual(['motion.0']);
    expect(paths([{ ...range, from: 7 }])).toEqual(['motion.0.to']);
    expect(paths([{ ...range, to: 19 }])).toEqual(['motion.0.to']);
    expect(paths([range, { ...range, from: 6, to: 8 }])).toEqual(['motion.1.from']);
    expect(paths([range, { ...range, from: 0, to: 0 }])).toEqual(['motion.1.from']);
    expect(paths({})).toEqual(['motion']);
    // Inside fighter data, the path names the move.
    const data = { ...MOTION_COMBAT_DATA, moves: [{ ...MOVE_SET_LUNGE, motion: [range, range] }] };
    expect(pathsOf(fighterCombatDataSchema.safeParse(data))).toEqual(['moves.0.motion.1.from']);
  });
});

describe('moveMotion', () => {
  const fighter = (x: number, facing: 1 | -1): CombatFighter => ({
    x,
    y: 0,
    grounded: true,
    crouching: false,
    facing,
  });
  const lungeAt = (frame: number): CombatAction => ({
    kind: 'move',
    move: 'lunge',
    frame,
    connected: [],
    blocked: [],
  });
  const sliceWith = (a0: CombatAction, a1: CombatAction, hitstop = 0): CombatSlice => {
    const [c0, c1] = initialCombat([MOTION_COMBAT_DATA, MOTION_COMBAT_DATA]);
    return [
      { ...c0, action: a0, hitstop },
      { ...c1, action: a1, hitstop },
    ];
  };
  const fighters = [fighter(20_000, 1), fighter(60_000, -1)] as const;

  it('gives the range velocity on frames inside a range, by facing, and null elsewhere', () => {
    const table = Array.from({ length: 19 }, (_, frame) =>
      moveMotion(sliceWith(lungeAt(frame), lungeAt(frame)), fighters),
    );
    table.forEach((velocity, frame) => {
      const inside = frame >= 1 && frame <= 6;
      expect(velocity, `frame ${frame}`).toEqual(
        inside
          ? [
              { vx: 1000, vy: 0 },
              { vx: -1000, vy: 0 },
            ]
          : [null, null],
      );
    });
  });

  it('is null for a neutral or stunned fighter, a move without motion and during hitstop', () => {
    const neutral: CombatAction = { kind: 'neutral' };
    const stun: CombatAction = { kind: 'stun', stun: 'hitstun', frames: 3, velocity: null };
    const light: CombatAction = {
      kind: 'move',
      move: 'light',
      frame: 2,
      connected: [],
      blocked: [],
    };
    expect(moveMotion(sliceWith(neutral, stun), fighters)).toEqual([null, null]);
    expect(moveMotion(sliceWith(light, lungeAt(2)), fighters)).toEqual([
      null,
      { vx: -1000, vy: 0 },
    ]);
    expect(moveMotion(sliceWith(lungeAt(2), lungeAt(2), 3), fighters)).toEqual([null, null]);
  });

  it('keeps a mirrored vx of 0 as +0', () => {
    const data = {
      ...MOTION_COMBAT_DATA,
      moves: [{ ...MOVE_SET_LUNGE, motion: [{ from: 0, to: 18, vx: 0, vy: 0 }] }],
    };
    const [c0, c1] = initialCombat([data, data]);
    const slice: CombatSlice = [
      { ...c0, action: lungeAt(0) },
      { ...c1, action: lungeAt(0) },
    ];
    const [, left] = moveMotion(slice, fighters);
    expect(Object.is(left?.vx, 0)).toBe(true);
  });
});
