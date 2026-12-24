// The knock-out and the round reset on the combat slice alone (M4.02): the `ko` flag and its
// schema rules, `knockOut` per stance and stun, a knocked-out fighter never getting up, nothing
// connecting while one is knocked out, and `resetCombat`. Rounds and the match through `step`:
// packages/simulation/tests/match.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  initialCombat,
  knockOut,
  resetCombat,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  WAKE_UP_FRAMES,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
} from '../src/index';
import { JAB, MOVE_SET_THROW, moveSetFighter } from '../src/testing';

const FIGHTER = moveSetFighter(JAB, MOVE_SET_THROW);
const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0: inside the jab's box. */
const P1: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };

type Stun = CombatAction & { kind: 'stun' };
const stun = (kind: Stun['stun'], extra: Partial<Stun> = {}): CombatAction => ({
  kind: 'stun',
  stun: kind,
  frames: 0,
  velocity: null,
  ...extra,
});
/** Player 0 with a two-hit combo on player 1, who is in `action` at 0 health. */
const hurt = (action: CombatAction, combo = true): CombatSlice => {
  const [p0, p1] = initialCombat([FIGHTER, FIGHTER]);
  return [
    { ...p0, combo: combo ? { hits: 2, damage: 80, airHits: 0 } : null },
    { ...p1, action, health: 0 },
  ];
};
const valid = (slice: CombatSlice) => combatSliceSchema.safeParse(slice).success;
const context = { frame: 7, player: 1, grounded: true } as const;

describe('knockOut', () => {
  it('puts a grounded fighter down, keeps its pending velocity and ends the combo', () => {
    const velocity = { vx: 900, vy: 0 };
    const { slice, events } = knockOut(hurt(stun('hitstun', { frames: 8, velocity })), context);
    expect(slice[1]).toMatchObject({ ko: true, action: stun('down', { velocity }) });
    expect(slice[0].combo).toBeNull();
    expect(events).toEqual([
      { type: 'stun-start', frame: 7, player: 1, kind: 'down' },
      { type: 'combo-end', frame: 7, attacker: 0, defender: 1, hits: 2, damage: 80 },
    ]);
    expect(valid(slice)).toBe(true);
    expect(Object.keys(slice[1]).at(-1)).toBe('ko');
  });

  it('makes an airborne fighter fall into down, keeping velocity, rebound and hold', () => {
    const bounce = { surface: 'ground', vx: 200, vy: 900, max: 1 } as const;
    const air = stun('air', { velocity: { vx: 300, vy: 800 }, bounce, projectile: true, hold: 4 });
    const { slice, events } = knockOut(hurt(air), { ...context, grounded: false });
    expect(slice[1].action).toEqual({ ...air, stun: 'falling', down: 0 });
    expect(events.map((event) => event.type)).toEqual(['stun-start', 'combo-end']);
    expect(valid(slice)).toBe(true);
    // Blocked in the air (chip): falling too.
    const chipped = knockOut(hurt(stun('air-blockstun', { frames: 5 }), false), {
      ...context,
      grounded: false,
    });
    expect(chipped.slice[1].action).toEqual(stun('falling', { down: 0 }));
    expect(chipped.events).toEqual([{ type: 'stun-start', frame: 7, player: 1, kind: 'falling' }]);
  });

  it('leaves thrown, down and falling as they are: no stun-start', () => {
    const thrown = hurt(stun('thrown'), false);
    const thrower: CombatSlice = [
      { ...thrown[0], action: { kind: 'throw', move: 'throw', frame: 20 } },
      thrown[1],
    ];
    for (const slice of [
      thrower,
      hurt(stun('down', { frames: 12 }), false),
      hurt(stun('falling', { down: 30 })),
    ]) {
      const result = knockOut(slice, context);
      expect(result.slice[1].action).toEqual(slice[1].action);
      expect(result.slice[1].ko).toBe(true);
      expect(result.events.filter((event) => event.type === 'stun-start')).toEqual([]);
      expect(valid(result.slice)).toBe(true);
    }
  });

  it('is pure', () => {
    const slice = hurt(stun('hitstun', { frames: 8 }));
    const before = JSON.stringify(slice);
    knockOut(slice, context);
    expect(JSON.stringify(slice)).toBe(before);
  });
});

describe('the ko flag', () => {
  const { slice: out } = knockOut(hurt(stun('hitstun', { frames: 3 })), context);

  it('is only valid on a falling, down or thrown fighter with no combo on it', () => {
    expect(valid([out[0], { ...out[1], action: { kind: 'neutral' } }])).toBe(false);
    expect(valid([out[0], { ...out[1], action: stun('hitstun', { frames: 3 }) }])).toBe(false);
    const falling = { ...out[1], action: stun('falling', { down: 0 }) };
    expect(valid([out[0], falling])).toBe(true);
    expect(valid([{ ...out[0], combo: { hits: 1, damage: 10, airHits: 0 } }, falling])).toBe(false);
  });

  it('keeps a downed fighter down: no wake-up and no stun-end, however long', () => {
    let slice = out;
    const events = [];
    for (let frame = 0; frame < WAKE_UP_FRAMES + 40; frame++) {
      const result = updateCombatActions(slice, { frame, fighters: [P0, P1], commands: [] });
      slice = result.slice;
      events.push(...result.events);
    }
    expect(events).toEqual([]);
    expect(slice[1]).toMatchObject({ ko: true, action: stun('down') });
    // A falling one lands into down and stays there.
    const falling: CombatSlice = [out[0], { ...out[1], action: stun('falling', { down: 0 }) }];
    const landed = updateCombatLanding(falling, {
      frame: 0,
      fighters: [P0, P1],
      walls: [null, null],
    });
    expect(landed.slice[1]).toMatchObject({ ko: true, action: stun('down') });
  });

  it('does not refill a refillOnComboEnd fighter', () => {
    const refill = { ...FIGHTER, refillOnComboEnd: true };
    const [p0, p1] = initialCombat([refill, refill]);
    const falling: CombatSlice = [
      p0,
      { ...p1, health: 0, ko: true, action: stun('falling', { down: 0 }) },
    ];
    const landed = updateCombatLanding(falling, {
      frame: 0,
      fighters: [P0, P1],
      walls: [null, null],
    });
    expect(landed.slice[1].health).toBe(0);
    const next = updateCombatActions(landed.slice, { frame: 1, fighters: [P0, P1], commands: [] });
    expect(next.slice[1].health).toBe(0);
  });

  it('stops every contact, for either fighter', () => {
    const jab: CombatAction = { kind: 'move', move: 'jab', frame: 3, connected: [], blocked: [] };
    const [p0, p1] = initialCombat([FIGHTER, FIGHTER]);
    const fighters = [P0, P1] as const;
    const hits = (slice: CombatSlice) =>
      updateCombatHits(slice, { frame: 0, fighters, inputs: [0, 0] }).events.map((e) => e.type);
    // The jab connects on a standing fighter...
    expect(hits([{ ...p0, action: jab }, p1])).toContain('hit');
    // ...but not when the attacker is knocked out and falling in the same pose.
    const attacker = { ...p0, action: stun('falling', { down: 0 }), health: 0, ko: true as const };
    expect(valid([attacker, { ...p1, action: jab }])).toBe(true);
    expect(hits([{ ...p1, action: jab }, p1])).toContain('hit');
    expect(hits([attacker, { ...p1, action: jab }])).toEqual([]);
  });
});

describe('resetCombat', () => {
  it('is initialCombat of the same data with the resources carried', () => {
    const { slice: out } = knockOut(hurt(stun('hitstun', { frames: 3, velocity: null })), context);
    const dirty: CombatSlice = [
      {
        ...out[0],
        action: { kind: 'move', move: 'jab', frame: 2, connected: [], blocked: [] },
        health: 400,
        hitstop: 3,
        buffered: [{ command: 'punch', frames: 2 }],
        resources: { meter: 55, focus: 0 },
        state: { marked: 1, streak: 3, stance: 1 },
        stateTimers: { stance: 10 },
        throwProtected: 2,
      },
      { ...out[1], hitstop: 3, resources: { meter: 100, focus: 3 } },
    ];
    expect(valid(dirty)).toBe(true);
    const fresh = initialCombat([FIGHTER, FIGHTER]);
    const reset = resetCombat(dirty);
    expect(reset).toEqual([
      { ...fresh[0], resources: { meter: 55, focus: 0 } },
      { ...fresh[1], resources: { meter: 100, focus: 3 } },
    ]);
    // The carried resources keep their place in the key order (the serialized text is hashed).
    expect(Object.keys(reset[0])).toEqual(Object.keys(fresh[0]));
    // A fighter without resources resets to exactly the initial slice.
    const plain = initialCombat();
    expect(resetCombat([{ ...plain[0], health: 1 }, plain[1]])).toEqual(plain);
  });
});
