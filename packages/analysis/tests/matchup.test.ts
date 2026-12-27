// The matchup matrix over a fixture with hand-computable frame data: every cell against values
// worked out by hand, the four flags raised and not raised, every reported punish and link
// replayed from its script, the same matrix on every run and from either side.
import type { FighterCombatData, Move } from '@mortal-doctrine/combat';
import { GUARD_CANCEL, HEAVY, KICK, PUNCH, THROW } from '@mortal-doctrine/combat/testing';
import type { MovementParameters } from '@mortal-doctrine/movement';
import { InputBit } from '@mortal-doctrine/sim-core';
import type { InitialStateOptions } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  CELL_TICK_CAP,
  DEFAULT_REACTION_FRAMES,
  matchup,
  matchupFlags,
  matchupMarkdown,
  PUNISH_DAMAGE_SHARE,
  RANGE_STEP,
  replayScript,
  rosterFlags,
  rosterMarkdown,
  type Matchup,
  type MatchupFighter,
  type MatchupOptions,
  type Script,
} from '../src/index';

const { A1, A2, A3, A4, A5 } = InputBit;

// The fixture's arithmetic. No move has hitstop, so with the button on tick 0:
// - a move of `startup / active / recovery` connects on tick `startup` and its fighter can act
//   again on tick `startup + active + recovery` (its length);
// - a defender that blocks on tick b with `blockstun` B (or is hit with `hitstun` H) can act
//   again on tick b + B + 1 (b + H + 1);
// - a hitbox reaches `reach` in front of its fighter and every hurtbox is 4000 to each side, so
//   a strike connects at a gap below reach + 4000;
// - ground friction is 1000, so a `blockPushback` of 1000 moves the defender 1000 away on the
//   tick after the block and no further;
// - a walk covers 500 a tick.
const strike = (
  id: string,
  command: string,
  [startup, active, recovery]: readonly [number, number, number],
  reach: number,
  hit: { damage: number; hitstun: number; blockstun: number; blockPushback: number; level?: 'low' },
  cancels: Move['cancels'] = [],
): Move => ({
  id,
  command,
  stance: 'standing',
  startup,
  active,
  recovery,
  hitboxes: [
    {
      from: startup,
      to: startup + active - 1,
      boxes: [
        {
          x: 0,
          y: 2000,
          width: reach,
          height: 2000,
          group: 0,
          hitstop: 0,
          pushback: 0,
          launch: { vx: 0, vy: 0 },
          level: 'mid',
          chip: 0,
          ...hit,
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels,
  // A defender holding back anywhere in front guards instead of walking away.
  proximity: { x: 0, y: 0, width: 20_000, height: 12_000 },
});

/** 2 / 2 / 20; the box reaches `reach`. 30 frames, 100 damage on sequence frame 10, a 5-frame tech. */
const grab = (reach: number): Move => ({
  id: 'throw',
  command: 'throw',
  stance: 'standing',
  startup: 2,
  active: 2,
  recovery: 20,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  throw: {
    box: { x: 0, y: 2000, width: reach, height: 2000 },
    frames: 30,
    damageFrame: 10,
    damage: 100,
    x: 9000,
    knockdown: 20,
    tech: { window: 5, recovery: 10, pushback: 1000 },
  },
});

const fighter = (...moves: readonly Move[]): FighterCombatData => ({
  maxHealth: 1000,
  buffer: 0,
  moves,
  hurtboxes: {
    standing: [{ x: -4000, y: 0, width: 8000, height: 10_000 }],
    crouching: [{ x: -4000, y: 0, width: 8000, height: 6000 }],
    airborne: [{ x: -4000, y: 0, width: 8000, height: 10_000 }],
  },
  resources: [{ id: 'meter', max: 100, start: 0 }],
});

const ON_BLOCK = { from: 5, to: 9, on: 'block' } as const;
const STRIKER = fighter(
  // -6 on block (9 + 1 - 2 - 14), pushed out to gap 9000; connects below gap 10000.
  strike(
    'poke',
    'punch',
    [4, 2, 14],
    6000,
    { damage: 50, hitstun: 12, blockstun: 9, blockPushback: 1000 },
    [
      { into: 'lunge', ...ON_BLOCK },
      { into: 'flick', ...ON_BLOCK },
    ],
  ),
  // -16 on block (5 + 1 - 2 - 20), no pushback; connects below gap 11000.
  strike('lunge', 'kick', [4, 2, 20], 7000, {
    damage: 80,
    hitstun: 12,
    blockstun: 5,
    blockPushback: 0,
  }),
  // +1 on block (8 + 1 - 2 - 6), pushed out; connects below gap 9500.
  strike('flick', 'heavy', [2, 2, 6], 5500, {
    damage: 20,
    hitstun: 10,
    blockstun: 8,
    blockPushback: 1000,
  }),
  // Connects below gap 8500: at point blank only.
  grab(4500),
);
const JAB = strike('jab', 'punch', [3, 2, 6], 5500, {
  damage: 40,
  hitstun: 10,
  blockstun: 5,
  blockPushback: 0,
});
const SMASH = strike('smash', 'kick', [8, 2, 20], 9000, {
  damage: 250,
  hitstun: 20,
  blockstun: 10,
  blockPushback: 0,
});
const CANCEL: Move = {
  ...strike('guard-cancel', 'guard-cancel', [4, 2, 20], 5500, {
    damage: 60,
    hitstun: 10,
    blockstun: 5,
    blockPushback: 0,
  }),
  fromStun: { blockstun: { cost: { resource: 'meter', amount: 50 } } },
};
const GUARDIAN = fighter(JAB, SMASH, grab(4500), CANCEL);
/** No heavy punish, and a throw that reaches below gap 10000. */
const SENTINEL = fighter(JAB, grab(6000), CANCEL);

// +1 on block (8 + 1 - 2 - 6) with no pushback.
const TAP = strike('tap', 'punch', [2, 2, 6], 6000, {
  damage: 20,
  hitstun: 10,
  blockstun: 8,
  blockPushback: 0,
});
// A low: -6 on block (9 + 1 - 2 - 14), no pushback.
const LOW = strike('low', 'kick', [4, 2, 14], 6000, {
  damage: 50,
  hitstun: 12,
  blockstun: 9,
  blockPushback: 0,
  level: 'low',
});
// Two hits, on move frames 2 and 6; 20 frames.
const DOUBLE_HIT = strike('double', 'heavy', [2, 6, 12], 6000, {
  damage: 30,
  hitstun: 10,
  blockstun: 6,
  blockPushback: 0,
});
const [DOUBLE_BOX] = DOUBLE_HIT.hitboxes[0]!.boxes;
const DOUBLE: Move = {
  ...DOUBLE_HIT,
  hitboxes: [
    { from: 2, to: 3, boxes: [DOUBLE_BOX!] },
    { from: 6, to: 7, boxes: [{ ...DOUBLE_BOX!, group: 1 }] },
  ],
};
const PRESSER = fighter(TAP, LOW, DOUBLE, grab(4500));
/** The guardian, not throwable for 4 ticks from the tick a stun of its ends. */
const WARY: FighterCombatData = { ...GUARDIAN, throwProtection: 4 };

const DATA: Readonly<Record<string, FighterCombatData>> = {
  presser: PRESSER,
  wary: WARY,
  striker: STRIKER,
  guardian: GUARDIAN,
  twin: GUARDIAN,
  sentinel: SENTINEL,
};

/** Standing pushboxes 7000 and 9000 wide: point blank is (7000 + 9000) / 2 = 8000. */
const movement = (width: number): MovementParameters => ({
  walkForwardSpeed: 500,
  walkBackSpeed: 500,
  walkAcceleration: 500,
  groundFriction: 1000,
  jumpVelocity: 2000,
  jumpForwardSpeed: 500,
  jumpBackSpeed: 500,
  gravity: 100,
  pushboxes: {
    standing: { width, height: 12_000 },
    crouching: { width, height: 7000 },
    airborne: { width: 6000, height: 8000 },
  },
});

const ATTACKERS = ['striker', 'presser'];

/** A 40000-wide arena: the fighters start 20000 apart, the widest gap searched. */
const session = ([one, two]: readonly [string, string]): InitialStateOptions => ({
  commands: [PUNCH, KICK, HEAVY, THROW, GUARD_CANCEL],
  combat: [DATA[one]!, DATA[two]!],
  movement: [
    movement(ATTACKERS.includes(one) ? 7000 : 9000),
    movement(ATTACKERS.includes(two) ? 7000 : 9000),
  ],
  arena: { width: 40_000 },
});

const ATTACKER: MatchupFighter = {
  character: 'striker',
  start: { poke: [A1], lunge: [A2], flick: [A3], throw: [A5] },
  setup: () => ({}),
};
const defender = (character: string): MatchupFighter => ({
  character,
  start: { jab: [A1], smash: [A2], throw: [A5], 'guard-cancel': [A3 | A4] },
  setup: (move) =>
    move === 'guard-cancel'
      ? { action: { kind: 'stun', stun: 'blockstun', frames: 12, velocity: null } }
      : {},
});
const OPTIONS = {
  attacker: ATTACKER,
  defender: defender('guardian'),
  session,
} satisfies MatchupOptions;

/** Everything but the scripts. */
const cells = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, entry: unknown) => (key === 'script' ? undefined : entry)),
  );

/** Every script of `value`, with the `frame`, `move` and `damage` reported next to it. */
function scripts(
  value: unknown,
): { script: Script; move?: string; frame?: number; damage?: number }[] {
  if (Array.isArray(value)) return value.flatMap(scripts);
  if (typeof value !== 'object' || value === null) return [];
  const { script, ...rest } = value as { script?: Script | null } & Record<string, unknown>;
  const own = script
    ? [{ ...(rest as { move?: string; frame?: number; damage?: number }), script }]
    : [];
  return [...own, ...Object.values(rest).flatMap(scripts)];
}

const length = (script: Script) =>
  Math.max(
    ...script.inputs.map((text) =>
      text.split(' ').reduce((sum, token) => sum + Number(token.split('x')[1] ?? 1), 0),
    ),
  );

describe('the fixture matchup, cell by cell', { timeout: 60_000 }, () => {
  const result = matchup(OPTIONS);
  const row = (move: string) => cells(result.rows.find((entry) => entry.move === move));

  it('names the pair, point blank from the pushboxes, and the thresholds', () => {
    expect(cells({ ...result, rows: [] })).toEqual({
      attacker: 'striker',
      defender: 'guardian',
      side: 0,
      // (7000 + 9000) / 2.
      pointBlank: 8000,
      maxHealth: 1000,
      thresholds: { reactionFrames: 12, punishDamageShare: 0.2, rangeStep: 500, tickCap: 200 },
      rows: [],
    });
    expect([DEFAULT_REACTION_FRAMES, PUNISH_DAMAGE_SHARE, RANGE_STEP, CELL_TICK_CAP]).toEqual([
      12, 0.2, 500, 200,
    ]);
    expect(result.rows.map(({ move }) => move)).toEqual(['poke', 'lunge', 'flick', 'throw']);
  });

  it('poke: punished at point blank, safe at its furthest range', () => {
    expect(row('poke')).toEqual({
      move: 'poke',
      // Reach 6000 + 4000: it connects below gap 10000.
      furthest: 9500,
      outside: 10_000,
      blocked: {
        // Blocked on tick 4; the defender acts on 4 + 9 + 1 = 14, the attacker on 20: -6. The
        // pushback leaves them 9000 apart. A punish has to land by tick 19 (he guards from 20):
        // jab on 14 + 3 = 17, in reach (9000 < 9500); smash on 22, too late; the throw's 8500
        // does not reach.
        pointBlank: {
          gap: 8000,
          guard: 'standing',
          advantage: -6,
          punishers: [{ move: 'jab', frame: 17, damage: 40, total: 40 }],
          fastest: 'jab',
          mostDamaging: 'jab',
        },
        // From 9500 the pushback leaves them 10500 apart: out of jab's 9500.
        furthest: {
          gap: 9500,
          guard: 'standing',
          advantage: -6,
          punishers: [],
          fastest: null,
          mostDamaging: null,
        },
      },
      // Pressed on tick 5 (the first of the blockstun), the guard cancel hits on 5 + 4 = 9 at
      // gap 9000 (below its 9500). The cancels start on tick 5 too: lunge hits on 9 as well
      // (trades), flick on 7, inside the guard cancel's startup (loses); with no follow-up the
      // poke is still recovering on 9 (beats).
      guardCancel: {
        move: 'guard-cancel',
        guard: 'standing',
        rows: [
          { followUp: 'lunge', outcome: 'trades' },
          { followUp: 'flick', outcome: 'loses' },
          { followUp: null, outcome: 'beats' },
        ],
      },
      // Hit on tick 4: the defender acts on 4 + 12 + 1 = 17, the attacker on 20.
      onHit: { gap: 8000, advantage: -3, knockdown: false, damage: 50, links: [] },
      // Whiffed at 10000, he is free on tick 20; the defender reacts on tick 12. jab needs gap
      // 9000 (two ticks of walk), pressed on 14 it hits on 17. smash pressed on 12 would hit on
      // 20: guarded. The throw needs gap 8000 (four ticks), pressed on 16 it connects on 18,
      // in the poke's recovery, so his own throw on tick 19 cannot break it: damage on 28.
      whiff: {
        gap: 10_000,
        punishers: [
          { move: 'jab', frame: 17, damage: 40, total: 40, walk: 2 },
          { move: 'throw', frame: 28, damage: 100, total: 100, walk: 4 },
        ],
      },
      // After the pushback the gap is 9000: beyond the throw's 8500.
      tickThrow: { move: 'throw', delay: 0, reaches: false, techable: false },
      throw: null,
      // His fastest move, flick on tick 20: jab, pressed on 14, has hit him by then.
      freePressure: null,
    });
  });

  it('lunge: punished heavily at both ranges', () => {
    expect(row('lunge')).toEqual({
      move: 'lunge',
      // Reach 7000 + 4000.
      furthest: 10_500,
      outside: 11_000,
      blocked: {
        // Blocked on tick 4, no pushback; the defender acts on 4 + 5 + 1 = 10, the attacker on
        // 26: -16. jab hits on 13, smash on 18. The throw connects on 12, in the lunge's
        // recovery, so his own throw on tick 13 cannot break it (ticket 0692): damage on 22.
        pointBlank: {
          gap: 8000,
          guard: 'standing',
          advantage: -16,
          punishers: [
            { move: 'jab', frame: 13, damage: 40, total: 40 },
            { move: 'smash', frame: 18, damage: 250, total: 250 },
            { move: 'throw', frame: 22, damage: 100, total: 100 },
          ],
          fastest: 'jab',
          mostDamaging: 'smash',
        },
        // At 10500 only smash (below 13000) reaches.
        furthest: {
          gap: 10_500,
          guard: 'standing',
          advantage: -16,
          punishers: [{ move: 'smash', frame: 18, damage: 250, total: 250 }],
          fastest: 'smash',
          mostDamaging: 'smash',
        },
      },
      guardCancel: {
        move: 'guard-cancel',
        guard: 'standing',
        rows: [{ followUp: null, outcome: 'beats' }],
      },
      // The defender acts on 4 + 12 + 1 = 17, the attacker on 26.
      onHit: { gap: 8000, advantage: -9, knockdown: false, damage: 80, links: [] },
      // Whiffed at 11000, free on tick 26. jab needs gap 9000 (four ticks of walk): pressed on
      // 16, hits on 19. smash reaches at once: pressed on 12, hits on 20. The throw needs gap
      // 8000 (six ticks): pressed on 18 it connects on 20, in the recovery: damage on 30.
      whiff: {
        gap: 11_000,
        punishers: [
          { move: 'jab', frame: 19, damage: 40, total: 40, walk: 4 },
          { move: 'smash', frame: 20, damage: 250, total: 250, walk: 0 },
          { move: 'throw', frame: 30, damage: 100, total: 100, walk: 6 },
        ],
      },
      // No pushback: still at 8000, inside the throw's 8500; the tech on its first tick breaks it.
      tickThrow: { move: 'throw', delay: 0, reaches: true, techable: true },
      throw: null,
      freePressure: null,
    });
  });

  it('flick: plus on block, unpunished, and free pressure', () => {
    expect(row('flick')).toEqual({
      move: 'flick',
      // Reach 5500 + 4000.
      furthest: 9000,
      outside: 9500,
      blocked: {
        // Blocked on tick 2; the defender acts on 2 + 8 + 1 = 11, the attacker on 10: +1. He
        // guards before anything can land, and the pushback takes him out of the throw's reach.
        pointBlank: {
          gap: 8000,
          guard: 'standing',
          advantage: 1,
          punishers: [],
          fastest: null,
          mostDamaging: null,
        },
        furthest: {
          gap: 9000,
          guard: 'standing',
          advantage: 1,
          punishers: [],
          fastest: null,
          mostDamaging: null,
        },
      },
      // Pressed on tick 3, it hits on 7, while flick still recovers (to tick 10).
      guardCancel: {
        move: 'guard-cancel',
        guard: 'standing',
        rows: [{ followUp: null, outcome: 'beats' }],
      },
      // Hit on tick 2: the defender acts on 2 + 10 + 1 = 13, the attacker on 10: +3. A link has
      // to hit by tick 12: only flick again (10 + 2).
      onHit: {
        gap: 8000,
        advantage: 3,
        knockdown: false,
        damage: 20,
        links: [{ move: 'flick', frame: 12, damage: 20 }],
      },
      // He is free on tick 10, before the defender's reaction on tick 12.
      whiff: { gap: 9500, punishers: [] },
      tickThrow: { move: 'throw', delay: 0, reaches: false, techable: false },
      throw: null,
      // flick again on tick 10 hits on 12, at gap 9000: before jab (pressed on 11, hits on 14),
      // smash (19) and the throw (13) of the three answers.
      freePressure: { move: 'flick', answers: 3 },
    });
  });

  it('throw: unblockable, techable, whiff punished', () => {
    expect(row('throw')).toEqual({
      move: 'throw',
      // Reach 4500 + 4000: point blank only.
      furthest: 8000,
      outside: 8500,
      blocked: { pointBlank: null, furthest: null },
      guardCancel: null,
      // It connects on tick 2 and deals its damage on 12. The 30-frame sequence ends on tick
      // 32, where the attacker acts; the defender is down for 20 (to tick 53) and gets up for
      // 12 (acts on 65).
      onHit: { gap: 8000, advantage: 33, knockdown: true, damage: 100, links: [] },
      // Whiffed at 8500, free on tick 24. jab and smash reach at once (pressed on 12: hits on
      // 15 and 20). The throw needs one tick of walk: pressed on 13 it connects on 15, in the
      // whiffed throw's recovery, so he cannot break it: damage on 25.
      whiff: {
        gap: 8500,
        punishers: [
          { move: 'jab', frame: 15, damage: 40, total: 40, walk: 0 },
          { move: 'smash', frame: 20, damage: 250, total: 250, walk: 0 },
          { move: 'throw', frame: 25, damage: 100, total: 100, walk: 1 },
        ],
      },
      tickThrow: null,
      throw: { move: 'throw', delay: 0, reaches: true, techable: true },
      freePressure: null,
    });
  });

  it('raises each flag for the move it holds for, and not for the others', () => {
    const flags = matchupFlags(result).map(({ kind, move }) => `${kind} ${move}`);
    expect(flags).toEqual([
      // -16, and smash deals 250 of 1000 (at least 20%) at both ranges.
      'always-punished lunge',
      'unpunishable-plus flick',
      'no-whiff-punish flick',
      'free-pressure flick',
    ]);
    // poke: -6 and punished by jab for 40 at point blank only, whiff punished, no free pressure.
    expect(flags.filter((flag) => flag.endsWith(' poke'))).toEqual([]);
    for (const flag of matchupFlags(result)) expect(flag.scripts.length).toBeGreaterThan(0);
  });

  it('keeps every run inside the tick cap', () => {
    const all = scripts(result);
    expect(all.length).toBeGreaterThan(20);
    for (const { script } of all) expect(length(script)).toBeLessThanOrEqual(CELL_TICK_CAP);
  });

  it('replays every reported punish and link from its script to the reported hit', () => {
    const reported = scripts(result).filter(({ frame }) => frame !== undefined);
    // 1 + 4 blocked punishers, 2 + 3 + 3 whiff punishers and 1 link.
    expect(reported).toHaveLength(14);
    const links = result.rows.flatMap(({ onHit }) => onHit?.links ?? []);
    for (const { script, move, frame, damage } of reported) {
      const printed = JSON.parse(JSON.stringify(script)) as Script;
      const attacker = links.some((link) => link.script === script) ? 0 : 1;
      expect(replayScript(OPTIONS, printed)).toContainEqual(
        expect.objectContaining({ type: 'hit', attacker, move, damage, frame }),
      );
    }
  });

  it('prints the scripts it reports', () => {
    const markdown = matchupMarkdown(result);
    for (const { script } of scripts(result)) expect(markdown).toContain(JSON.stringify(script));
    expect(markdown).toContain('- Reaction to a whiff: 12 ticks');
    expect(markdown).toContain(
      "- Always punished: a punish of at least 20% of the attacker's health",
    );
    expect(markdown).toContain('- Range step: 500');
    expect(markdown).toContain("- Tick cap of a cell's run: 200");
  });

  it('gives byte-identical JSON and Markdown on a second run', () => {
    const second = matchup(OPTIONS);
    expect(JSON.stringify(second)).toBe(JSON.stringify(result));
    expect(matchupMarkdown(second)).toBe(matchupMarkdown(result));
  });

  it('gives the same cells with the attacker as player 1', () => {
    const mirrored = matchup({ ...OPTIONS, side: 1 });
    expect(mirrored.side).toBe(1);
    expect(cells(mirrored.rows)).toEqual(cells(result.rows));
    // Its punishes replay too, the defender being player 0.
    const [punish] = mirrored.rows[0]?.blocked.pointBlank?.punishers ?? [];
    expect(replayScript(OPTIONS, punish!.script)).toContainEqual(
      expect.objectContaining({ type: 'hit', attacker: 0, move: 'jab', frame: 17 }),
    );
  });

  it('computes only the moves asked for', () => {
    const one = matchup({ ...OPTIONS, moves: ['flick'] });
    expect(cells(one.rows)).toEqual([row('flick')]);
  });
});

describe('stances, throw protection and a move of two hits', { timeout: 60_000 }, () => {
  const result = matchup({
    attacker: {
      character: 'presser',
      start: { tap: [A1], low: [A2], double: [A3], throw: [A5] },
      setup: () => ({}),
    },
    defender: defender('wary'),
    session,
  });
  const row = (move: string) => result.rows.find((entry) => entry.move === move);

  it('waits out the throw protection with the tick throw', () => {
    // tap is blocked on tick 2: he acts on tick 10, the defender on 2 + 8 + 1 = 11 and cannot
    // be thrown on ticks 11 to 14. The throw is active on its third and fourth tick: started on
    // tick 12 (two ticks late) it connects on 15.
    expect(cells(row('tap')?.tickThrow)).toEqual({
      move: 'throw',
      delay: 2,
      reaches: true,
      techable: true,
    });
  });

  it('gives a standing punish out of a crouching guard its tick to stand up', () => {
    // The low is blocked crouching on tick 4; the defender acts on 4 + 9 + 1 = 14, stands up
    // on that tick, presses jab on 15 and hits on 18 (he guards from tick 20). smash would hit
    // on 23; the throw, started on 15, connects on 17, in the low's recovery (to tick 20), so
    // he cannot break it: damage on 27.
    expect(cells(row('low')?.blocked.pointBlank)).toEqual({
      gap: 8000,
      guard: 'crouching',
      advantage: -6,
      punishers: [
        { move: 'jab', frame: 18, damage: 40, total: 40 },
        { move: 'throw', frame: 27, damage: 100, total: 100 },
      ],
      fastest: 'jab',
      mostDamaging: 'throw',
    });
  });

  it('does not count a throw he can tech: a plus move inside throw reach is unpunishable', () => {
    // tap is blocked on tick 2 with no pushback: he acts on tick 10, the defender on 11: +1.
    // The gap stays 8000, inside the defender's throw (below 8500): started on tick 11 it
    // connects on 13, after tap has ended, so he presses his own throw on 14 and breaks it. jab would hit on 14 and
    // smash on 19: guarded.
    expect(cells(row('tap')?.blocked.pointBlank)).toEqual({
      gap: 8000,
      guard: 'standing',
      advantage: 1,
      punishers: [],
      fastest: null,
      mostDamaging: null,
    });
    expect(matchupFlags(result).map(({ kind, move }) => `${kind} ${move}`)).toContain(
      'unpunishable-plus tap',
    );
  });

  it('presses the guard cancel after the last hit of a move of two', () => {
    // Blocked on ticks 2 and 6. Pressed on tick 3 the guard cancel would be hit by the second
    // hit; pressed on 7 it hits on 11, while the move recovers (to tick 20).
    expect(cells(row('double')?.guardCancel)).toEqual({
      move: 'guard-cancel',
      guard: 'standing',
      rows: [{ followUp: null, outcome: 'beats' }],
    });
    // The defender acts on 6 + 6 + 1 = 13, the attacker on 20.
    expect(row('double')?.blocked.pointBlank?.advantage).toBe(-7);
  });
});

describe('the roster forms of the flags', { timeout: 60_000 }, () => {
  const against = (character: string, moves: readonly string[]): Matchup =>
    matchup({ attacker: ATTACKER, defender: defender(character), session, moves });
  /** The striker with no throw input: it cannot tech a throw. */
  const throwless: MatchupFighter = { ...ATTACKER, start: { flick: [A3] } };
  const roster = (matchups: readonly Matchup[]) =>
    rosterFlags(matchups).map(
      ({ kind, move, defenders }) => `${kind} ${move} ${defenders.join(',')}`,
    );

  it('unpunishable and plus: raised when it holds against every defender', () => {
    expect(roster([against('guardian', ['flick']), against('twin', ['flick'])])).toEqual([
      'unpunishable-plus flick guardian,twin',
    ]);
  });

  it('unpunishable and plus: not raised when one defender punishes', () => {
    // The sentinel's throw reaches the 9000 the pushback leaves, after he can act again: with
    // his own throw input he breaks it, without one he cannot, and it punishes at point blank.
    const punishers = (matchup: Matchup) =>
      matchup.rows[0]?.blocked.pointBlank?.punishers.map(({ move }) => move);
    expect(punishers(against('sentinel', ['flick']))).toEqual([]);
    const versus = (character: string) =>
      matchup({ attacker: throwless, defender: defender(character), session });
    const sentinel = versus('sentinel');
    expect(punishers(sentinel)).toEqual(['throw']);
    expect(matchupFlags(sentinel).map(({ kind }) => kind)).not.toContain('unpunishable-plus');
    expect(roster([versus('guardian'), sentinel])).toEqual([]);
    expect(roster([versus('guardian'), versus('twin')])).toEqual([
      'unpunishable-plus flick guardian,twin',
    ]);
  });

  it('always punished: raised when it holds against every defender', () => {
    expect(roster([against('guardian', ['lunge']), against('twin', ['lunge'])])).toEqual([
      'always-punished lunge guardian,twin',
    ]);
  });

  it('always punished: not raised when one defender has no heavy punish', () => {
    // The sentinel's best is its jab, 40 of 1000.
    const sentinel = against('sentinel', ['lunge']);
    expect(matchupFlags(sentinel).map(({ kind }) => kind)).not.toContain('always-punished');
    expect(roster([against('guardian', ['lunge']), sentinel])).toEqual([]);
  });

  it('prints the pairs, the roster forms and the thresholds', () => {
    const markdown = rosterMarkdown([against('guardian', ['flick']), against('twin', ['flick'])]);
    expect(markdown).toContain('## striker attacks guardian');
    expect(markdown).toContain('## striker attacks twin');
    expect(markdown).toContain('- **free-pressure**: After `flick` is blocked');
    expect(markdown).toContain(
      "- **unpunishable-plus**: striker's `flick` is unpunishable and plus on block against every defender of the roster (guardian, twin).",
    );
    expect(markdown).toContain('- Reaction to a whiff: 12 ticks');
  });
});
