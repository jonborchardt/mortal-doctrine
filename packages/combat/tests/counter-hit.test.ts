// Counter-hits on the combat slice alone (ticket 0324): which hits are counter-hits (the
// defender's startup and active frames, not recovery, never a neutral or stunned defender or a
// throw's damage), that without a `counter` bonus only the event flag changes, the bonus
// overrides and their schema rules, and a trade. Through `step`:
// packages/simulation/tests/counter-hit.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  updateCombatActions,
  updateCombatHits,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import { MOVE_SET_COMBAT_DATA, MOVE_SET_THROW } from '../src/testing';

type HitboxData = Move['hitboxes'][number]['boxes'][number];

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

/** A standing mid poke: 3 / 3 / 6, one box 2500..7500 in front and 5000..11000 up. */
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
};
const poke = (patch: Partial<HitboxData> = {}): Move => ({
  id: 'poke',
  command: 'punch',
  stance: 'standing',
  startup: 3,
  active: 3,
  recovery: 6,
  hitboxes: [{ from: 3, to: 5, boxes: [{ ...POKE_BOX, ...patch }] }],
  hurtboxes: [],
  cancels: [],
});
/** A move with no hitboxes: 3 / 2 / 5, so it never trades. */
const WAIT: Move = {
  id: 'wait',
  command: 'kick',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 5,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
};

/** The poke (changed by `patch`), the wait and the move set's throw; damage scaled 100 %, 50 %. */
function dataWith(patch: Partial<HitboxData> = {}): FighterCombatData {
  return fighterCombatDataSchema.parse({
    maxHealth: 1000,
    buffer: 0,
    moves: [poke(patch), WAIT, MOVE_SET_THROW],
    hurtboxes: MOVE_SET_COMBAT_DATA.hurtboxes,
    scaling: [100, 50],
  });
}

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0, standing: in the poke's box (and its poke reaches player 0). */
const P1: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});
const POKE = inMove('poke', 3);

/** Player 0 in `p0` (with `combo`), player 1 in `p1`; both use `data`. */
function slice(
  p0: CombatAction,
  p1: CombatAction,
  { data = dataWith(), combo = null as CombatSlice[0]['combo'] } = {},
): CombatSlice {
  const [a, b] = initialCombat([data, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0, combo },
    { ...b, action: p1 },
  ]);
}
const hits = (value: CombatSlice, fighters: readonly [CombatFighter, CombatFighter] = [P0, P1]) =>
  updateCombatHits(value, { frame: 9, fighters, inputs: [0, 0] });
const hitEvents = (result: ReturnType<typeof hits>) =>
  result.events.filter((event) => event.type === 'hit');

describe('counter-hit detection', () => {
  it.each([
    ['startup (a throw)', inMove('throw', 1), true],
    ['startup', inMove('wait', 2), true],
    ['active (a throw)', inMove('throw', 3), true],
    ['active', inMove('wait', 4), true],
    ['recovery (a throw)', inMove('throw', 5), false],
    ['recovery', inMove('wait', 5), false],
    ['neutral', NEUTRAL, false],
  ] as const)('a hit on a defender in %s: counter %s', (_name, action, counter) => {
    const [event] = hitEvents(hits(slice(POKE, action)));
    expect(event).toMatchObject({ type: 'hit', attacker: 0, defender: 1, damage: 40 });
    // Present (`true`) or absent, never `false`.
    if (counter) expect(event).toHaveProperty('counter', true);
    else expect(event).not.toHaveProperty('counter');
  });

  it('a strike beats a throw in its startup: hit with counter, the throw never connects', () => {
    const result = hits(slice(POKE, inMove('throw', 2)));
    expect(result.events.map((event) => event.type)).toEqual([
      'hit',
      'move-end',
      'stun-start',
      'combo',
    ]);
    expect(result.events[0]).toHaveProperty('counter', true);
    expect(result.slice[1].action).toMatchObject({ kind: 'stun', stun: 'hitstun' });
  });

  it('a stunned defender is not counter-hit', () => {
    const combo = { hits: 1, damage: 40, airHits: 0 };
    const stunned: CombatAction = { kind: 'stun', stun: 'hitstun', frames: 5, velocity: null };
    const [event] = hitEvents(hits(slice(POKE, stunned, { combo })));
    expect(event).toMatchObject({ type: 'hit', damage: 20 });
    expect(event).not.toHaveProperty('counter');
  });

  it("a throw's damage `hit` is never a counter-hit", () => {
    const { damageFrame } = MOVE_SET_THROW.throw!;
    const value = combatSliceSchema.parse([
      { ...slice(NEUTRAL, NEUTRAL)[0], action: { kind: 'throw', move: 'throw', frame: 19 } },
      {
        ...slice(NEUTRAL, NEUTRAL)[1],
        action: { kind: 'stun', stun: 'thrown', frames: 0, velocity: null },
      },
    ]);
    const result = updateCombatActions(value, { frame: 30, fighters: [P0, P1], commands: [] });
    expect(damageFrame).toBe(20);
    const [event] = result.events.filter((e) => e.type === 'hit');
    expect(event).toMatchObject({ type: 'hit', move: 'throw', damage: 90 });
    expect(event).not.toHaveProperty('counter');
  });
});

describe('without a `counter` bonus', () => {
  it('a counter-hit gives the same state as the hit on a non-counter defender, but the flag', () => {
    // The defender in the wait's startup (counter) and in its recovery (not), same position.
    const counter = hits(slice(POKE, inMove('wait', 1)));
    const plain = hits(slice(POKE, inMove('wait', 6)));
    expect(counter.slice).toEqual(plain.slice);
    const [hit, ...rest] = counter.events;
    expect(hit).toEqual({ ...plain.events[0], counter: true });
    expect(rest).toEqual(plain.events.slice(1));
  });
});

describe('with a `counter` bonus', () => {
  const bonus = dataWith({
    counter: { damage: 100, hitstun: 30, launchGrounded: true, launch: { vx: 500, vy: 1500 } },
  });
  const damageOnly = dataWith({ counter: { damage: 100, hitstun: 30 } });

  it('replaces damage in health, the event and the combo, and the hitstun', () => {
    const counter = hits(slice(POKE, inMove('wait', 1), { data: damageOnly }));
    expect(hitEvents(counter)[0]).toMatchObject({ damage: 100, counter: true });
    expect(counter.slice[1].health).toBe(900);
    expect(counter.slice[0].combo).toEqual({ hits: 1, damage: 100, airHits: 0 });
    expect(counter.slice[1].action).toEqual({
      kind: 'stun',
      stun: 'hitstun',
      frames: 30,
      velocity: { vx: 600, vy: 0 },
    });
    // Not a counter-hit: the hitbox's own values.
    const plain = hits(slice(POKE, inMove('wait', 6), { data: damageOnly }));
    expect(hitEvents(plain)[0]).toMatchObject({ damage: 40 });
    expect(hitEvents(plain)[0]).not.toHaveProperty('counter');
    expect(plain.slice[1].health).toBe(960);
    expect(plain.slice[1].action).toMatchObject({ stun: 'hitstun', frames: 12 });
  });

  it('scales the replaced damage like any hit of the combo', () => {
    // A combo already at 1 hit, so this is hit 2 (50 %).
    const combo = { hits: 1, damage: 40, airHits: 0 };
    const value = combatSliceSchema.parse([
      { ...slice(POKE, NEUTRAL, { data: damageOnly })[0], combo },
      {
        ...slice(POKE, NEUTRAL, { data: damageOnly })[1],
        action: { kind: 'stun', stun: 'hitstun', frames: 3, velocity: null },
      },
    ]);
    // A stunned defender: no counter, so the hitbox's own 40 at 50 %.
    expect(hitEvents(hits(value))[0]).toMatchObject({ damage: 20 });
    // The same combo state with the defender in a move's startup: 100 at 50 %.
    const [a, b] = value;
    const counter = hits([a, { ...b, action: inMove('wait', 1) }] as CombatSlice);
    expect(hitEvents(counter)[0]).toMatchObject({ damage: 50, counter: true });
    expect(counter.slice[0].combo).toEqual({ hits: 2, damage: 90, airHits: 0 });
    expect(counter.slice[1].health).toBe(950);
  });

  it('can change the reaction: a grounded defender is launched only on a counter-hit', () => {
    const counter = hits(slice(POKE, inMove('wait', 1), { data: bonus }));
    expect(counter.events.find((e) => e.type === 'stun-start')).toMatchObject({ kind: 'air' });
    expect(counter.slice[1].action).toEqual({
      kind: 'stun',
      stun: 'air',
      frames: 0,
      velocity: { vx: 500, vy: 1500 },
    });
    const plain = hits(slice(POKE, inMove('wait', 6), { data: bonus }));
    expect(plain.slice[1].action).toMatchObject({ stun: 'hitstun', frames: 12 });
  });

  it('applies the bonus hitstop to both fighters', () => {
    const value = slice(POKE, inMove('wait', 1), { data: dataWith({ counter: { hitstop: 11 } }) });
    const result = hits(value);
    expect(result.slice.map((fighter) => fighter.hitstop)).toEqual([11, 11]);
  });

  it('rejects an invalid merged hitbox with the failing path', () => {
    const paths = (counter: object) =>
      pathsOf(
        fighterCombatDataSchema.safeParse({
          ...dataWith(),
          moves: [{ ...poke(), hitboxes: [{ from: 3, to: 5, boxes: [{ ...POKE_BOX, counter }] }] }],
        }),
      );
    const at = 'moves.0.hitboxes.0.boxes.0.counter';
    expect(paths({ damage: 100 })).toBe(undefined);
    // `launchGrounded` on the merge with the hitbox's own launch, or the counter's, at vy <= 0.
    expect(paths({ launchGrounded: true, launch: { vx: 300, vy: 0 } })).toEqual([
      `${at}.launch.vy`,
    ]);
    expect(
      pathsOf(
        fighterCombatDataSchema.safeParse({
          ...dataWith(),
          moves: [poke({ launch: { vx: 300, vy: -100 }, counter: { launchGrounded: true } })],
        }),
      ),
    ).toEqual([`${at}.launch.vy`]);
    // A wall bounce on the merge needs a knockdown (the hitbox's or the counter's).
    expect(paths({ bounce: { surface: 'wall', vx: 500, vy: 800, max: 1 } })).toEqual([
      `${at}.knockdown`,
    ]);
    expect(
      paths({
        bounce: { surface: 'wall', vx: 500, vy: 800, max: 1 },
        knockdown: { on: 'landing', frames: 10 },
      }),
    ).toBe(undefined);
    // Its own fields are checked as the hitbox's are; unknown ones and `undefined` are rejected.
    expect(paths({ damage: -1 })).toEqual([`${at}.damage`]);
    expect(paths({ level: 'low' })).toEqual([at]);
    expect(paths({ damage: undefined })).toEqual([`${at}.damage`]);
  });
});

describe('a trade', () => {
  const bonus = dataWith({ counter: { damage: 100, hitstun: 30 } });
  const W = 96_000;
  const mirror = (fighter: CombatFighter): CombatFighter => ({
    ...fighter,
    x: W - fighter.x,
    facing: fighter.facing === 1 ? -1 : 1,
  });

  it('both hits in active frames are counter-hits with both bonuses, mirrored when swapped', () => {
    const value = slice(POKE, inMove('poke', 4), { data: bonus });
    const result = hits(value);
    const hit = hitEvents(result);
    expect(hit).toHaveLength(2);
    expect(hit.map((event) => [event.attacker, event.damage, event.counter])).toEqual([
      [0, 100, true],
      [1, 100, true],
    ]);
    for (const player of [0, 1] as const) {
      expect(result.slice[player].health).toBe(900);
      expect(result.slice[player].combo).toEqual({ hits: 1, damage: 100, airHits: 0 });
      expect(result.slice[player].action).toMatchObject({ stun: 'hitstun', frames: 30 });
    }
    // The same trade with the players swapped and the arena mirrored.
    const [a, b] = value;
    const swapped = hits([b, a] as CombatSlice, [mirror(P1), mirror(P0)]);
    expect(swapped.slice).toEqual([result.slice[1], result.slice[0]]);
    const swap = (player: 0 | 1) => (player === 0 ? 1 : 0);
    const expected = result.events.map((event) => {
      if (event.type === 'hit') {
        return {
          ...event,
          attacker: swap(event.attacker),
          defender: swap(event.defender),
          contact: { x: W - event.contact.x, y: event.contact.y },
        };
      }
      if (event.type === 'combo') {
        return { ...event, attacker: swap(event.attacker), defender: swap(event.defender) };
      }
      return 'player' in event ? { ...event, player: swap(event.player) } : event;
    });
    // Each event with its keys (and its contact's) in sorted order, the events as a multiset.
    const key = (event: object) =>
      JSON.stringify(event, (_name, value: unknown) =>
        typeof value === 'object' && value !== null
          ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => x.localeCompare(y)))
          : value,
      );
    expect(swapped.events.map(key).sort()).toEqual(expected.map(key).sort());
  });
});
