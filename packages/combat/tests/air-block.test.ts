// Air blocking on the combat slice alone: the `airBlock` / `airUnblockable` schema, who blocks
// in the air, the `air-blockstun` stun and its landing. Timing, pushback, the wall and restore
// through `step`: packages/simulation/tests/air-block.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  LANDING_RECOVERY,
  lockedFighters,
  moveSchema,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
} from '../src/index';
import {
  MOVE_SET_HEAVY,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_LOW,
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
  MOVE_SET_LOW,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_OVERHEAD,
);

const { LEFT, RIGHT, DOWN } = InputBit;

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const AIR_BLOCK: FighterCombatData = { ...FIGHTER, airBlock: true };
const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0 and 2500 up: its airborne hurtbox (4500..) is in the heavy's box. */
const AIRBORNE: CombatFighter = {
  x: 46_000,
  y: 2500,
  grounded: false,
  crouching: false,
  facing: -1,
};
const FIGHTERS = [P0, AIRBORNE] as const;

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});
const stun = (
  kind: (CombatAction & { kind: 'stun' })['stun'],
  frames: number,
  velocity: { vx: number; vy: number } | null = null,
): CombatAction => ({ kind: 'stun', stun: kind, frames, velocity });
/** Player 0 (move set) in `p0`, player 1 (`data`) in `p1`. */
function slice(
  p0: CombatAction,
  p1: CombatAction,
  data: FighterCombatData = AIR_BLOCK,
): CombatSlice {
  const [a, b] = initialCombat([FIGHTER, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0 },
    { ...b, action: p1 },
  ]);
}
/** The heavy's first active frame (4): `mid`, blockstun 10, block pushback 600, chip 5. */
const HEAVY = inMove('heavy', 4);
const hits = (
  value: CombatSlice,
  input: number,
  fighters: readonly [CombatFighter, CombatFighter],
) => updateCombatHits(value, { frame: 9, fighters, inputs: [0, input] });
const types = (value: CombatSlice, input: number, fighters = FIGHTERS) =>
  hits(value, input, fighters).events.map((event) =>
    event.type === 'stun-start' ? `stun-start ${event.kind}` : event.type,
  );

describe('schema', () => {
  it('accepts the optional flags and existing data without them', () => {
    expect(fighterCombatDataSchema.parse(AIR_BLOCK)).toEqual(AIR_BLOCK);
    expect(fighterCombatDataSchema.parse({ ...AIR_BLOCK, airBlock: false }).airBlock).toBe(false);
    expect('airBlock' in fighterCombatDataSchema.parse(FIGHTER)).toBe(false);
    expect(moveSchema.parse(MOVE_SET_OVERHEAD).airUnblockable).toBe(true);
    expect(moveSchema.parse({ ...MOVE_SET_OVERHEAD, airUnblockable: false })).toMatchObject({
      airUnblockable: false,
    });
  });

  it('rejects malformed flags with their path', () => {
    expect(pathsOf(fighterCombatDataSchema.safeParse({ ...AIR_BLOCK, airBlock: 1 }))).toEqual([
      'airBlock',
    ]);
    expect(pathsOf(moveSchema.safeParse({ ...MOVE_SET_OVERHEAD, airUnblockable: 'yes' }))).toEqual([
      'airUnblockable',
    ]);
    const data = { ...AIR_BLOCK, moves: [{ ...MOVE_SET_OVERHEAD, airUnblockable: null }] };
    expect(pathsOf(fighterCombatDataSchema.safeParse(data))).toEqual(['moves.0.airUnblockable']);
  });

  it('accepts `air-blockstun` with any frame count and still rejects unknown stuns', () => {
    const paths = (action: unknown) => {
      const [a, b] = slice(NEUTRAL, NEUTRAL);
      return pathsOf(combatSliceSchema.safeParse([a, { ...b, action }]));
    };
    expect(paths(stun('air-blockstun', 500, { vx: 600, vy: 0 }))).toBeUndefined();
    expect(paths({ ...stun('air-blockstun', 3), frames: 1.5 })).toEqual(['1.action.frames']);
    expect(paths({ ...stun('air-blockstun', 3), stun: 'airblock' })).toEqual(['1.action.stun']);
    // A combo still needs hitstun, air or landing: a blocking opponent has none against it.
    const [a, b] = slice(HEAVY, stun('air-blockstun', 3));
    const combo = { hits: 1, damage: 5, airHits: 0 };
    expect(pathsOf(combatSliceSchema.safeParse([{ ...a, combo }, b]))).toEqual(['0.combo']);
  });
});

describe('who blocks in the air', () => {
  it('a neutral airborne fighter holding back, when its own data has `airBlock`', () => {
    expect(types(slice(HEAVY, NEUTRAL), RIGHT)).toEqual(['block', 'stun-start air-blockstun']);
    // Off, absent or `false`: the hit of before.
    for (const data of [FIGHTER, { ...AIR_BLOCK, airBlock: false }]) {
      // `resource-change`: the defender's `gainOnBeingHit` (ticket 0635).
      expect(types(slice(HEAVY, NEUTRAL, data), RIGHT)).toEqual([
        'hit',
        'resource-change',
        'stun-start air',
        'combo',
      ]);
    }
    // The attacker's flag is not the defender's.
    const [a, b] = initialCombat([AIR_BLOCK, FIGHTER]);
    expect(types([{ ...a, action: HEAVY }, b], RIGHT)).toEqual([
      'hit',
      'resource-change',
      'stun-start air',
      'combo',
    ]);
  });

  it('needs back without forward; down does not matter and neither does the level', () => {
    expect(types(slice(HEAVY, NEUTRAL), 0)).toContain('hit');
    expect(types(slice(HEAVY, NEUTRAL), LEFT)).toContain('hit');
    expect(types(slice(HEAVY, NEUTRAL), LEFT | RIGHT)).toContain('hit');
    expect(types(slice(HEAVY, NEUTRAL), DOWN | RIGHT)).toContain('block');
    // The low (crouching punch, `low`, 500..3000 up) against a fighter just above the ground.
    const low: CombatFighter = { ...AIRBORNE, y: 100 };
    expect(types(slice(inMove('low', 5), NEUTRAL), RIGHT, [P0, low])).toContain('block');
  });

  it('in `air-blockstun` again, but not in a move or another stun', () => {
    expect(types(slice(HEAVY, stun('air-blockstun', 3)), RIGHT)).toEqual([
      'block',
      'stun-start air-blockstun',
    ]);
    expect(types(slice(HEAVY, stun('air', 0)), RIGHT)).toContain('hit');
    expect(types(slice(HEAVY, stun('blockstun', 3)), RIGHT)).toContain('hit');
    expect(types(slice(HEAVY, inMove('jump-attack', 2)), RIGHT)).toEqual([
      'hit',
      'resource-change',
      'move-end',
      'stun-start air',
      'combo',
    ]);
    // On the ground the two blockstuns do not stand in for each other either.
    const grounded: CombatFighter = { ...AIRBORNE, y: 0, grounded: true };
    expect(types(slice(HEAVY, stun('air-blockstun', 3)), RIGHT, [P0, grounded])).toContain('hit');
    expect(types(slice(HEAVY, stun('blockstun', 3)), RIGHT, [P0, grounded])).toContain('block');
  });

  it('not against an `airUnblockable` move; on the ground that move is blocked as usual', () => {
    // The overhead's first active frame (12): 5500..10500 in front, 7500..12500 up.
    const overhead = inMove('overhead', 12);
    const high: CombatFighter = { ...AIRBORNE, x: 48_000, y: 4900 };
    expect(types(slice(overhead, NEUTRAL), RIGHT, [P0, high])).toEqual([
      'hit',
      'resource-change',
      'stun-start air',
      'combo',
    ]);
    const standing: CombatFighter = { ...high, y: 0, grounded: true };
    expect(types(slice(overhead, NEUTRAL), RIGHT, [P0, standing])).toEqual([
      'block',
      'stun-start blockstun',
    ]);
  });
});

describe('air blockstun', () => {
  const blocked = hits(slice(HEAVY, NEUTRAL), RIGHT, FIGHTERS);

  it('starts with the hitbox blockstun, block pushback and chip', () => {
    expect(blocked.events).toEqual([
      {
        type: 'block',
        frame: 9,
        attacker: 0,
        defender: 1,
        move: 'heavy',
        damage: 5,
        contact: { x: 46_000, y: 7500 },
      },
      { type: 'stun-start', frame: 9, player: 1, kind: 'air-blockstun' },
    ]);
    expect(blocked.slice[1]).toMatchObject({
      action: stun('air-blockstun', 10, { vx: 600, vy: 0 }),
      health: 995,
      hitstop: 5,
    });
    expect(blocked.slice[0]).toMatchObject({
      action: { connected: [0], blocked: [0] },
      combo: null,
    });
    expect(combatSliceSchema.parse(blocked.slice)).toEqual(blocked.slice);
  });

  it('locks the fighter and gives movement its velocity once, never `pushed`', () => {
    const value = slice(HEAVY, stun('air-blockstun', 10, { vx: 600, vy: 0 }));
    expect(lockedFighters(value)).toEqual([true, true]);
    expect(reactionMovement(value, FIGHTERS)).toEqual({
      frozen: false,
      velocity: [null, { vx: 600, vy: 0 }],
      pushed: [false, false],
    });
    // Away from the attacker: the attacker's facing decides the sign.
    const mirrored = [{ ...P0, facing: -1 as const }, AIRBORNE] as const;
    expect(reactionMovement(value, mirrored).velocity[1]).toEqual({ vx: -600, vy: 0 });
    // Grounded blockstun, for contrast, is pushed.
    expect(reactionMovement(slice(HEAVY, stun('blockstun', 10)), FIGHTERS).pushed).toEqual([
      false,
      true,
    ]);
  });

  it('counts down and ends with `stun-end`, in the air', () => {
    const tick = (value: CombatSlice) =>
      updateCombatActions(value, { frame: 3, fighters: FIGHTERS, commands: [] });
    const first = tick(slice(NEUTRAL, stun('air-blockstun', 2, { vx: 600, vy: 0 })));
    expect(first.slice[1].action).toEqual(stun('air-blockstun', 1));
    expect(first.events).toEqual([]);
    const last = tick(slice(NEUTRAL, stun('air-blockstun', 0)));
    expect(last.slice[1].action).toEqual(NEUTRAL);
    expect(last.events).toEqual([{ type: 'stun-end', frame: 3, player: 1 }]);
  });

  it('becomes landing recovery when the fighter is grounded at the end of the tick', () => {
    const value = slice(NEUTRAL, stun('air-blockstun', 4));
    const grounded: CombatFighter = { ...AIRBORNE, y: 0, grounded: true };
    const landed = updateCombatLanding(value, {
      frame: 3,
      fighters: [P0, grounded],
      walls: [null, null],
    });
    expect(landed.slice[1].action).toEqual(stun('landing', LANDING_RECOVERY));
    expect(landed.events).toEqual([{ type: 'stun-start', frame: 3, player: 1, kind: 'landing' }]);
    // Still in the air: nothing changes.
    const falling = updateCombatLanding(value, {
      frame: 3,
      fighters: FIGHTERS,
      walls: [null, null],
    });
    expect(falling).toEqual({ slice: value, events: [] });
  });
});
