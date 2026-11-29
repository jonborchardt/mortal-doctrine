// `updateCombatHits` on its own: the overlap boundary, groups, damage choice, whiffs, trades,
// the health clamp and the event shape. Timing through `step` is in packages/simulation/tests.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  DEFAULT_FIGHTER_COMBAT_DATA,
  updateCombatHits,
  type CombatAction,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type HitEvent,
  type Move,
} from '../src/index';

type HitboxData = Move['hitboxes'][number]['boxes'][number];
/** Nobody holds a direction: no hit is blocked. */
const NO_INPUT = [0, 0] as const;

/** A one-frame move (0 / 1 / 0) with `boxes` on its only frame. */
const probe = (boxes: HitboxData[], hurtboxes: Move['hurtboxes'] = []): Move => ({
  id: 'probe',
  command: 'punch',
  stance: 'standing',
  startup: 0,
  active: 1,
  recovery: 0,
  hitboxes: [{ from: 0, to: 0, boxes }],
  hurtboxes,
  cancels: [],
});
const box = (x: number, y: number, group = 0, damage = 100): HitboxData => ({
  x,
  y,
  width: 1000,
  height: 1000,
  group,
  damage,
  hitstop: 0,
  hitstun: 0,
  pushback: 0,
  launch: { vx: 0, vy: 0 },
  level: 'mid',
  blockstun: 0,
  blockPushback: 0,
  chip: 0,
});

/** Standing hurtbox: world x 49500..50500, y 0..2000 for the defender at x 50000 facing left. */
const DEFENDER: FighterCombatData = {
  maxHealth: 1000,
  buffer: 0,
  moves: [],
  hurtboxes: {
    standing: [{ x: -500, y: 0, width: 1000, height: 2000 }],
    crouching: [],
    airborne: [],
  },
};
const attackerData = (move: Move): FighterCombatData => ({ ...DEFENDER, moves: [move] });
const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: Move, connected: number[] = []): CombatAction => ({
  kind: 'move',
  move: move.id,
  frame: 0,
  connected,
  blocked: [],
});

const standing = (x: number, facing: 1 | -1): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching: false,
  facing,
});
/** The attacker at x 0 facing right (hitbox data is world space), the defender at x 50000. */
const FIGHTERS = [standing(0, 1), standing(50_000, -1)] as const;

/** The `hit` events (the reaction events that follow them are in tests/reactions.test.ts). */
const hitsOf = (events: readonly CombatEvent[]) =>
  events.filter((event): event is HitEvent => event.type === 'hit');

/** Player 0 attacks with `move`; player 1 stands with `DEFENDER` data. */
const attack = (move: Move, options: { connected?: number[]; health?: number } = {}) => {
  const slice: CombatSlice = [
    {
      data: attackerData(move),
      action: inMove(move, options.connected),
      health: 1000,
      hitstop: 0,
      buffered: [],
      combo: null,
    },
    {
      data: DEFENDER,
      action: NEUTRAL,
      health: options.health ?? 1000,
      hitstop: 0,
      buffered: [],
      combo: null,
    },
  ];
  expect(combatSliceSchema.parse(slice)).toEqual(slice);
  const result = updateCombatHits(slice, { inputs: NO_INPUT, frame: 41, fighters: FIGHTERS });
  return { slice, result, hits: hitsOf(result.events) };
};

describe('overlap boundary', () => {
  // [edge, hitbox x, hitbox y] at touching + d, for d = -1 (gap), 0 (touch), +1 (overlap).
  // The hurtbox is x 49500..50500, y 0..2000; the hitbox is 1000 × 1000.
  const EDGES: [edge: string, at: (d: number) => [x: number, y: number]][] = [
    ['hurtbox left edge (x)', (d) => [48_500 + d, 500]],
    ['hurtbox right edge (x)', (d) => [50_500 - d, 500]],
    ['hurtbox bottom edge (y)', (d) => [49_500, -1000 + d]],
    ['hurtbox top edge (y)', (d) => [49_500, 2000 - d]],
  ];
  const TABLE = EDGES.flatMap(([edge, at]) =>
    (
      [
        [-1, 'gap', false],
        [0, 'touch', false],
        [1, 'overlap', true],
      ] as const
    ).map(([d, kind, hit]) => [edge, kind, at(d), hit] as const),
  );

  it.each(TABLE)('%s, %s: hit %s', (_edge, _kind, [x, y], hit) => {
    const { result, hits } = attack(probe([box(x, y)]));
    expect(hits.length).toBe(hit ? 1 : 0);
    if (!hit) expect(result.events).toEqual([]);
    expect(result.slice[1].health).toBe(hit ? 900 : 1000);
  });

  it('one sub-unit of overlap hits at the centre of the 1-wide intersection, floored', () => {
    const { hits } = attack(probe([box(48_501, 500)]));
    // Intersection x 49500..49501, y 500..1500.
    expect(hits[0]?.contact).toEqual({ x: 49_500, y: 1000 });
  });
});

describe('groups and damage', () => {
  const OVER = 49_500; // a hitbox x that overlaps the hurtbox

  it('a group that already hit in this move instance does not hit again', () => {
    const move = probe([box(OVER, 500)]);
    const { slice, result } = attack(move, { connected: [0] });
    expect(result).toEqual({ slice, events: [] });
  });

  it('two groups overlapping on one frame hit once each, in first-box data order', () => {
    const move = probe([box(OVER, 500, 3, 70), box(OVER, 0, 1, 20), box(OVER, 900, 3, 5)]);
    const { result, hits } = attack(move);
    expect(hits.map((event) => [event.damage, event.contact])).toEqual([
      [70, { x: 50_000, y: 1000 }],
      [20, { x: 50_000, y: 500 }],
    ]);
    expect(result.slice[1].health).toBe(910);
    expect(result.slice[0].action).toEqual(inMove(move, [1, 3]));
    // Only the group not yet connected hits.
    const again = attack(move, { connected: [3] });
    expect(again.hits.map((event) => event.damage)).toEqual([20]);
    expect(again.result.slice[0].action).toEqual(inMove(move, [1, 3]));
  });

  it('within one group the first overlapping box in data order sets damage and contact', () => {
    const both = attack(probe([box(OVER, 500, 0, 100), box(OVER, 0, 0, 40)]));
    expect(both.hits.map((event) => [event.damage, event.contact])).toEqual([
      [100, { x: 50_000, y: 1000 }],
    ]);
    expect(both.result.slice[1].health).toBe(900);
    // The sweetspot misses: the later box's damage applies.
    const later = attack(probe([box(0, 500, 0, 100), box(OVER, 0, 0, 40)]));
    expect(later.hits.map((event) => [event.damage, event.contact])).toEqual([
      [40, { x: 50_000, y: 500 }],
    ]);
    expect(later.result.slice[1].health).toBe(960);
  });
});

describe('whiffs', () => {
  it('a hitbox that overlaps nothing, or a defender without hurtboxes, deals nothing', () => {
    const missing = attack(probe([box(0, 500)]));
    expect(missing.result).toEqual({ slice: missing.slice, events: [] });

    const overlapping = probe([box(49_500, 500)]);
    for (const defender of [
      DEFAULT_FIGHTER_COMBAT_DATA,
      // In a move whose empty hurtbox override covers the frame.
      { ...DEFENDER, moves: [probe([box(0, 0)], [{ from: 0, to: 0, boxes: [] }])] },
    ]) {
      const action = defender.moves.length > 0 ? inMove(defender.moves[0] as Move) : NEUTRAL;
      const slice: CombatSlice = [
        {
          data: attackerData(overlapping),
          action: inMove(overlapping),
          health: 1000,
          hitstop: 0,
          buffered: [],
          combo: null,
        },
        {
          data: defender,
          action,
          health: defender.maxHealth,
          hitstop: 0,
          buffered: [],
          combo: null,
        },
      ];
      expect(updateCombatHits(slice, { inputs: NO_INPUT, frame: 0, fighters: FIGHTERS })).toEqual({
        slice,
        events: [],
      });
    }
  });

  it('a neutral fighter never hits', () => {
    const slice: CombatSlice = [
      { data: DEFENDER, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
      { data: DEFENDER, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
    ];
    expect(
      updateCombatHits(slice, { inputs: NO_INPUT, frame: 0, fighters: FIGHTERS }).events,
    ).toEqual([]);
  });
});

describe('trades and health', () => {
  // Both fighters at 1000 apart, facing each other, each hitting the other's hurtbox.
  const jabLike = (damage: number) => probe([box(200, 500, 0, damage)]);
  const trade = (p0: Move, p1: Move, health: [number, number] = [1000, 1000]) => {
    const slice: CombatSlice = [
      {
        data: { ...attackerData(p0), maxHealth: 1000 },
        action: inMove(p0),
        health: health[0],
        hitstop: 0,
        buffered: [],
        combo: null,
      },
      {
        data: { ...attackerData(p1), maxHealth: 1000 },
        action: inMove(p1),
        health: health[1],
        hitstop: 0,
        buffered: [],
        combo: null,
      },
    ];
    const fighters = [standing(10_000, 1), standing(11_000, -1)] as const;
    const result = updateCombatHits(slice, { inputs: NO_INPUT, frame: 9, fighters });
    return { slice: result.slice, events: hitsOf(result.events) };
  };

  it('both take damage on the same tick; player 0’s hit comes first', () => {
    const { slice, events } = trade(jabLike(30), jabLike(70));
    expect(slice.map((fighter) => fighter.health)).toEqual([930, 970]);
    expect(events.map((event) => [event.attacker, event.defender, event.damage])).toEqual([
      [0, 1, 30],
      [1, 0, 70],
    ]);
    // Hitbox x 10200..11200 against hurtbox 10500..11500 and its mirror image: contact x
    // 10850 and 10150, which sum to the fighters' 21000.
    expect(events.map((event) => event.contact)).toEqual([
      { x: 10_850, y: 1000 },
      { x: 10_150, y: 1000 },
    ]);
    // Swapping the moves swaps the result.
    const swapped = trade(jabLike(70), jabLike(30));
    expect(swapped.slice.map((fighter) => fighter.health)).toEqual([970, 930]);
  });

  it('health drops by the damage, clamps at 0 and stays there; nothing else changes', () => {
    const move = jabLike(400);
    const { slice, events } = trade(move, jabLike(0), [1000, 250]);
    expect(slice.map((fighter) => fighter.health)).toEqual([1000, 0]);
    expect(events.map((event) => event.damage)).toEqual([400, 0]);
    const again = trade(move, jabLike(0), [1000, 0]);
    expect(again.slice[1]).toEqual({ ...slice[1], health: 0 });
    expect(again.events).toHaveLength(2); // hits keep registering at 0
  });

  it('does not mutate its input', () => {
    const slice: CombatSlice = [
      {
        data: attackerData(jabLike(5)),
        action: inMove(jabLike(5)),
        health: 1000,
        hitstop: 0,
        buffered: [],
        combo: null,
      },
      { data: DEFENDER, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
    ];
    const before = JSON.stringify(slice);
    const fighters = [standing(10_000, 1), standing(11_000, -1)] as const;
    expect(
      hitsOf(updateCombatHits(slice, { inputs: NO_INPUT, frame: 0, fighters }).events),
    ).toHaveLength(1);
    expect(JSON.stringify(slice)).toBe(before);
  });
});

describe('hit event', () => {
  it('is frozen, stamped with the frame and carries exactly the documented fields', () => {
    const { hits } = attack(probe([box(49_000, 1500, 0, 25)]));
    const [event] = hits;
    expect(event).toEqual({
      type: 'hit',
      frame: 41,
      attacker: 0,
      defender: 1,
      move: 'probe',
      damage: 25,
      // Intersection x 49500..50000, y 1500..2000.
      contact: { x: 49_750, y: 1750 },
    });
    expect(Object.keys(event ?? {}).sort()).toEqual(
      ['attacker', 'contact', 'damage', 'defender', 'frame', 'move', 'type'].sort(),
    );
    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(event?.contact)).toBe(true);
    expect(Number.isInteger(event?.contact.x) && Number.isInteger(event?.contact.y)).toBe(true);
  });
});
