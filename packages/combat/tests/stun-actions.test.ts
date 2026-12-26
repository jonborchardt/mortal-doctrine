// Actions out of stun on the combat slice alone (ticket 0339): the `fromStun` data, the stun's
// `elapsed` and the slice's `stunUses` in the schemas, which stun kinds a move can start out of,
// its cost, the `after` and `limit` restrictions, hitstop and `thrown`, the events of the start
// tick and a hit on that tick. Through `step`: packages/simulation/tests/stun-actions.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import { MOVE_SET_THROW, moveSetFighter } from '../src/testing';

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const meter = (amount: number) => ({ resource: 'meter', amount });
const focus = (amount: number) => ({ resource: 'focus', amount });

const plain = (id: string, command: string): Move => ({
  id,
  command,
  stance: 'standing',
  startup: 2,
  active: 2,
  recovery: 4,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
});

/** `burst`: starts out of hitstun for 1 focus. */
const BURST: Move = { ...plain('burst', 'burst'), fromStun: { hitstun: { cost: focus(1) } } };
/** `parry`: starts out of blockstun for 10 meter. */
const PARRY: Move = { ...plain('parry', 'parry'), fromStun: { blockstun: { cost: meter(10) } } };
/**
 * `poke` on `punch`: 3 / 3 / 6, no `fromStun`. Its box reaches 2500..7500 in front, hitstop 4,
 * hitstun 12.
 */
const POKE: Move = {
  ...plain('poke', 'punch'),
  startup: 3,
  active: 3,
  recovery: 6,
  hitboxes: [
    {
      from: 3,
      to: 5,
      boxes: [
        {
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
        },
      ],
    },
  ],
};

/** Meter (20 of 50) and focus (1 of 2), a 5-tick buffer, 4 ticks of throw protection. */
function dataWith(...moves: Move[]): FighterCombatData {
  return fighterCombatDataSchema.parse({
    maxHealth: 1000,
    buffer: 5,
    moves,
    hurtboxes: moveSetFighter().hurtboxes,
    throwProtection: 4,
    resources: [
      { id: 'meter', max: 50, start: 20 },
      { id: 'focus', max: 2, start: 1 },
    ],
  });
}
const DATA = dataWith(BURST, PARRY, POKE, MOVE_SET_THROW);

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0, standing: player 0 is in its poke's box. */
const P1: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };
const FIGHTERS = [P0, P1] as const;

const NEUTRAL: CombatAction = { kind: 'neutral' };
type Stun = CombatAction & { kind: 'stun' };
const stunned = (stun: Stun['stun'], frames: number, rest: Partial<Stun> = {}): Stun => ({
  kind: 'stun',
  stun,
  frames,
  velocity: null,
  ...rest,
});
const HITSTUN = stunned('hitstun', 10);
const BLOCKSTUN = stunned('blockstun', 10);

type Fighter = CombatSlice[number];
/** Player 0 in `p0` (with `patch`), player 1 in `p1` (with `other`); both use `data`. */
function slice(
  p0: CombatAction,
  data = DATA,
  patch: Partial<Fighter> = {},
  p1: CombatAction = NEUTRAL,
  other: Partial<Fighter> = {},
): CombatSlice {
  const [a, b] = initialCombat([data, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0, ...patch },
    { ...b, action: p1, ...other },
  ]);
}

/** Phase 3 on frame 100 with player 0 firing `commands`. */
function act(state: CombatSlice, commands: readonly string[] = [], fighters = FIGHTERS) {
  return updateCombatActions(state, {
    frame: 100,
    fighters,
    commands: commands.map((command) => ({ player: 0 as const, command })),
  });
}
const STUN_END = { type: 'stun-end', frame: 100, player: 0 };
const started = (move: string) => ({ type: 'move-start', frame: 100, player: 0, move });
/** The `resource-change` of a `fromStun` entry's cost (or the move's own) for `move`. */
const paid = (
  move: string,
  resource: string,
  amount: number,
  value: number,
  cause = 'stun-cost',
) => ({ type: 'resource-change', frame: 100, player: 0, resource, amount, value, cause, move });
/** `burst` out of hitstun for its 1 focus (of 1), and `parry` out of blockstun for 10 meter. */
const BURST_PAID = paid('burst', 'focus', -1, 0);
const PARRY_PAID = paid('parry', 'meter', -10, 10);
const inMove = (move: string, frame = 0): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});

describe('fromStun data', () => {
  const parseMove = (move: unknown) =>
    fighterCombatDataSchema.safeParse({ ...DATA, moves: [move] });

  it('accepts each kind alone and both, with every entry field, and round-trips', () => {
    const both: Move = {
      ...BURST,
      fromStun: {
        hitstun: { cost: focus(1), after: 3, limit: 2 },
        blockstun: {},
      },
    };
    for (const move of [BURST, PARRY, both]) {
      const parsed = parseMove(move);
      expect(parsed.success).toBe(true);
      expect(parsed.data?.moves[0]).toEqual(move);
    }
    // Absent stays absent: a move without the declaration keeps its shape.
    expect('fromStun' in DATA.moves[2]!).toBe(false);
  });

  it.each([
    ['an empty fromStun', { ...BURST, fromStun: {} }, 'moves.0.fromStun'],
    ['an unknown stun key', { ...BURST, fromStun: { hitstun: {}, air: {} } }, 'moves.0.fromStun'],
    [
      'a kind no move starts out of',
      { ...BURST, fromStun: { blockstun: {}, down: {} } },
      'moves.0.fromStun',
    ],
    [
      'a negative after',
      { ...BURST, fromStun: { hitstun: { after: -1 } } },
      'moves.0.fromStun.hitstun.after',
    ],
    [
      'a limit of 0',
      { ...BURST, fromStun: { blockstun: { limit: 0 } } },
      'moves.0.fromStun.blockstun.limit',
    ],
    [
      'a negative limit',
      { ...BURST, fromStun: { hitstun: { limit: -2 } } },
      'moves.0.fromStun.hitstun.limit',
    ],
    [
      'a cost naming an undeclared resource',
      { ...BURST, fromStun: { hitstun: { cost: { resource: 'rage', amount: 1 } } } },
      'moves.0.fromStun.hitstun.cost.resource',
    ],
    [
      'an unknown entry field',
      { ...BURST, fromStun: { hitstun: { when: 'always' } } },
      'moves.0.fromStun.hitstun',
    ],
    ['an airborne move', { ...BURST, stance: 'airborne' }, 'moves.0.fromStun'],
    ['a throw move', { ...MOVE_SET_THROW, fromStun: { hitstun: {} } }, 'moves.0.fromStun'],
  ])('rejects %s with its path', (_name, move, path) => {
    expect(pathsOf(parseMove(move))).toEqual([path]);
  });
});

describe('the stun elapsed counter and the use counter in the slice', () => {
  const LATE: Move = { ...BURST, fromStun: { hitstun: { after: 3, limit: 2 } } };
  const LATE_DATA = dataWith(LATE, PARRY, POKE, MOVE_SET_THROW);
  const check = (p0: CombatAction, patch: Partial<Fighter> = {}, data = LATE_DATA) => {
    const [a, b] = initialCombat([data, data]);
    return combatSliceSchema.safeParse([{ ...a, action: p0, ...patch }, b]);
  };

  it('round-trips a counted stun and a use counter, key order included', () => {
    const [a, b] = initialCombat([LATE_DATA, LATE_DATA]);
    const state = [
      {
        ...a,
        action: stunned('hitstun', 4, { elapsed: 2 }),
        stunUses: [{ move: 'burst', stun: 'hitstun', uses: 2 }],
        throwProtected: 3,
      },
      b,
    ];
    const parsed = combatSliceSchema.parse(state);
    expect(parsed).toEqual(state);
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(state));
    expect(JSON.stringify(combatSliceSchema.parse(JSON.parse(JSON.stringify(parsed))))).toBe(
      JSON.stringify(parsed),
    );
  });

  it.each([
    ['air', {}],
    ['falling', { down: 10 }],
    ['air-blockstun', {}],
    ['landing', {}],
    ['down', {}],
    ['wakeup', {}],
  ] as const)('rejects elapsed on %s stun', (stun, rest) => {
    expect(pathsOf(check(stunned(stun, 0, { ...rest, elapsed: 1 })))).toEqual(['0.action.elapsed']);
  });

  it('rejects elapsed where the data does not count it, above the longest after, and 0', () => {
    // No `fromStun.blockstun` entry has an `after`; no entry at all in the fixture data.
    expect(pathsOf(check(stunned('blockstun', 4, { elapsed: 1 })))).toEqual(['0.action.elapsed']);
    expect(pathsOf(check(stunned('hitstun', 4, { elapsed: 1 }), {}, DATA))).toEqual([
      '0.action.elapsed',
    ]);
    expect(check(stunned('hitstun', 4, { elapsed: 3 })).success).toBe(true);
    expect(pathsOf(check(stunned('hitstun', 4, { elapsed: 4 })))).toEqual(['0.action.elapsed']);
    expect(pathsOf(check(stunned('hitstun', 4, { elapsed: 0 })))).toEqual(['0.action.elapsed']);
  });

  it.each([
    ['an empty list', [], '0.stunUses'],
    ['0 uses', [{ move: 'burst', stun: 'hitstun', uses: 0 }], '0.stunUses.0.uses'],
    ['uses above the limit', [{ move: 'burst', stun: 'hitstun', uses: 3 }], '0.stunUses.0.uses'],
    ['an unknown move', [{ move: 'x', stun: 'hitstun', uses: 1 }], '0.stunUses.0.move'],
    [
      'an entry without a limit',
      [{ move: 'parry', stun: 'blockstun', uses: 1 }],
      '0.stunUses.0.move',
    ],
    [
      'a kind the move has no entry for',
      [{ move: 'burst', stun: 'blockstun', uses: 1 }],
      '0.stunUses.0.move',
    ],
    [
      'a stun kind no move starts out of',
      [{ move: 'burst', stun: 'air', uses: 1 }],
      '0.stunUses.0.stun',
    ],
    ['a missing field', [{ move: 'burst', stun: 'hitstun' }], '0.stunUses.0.uses'],
    ['an unknown field', [{ move: 'burst', stun: 'hitstun', uses: 1, round: 1 }], '0.stunUses.0'],
  ])('rejects a use counter with %s', (_name, stunUses, path) => {
    const [a, b] = initialCombat([LATE_DATA, LATE_DATA]);
    expect(pathsOf(combatSliceSchema.safeParse([{ ...a, stunUses }, b]))).toEqual([path]);
  });

  it('rejects two entries for one move and stun kind', () => {
    const entry = { move: 'burst', stun: 'hitstun', uses: 1 } as const;
    expect(pathsOf(check(NEUTRAL, { stunUses: [entry, entry] }))).toEqual(['0.stunUses.1.stun']);
  });
});

describe('which stuns a move starts out of', () => {
  it('a hitstun entry starts in hitstun and not in blockstun', () => {
    const out = act(slice(HITSTUN), ['burst']);
    expect(out.events).toEqual([STUN_END, started('burst'), BURST_PAID]);
    expect(out.slice[0].action).toEqual(inMove('burst'));

    const kept = act(slice(BLOCKSTUN), ['burst']);
    expect(kept.events).toEqual([]);
    expect(kept.slice[0].action).toEqual(stunned('blockstun', 9));
  });

  it('a blockstun entry starts in blockstun and not in hitstun', () => {
    const out = act(slice(BLOCKSTUN), ['parry']);
    expect(out.events).toEqual([STUN_END, started('parry'), PARRY_PAID]);
    expect(out.slice[0].action).toEqual(inMove('parry'));

    const kept = act(slice(HITSTUN), ['parry']);
    expect(kept.events).toEqual([]);
    expect(kept.slice[0].action).toEqual(stunned('hitstun', 9));
  });

  it('a move without the declaration starts out of neither', () => {
    for (const stun of [HITSTUN, BLOCKSTUN]) {
      const out = act(slice(stun), ['punch']);
      expect(out.events).toEqual([]);
      expect(out.slice[0].buffered).toEqual([{ command: 'punch', frames: 5 }]);
    }
  });

  it.each([
    ['air', stunned('air', 0)],
    ['falling', stunned('falling', 0, { down: 10 })],
    ['air-blockstun', stunned('air-blockstun', 6)],
    ['landing', stunned('landing', 4)],
    ['down', stunned('down', 8)],
    ['wakeup', stunned('wakeup', 5)],
  ] as const)('no fromStun move starts in %s stun', (_name, stun) => {
    // The fighter stands on the ground, so only the stun kind stands in the way.
    const out = act(slice(stun), ['burst', 'parry']);
    expect(out.events.filter((event) => event.type === 'move-start')).toEqual([]);
    expect(out.slice[0].action.kind).toBe('stun');
    expect(out.slice[0].resources).toEqual({ meter: 20, focus: 1 });
  });

  it('needs the move stance: a crouch-blocking fighter needs a crouching move', () => {
    const crouched = [{ ...P0, crouching: true }, P1] as const;
    expect(act(slice(BLOCKSTUN), ['parry'], crouched).events).toEqual([]);
    const LOW_PARRY: Move = { ...PARRY, id: 'low-parry', stance: 'crouching' };
    const data = dataWith(PARRY, LOW_PARRY);
    expect(act(slice(BLOCKSTUN, data), ['parry'], crouched).events).toEqual([
      STUN_END,
      started('low-parry'),
      paid('low-parry', 'meter', -10, 10),
    ]);
  });

  it('takes the first qualifying move in move-list order', () => {
    const SECOND: Move = { ...BURST, id: 'second' };
    expect(act(slice(HITSTUN, dataWith(BURST, SECOND)), ['burst']).events).toEqual([
      STUN_END,
      started('burst'),
      BURST_PAID,
    ]);
    // The first cannot be paid for (2 focus), so the second starts.
    const DEAR: Move = { ...BURST, id: 'dear', fromStun: { hitstun: { cost: focus(2) } } };
    expect(act(slice(HITSTUN, dataWith(DEAR, SECOND)), ['burst']).events).toEqual([
      STUN_END,
      started('second'),
      paid('second', 'focus', -1, 0),
    ]);
  });

  it('a stun that ends on this tick is plain neutral selection: no fromStun cost', () => {
    const out = act(slice(stunned('hitstun', 0)), ['burst']);
    expect(out.events).toEqual([STUN_END, started('burst')]);
    expect(out.slice[0].resources).toEqual({ meter: 20, focus: 1 });
    // And a move without the declaration starts there too, as before.
    expect(act(slice(stunned('hitstun', 0)), ['punch']).events).toEqual([
      STUN_END,
      started('poke'),
    ]);
  });
});

describe('the cost', () => {
  it('spends the entry cost on the move-start tick', () => {
    expect(act(slice(HITSTUN), ['burst']).slice[0].resources).toEqual({ meter: 20, focus: 0 });
    expect(act(slice(BLOCKSTUN), ['parry']).slice[0].resources).toEqual({ meter: 10, focus: 1 });
  });

  it('without enough the move does not start and its command stays buffered', () => {
    const broke = slice(HITSTUN, DATA, { resources: { meter: 20, focus: 0 } });
    const first = act(broke, ['burst']);
    expect(first.events).toEqual([]);
    expect(first.slice[0].action).toEqual(stunned('hitstun', 9));
    expect(first.slice[0].buffered).toEqual([{ command: 'burst', frames: 5 }]);
    expect(first.slice[0].resources).toEqual({ meter: 20, focus: 0 });
    // It ages as any buffered command does.
    const second = act(first.slice);
    expect(second.slice[0].buffered).toEqual([{ command: 'burst', frames: 4 }]);
    // The focus arrives while it is buffered: it starts on the next tick and pays.
    const [p0, p1] = second.slice;
    const paid = act([{ ...p0, resources: { meter: 20, focus: 1 } }, p1]);
    expect(paid.events).toEqual([STUN_END, started('burst'), BURST_PAID]);
    expect(paid.slice[0].resources).toEqual({ meter: 20, focus: 0 });
    expect(paid.slice[0].buffered).toEqual([]);
  });

  it('adds the move own cost to the entry cost, summed per resource', () => {
    const DEAR: Move = { ...BURST, cost: focus(1) };
    const data = dataWith(DEAR);
    expect(act(slice(HITSTUN, data), ['burst']).events).toEqual([]);
    const rich = slice(HITSTUN, data, { resources: { meter: 20, focus: 2 } });
    const out = act(rich, ['burst']);
    // The entry's cost, then the move's own.
    expect(out.events).toEqual([
      STUN_END,
      started('burst'),
      paid('burst', 'focus', -1, 1),
      paid('burst', 'focus', -1, 0, 'cost'),
    ]);
    expect(out.slice[0].resources).toEqual({ meter: 20, focus: 0 });
  });
});

describe('restrictions', () => {
  it('never during hitstop: a command pressed then waits and starts on the first unfrozen tick', () => {
    const frozen = slice(HITSTUN, DATA, { hitstop: 2 }, NEUTRAL, { hitstop: 2 });
    const first = act(frozen, ['burst']);
    expect(first.events).toEqual([]);
    expect(first.slice[0].action).toEqual(HITSTUN);
    expect(first.slice[0].buffered).toEqual([{ command: 'burst', frames: 5 }]);
    // Still frozen without a new press: nothing ages, nothing starts.
    const second = act(first.slice);
    expect(second.events).toEqual([]);
    expect(second.slice[0].buffered).toEqual([{ command: 'burst', frames: 5 }]);
    // U, the first unfrozen tick of the stun.
    const [p0, p1] = second.slice;
    const thawed = act([
      { ...p0, hitstop: 0 },
      { ...p1, hitstop: 0 },
    ]);
    expect(thawed.events).toEqual([STUN_END, started('burst'), BURST_PAID]);
  });

  it('never while thrown, and the throw tech still works', () => {
    const held = () =>
      slice(stunned('thrown', 0), DATA, {}, { kind: 'throw', move: 'throw', frame: 2 });
    const out = act(held(), ['burst', 'parry']);
    expect(out.events).toEqual([]);
    expect(out.slice[0].action).toEqual(stunned('thrown', 0));
    expect(out.slice[0].resources).toEqual({ meter: 20, focus: 1 });

    const tech = act(held(), ['burst', 'throw']);
    expect(tech.events.map((event) => event.type)).toEqual([
      'throw-tech',
      'stun-start',
      'move-end',
      'stun-start',
    ]);
    expect(tech.slice[0].action).toMatchObject({ kind: 'stun', stun: 'blockstun' });
  });

  describe('after', () => {
    const LATE: Move = { ...BURST, fromStun: { hitstun: { after: 2 } } };
    const data = dataWith(LATE, POKE);

    it('refuses the first n unfrozen ticks of the stun and starts on U + n', () => {
      // U: the stun is new, so it has run 0 ticks.
      const u = act(slice(HITSTUN, data), ['burst']);
      expect(u.events).toEqual([]);
      expect(u.slice[0].action).toEqual(stunned('hitstun', 9, { elapsed: 1 }));
      // U + 1, pressed again.
      const u1 = act(u.slice, ['burst']);
      expect(u1.events).toEqual([]);
      expect(u1.slice[0].action).toEqual(stunned('hitstun', 8, { elapsed: 2 }));
      // U + 2.
      const u2 = act(u1.slice, ['burst']);
      expect(u2.events).toEqual([STUN_END, started('burst')]);
    });

    it('a command buffered earlier starts on U + n if it is still buffered', () => {
      const u = act(slice(HITSTUN, data), ['burst']);
      expect(u.slice[0].buffered).toEqual([{ command: 'burst', frames: 5 }]);
      const u1 = act(u.slice);
      expect(u1.events).toEqual([]);
      expect(u1.slice[0].buffered).toEqual([{ command: 'burst', frames: 4 }]);
      expect(act(u1.slice).events).toEqual([STUN_END, started('burst')]);

      // With a 1-tick buffer the command of U is gone by U + 2.
      const short = fighterCombatDataSchema.parse({ ...data, buffer: 1 });
      const lost = act(act(act(slice(HITSTUN, short), ['burst']).slice).slice);
      expect(lost.events).toEqual([]);
    });

    it('does not count frozen ticks, and stops counting at the longest after', () => {
      const frozen = slice(HITSTUN, data, { hitstop: 1 }, NEUTRAL, { hitstop: 1 });
      expect(act(frozen).slice[0].action).toEqual(HITSTUN);
      let state = slice(HITSTUN, data);
      for (let tick = 0; tick < 5; tick++) state = act(state).slice;
      expect(state[0].action).toEqual(stunned('hitstun', 5, { elapsed: 2 }));
    });

    it('a new hit starts a new stun, counted from 0 again', () => {
      const [, attacker] = initialCombat([data, data]);
      const hit = updateCombatHits(
        combatSliceSchema.parse([
          slice(stunned('hitstun', 6, { elapsed: 2 }), data)[0],
          { ...attacker, action: inMove('poke', 3) },
        ]),
        { frame: 100, fighters: FIGHTERS, inputs: [0, 0] },
      );
      expect(hit.slice[0].action).toEqual(stunned('hitstun', 12, { velocity: { vx: 600, vy: 0 } }));
    });

    it('is only counted for a stun kind whose data has an after: other states keep their shape', () => {
      expect(act(slice(BLOCKSTUN, data)).slice[0].action).toEqual(stunned('blockstun', 9));
      expect(act(slice(HITSTUN)).slice[0].action).toEqual(stunned('hitstun', 9));
    });
  });

  describe('limit', () => {
    const BOTH: Move = {
      ...BURST,
      fromStun: { hitstun: { limit: 2 }, blockstun: { limit: 1 } },
    };
    const data = dataWith(BOTH, PARRY, POKE);
    const again = (state: CombatSlice, stun: Stun) =>
      combatSliceSchema.parse([{ ...state[0], action: stun }, state[1]]);

    it('counts each use per move and stun kind and refuses the move after n', () => {
      const first = act(slice(HITSTUN, data), ['burst']);
      expect(first.events).toEqual([STUN_END, started('burst')]);
      expect(first.slice[0].stunUses).toEqual([{ move: 'burst', stun: 'hitstun', uses: 1 }]);

      const second = act(again(first.slice, HITSTUN), ['burst']);
      expect(second.events).toEqual([STUN_END, started('burst')]);
      expect(second.slice[0].stunUses).toEqual([{ move: 'burst', stun: 'hitstun', uses: 2 }]);

      // The third time out of hitstun is refused; the command waits in the buffer.
      const third = act(again(second.slice, HITSTUN), ['burst']);
      expect(third.events).toEqual([]);
      expect(third.slice[0].buffered).toEqual([{ command: 'burst', frames: 5 }]);

      // Blockstun has its own count.
      const block = act(again(second.slice, BLOCKSTUN), ['burst']);
      expect(block.events).toEqual([STUN_END, started('burst')]);
      expect(block.slice[0].stunUses).toEqual([
        { move: 'burst', stun: 'hitstun', uses: 2 },
        { move: 'burst', stun: 'blockstun', uses: 1 },
      ]);
      expect(act(again(block.slice, BLOCKSTUN), ['burst']).events).toEqual([]);
    });

    it('keeps the key order a parse gives, so serialized state survives a round trip', () => {
      // Throw protection is still running when the move starts out of the stun.
      const out = act(slice(HITSTUN, data, { throwProtected: 3 }), ['burst']);
      expect(Object.keys(out.slice[0])).toEqual(Object.keys(combatSliceSchema.parse(out.slice)[0]));
      expect(JSON.stringify(combatSliceSchema.parse(out.slice))).toBe(JSON.stringify(out.slice));
    });

    it('counts nothing for an entry without a limit, and a neutral start is no use', () => {
      expect('stunUses' in act(slice(BLOCKSTUN, data), ['parry']).slice[0]).toBe(false);
      const neutral = act(slice(NEUTRAL, data), ['burst']);
      expect(neutral.events).toEqual([started('burst')]);
      expect('stunUses' in neutral.slice[0]).toBe(false);
    });
  });
});

describe('the start tick', () => {
  const COMBO = { hits: 2, damage: 90, airHits: 0 };

  it('out of hitstun: stun-end, combo-end, move-start; the combo ends and protection starts', () => {
    const state = slice(HITSTUN, DATA, { health: 910 }, NEUTRAL, { combo: COMBO });
    const out = act(state, ['burst']);
    expect(out.events).toEqual([
      STUN_END,
      { type: 'combo-end', frame: 100, attacker: 1, defender: 0, hits: 2, damage: 90 },
      started('burst'),
      BURST_PAID,
    ]);
    expect(out.slice[1].combo).toBeNull();
    expect(out.slice[0].health).toBe(910);
    expect(out.slice[0].throwProtected).toBe(4);
    expect(out.slice[0].buffered).toEqual([]);
    expect(combatSliceSchema.safeParse(out.slice).success).toBe(true);
  });

  it('refills a training fighter on that combo-end', () => {
    const data = fighterCombatDataSchema.parse({ ...DATA, refillOnComboEnd: true });
    const state = slice(HITSTUN, data, { health: 910 }, NEUTRAL, { combo: COMBO });
    expect(act(state, ['burst']).slice[0].health).toBe(1000);
  });

  it('out of blockstun: stun-end, move-start and no combo-end', () => {
    const out = act(slice(BLOCKSTUN), ['parry']);
    expect(out.events).toEqual([STUN_END, started('parry'), PARRY_PAID]);
    expect(out.slice[0].throwProtected).toBe(4);
  });

  it('empties the buffer, and the pending stun velocity still goes to movement', () => {
    const pending = stunned('hitstun', 10, { velocity: { vx: 600, vy: 0 } });
    const state = slice(pending, DATA, { buffered: [{ command: 'punch', frames: 3 }] });
    // Movement reads the start-of-tick slice.
    expect(reactionMovement(state, FIGHTERS).velocity).toEqual([{ vx: -600, vy: 0 }, null]);
    const out = act(state, ['burst']);
    expect(out.events).toEqual([STUN_END, started('burst'), BURST_PAID]);
    expect(out.slice[0].buffered).toEqual([]);
  });

  it('a hit on that tick: counter-hit, interrupted, stunned again, a new combo; nothing refunded', () => {
    const LIMITED: Move = { ...BURST, fromStun: { hitstun: { cost: focus(1), limit: 3 } } };
    const data = dataWith(LIMITED, POKE);
    // Player 1's second poke reaches its first active frame on this tick.
    const state = slice(HITSTUN, data, { health: 960 }, inMove('poke', 2), {
      combo: { hits: 1, damage: 40, airHits: 0 },
    });
    const actions = act(state, ['burst']);
    expect(actions.events).toEqual([
      STUN_END,
      { type: 'combo-end', frame: 100, attacker: 1, defender: 0, hits: 1, damage: 40 },
      started('burst'),
      BURST_PAID,
    ]);
    const hits = updateCombatHits(actions.slice, {
      frame: 100,
      fighters: FIGHTERS,
      inputs: [0, 0],
    });
    expect(hits.events).toEqual([
      {
        type: 'hit',
        frame: 100,
        attacker: 1,
        defender: 0,
        move: 'poke',
        damage: 40,
        contact: { x: 40_250, y: 8000 },
        counter: true,
      },
      { type: 'move-end', frame: 100, player: 0, move: 'burst', reason: 'interrupted' },
      { type: 'stun-start', frame: 100, player: 0, kind: 'hitstun' },
      { type: 'combo', frame: 100, attacker: 1, defender: 0, hits: 1, damage: 40 },
    ]);
    const [p0, p1] = hits.slice;
    expect(p0.action).toEqual(stunned('hitstun', 12, { velocity: { vx: 600, vy: 0 } }));
    expect(p0.health).toBe(920);
    expect(p0.resources).toEqual({ meter: 20, focus: 0 });
    expect(p0.stunUses).toEqual([{ move: 'burst', stun: 'hitstun', uses: 1 }]);
    expect(p1.combo).toEqual({ hits: 1, damage: 40, airHits: 0 });
    expect(combatSliceSchema.safeParse(hits.slice).success).toBe(true);
  });
});
