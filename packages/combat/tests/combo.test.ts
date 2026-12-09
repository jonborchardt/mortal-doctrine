// Combos on their own: hit numbering, damage scaling, the juggle limit, the end of a combo in
// phase 3, blocks and the schema rules. Timing through `step` is in packages/simulation/tests.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  type CombatAction,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
  type Combo,
  type FighterCombatData,
  type HitEvent,
  type Move,
} from '../src/index';

type HitboxData = Move['hitboxes'][number]['boxes'][number];
const NO_INPUT = [0, 0] as const;

const box = (group: number, damage: number): HitboxData => ({
  x: 49_500,
  y: 500,
  width: 1000,
  height: 1000,
  group,
  damage,
  hitstop: 2,
  hitstun: 10,
  pushback: 0,
  launch: { vx: 0, vy: 0 },
  level: 'mid',
  blockstun: 4,
  blockPushback: 0,
  chip: 3,
});
/** A one-frame move (0 / 1 / 0) whose groups all overlap the defender's hurtbox. */
const probe = (...damages: number[]): Move => ({
  id: 'probe',
  command: 'punch',
  stance: 'standing',
  startup: 0,
  active: 1,
  recovery: 0,
  hitboxes: [{ from: 0, to: 0, boxes: damages.map((damage, group) => box(group, damage)) }],
  hurtboxes: [],
  cancels: [],
});
const HURTBOX = [{ x: -500, y: 0, width: 1000, height: 2000 }];
const BASE: FighterCombatData = {
  maxHealth: 1000,
  buffer: 0,
  moves: [],
  hurtboxes: { standing: HURTBOX, crouching: HURTBOX, airborne: HURTBOX },
};
const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: Move): CombatAction => ({
  kind: 'move',
  move: move.id,
  frame: 0,
  connected: [],
  blocked: [],
});
const stun = (kind: 'hitstun' | 'blockstun' | 'air' | 'landing', frames = 0): CombatAction => ({
  kind: 'stun',
  stun: kind,
  frames,
  velocity: null,
});
const fighter = (x: number, facing: 1 | -1, grounded = true): CombatFighter => ({
  x,
  y: 0,
  grounded,
  crouching: false,
  facing,
});
const GROUNDED = [fighter(0, 1), fighter(50_000, -1)] as const;
const AIRBORNE = [fighter(0, 1), fighter(50_000, -1, false)] as const;

/** Player 0 attacks with `move` and `extra` data, holding `combo`; player 1 is in `defender`. */
const slice = (
  move: Move,
  combo: Combo | null,
  defender: CombatAction,
  extra: Partial<FighterCombatData> = {},
): CombatSlice => {
  const value: CombatSlice = [
    {
      data: { ...BASE, ...extra, moves: [move] },
      action: inMove(move),
      health: 1000,
      hitstop: 0,
      buffered: [],
      combo,
    },
    { data: BASE, action: defender, health: 1000, hitstop: 0, buffered: [], combo: null },
  ];
  expect(combatSliceSchema.parse(value)).toEqual(value);
  return value;
};
const hitsOf = (events: readonly CombatEvent[]) =>
  events.filter((event): event is HitEvent => event.type === 'hit');
const combosOf = (events: readonly CombatEvent[]) =>
  events.filter((event) => event.type === 'combo');

describe('damage scaling', () => {
  const SCALING = [100, 80, 60, 40, 10];
  // [name, hit number, hitbox damage, scaled damage]; one or more rows per hit number 1..7.
  const TABLE: [string, number, number, number][] = [
    ['hit 1 at 100 %: 50 → 50', 1, 50, 50],
    ['hit 1 at 100 %: 0 → 0 (a 0-damage hitbox stays 0)', 1, 0, 0],
    ['hit 2 at 80 %: 50 → 40', 2, 50, 40],
    ['hit 2 at 80 %: 1 → 1 (0.8 truncates to 0, the minimum is 1)', 2, 1, 1],
    ['hit 3 at 60 %: 9 → 5 (5.4 truncates)', 3, 9, 5],
    ['hit 4 at 40 %: 3 → 1 (1.2 truncates)', 4, 3, 1],
    ['hit 4 at 40 %: 2 → 1 (0.8 truncates to 0, the minimum is 1)', 4, 2, 1],
    ['hit 5 at 10 %: 120 → 12', 5, 120, 12],
    ['hit 5 at 10 %: 0 → 0 (a 0-damage hitbox stays 0)', 5, 0, 0],
    ['hit 6 at 10 % (last entry repeats): 70 → 7', 6, 70, 7],
    ['hit 7 at 10 % (last entry repeats): 7 → 1 (0.7, the minimum is 1)', 7, 7, 1],
    ['hit 7 at 10 % (last entry repeats): 1000 → 100', 7, 1000, 100],
  ];

  it.each(TABLE)('%s', (_name, hit, damage, scaled) => {
    const percent = SCALING[Math.min(hit, SCALING.length) - 1] ?? 100;
    expect(scaled).toBe(damage === 0 ? 0 : Math.max(1, Math.trunc((damage * percent) / 100)));
    const before: Combo | null = hit === 1 ? null : { hits: hit - 1, damage: 500, airHits: 0 };
    const value = slice(probe(damage), before, hit === 1 ? NEUTRAL : stun('hitstun', 3), {
      scaling: SCALING,
    });
    const result = updateCombatHits(value, { frame: 7, fighters: GROUNDED, inputs: NO_INPUT });
    expect(hitsOf(result.events).map((event) => event.damage)).toEqual([scaled]);
    expect(result.slice[1].health).toBe(1000 - scaled);
    const total = (before?.damage ?? 0) + scaled;
    expect(result.slice[0].combo).toEqual({ hits: hit, damage: total, airHits: 0 });
    expect(combosOf(result.events)).toEqual([
      { type: 'combo', frame: 7, attacker: 0, defender: 1, hits: hit, damage: total },
    ]);
    expect(combatSliceSchema.parse(result.slice)).toEqual(result.slice);
  });

  it('without scaling data, damage equals the hitbox damage on every hit', () => {
    const value = slice(probe(50), { hits: 6, damage: 300, airHits: 0 }, stun('hitstun', 3));
    const result = updateCombatHits(value, { frame: 7, fighters: GROUNDED, inputs: NO_INPUT });
    expect(hitsOf(result.events).map((event) => event.damage)).toEqual([50]);
    expect(result.slice[1].health).toBe(950);
    expect(result.slice[0].combo).toEqual({ hits: 7, damage: 350, airHits: 0 });
  });

  it('the combo total uses the scaled damage before the health clamp; chip is never scaled', () => {
    const low: CombatSlice = slice(
      probe(500),
      { hits: 1, damage: 50, airHits: 0 },
      stun('hitstun'),
      {
        scaling: [100, 80],
      },
    );
    const nearDead: CombatSlice = [low[0], { ...low[1], health: 30 }];
    const result = updateCombatHits(nearDead, { frame: 7, fighters: GROUNDED, inputs: NO_INPUT });
    expect(result.slice[1].health).toBe(0);
    expect(result.slice[0].combo).toEqual({ hits: 2, damage: 450, airHits: 0 });
    // A blocked hit deals its chip (3) in full.
    const blocked = updateCombatHits(slice(probe(500), null, NEUTRAL, { scaling: [10] }), {
      frame: 7,
      fighters: GROUNDED,
      inputs: [0, InputBit.RIGHT],
    });
    expect(blocked.events.filter((event) => event.type === 'block')).toMatchObject([{ damage: 3 }]);
    expect(blocked.slice[1].health).toBe(997);
  });
});

describe('hit numbering', () => {
  it('two groups on one tick are two hits; one combo event with the totals', () => {
    const result = updateCombatHits(slice(probe(40, 60), null, NEUTRAL, { scaling: [100, 50] }), {
      frame: 4,
      fighters: GROUNDED,
      inputs: NO_INPUT,
    });
    expect(hitsOf(result.events).map((event) => event.damage)).toEqual([40, 30]);
    expect(result.slice[0].combo).toEqual({ hits: 2, damage: 70, airHits: 0 });
    expect(result.events.map((event) => event.type)).toEqual(['hit', 'hit', 'stun-start', 'combo']);
    expect(combosOf(result.events)).toEqual([
      { type: 'combo', frame: 4, attacker: 0, defender: 1, hits: 2, damage: 70 },
    ]);
    expect(result.events.every((event) => Object.isFrozen(event))).toBe(true);
  });

  it('a stunned defender with no live combo starts a new combo at hit 1', () => {
    const result = updateCombatHits(slice(probe(50), null, stun('hitstun', 2)), {
      frame: 4,
      fighters: GROUNDED,
      inputs: NO_INPUT,
    });
    expect(result.slice[0].combo).toEqual({ hits: 1, damage: 50, airHits: 0 });
  });
});

describe('the end of a combo', () => {
  const combo: Combo = { hits: 3, damage: 150, airHits: 1 };
  const stunned = (defender: CombatAction): CombatSlice => {
    const value: CombatSlice = [
      { data: BASE, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo },
      { data: BASE, action: defender, health: 850, hitstop: 0, buffered: [], combo: null },
    ];
    expect(combatSliceSchema.parse(value)).toEqual(value);
    return value;
  };

  it.each(['hitstun', 'landing'] as const)(
    'ends on the tick the defender’s %s ends: combo-end directly after stun-end',
    (kind) => {
      const result = updateCombatActions(stunned(stun(kind, 0)), {
        frame: 20,
        fighters: GROUNDED,
        commands: [],
      });
      expect(result.events).toEqual([
        { type: 'stun-end', frame: 20, player: 1 },
        { type: 'combo-end', frame: 20, attacker: 0, defender: 1, hits: 3, damage: 150 },
      ]);
      expect(result.slice[0].combo).toBeNull();
      expect(combatSliceSchema.parse(result.slice)).toEqual(result.slice);
    },
  );

  it('refills a defender with refillOnComboEnd to maxHealth on the combo-end tick only', () => {
    const REFILL: FighterCombatData = { ...BASE, refillOnComboEnd: true };
    const context = { frame: 20, fighters: GROUNDED, commands: [] };
    const [attacker, defender] = stunned(stun('hitstun', 0));
    const healthAfter = (value: CombatSlice) => {
      expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
      const result = updateCombatActions(value, context);
      expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(result.slice)))).toEqual(
        result.slice,
      );
      return result.slice[1].health;
    };
    const flagged = { ...defender, data: REFILL };
    expect(healthAfter([attacker, flagged])).toBe(1000);
    // Without the flag, and with it on the attacker only, nothing changes.
    expect(healthAfter([attacker, defender])).toBe(850);
    expect(healthAfter([{ ...attacker, data: REFILL }, defender])).toBe(850);
    // The stun still counting: the combo lives, so no refill yet.
    expect(healthAfter([attacker, { ...flagged, action: stun('hitstun', 2) }])).toBe(850);
    // A blockstun ending with no combo against the fighter: chip stays.
    expect(
      healthAfter([
        { ...attacker, combo: null },
        { ...flagged, action: stun('blockstun', 0) },
      ]),
    ).toBe(850);
  });

  it('lives on while the stun counts down and through air into landing', () => {
    const counting = updateCombatActions(stunned(stun('hitstun', 2)), {
      frame: 20,
      fighters: GROUNDED,
      commands: [],
    });
    expect(counting.events).toEqual([]);
    expect(counting.slice[0].combo).toEqual(combo);
    const landed = updateCombatLanding(stunned(stun('air')), {
      frame: 20,
      fighters: GROUNDED,
      walls: [null, null],
    });
    expect(landed.events.map((event) => event.type)).toEqual(['stun-start']);
    expect(landed.slice[0].combo).toEqual(combo);
    expect(combatSliceSchema.parse(landed.slice)).toEqual(landed.slice);
  });

  it('a block emits no combo event and leaves no combo; the next hit is hit 1', () => {
    const blocked = updateCombatHits(slice(probe(50), null, NEUTRAL), {
      frame: 4,
      fighters: GROUNDED,
      inputs: [0, InputBit.RIGHT],
    });
    expect(blocked.events.map((event) => event.type)).toEqual(['block', 'stun-start']);
    expect(blocked.slice[0].combo).toBeNull();
    expect(blocked.slice[1].action).toMatchObject({ stun: 'blockstun' });
    // In blockstun, unguarded: the hit starts a combo at 1.
    const hit = updateCombatHits(slice(probe(50), null, stun('blockstun', 2)), {
      frame: 9,
      fighters: GROUNDED,
      inputs: NO_INPUT,
    });
    expect(hit.slice[0].combo).toEqual({ hits: 1, damage: 50, airHits: 0 });
  });
});

describe('the juggle limit', () => {
  const LIMIT = { maxAirHits: 2 };

  it('once the combo has maxAirHits air hits, the airborne defender is not hit at all', () => {
    const value = slice(probe(50), { hits: 3, damage: 150, airHits: 2 }, stun('air'), LIMIT);
    const result = updateCombatHits(value, { frame: 30, fighters: AIRBORNE, inputs: NO_INPUT });
    expect(result.events).toEqual([]);
    expect(result.slice).toEqual(value);
    expect(result.slice[0].action).toMatchObject({ connected: [] });
    expect(result.slice.map((entry) => entry.hitstop)).toEqual([0, 0]);
  });

  it('a grounded defender (landing recovery) is hit again and the combo continues', () => {
    const value = slice(probe(50), { hits: 3, damage: 150, airHits: 2 }, stun('landing', 4), LIMIT);
    const result = updateCombatHits(value, { frame: 30, fighters: GROUNDED, inputs: NO_INPUT });
    expect(hitsOf(result.events)).toHaveLength(1);
    expect(result.slice[0].combo).toEqual({ hits: 4, damage: 200, airHits: 2 });
  });

  it('below the limit an air hit counts; with no limit air hits keep registering', () => {
    const first = updateCombatHits(slice(probe(50), null, NEUTRAL, { maxAirHits: 1 }), {
      frame: 3,
      fighters: AIRBORNE,
      inputs: NO_INPUT,
    });
    expect(first.slice[0].combo).toEqual({ hits: 1, damage: 50, airHits: 1 });
    expect(first.slice[1].action).toMatchObject({ stun: 'air' });
    const unlimited = updateCombatHits(
      slice(probe(50), { hits: 9, damage: 450, airHits: 9 }, stun('air')),
      { frame: 30, fighters: AIRBORNE, inputs: NO_INPUT },
    );
    expect(hitsOf(unlimited.events)).toHaveLength(1);
    expect(unlimited.slice[0].combo).toEqual({ hits: 10, damage: 500, airHits: 10 });
  });

  it('two groups on one tick at maxAirHits − 1: the first in data order hits, the second does not', () => {
    const value = slice(probe(40, 60), { hits: 1, damage: 50, airHits: 1 }, stun('air'), LIMIT);
    const result = updateCombatHits(value, { frame: 30, fighters: AIRBORNE, inputs: NO_INPUT });
    expect(hitsOf(result.events)).toEqual([expect.objectContaining({ type: 'hit', damage: 40 })]);
    expect(result.slice[0].combo).toEqual({ hits: 2, damage: 90, airHits: 2 });
    expect(result.slice[0].action).toMatchObject({ connected: [0], blocked: [] });
    // The first group's hit keeps its hitstop and reaction.
    expect(result.slice.map((entry) => entry.hitstop)).toEqual([2, 2]);
    expect(result.slice[1].action).toMatchObject({ stun: 'air' });
  });
});

describe('schema', () => {
  const valid = slice(probe(50), { hits: 2, damage: 90, airHits: 1 }, stun('air'), {
    scaling: [100, 80],
    maxAirHits: 3,
  });
  const issuesOf = (value: unknown) =>
    combatSliceSchema.safeParse(value).error?.issues.map((issue) => issue.path.join('.'));

  it('round-trips a slice with a live combo and combo data', () => {
    expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(valid)))).toEqual(valid);
  });

  it.each([
    ['the opponent is neutral', NEUTRAL],
    ['the opponent is in blockstun', stun('blockstun', 2)],
  ])('rejects a combo while %s', (_name, action) => {
    expect(issuesOf([valid[0], { ...valid[1], action }])).toEqual(['0.combo']);
  });

  it('rejects airHits above hits', () => {
    const combo = { hits: 1, damage: 90, airHits: 2 };
    expect(issuesOf([{ ...valid[0], combo }, valid[1]])).toEqual(['0.combo.airHits']);
  });

  it.each([
    ['an empty scaling list', { scaling: [] }, 'scaling'],
    ['a percent above 100', { scaling: [100, 101] }, 'scaling.1'],
    ['a negative percent', { scaling: [-1] }, 'scaling.0'],
    ['a fractional percent', { scaling: [50.5] }, 'scaling.0'],
    ['maxAirHits 0', { maxAirHits: 0 }, 'maxAirHits'],
  ])('rejects %s', (_name, change, path) => {
    const result = fighterCombatDataSchema.safeParse({ ...BASE, ...change });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path]);
  });
});
