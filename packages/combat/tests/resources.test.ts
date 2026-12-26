// Resources on the combat slice alone (ticket 0326): the data and slice schemas, each gain source
// (on hit, on block, on whiff, on being hit) and the clamp at `max`, affordability and spending in
// selection (direct, buffered, cancels and their costs) and `setResource`. Through `step`:
// packages/simulation/tests/resources.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  setResource,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import {
  FIXTURE_COMBAT_DATA,
  MOVE_SET_RESOURCES,
  MOVE_SET_THROW,
  moveSetFighter,
} from '../src/testing';

// The move-set fixture fighter with the one move this file starts on it.
const FIGHTER = moveSetFighter(MOVE_SET_THROW);

type HitboxData = Move['hitboxes'][number]['boxes'][number];

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const meter = (amount: number) => ({ resource: 'meter', amount });
const focus = (amount: number) => ({ resource: 'focus', amount });

/** A standing mid poke, 2500..7500 in front and 5000..11000 up. */
const POKE_BOX: HitboxData = {
  x: 2500,
  y: 5000,
  width: 5000,
  height: 6000,
  group: 0,
  damage: 40,
  hitstop: 4,
  hitstun: 12,
  pushback: 600,
  launch: { vx: 300, vy: 800 },
  level: 'mid',
  blockstun: 8,
  blockPushback: 600,
  chip: 0,
  gainOnHit: [meter(10)],
  gainOnBlock: [meter(4)],
};
/**
 * `punch`: 3 / 3 / 6 (12 frames). A hit gains 10 meter, a block 4, a whiff 1 meter and 1 focus.
 * It cancels into `big` for free on frames 3..5 on hit, and for 10 meter on frames 6..11 on hit
 * or block.
 */
const POKE: Move = {
  id: 'poke',
  command: 'punch',
  stance: 'standing',
  startup: 3,
  active: 3,
  recovery: 6,
  hitboxes: [{ from: 3, to: 5, boxes: [POKE_BOX] }],
  hurtboxes: [],
  cancels: [
    { into: 'big', from: 3, to: 5, on: 'hit' },
    { into: 'big', from: 6, to: 11, on: 'either', cost: meter(10) },
  ],
  gainOnWhiff: [meter(1), focus(1)],
};
/** `super`: 2 / 2 / 4, no hitbox, costs 30 meter. */
const BIG: Move = {
  id: 'big',
  command: 'super',
  stance: 'standing',
  startup: 2,
  active: 2,
  recovery: 4,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  cost: meter(30),
};
/** Airborne `kick`, long enough to end by landing; a whiff gains 1 focus. */
const DIVE: Move = {
  id: 'dive',
  command: 'kick',
  stance: 'airborne',
  startup: 2,
  active: 2,
  recovery: 40,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  gainOnWhiff: [focus(1)],
};

/** Meter (0 of 50) and focus (0 of 2), a 5-tick buffer; being hit gains 3 meter. */
const DATA: FighterCombatData = fighterCombatDataSchema.parse({
  maxHealth: 1000,
  buffer: 5,
  moves: [BIG, POKE, DIVE],
  hurtboxes: FIGHTER.hurtboxes,
  resources: [
    { id: 'meter', max: 50, start: 0 },
    { id: 'focus', max: 2, start: 0 },
  ],
  gainOnBeingHit: [meter(3)],
});

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0, standing: in the poke's box. */
const P1: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };
const FIGHTERS = [P0, P1] as const;

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (
  move: string,
  frame: number,
  connected: number[] = [],
  blocked: number[] = [],
): CombatAction => ({ kind: 'move', move, frame, connected, blocked });

/** Player 0 in `p0` with `amounts`, player 1 in `p1`; both use `data`. */
function slice(
  p0: CombatAction,
  p1: CombatAction = NEUTRAL,
  amounts: Record<string, number> = {},
  data = DATA,
): CombatSlice {
  const [a, b] = initialCombat([data, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0, resources: { ...a.resources, ...amounts } },
    { ...b, action: p1 },
  ]);
}
/** A fresh slice: both neutral with nothing. */
const short = () => slice(NEUTRAL);
const amounts = (value: CombatSlice) => [value[0].resources, value[1].resources];
const actions = (
  value: CombatSlice,
  commands: readonly string[] = [],
  fighters: readonly [CombatFighter, CombatFighter] = FIGHTERS,
) =>
  updateCombatActions(value, {
    frame: 7,
    fighters,
    commands: commands.map((command) => ({ player: 0, command })),
  });
const typed = (result: { events: readonly { type: string }[] }, ...types: string[]) =>
  result.events.filter((event) => types.includes(event.type));

describe('the data schema', () => {
  /** `DATA` with `patch` over it, as parsed: the failing paths. */
  const paths = (patch: object) =>
    pathsOf(fighterCombatDataSchema.safeParse({ ...DATA, ...patch }));
  const withMove = (patch: Partial<Move>) => ({ moves: [BIG, { ...POKE, ...patch }, DIVE] });
  const withBox = (patch: Partial<HitboxData>) =>
    withMove({ hitboxes: [{ from: 3, to: 5, boxes: [{ ...POKE_BOX, ...patch }] }] });

  it('accepts resources, costs and gains, and keeps them through a parse', () => {
    expect(fighterCombatDataSchema.parse(DATA)).toEqual(DATA);
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
    expect(FIGHTER.resources).toBe(MOVE_SET_RESOURCES);
    // Data without resources, costs or gains is still valid, unchanged.
    expect(fighterCombatDataSchema.parse(FIXTURE_COMBAT_DATA)).toEqual(FIXTURE_COMBAT_DATA);
  });

  it('rejects a duplicate id, start above max, max not above 0 and an empty list', () => {
    const resources = (...list: object[]) => paths({ resources: list });
    const both = [
      { id: 'meter', max: 50, start: 0 },
      { id: 'focus', max: 2, start: 0 },
    ];
    expect(resources(...both, { id: 'focus', max: 9, start: 0 })).toEqual(['resources.2.id']);
    expect(
      resources({ id: 'meter', max: 50, start: 51 }, { id: 'focus', max: 2, start: 0 }),
    ).toEqual(['resources.0.start']);
    expect(resources({ id: 'meter', max: 0, start: 0 }, { id: 'focus', max: 2, start: 0 })).toEqual(
      ['resources.0.max'],
    );
    expect(
      resources({ id: 'meter', max: -5, start: 0 }, { id: 'focus', max: 2, start: 0 }),
    ).toEqual(['resources.0.max', 'resources.0.start']);
    expect(
      resources({ id: 'meter', max: 50, start: -1 }, { id: 'focus', max: 2, start: 0 }),
    ).toEqual(['resources.0.start']);
    expect(resources({ id: '', max: 50, start: 0 }, { id: 'focus', max: 2, start: 0 })).toContain(
      'resources.0.id',
    );
    expect(paths({ resources: [] })?.[0]).toBe('resources');
  });

  it('rejects an amount of 0 and an empty gain list', () => {
    expect(paths(withMove({ cost: meter(0) }))).toEqual(['moves.1.cost.amount']);
    expect(paths({ gainOnBeingHit: [meter(0)] })).toEqual(['gainOnBeingHit.0.amount']);
    expect(paths({ gainOnBeingHit: [] })).toEqual(['gainOnBeingHit']);
  });

  it.each([
    [
      'a being-hit gain',
      { gainOnBeingHit: [meter(1), { resource: 'rage', amount: 1 }] },
      'gainOnBeingHit.1.resource',
    ],
    ['a move cost', withMove({ cost: { resource: 'rage', amount: 1 } }), 'moves.1.cost.resource'],
    [
      'a whiff gain',
      withMove({ gainOnWhiff: [{ resource: 'rage', amount: 1 }] }),
      'moves.1.gainOnWhiff.0.resource',
    ],
    [
      'a cancel cost',
      withMove({
        cancels: [
          { into: 'big', from: 3, to: 5, on: 'hit', cost: { resource: 'rage', amount: 1 } },
        ],
      }),
      'moves.1.cancels.0.cost.resource',
    ],
    [
      'a hit gain',
      withBox({ gainOnHit: [{ resource: 'rage', amount: 1 }] }),
      'moves.1.hitboxes.0.boxes.0.gainOnHit.0.resource',
    ],
    [
      'a block gain',
      withBox({ gainOnBlock: [{ resource: 'rage', amount: 1 }] }),
      'moves.1.hitboxes.0.boxes.0.gainOnBlock.0.resource',
    ],
  ])('rejects %s naming an undeclared resource, with its path', (_name, patch, path) => {
    expect(paths(patch)).toEqual([path]);
  });

  it('rejects every cost and gain in data that declares no resources', () => {
    const bare = { ...DATA, resources: undefined };
    expect(pathsOf(fighterCombatDataSchema.safeParse(bare))).toEqual([
      'gainOnBeingHit.0.resource',
      'moves.0.cost.resource',
      'moves.1.gainOnWhiff.0.resource',
      'moves.1.gainOnWhiff.1.resource',
      'moves.1.cancels.1.cost.resource',
      'moves.1.hitboxes.0.boxes.0.gainOnHit.0.resource',
      'moves.1.hitboxes.0.boxes.0.gainOnBlock.0.resource',
      'moves.2.gainOnWhiff.0.resource',
    ]);
  });

  it('rejects a cost or a whiff gain on a throw, and a gain in the counter-hit overrides', () => {
    const throwWith = (patch: object) =>
      pathsOf(
        fighterCombatDataSchema.safeParse({ ...DATA, moves: [{ ...MOVE_SET_THROW, ...patch }] }),
      );
    expect(throwWith({ cost: meter(5) })).toEqual(['moves.0.cost']);
    expect(throwWith({ gainOnWhiff: [meter(5)] })).toEqual(['moves.0.gainOnWhiff']);
    expect(paths(withBox({ counter: { gainOnHit: [meter(5)] } as HitboxData['counter'] }))).toEqual(
      ['moves.1.hitboxes.0.boxes.0.counter'],
    );
  });
});

describe('the slice', () => {
  it('starts each declared resource at its start, keyed by id in data order', () => {
    const [a, b] = initialCombat([FIGHTER, DATA]);
    expect(a.resources).toEqual({ meter: 0, focus: 1 });
    expect(Object.keys(a.resources ?? {})).toEqual(['meter', 'focus']);
    expect(b.resources).toEqual({ meter: 0, focus: 0 });
    // No resources declared: no `resources` entry at all.
    const [plain] = initialCombat([FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA]);
    expect('resources' in plain).toBe(false);
    expect(combatSliceSchema.parse(initialCombat([FIGHTER, DATA]))).toEqual([a, b]);
  });

  it('rejects a missing id, an extra id, an amount outside 0..max and a mismatched presence', () => {
    const [a, b] = initialCombat([DATA, DATA]);
    const [plain] = initialCombat([FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA]);
    const paths = (first: object) => pathsOf(combatSliceSchema.safeParse([first, b]));
    expect(paths({ ...a, resources: { meter: 0 } })).toEqual(['0.resources.focus']);
    expect(paths({ ...a, resources: { meter: 0, focus: 0, rage: 0 } })).toEqual([
      '0.resources.rage',
    ]);
    expect(paths({ ...a, resources: { meter: 51, focus: 0 } })).toEqual(['0.resources.meter']);
    expect(paths({ ...a, resources: { meter: 50, focus: 3 } })).toEqual(['0.resources.focus']);
    expect(paths({ ...a, resources: { meter: -1, focus: 0 } })).toEqual(['0.resources.meter']);
    expect(paths({ ...a, resources: { meter: 1.5, focus: 0 } })).toEqual(['0.resources.meter']);
    // An inherited name is not an entry.
    expect(paths({ ...a, resources: { meter: 0, focus: 0, toString: 0 } })).toEqual([
      '0.resources.toString',
    ]);
    expect(paths({ ...a, resources: undefined })).toEqual(['0.resources']);
    expect(paths({ ...plain, resources: {} })).toEqual(['0.resources']);
    expect(paths({ ...a, resources: { meter: 50, focus: 2 } })).toBeUndefined();
  });
});

describe('gains', () => {
  const hits = (value: CombatSlice, p1Input = 0) =>
    updateCombatHits(value, { frame: 9, fighters: FIGHTERS, inputs: [0, p1Input] });

  it('on hit: the attacker gains the hitbox gainOnHit, the defender its own gainOnBeingHit', () => {
    const result = hits(slice(inMove('poke', 3)));
    expect(typed(result, 'hit')).toHaveLength(1);
    expect(amounts(result.slice)).toEqual([
      { meter: 10, focus: 0 },
      { meter: 3, focus: 0 },
    ]);
  });

  it('on block: the attacker gains gainOnBlock and the defender nothing', () => {
    // Player 1 faces left: back is RIGHT.
    const result = hits(slice(inMove('poke', 3)), InputBit.RIGHT);
    expect(typed(result, 'block')).toHaveLength(1);
    expect(amounts(result.slice)).toEqual([
      { meter: 4, focus: 0 },
      { meter: 0, focus: 0 },
    ]);
  });

  it('a counter-hit gains the same as a hit', () => {
    const result = hits(slice(inMove('poke', 3), inMove('big', 1)));
    expect(typed(result, 'hit')).toEqual([expect.objectContaining({ counter: true })]);
    expect(amounts(result.slice)).toEqual([
      { meter: 10, focus: 0 },
      { meter: 3, focus: 0 },
    ]);
  });

  it('in a trade both fighters gain for their own hit and for the hit they took', () => {
    const result = hits(slice(inMove('poke', 3), inMove('poke', 3)));
    expect(typed(result, 'hit')).toHaveLength(2);
    expect(amounts(result.slice)).toEqual([
      { meter: 13, focus: 0 },
      { meter: 13, focus: 0 },
    ]);
  });

  it('nothing during hitstop or without a connect', () => {
    const value = slice(inMove('poke', 3));
    const frozen: CombatSlice = [
      { ...value[0], hitstop: 2 },
      { ...value[1], hitstop: 2 },
    ];
    expect(amounts(hits(frozen).slice)).toEqual(amounts(value));
    expect(amounts(hits(slice(inMove('poke', 2))).slice)).toEqual(amounts(value));
  });

  it('clamps at max: a gain that would pass it leaves exactly max', () => {
    const result = hits(slice(inMove('poke', 3), NEUTRAL, { meter: 45 }));
    expect(result.slice[0].resources).toEqual({ meter: 50, focus: 0 });
  });

  it('on whiff: when a move completes with no group connected, on its move-end tick', () => {
    const last = POKE.startup + POKE.active + POKE.recovery - 1;
    const whiff = actions(slice(inMove('poke', last), NEUTRAL, { meter: 50, focus: 1 }));
    expect(typed(whiff, 'move-end')).toEqual([
      expect.objectContaining({ move: 'poke', reason: 'completed' }),
    ]);
    // Meter is at max already: only focus rises.
    expect(whiff.slice[0].resources).toEqual({ meter: 50, focus: 2 });
    // One frame earlier: nothing yet.
    expect(actions(slice(inMove('poke', last - 1))).slice[0].resources).toEqual({
      meter: 0,
      focus: 0,
    });
    // A group that hit, or one that was blocked, is no whiff.
    for (const blocked of [[], [0]]) {
      const connected = actions(slice(inMove('poke', last, [0], blocked)));
      expect(connected.slice[0].resources).toEqual({ meter: 0, focus: 0 });
    }
  });

  it('on whiff: when an airborne move lands with no group connected (phase 5)', () => {
    const value = slice(inMove('dive', 10));
    const landing = (fighter: CombatFighter) =>
      updateCombatLanding(value, { frame: 9, fighters: [fighter, P1], walls: [null, null] });
    const landed = landing(P0);
    expect(typed(landed, 'move-end')).toEqual([expect.objectContaining({ reason: 'landed' })]);
    expect(landed.slice[0].resources).toEqual({ meter: 0, focus: 1 });
    // Still in the air: no landing, no gain.
    expect(landing({ ...P0, y: 5000, grounded: false }).slice).toEqual(value);
  });

  it('no whiff gain when a move is cancelled or interrupted', () => {
    // Cancelled into the big on frame 7 (the costed window, after a block).
    const cancelled = actions(slice(inMove('poke', 6, [0], [0]), NEUTRAL, { meter: 40 }), [
      'super',
    ]);
    expect(typed(cancelled, 'move-end')).toEqual([
      expect.objectContaining({ move: 'poke', reason: 'cancelled' }),
    ]);
    expect(cancelled.slice[0].resources).toEqual({ meter: 0, focus: 0 });
    // Interrupted by player 1's poke.
    const interrupted = hits(slice(inMove('poke', 1), inMove('poke', 3)));
    expect(typed(interrupted, 'move-end')).toEqual([
      expect.objectContaining({ move: 'poke', reason: 'interrupted' }),
    ]);
    expect(interrupted.slice[0].resources).toEqual({ meter: 3, focus: 0 });
  });

  it('being hit by a throw gains the defender its gainOnBeingHit on the damage tick', () => {
    const [a, b] = initialCombat([FIGHTER, FIGHTER]);
    const { damageFrame } = MOVE_SET_THROW.throw!;
    const held = combatSliceSchema.parse([
      { ...a, action: { kind: 'throw', move: 'throw', frame: damageFrame - 1 } },
      { ...b, action: { kind: 'stun', stun: 'thrown', frames: 0, velocity: null } },
    ]);
    const result = actions(held);
    expect(typed(result, 'hit')).toHaveLength(1);
    expect(amounts(result.slice)).toEqual([
      { meter: 0, focus: 1 },
      { meter: 5, focus: 1 },
    ]);
  });
});

describe('costs', () => {
  it('a costed move does not start without enough, and its command stays buffered', () => {
    const short = actions(slice(NEUTRAL, NEUTRAL, { meter: 29 }), ['super']);
    expect(short.events).toEqual([]);
    expect(short.slice[0]).toMatchObject({
      action: NEUTRAL,
      buffered: [{ command: 'super', frames: 5 }],
      resources: { meter: 29, focus: 0 },
    });
    // It ages as usual: still there 4 ticks later, gone after the 5th.
    let value = short.slice;
    for (let tick = 0; tick < 4; tick++) value = actions(value).slice;
    expect(value[0].buffered).toEqual([{ command: 'super', frames: 1 }]);
    expect(actions(value).slice[0].buffered).toEqual([]);
  });

  it('with enough it starts and spends its cost on its move-start tick', () => {
    const result = actions(slice(NEUTRAL, NEUTRAL, { meter: 35 }), ['super']);
    expect(typed(result, 'move-start')).toEqual([expect.objectContaining({ move: 'big' })]);
    expect(result.slice[0]).toMatchObject({
      action: inMove('big', 0),
      buffered: [],
      resources: { meter: 5, focus: 0 },
    });
  });

  it('a buffered costed command starts on the tick the resource arrives', () => {
    // Pressed in the poke's recovery (no cancel without a connect): buffered.
    const last = POKE.startup + POKE.active + POKE.recovery - 1;
    const pressed = actions(slice(inMove('poke', last - 2), NEUTRAL, { meter: 29 }), ['super']);
    expect(pressed.slice[0].buffered).toEqual([{ command: 'super', frames: 5 }]);
    const waiting = actions(pressed.slice);
    expect(waiting.events).toEqual([]);
    // The poke completes as a whiff: its 1 meter makes 30, and the buffered super starts.
    const arrived = actions(waiting.slice);
    expect(arrived.events.map((event) => event.type)).toEqual([
      'move-end',
      'resource-change',
      'resource-change',
      'move-start',
      'resource-change',
    ]);
    expect(arrived.slice[0]).toMatchObject({
      action: inMove('big', 0),
      resources: { meter: 0, focus: 1 },
    });
    // Set from outside (the training tool), it starts on the next tick too.
    const set = actions(setResource(actions(short(), ['super']).slice, 0, 'meter', 30));
    expect(set.slice[0].action).toEqual(inMove('big', 0));
    expect(set.slice[0].resources).toEqual({ meter: 0, focus: 0 });
  });

  it('an unaffordable move lets the next move in list order with that command start', () => {
    const fallback = fighterCombatDataSchema.parse({
      ...DATA,
      moves: [BIG, { ...POKE, command: 'super' }, DIVE],
    });
    const result = actions(slice(NEUTRAL, NEUTRAL, {}, fallback), ['super']);
    expect(result.slice[0]).toMatchObject({ action: inMove('poke', 0), buffered: [] });
  });

  describe('cancels', () => {
    it('a free entry costs the target move only', () => {
      // Frame 3 → 4 on hit: the free entry (3..5).
      const result = actions(slice(inMove('poke', 3, [0]), NEUTRAL, { meter: 30 }), ['super']);
      expect(result.events.map((event) => event.type)).toEqual([
        'move-end',
        'move-start',
        'resource-change',
      ]);
      expect(result.slice[0].resources).toEqual({ meter: 0, focus: 0 });
    });

    it('a costed entry costs its own cost plus the target move cost', () => {
      // Frame 6 → 7 after a block: only the costed entry (6..11) is open.
      const blocked = inMove('poke', 6, [0], [0]);
      const result = actions(slice(blocked, NEUTRAL, { meter: 40 }), ['super']);
      expect(result.events.map((event) => event.type)).toEqual([
        'move-end',
        'move-start',
        'resource-change',
        'resource-change',
      ]);
      expect(result.slice[0].resources).toEqual({ meter: 0, focus: 0 });
      // 39 is short of 30 + 10: no cancel, the command waits in the buffer.
      const short = actions(slice(blocked, NEUTRAL, { meter: 39 }), ['super']);
      expect(short.events).toEqual([]);
      expect(short.slice[0]).toMatchObject({
        action: inMove('poke', 7, [0], [0]),
        buffered: [{ command: 'super', frames: 5 }],
        resources: { meter: 39, focus: 0 },
      });
    });

    it('takes the first open entry in list order whose total the fighter can afford', () => {
      // Two entries over the same frames: a costed one first, then a free one.
      const twice = fighterCombatDataSchema.parse({
        ...DATA,
        moves: [
          BIG,
          {
            ...POKE,
            cancels: [
              { into: 'big', from: 3, to: 11, on: 'either', cost: meter(15) },
              { into: 'big', from: 3, to: 11, on: 'either' },
            ],
          },
          DIVE,
        ],
      });
      const cancel = (meterAmount: number) =>
        actions(slice(inMove('poke', 6, [0]), NEUTRAL, { meter: meterAmount }, twice), ['super'])
          .slice[0].resources;
      expect(cancel(50)).toEqual({ meter: 5, focus: 0 });
      // Short of 45: the free entry after it.
      expect(cancel(44)).toEqual({ meter: 14, focus: 0 });
    });
  });
});

describe('setResource', () => {
  it('sets one fighter resource, clamped to 0..max, without changing its argument', () => {
    const value = short();
    const before = JSON.stringify(value);
    expect(setResource(value, 0, 'meter', 20)[0].resources).toEqual({ meter: 20, focus: 0 });
    expect(setResource(value, 1, 'focus', 2)[1].resources).toEqual({ meter: 0, focus: 2 });
    expect(setResource(value, 0, 'meter', 500)[0].resources).toEqual({ meter: 50, focus: 0 });
    expect(setResource(value, 0, 'meter', -5)[0].resources).toEqual({ meter: 0, focus: 0 });
    expect(JSON.stringify(value)).toBe(before);
    // The other fighter is the same object, and the result is a valid slice.
    const set = setResource(value, 0, 'meter', 20);
    expect(set[1]).toBe(value[1]);
    expect(combatSliceSchema.parse(set)).toEqual(set);
  });

  it('rejects an undeclared resource and an amount that is not an integer', () => {
    expect(() => setResource(short(), 0, 'rage', 1)).toThrow('Player 0 has no resource "rage"');
    expect(() => setResource(short(), 1, 'toString', 1)).toThrow('no resource "toString"');
    const plain = initialCombat([FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA]);
    expect(() => setResource(plain, 0, 'meter', 1)).toThrow('no resource "meter"');
    expect(() => setResource(short(), 0, 'meter', 1.5)).toThrow('not an integer');
    expect(() => setResource(short(), 0, 'meter', Number.NaN)).toThrow('not an integer');
  });
});

describe('the resource-change event (ticket 0635)', () => {
  const hits = (value: CombatSlice, p1Input = 0) =>
    updateCombatHits(value, { frame: 9, fighters: FIGHTERS, inputs: [0, p1Input] });
  const change = (player: 0 | 1, rest: object) => ({
    type: 'resource-change',
    frame: 7,
    player,
    ...rest,
  });
  const types = (result: { events: readonly { type: string }[] }) =>
    result.events.map(({ type }) => type);

  it('cost: one per amount a neutral start spends, after its move-start', () => {
    const result = actions(slice(NEUTRAL, NEUTRAL, { meter: 35 }), ['super']);
    expect(types(result)).toEqual(['move-start', 'resource-change']);
    expect(typed(result, 'resource-change')).toEqual([
      change(0, { resource: 'meter', amount: -30, value: 5, cause: 'cost', move: 'big' }),
    ]);
  });

  it("cancel-cost: the entry's cost, then the target move's cost, after the move-start", () => {
    const result = actions(slice(inMove('poke', 6, [0], [0]), NEUTRAL, { meter: 40 }), ['super']);
    expect(typed(result, 'resource-change')).toEqual([
      change(0, { resource: 'meter', amount: -10, value: 30, cause: 'cancel-cost', move: 'big' }),
      change(0, { resource: 'meter', amount: -30, value: 0, cause: 'cost', move: 'big' }),
    ]);
  });

  it('hit and being-hit: after the hits, per fighter in player order, before its stun-start', () => {
    const result = hits(slice(inMove('poke', 3)));
    expect(types(result)).toEqual([
      'hit',
      'resource-change',
      'resource-change',
      'stun-start',
      'combo',
    ]);
    expect(typed(result, 'resource-change')).toEqual([
      {
        ...change(0, { resource: 'meter', amount: 10, value: 10, cause: 'hit' }),
        frame: 9,
        move: 'poke',
      },
      { ...change(1, { resource: 'meter', amount: 3, value: 3, cause: 'being-hit' }), frame: 9 },
    ]);
  });

  it('block: the attacker gains, the defender nothing', () => {
    const result = hits(slice(inMove('poke', 3)), InputBit.RIGHT);
    expect(types(result)).toEqual(['block', 'resource-change', 'stun-start']);
    expect(typed(result, 'resource-change')).toEqual([
      {
        ...change(0, { resource: 'meter', amount: 4, value: 4, cause: 'block' }),
        frame: 9,
        move: 'poke',
      },
    ]);
  });

  it('a gain clamped at max: the authored amount, the value at max (also when all is lost)', () => {
    const clamped = hits(slice(inMove('poke', 3), NEUTRAL, { meter: 45 }));
    expect(typed(clamped, 'resource-change')[0]).toMatchObject({ amount: 10, value: 50 });
    const last = POKE.startup + POKE.active + POKE.recovery - 1;
    const whiff = actions(slice(inMove('poke', last), NEUTRAL, { meter: 50, focus: 1 }));
    // whiff: after the move-end, in the order of the move's `gainOnWhiff`.
    expect(types(whiff)).toEqual(['move-end', 'resource-change', 'resource-change']);
    expect(typed(whiff, 'resource-change')).toEqual([
      change(0, { resource: 'meter', amount: 1, value: 50, cause: 'whiff', move: 'poke' }),
      change(0, { resource: 'focus', amount: 1, value: 2, cause: 'whiff', move: 'poke' }),
    ]);
  });

  it('whiff on landing: after the landing events', () => {
    const landed = updateCombatLanding(slice(inMove('dive', 10)), {
      frame: 9,
      fighters: FIGHTERS,
      walls: [null, null],
    });
    expect(types(landed)).toEqual(['move-end', 'resource-change']);
    expect(typed(landed, 'resource-change')).toEqual([
      {
        ...change(0, { resource: 'focus', amount: 1, value: 1, cause: 'whiff' }),
        frame: 9,
        move: 'dive',
      },
    ]);
  });

  it("being-hit by a throw: after the throw's hit, combo and combo-end", () => {
    const [a, b] = initialCombat([FIGHTER, FIGHTER]);
    const { damageFrame } = MOVE_SET_THROW.throw!;
    const held = combatSliceSchema.parse([
      { ...a, action: { kind: 'throw', move: 'throw', frame: damageFrame - 1 } },
      { ...b, action: { kind: 'stun', stun: 'thrown', frames: 0, velocity: null } },
    ]);
    const result = actions(held);
    expect(types(result)).toEqual(['hit', 'combo', 'combo-end', 'resource-change']);
    expect(typed(result, 'resource-change')).toEqual([
      change(1, { resource: 'meter', amount: 5, value: 5, cause: 'being-hit' }),
    ]);
  });

  it('none during hitstop', () => {
    const value = slice(inMove('poke', 3));
    const frozen: CombatSlice = [
      { ...value[0], hitstop: 2 },
      { ...value[1], hitstop: 2 },
    ];
    expect(hits(frozen).events).toEqual([]);
  });
});
