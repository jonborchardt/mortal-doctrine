// The proximity guard on the combat slice alone: the `proximity` schema, the projected box in
// `combatBoxes`, `updateProximityGuard` and the `guarding` flag's schema. Through `step`
// (walking, friction, timing, the block that follows): packages/simulation/tests/
// proximity-guard.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatBoxes,
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  moveSchema,
  updateCombatHits,
  updateProximityGuard,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
} from '../src/index';
import {
  CHAIN_LIGHT,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetFighter,
} from '../src/testing';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
);

const { LEFT, RIGHT, UP, DOWN } = InputBit;

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const fighter = (x: number, facing: 1 | -1, patch: Partial<CombatFighter> = {}): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching: false,
  facing,
  ...patch,
});
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});
const overheadAt = (frame: number) => inMove('overhead', frame);
const NEUTRAL: CombatAction = { kind: 'neutral' };
/** Both fighters with the move set, in the given actions. */
function slice(p0: CombatAction, p1: CombatAction = NEUTRAL): CombatSlice {
  const [a, b] = initialCombat([FIGHTER, FIGHTER]);
  return combatSliceSchema.parse([
    { ...a, action: p0 },
    { ...b, action: p1 },
  ]);
}

describe('proximity schema', () => {
  const paths = (proximity: unknown) =>
    pathsOf(moveSchema.safeParse({ ...MOVE_SET_OVERHEAD, proximity }));

  it('accepts a box and a move without one', () => {
    expect(paths(undefined)).toBeUndefined();
    expect(paths({ x: -2_147_483_648, y: 0, width: 1, height: 2_147_483_647 })).toBeUndefined();
    // Existing data without the field parses unchanged, with no key added.
    expect(moveSchema.parse(CHAIN_LIGHT)).toEqual(CHAIN_LIGHT);
    expect('proximity' in moveSchema.parse(CHAIN_LIGHT)).toBe(false);
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
  });

  it('rejects a malformed box with its path', () => {
    const box = { x: 0, y: 0, width: 16_000, height: 17_500 };
    expect(paths({ ...box, x: 1.5 })).toEqual(['proximity.x']);
    expect(paths({ ...box, y: 2_147_483_648 })).toEqual(['proximity.y']);
    expect(paths({ ...box, width: 0 })).toEqual(['proximity.width']);
    expect(paths({ ...box, height: -1 })).toEqual(['proximity.height']);
    expect(paths({ ...box, extra: 1 })).toEqual(['proximity']);
    expect(paths([box])).toEqual(['proximity']);
  });
});

describe('combatBoxes', () => {
  const P1 = fighter(60_000, -1);

  it('projects the box on startup and active frames only, mirrored by facing', () => {
    // The overhead: 12 startup + 3 active, so move frames 0..14; its box is 0..16000 in front.
    const right = fighter(40_000, 1, { y: 300 });
    const world = { x: 40_000, y: 300, width: 16_000, height: 17_500 };
    for (const frame of [0, 11, 12, 14]) {
      expect(combatBoxes(slice(overheadAt(frame)), [right, P1])[0].proximity).toEqual(world);
    }
    for (const frame of [15, 29]) {
      expect('proximity' in combatBoxes(slice(overheadAt(frame)), [right, P1])[0]).toBe(false);
    }
    const left = fighter(40_000, -1);
    expect(combatBoxes(slice(overheadAt(0)), [left, P1])[0].proximity).toEqual({
      ...world,
      x: 24_000,
      y: 0,
    });
  });

  it('has no box for a neutral fighter, a stunned one or a move without one', () => {
    const fighters = [fighter(40_000, 1), P1] as const;
    const light = inMove('light', 0);
    const stunned: CombatAction = { kind: 'stun', stun: 'hitstun', frames: 3, velocity: null };
    for (const action of [NEUTRAL, light, stunned]) {
      const boxes = combatBoxes(slice(action), fighters);
      expect('proximity' in boxes[0]).toBe(false);
      expect('proximity' in boxes[1]).toBe(false);
    }
  });
});

describe('updateProximityGuard', () => {
  const P0 = fighter(40_000, 1);
  /** Standing and crouching hurtboxes reach 2000 toward the attacker: inside below 18000. */
  const INSIDE = fighter(57_999, -1);
  const guards = (
    p1: CombatFighter,
    input: number,
    p0Action: CombatAction = overheadAt(0),
    p1Action: CombatAction = NEUTRAL,
  ) =>
    updateProximityGuard(slice(p0Action, p1Action), { fighters: [P0, p1], inputs: [0, input] })[1]
      .guarding === true;

  it('needs a strict overlap', () => {
    expect(guards(INSIDE, RIGHT)).toBe(true);
    expect(guards(fighter(58_000, -1), RIGHT)).toBe(false);
    // Behind the attacker the box does not reach.
    expect(guards(fighter(37_000, 1), LEFT)).toBe(false);
    // Above the box (17500 high; the airborne hurtbox starts 2000 up) a grounded check fails
    // anyway: an airborne fighter never guards.
    expect(guards({ ...INSIDE, y: 1000, grounded: false }, RIGHT)).toBe(false);
  });

  it('needs back without forward and without up', () => {
    expect(guards(INSIDE, 0)).toBe(false);
    expect(guards(INSIDE, LEFT)).toBe(false);
    expect(guards(INSIDE, LEFT | RIGHT)).toBe(false);
    expect(guards(INSIDE, UP | RIGHT)).toBe(false);
    expect(guards(INSIDE, DOWN | RIGHT)).toBe(true);
    expect(guards({ ...INSIDE, crouching: true }, DOWN | RIGHT)).toBe(true);
    // Back is away from the attacker's x, whatever the defender faces.
    expect(guards({ ...INSIDE, facing: 1 }, RIGHT)).toBe(true);
  });

  it('needs a neutral fighter and a projecting move frame', () => {
    expect(guards(INSIDE, RIGHT, overheadAt(14))).toBe(true);
    expect(guards(INSIDE, RIGHT, overheadAt(15))).toBe(false);
    expect(guards(INSIDE, RIGHT, NEUTRAL)).toBe(false);
    const blockstun: CombatAction = { kind: 'stun', stun: 'blockstun', frames: 3, velocity: null };
    expect(guards(INSIDE, RIGHT, overheadAt(0), blockstun)).toBe(false);
    expect(guards(INSIDE, RIGHT, overheadAt(0), overheadAt(20))).toBe(false);
  });

  it('removes a flag that no longer holds, and leaves the slice alone during hitstop', () => {
    const [a, b] = slice(overheadAt(0));
    const flagged: CombatSlice = [a, { ...b, guarding: true }];
    const context = { fighters: [P0, INSIDE], inputs: [0, 0] } as const;
    const cleared = updateProximityGuard(flagged, context);
    expect('guarding' in cleared[1]).toBe(false);
    expect(cleared).toEqual(slice(overheadAt(0)));
    const frozen: CombatSlice = [
      { ...a, hitstop: 2 },
      { ...b, hitstop: 2, guarding: true },
    ];
    expect(updateProximityGuard(frozen, context)).toBe(frozen);
    // Both players are tested, each against the other's box.
    const both = updateProximityGuard(slice(overheadAt(0), overheadAt(0)), {
      fighters: [P0, INSIDE],
      inputs: [LEFT, RIGHT],
    });
    expect(both.map((entry) => 'guarding' in entry)).toEqual([false, false]);
  });

  it('a guarding fighter that blocks loses the flag with the stun', () => {
    // 9000 apart on the overhead's first active frame: the hitbox reaches the hurtbox.
    const fighters = [P0, fighter(49_000, -1)] as const;
    const inputs = [0, RIGHT] as const;
    const guarded = updateProximityGuard(slice(overheadAt(12)), { fighters, inputs });
    expect(guarded[1].guarding).toBe(true);
    const { slice: after, events } = updateCombatHits(guarded, { frame: 7, fighters, inputs });
    expect(events.map((event) => event.type)).toEqual(['block', 'stun-start']);
    expect(after[1].action).toMatchObject({ kind: 'stun', stun: 'blockstun', frames: 10 });
    expect('guarding' in after[1]).toBe(false);
    expect(combatSliceSchema.parse(after)).toEqual(after);
  });
});

describe('guarding schema', () => {
  const [a, b] = slice(overheadAt(0));
  const paths = (p1: object) => pathsOf(combatSliceSchema.safeParse([a, { ...b, ...p1 }]));

  it('is `true` on a neutral fighter, or absent', () => {
    expect(paths({})).toBeUndefined();
    expect(paths({ guarding: true })).toBeUndefined();
    expect(paths({ guarding: false })).toEqual(['1.guarding']);
    expect(paths({ guarding: 1 })).toEqual(['1.guarding']);
    expect(paths({ guarding: true, action: overheadAt(3) })).toEqual(['1.guarding']);
    expect(
      paths({
        guarding: true,
        action: { kind: 'stun', stun: 'blockstun', frames: 3, velocity: null },
      }),
    ).toEqual(['1.guarding']);
  });
});
