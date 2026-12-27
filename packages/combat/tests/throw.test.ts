// Throws on the combat slice alone (ticket 0323): the `throw` move data, `throwProtection`, the
// `throw` action and `thrown` stun in state, the throw box, the placement, and the phase rules
// that do not need movement (buffered commands do not tech, protection counts unfrozen ticks).
// Timing tables, protection boundaries, techs and restore through `step`:
// packages/simulation/tests/throw.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatBoxes,
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  moveSchema,
  throwPlacement,
  updateCombatActions,
  updateCombatHits,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type Move,
} from '../src/index';
import {
  CHAIN_LIGHT,
  MOVE_SET_BACK_THROW,
  MOVE_SET_HEAVY,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  MOVE_SET_THROW,
  MOVE_SET_THROW_DATA,
  moveSetFighter,
} from '../src/testing';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_SWEEP,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
);

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 7000 in front of player 0: inside the throw box's reach. */
const P1: CombatFighter = { x: 47_000, y: 0, grounded: true, crouching: false, facing: -1 };
const THROWN: CombatAction = { kind: 'stun', stun: 'thrown', frames: 0, velocity: null };
const sequence = (frame: number, move = 'throw'): CombatAction => ({ kind: 'throw', move, frame });
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});

/** Player 0 in `p0`, player 1 in `p1`, both with the move set (and `extra` on player 1). */
function slice(p0: CombatAction, p1: CombatAction, extra: object = {}): CombatSlice {
  const [a, b] = initialCombat([FIGHTER, FIGHTER]);
  return combatSliceSchema.parse([
    { ...a, action: p0 },
    { ...b, action: p1, ...extra },
  ]);
}
const throwWith = (patch: Partial<NonNullable<Move['throw']>>): Move => ({
  ...MOVE_SET_THROW,
  throw: { ...MOVE_SET_THROW_DATA, ...patch },
});

describe('schema', () => {
  it('round-trips valid throw data, throw protection and the throw states', () => {
    expect(moveSchema.parse(MOVE_SET_THROW)).toEqual(MOVE_SET_THROW);
    expect(moveSchema.parse(MOVE_SET_BACK_THROW)).toEqual(MOVE_SET_BACK_THROW);
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
    expect(FIGHTER.throwProtection).toBe(6);
    const value = slice(sequence(39), THROWN, { throwProtected: 6 });
    expect(JSON.parse(JSON.stringify(value))).toEqual(value);
    expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    // A strike move has no `throw`, data without `throwProtection` none either.
    expect(moveSchema.parse(MOVE_SET_SWEEP)).not.toHaveProperty('throw');
    const rest: Record<string, unknown> = { ...FIGHTER };
    delete rest.throwProtection;
    expect(fighterCombatDataSchema.parse(rest)).not.toHaveProperty('throwProtection');
  });

  it('rejects malformed throw data with its path', () => {
    const paths = (move: unknown) => pathsOf(moveSchema.safeParse(move));
    expect(paths({ ...MOVE_SET_THROW, stance: 'airborne' })).toEqual(['throw']);
    expect(
      paths({
        ...MOVE_SET_THROW,
        hitboxes: [{ from: 3, to: 4, boxes: MOVE_SET_SWEEP.hitboxes[0]!.boxes }],
      }),
    ).toEqual(['throw']);
    // The tech window must end before the damage frame.
    expect(paths(throwWith({ tech: { window: 20, recovery: 12, pushback: 800 } }))).toEqual([
      'throw.tech.window',
    ]);
    expect(paths(throwWith({ tech: { window: 0, recovery: 12, pushback: 800 } }))).toEqual([
      'throw.tech.window',
    ]);
    expect(paths(throwWith({ tech: { window: 19, recovery: 12, pushback: 800 } }))).toBe(undefined);
    expect(paths(throwWith({ damageFrame: 40 }))).toEqual(['throw.damageFrame']);
    expect(paths(throwWith({ damage: -1 }))).toEqual(['throw.damage']);
    expect(paths(throwWith({ box: { x: 0, y: 0, width: 0, height: 1 } }))).toEqual([
      'throw.box.width',
    ]);
    expect(pathsOf(fighterCombatDataSchema.safeParse({ ...FIGHTER, throwProtection: -1 }))).toEqual(
      ['throwProtection'],
    );
  });

  it('rejects a thrown stun without an opponent in a throw, and the reverse', () => {
    const paths = (p0: CombatAction, p1: CombatAction, extra: object = {}) => {
      const [a, b] = initialCombat([FIGHTER, FIGHTER]);
      return pathsOf(
        combatSliceSchema.safeParse([
          { ...a, action: p0 },
          { ...b, action: p1, ...extra },
        ]),
      );
    };
    expect(paths(sequence(0), THROWN)).toBe(undefined);
    expect(paths({ kind: 'neutral' }, THROWN)).toEqual(['1.action']);
    expect(paths(sequence(0), { kind: 'neutral' })).toEqual(['0.action']);
    // The sequence frame must be below the throw's frames, and the move must be a throw.
    expect(paths(sequence(40), THROWN)).toEqual(['0.action.frame']);
    expect(paths(sequence(0, 'sweep'), THROWN)).toEqual(['0.action.move']);
    expect(paths(sequence(0), { ...THROWN, frames: 1 })).toEqual(['1.action.frames']);
    // The protection counter: 1..data.throwProtection.
    expect(paths({ kind: 'neutral' }, { kind: 'neutral' }, { throwProtected: 6 })).toBe(undefined);
    expect(paths({ kind: 'neutral' }, { kind: 'neutral' }, { throwProtected: 7 })).toEqual([
      '1.throwProtected',
    ]);
    expect(paths({ kind: 'neutral' }, { kind: 'neutral' }, { throwProtected: 0 })).toEqual([
      '1.throwProtected',
    ]);
  });

  it('takes `untechable` on a thrown stun only (ticket 0692)', () => {
    const value = slice(sequence(1), { ...THROWN, untechable: true });
    expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    const blockstun = { kind: 'stun', stun: 'blockstun', frames: 3, velocity: null } as const;
    const [a, b] = initialCombat([FIGHTER, FIGHTER]);
    const result = combatSliceSchema.safeParse([
      a,
      { ...b, action: { ...blockstun, untechable: true } },
    ]);
    expect(pathsOf(result)).toEqual(['1.action.untechable']);
    expect(pathsOf(combatSliceSchema.safeParse([a, { ...b, action: blockstun }]))).toBe(undefined);
  });
});

describe('the throw box and the placement', () => {
  it('exposes the throw box on the active frames and the connect tick only, mirrored by facing', () => {
    const boxesOn = (frame: number) =>
      combatBoxes(slice(inMove('throw', frame), inMove('throw', frame)), [P0, P1]);
    for (const frame of [0, 2, 5, 24]) {
      expect(boxesOn(frame)[0].throw, `frame ${frame}`).toBeUndefined();
    }
    for (const frame of [3, 4]) {
      expect(boxesOn(frame).map((boxes) => boxes.throw)).toEqual([
        { x: 41_000, y: 5000, width: 5000, height: 6000 },
        { x: 41_000, y: 5000, width: 5000, height: 6000 },
      ]);
      expect(boxesOn(frame)[0].hitboxes).toEqual([]);
    }
    // On the connect tick (sequence frame 0): the box that connected, placed as on an active
    // frame and mirrored for player 1 facing left (47 000 − 1000 − 5000).
    const BOX = { x: 41_000, y: 5000, width: 5000, height: 6000 };
    const connect = combatBoxes(slice(sequence(0), THROWN), [P0, P1]);
    expect(connect[0].throw).toEqual(BOX);
    expect(connect[1].hurtboxes).toEqual([]);
    const [a, b] = slice(sequence(0), THROWN);
    const mirrored = combatBoxes([b, a], [P0, P1]);
    expect(mirrored[1].throw).toEqual(BOX);
    expect(mirrored[0].throw).toBeUndefined();
    expect(mirrored[0].hurtboxes).toEqual([]);
    // Later in the sequence: no throw box, and the thrown fighter has no hurtboxes.
    const held = combatBoxes(slice(sequence(5), THROWN), [P0, P1]);
    expect(held[0].throw).toBeUndefined();
    expect(held[0].hurtboxes).toHaveLength(1);
    expect(held[1].hurtboxes).toEqual([]);
  });

  it('places the thrown fighter only on the last sequence tick, at x + facing × throw.x', () => {
    expect(throwPlacement(slice(sequence(38), THROWN), [P0, P1])).toEqual([null, null]);
    expect(throwPlacement(slice(sequence(39), THROWN), [P0, P1])).toEqual([null, 48_000]);
    expect(throwPlacement(slice(sequence(39, 'back-throw'), THROWN), [P0, P1])).toEqual([
      null,
      32_000,
    ]);
    // Player 1 throwing, facing left: in front is −x.
    const [a, b] = slice(sequence(39), THROWN);
    expect(throwPlacement([b, a], [P0, P1])).toEqual([39_000, null]);
  });
});

describe('phase rules', () => {
  const actions = (value: CombatSlice, commands: { player: 0 | 1; command: string }[] = []) =>
    updateCombatActions(value, { frame: 7, fighters: [P0, P1], commands });

  it('only this tick’s commands tech, not a buffered one', () => {
    const buffered = slice(sequence(1), THROWN, { buffered: [{ command: 'throw', frames: 5 }] });
    expect(actions(buffered).events).toEqual([]);
    expect(actions(buffered).slice[1].action).toEqual(THROWN);
    const fired = actions(slice(sequence(1), THROWN), [{ player: 1, command: 'throw' }]);
    expect(fired.events.map((event) => event.type)).toEqual([
      'throw-tech',
      'move-end',
      'stun-start',
      'stun-start',
    ]);
    // The tech command still enters the defender's buffer (it is stunned).
    expect(fired.slice[1].buffered).toEqual([{ command: 'throw', frames: 5 }]);
  });

  it('a command that is not one of the defender’s throws does not tech', () => {
    const value = actions(slice(sequence(1), THROWN), [{ player: 1, command: 'punch' }]);
    expect(value.events).toEqual([]);
    expect(value.slice[0].action).toEqual(sequence(2));
  });

  it('throw protection counts down on unfrozen ticks only', () => {
    const protectedNeutral = slice({ kind: 'neutral' }, { kind: 'neutral' }, { throwProtected: 2 });
    const once = actions(protectedNeutral).slice;
    expect(once[1].throwProtected).toBe(1);
    expect(actions(once).slice[1]).not.toHaveProperty('throwProtected');
    const frozen = combatSliceSchema.parse(
      protectedNeutral.map((fighter) => ({ ...fighter, hitstop: 3 })),
    );
    expect(actions(frozen).slice[1].throwProtected).toBe(2);
  });

  it('a protected defender is not thrown; nor one in a stun', () => {
    const hits = (p1: CombatAction, extra: object = {}) =>
      updateCombatHits(slice(inMove('throw', 3), p1, extra), {
        frame: 7,
        fighters: [P0, P1],
        inputs: [0, 0],
      }).events.map((event) => event.type);
    expect(hits({ kind: 'neutral' })).toEqual(['throw', 'stun-start']);
    expect(hits({ kind: 'neutral' }, { throwProtected: 1 })).toEqual([]);
    expect(hits({ kind: 'stun', stun: 'landing', frames: 3, velocity: null })).toEqual([]);
    expect(hits({ kind: 'stun', stun: 'hitstun', frames: 3, velocity: null })).toEqual([]);
  });

  it('without `throwProtection` (0) a fighter is thrown on its stun-end tick', () => {
    const data: Record<string, unknown> = { ...FIGHTER };
    delete data.throwProtection;
    const unprotected = fighterCombatDataSchema.parse(data);
    const [a, b] = initialCombat([unprotected, unprotected]);
    const start = combatSliceSchema.parse([
      { ...a, action: inMove('throw', 2) },
      { ...b, action: { kind: 'stun', stun: 'hitstun', frames: 0, velocity: null } },
    ]);
    // Phase 3: the hitstun ends and grants no protection; the throw reaches its active frame 3.
    const ended = actions(start);
    expect(ended.events.map((event) => event.type)).toEqual(['stun-end']);
    expect(ended.slice[1]).not.toHaveProperty('throwProtected');
    // Phase 6 of the same tick: the throw connects.
    const thrown = updateCombatHits(ended.slice, { frame: 7, fighters: [P0, P1], inputs: [0, 0] });
    expect(thrown.events.map((event) => event.type)).toEqual(['throw', 'stun-start']);
    expect(thrown.slice[1].action).toEqual(THROWN);
  });
});
