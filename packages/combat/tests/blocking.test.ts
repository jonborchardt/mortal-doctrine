// Blocking on the combat slice alone: the guard table, who can block, the cross-up rule, chip,
// several hits on one tick, blockstun and the schema. Timing, pushback, mirror symmetry and
// restore through `step` are in packages/simulation/tests/blocking.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  lockedFighters,
  moveSchema,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  type CombatAction,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import { AIR_KICK, FIXTURE_COMBAT_DATA, FLICK, JAB, SWEEP, TWO_HIT } from '../src/testing';

const { LEFT, RIGHT, DOWN } = InputBit;
type Level = 'high' | 'mid' | 'low';

const fighter = (x: number, facing: 1 | -1, crouching = false): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching,
  facing,
});
/** Player 0 on the left facing right, player 1 8000 to its right facing left: back is RIGHT. */
const P0 = fighter(40_000, 1);
const P1 = fighter(48_000, -1);
const AIRBORNE: CombatFighter = { ...P1, y: 4000, grounded: false };

const JAB_BOX = JAB.hitboxes[0]?.boxes[0];
if (!JAB_BOX) throw new Error('no jab box');
/** The jab with its box lowered to y 1000..3000, so it reaches standing and crouching hurtboxes. */
const probe = (...levels: Level[]): Move => ({
  ...JAB,
  id: 'probe',
  hitboxes: [
    {
      from: 3,
      to: 4,
      boxes: levels.map((level, group) => ({
        ...JAB_BOX,
        y: 1000,
        group,
        level,
        damage: 50 + 10 * group,
        chip: 5 + group,
        hitstop: 3 + group,
        blockstun: 4 + group,
      })),
    },
  ],
});

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (
  move: Move,
  frame: number,
  connected: readonly number[] = [],
  blocked: readonly number[] = [],
): CombatAction => ({ kind: 'move', move: move.id, frame, connected, blocked });
const stun = (
  kind: 'hitstun' | 'blockstun' | 'air' | 'landing',
  frames: number,
  velocity: { vx: number; vy: number } | null = null,
): CombatAction => ({ kind: 'stun', stun: kind, frames, velocity });
const slice = (
  p0: CombatAction,
  p1: CombatAction,
  moves: readonly Move[] = FIXTURE_COMBAT_DATA.moves,
  health = 1000,
): CombatSlice => {
  const data: FighterCombatData = { ...FIXTURE_COMBAT_DATA, moves };
  const value: CombatSlice = [
    { data, action: p0, health: 1000, hitstop: 0, buffered: [], combo: null },
    { data, action: p1, health, hitstop: 0, buffered: [], combo: null },
  ];
  expect(combatSliceSchema.parse(value)).toEqual(value);
  return value;
};
const types = (events: readonly CombatEvent[]) =>
  events.map((event) =>
    event.type === 'hit' || event.type === 'block' || event.type === 'throw'
      ? `${event.type} P${event.attacker + 1}`
      : event.type === 'combo' || event.type === 'combo-end'
        ? `${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`
        : `${event.type} P${event.player + 1}${'reason' in event ? ` ${event.reason}` : ''}${'kind' in event ? ` ${event.kind}` : ''}`,
  );

describe('the guard table', () => {
  const GUARDS = {
    stand: { input: RIGHT, defender: P1 },
    crouch: { input: RIGHT | DOWN, defender: { ...P1, crouching: true } },
    none: { input: 0, defender: P1 },
  } as const;
  const outcome = (level: Level, guard: keyof typeof GUARDS) => {
    const { input, defender } = GUARDS[guard];
    const result = updateCombatHits(slice(inMove(probe(level), 3), NEUTRAL, [probe(level)]), {
      frame: 0,
      fighters: [P0, defender],
      inputs: [0, input],
    });
    const event = result.events[0];
    if (event?.type !== 'hit' && event?.type !== 'block') throw new Error('no contact');
    return event.type;
  };

  it('standing guard stops high and mid, crouching guard mid and low, no guard nothing', () => {
    const table = (['high', 'mid', 'low'] as const).map(
      (level) =>
        `${level.padEnd(4)} | ${(['stand', 'crouch', 'none'] as const).map((guard) => outcome(level, guard).padEnd(6)).join(' | ')}`,
    );
    // Evidence: level | standing guard | crouching guard | no guard.
    expect(table.join('\n')).toBe(
      [
        'high | block  | hit    | hit   ',
        'mid  | block  | block  | hit   ',
        'low  | hit    | block  | hit   ',
      ].join('\n'),
    );
  });

  it('holding back means the back bit without the forward bit', () => {
    const blocked = (input: number) =>
      updateCombatHits(slice(inMove(JAB, 3), NEUTRAL), {
        frame: 0,
        fighters: [P0, P1],
        inputs: [0, input],
      }).events[0]?.type;
    expect(blocked(RIGHT)).toBe('block');
    expect(blocked(RIGHT | InputBit.UP)).toBe('block');
    expect(blocked(RIGHT | InputBit.A1)).toBe('block');
    expect(blocked(LEFT | RIGHT)).toBe('hit');
    expect(blocked(LEFT)).toBe('hit');
    expect(blocked(DOWN)).toBe('hit');
    // Player 0's input never guards player 1.
    expect(
      updateCombatHits(slice(inMove(JAB, 3), NEUTRAL), {
        frame: 0,
        fighters: [P0, P1],
        inputs: [RIGHT, 0],
      }).events[0]?.type,
    ).toBe('hit');
  });
});

describe('who cannot block', () => {
  /** Player 0's jab (active on move frame 3) against player 1 holding back with `action`. */
  const against = (action: CombatAction, defender: CombatFighter = P1) =>
    updateCombatHits(slice(inMove(JAB, 3), action), {
      frame: 9,
      fighters: [P0, defender],
      inputs: [0, RIGHT],
    });

  it.each([
    ['in its move’s startup', inMove(JAB, 1)],
    // Two-hit frame 4: active, between its two hitbox ranges.
    ['in its move’s active frames', inMove(TWO_HIT, 4)],
    ['in its move’s recovery', inMove(JAB, 6)],
  ])('a defender %s is hit and its move ends', (_name, action) => {
    const result = against(action);
    expect(types(result.events)).toEqual([
      'hit P1',
      'move-end P2 interrupted',
      'stun-start P2 hitstun',
      'combo P1 1 50',
    ]);
    expect(result.slice[1]).toMatchObject({
      health: 950,
      hitstop: 3,
      action: stun('hitstun', 8, { vx: 1000, vy: 0 }),
    });
  });

  it.each([
    ['hitstun', stun('hitstun', 4)],
    ['landing recovery', stun('landing', 3)],
  ])('a defender in %s is hit again', (_name, action) => {
    const result = against(action);
    expect(types(result.events)).toEqual(['hit P1', 'stun-start P2 hitstun', 'combo P1 1 50']);
    expect(result.slice[1].action).toEqual(stun('hitstun', 8, { vx: 1000, vy: 0 }));
  });

  it.each([
    ['neutral', NEUTRAL],
    ['in air stun', stun('air', 0)],
    ['in blockstun', stun('blockstun', 2)],
  ])('an airborne defender %s is hit and launched', (_name, action) => {
    const result = against(action, AIRBORNE);
    expect(types(result.events)).toEqual(['hit P1', 'stun-start P2 air', 'combo P1 1 50']);
    expect(result.slice[1].action).toEqual(stun('air', 0, { vx: 300, vy: 800 }));
  });

  it('a defender in blockstun on the ground keeps blocking', () => {
    const result = against(stun('blockstun', 1));
    expect(types(result.events)).toEqual(['block P1', 'stun-start P2 blockstun']);
    expect(result.slice[1].action).toEqual(stun('blockstun', 4, { vx: 800, vy: 0 }));
  });

  it('in a trade neither fighter blocks, both holding back', () => {
    const result = updateCombatHits(slice(inMove(JAB, 3), inMove(JAB, 3)), {
      frame: 0,
      fighters: [P0, P1],
      inputs: [LEFT, RIGHT],
    });
    expect(types(result.events).slice(0, 2)).toEqual(['hit P1', 'hit P2']);
  });
});

describe('the cross-up rule: back is away from the attacker, not from the facing', () => {
  // The attacker has crossed to the defender's back side; the defender still faces its old side.
  // Player 0 is the defender, player 1 the attacker, and then the mirror image.
  const CASES = [
    // [name, defender, attacker, input away from the facing, input away from the attacker]
    [
      'defender facing left, attacker on its right',
      fighter(48_000, -1),
      fighter(52_000, -1),
      RIGHT,
      LEFT,
    ],
    [
      'defender facing right, attacker on its left',
      fighter(48_000, 1),
      fighter(44_000, 1),
      LEFT,
      RIGHT,
    ],
  ] as const;

  it.each(CASES)('%s', (_name, defender, attacker, usualBack, awayFromAttacker) => {
    const outcome = (input: number) =>
      updateCombatHits(slice(NEUTRAL, inMove(JAB, 3)), {
        frame: 0,
        fighters: [defender, attacker],
        inputs: [input, 0],
      }).events[0]?.type;
    expect(outcome(usualBack)).toBe('hit');
    expect(outcome(awayFromAttacker)).toBe('block');
  });

  it('on equal x, back is away from the defender’s facing', () => {
    // Attacker facing right on the same x, with a jab box (x −2000..3000) over its own origin.
    const centred: Move = {
      ...JAB,
      hitboxes: [{ from: 3, to: 4, boxes: [{ ...JAB_BOX, x: -2000 }] }],
    };
    const outcome = (facing: 1 | -1, input: number) =>
      updateCombatHits(slice(inMove(centred, 3), NEUTRAL, [centred]), {
        frame: 0,
        fighters: [fighter(48_000, 1), fighter(48_000, facing)],
        inputs: [0, input],
      }).events[0]?.type;
    expect(outcome(-1, RIGHT)).toBe('block');
    expect(outcome(-1, LEFT)).toBe('hit');
    expect(outcome(1, LEFT)).toBe('block');
    expect(outcome(1, RIGHT)).toBe('hit');
  });
});

describe('a blocked hit', () => {
  it('deals chip, emits block with the hit fields, and gives blockstun with the block pushback', () => {
    const result = updateCombatHits(slice(inMove(JAB, 3), NEUTRAL), {
      frame: 20,
      fighters: [P0, P1],
      inputs: [0, RIGHT],
    });
    expect(result.events).toEqual([
      {
        type: 'block',
        frame: 20,
        attacker: 0,
        defender: 1,
        move: 'jab',
        damage: 5,
        // The same contact the hit would have: hitbox x 43000..48000 against hurtbox 45000..50000.
        contact: { x: 46_500, y: 9000 },
      },
      { type: 'stun-start', frame: 20, player: 1, kind: 'blockstun' },
    ]);
    expect(result.events.every((event) => Object.isFrozen(event))).toBe(true);
    expect(result.slice).toEqual([
      { ...result.slice[0], action: inMove(JAB, 3, [0], [0]), hitstop: 3, health: 1000 },
      {
        ...result.slice[1],
        action: stun('blockstun', 4, { vx: 800, vy: 0 }),
        hitstop: 3,
        health: 995,
      },
    ]);
    expect(combatSliceSchema.parse(result.slice)).toEqual(result.slice);
    expect(lockedFighters(result.slice)).toEqual([true, true]);
    // The unblocked jab from the same place, for comparison.
    const hit = updateCombatHits(slice(inMove(JAB, 3), NEUTRAL), {
      frame: 20,
      fighters: [P0, P1],
      inputs: [0, 0],
    });
    expect(hit.events[0]).toEqual({ ...result.events[0], type: 'hit', damage: 50 });
  });

  it('with chip 0 or omitted costs no health; chip clamps at 0', () => {
    const flick = updateCombatHits(slice(inMove(FLICK, 0), NEUTRAL), {
      frame: 0,
      fighters: [P0, P1],
      inputs: [0, RIGHT],
    });
    expect(types(flick.events)).toEqual(['block P1', 'stun-start P2 blockstun']);
    expect(flick.events[0]).toMatchObject({ damage: 0 });
    expect(flick.slice[1].health).toBe(1000);
    // Without `chip`, parsing gives 0.
    const withoutChip: Record<string, unknown> = { ...JAB_BOX };
    delete withoutChip.chip;
    const parsed = moveSchema.parse({
      ...JAB,
      hitboxes: [{ from: 3, to: 4, boxes: [withoutChip] }],
    });
    expect(parsed.hitboxes[0]?.boxes[0]?.chip).toBe(0);
    const unchipped = updateCombatHits(slice(inMove(parsed, 3), NEUTRAL, [parsed]), {
      frame: 0,
      fighters: [P0, P1],
      inputs: [0, RIGHT],
    });
    expect(unchipped.events[0]).toMatchObject({ type: 'block', damage: 0 });
    expect(unchipped.slice[1].health).toBe(1000);
    // Chip 5 against 3 health: 0, not −2.
    const low = updateCombatHits(slice(inMove(JAB, 3), NEUTRAL, undefined, 3), {
      frame: 0,
      fighters: [P0, P1],
      inputs: [0, RIGHT],
    });
    expect(low.events[0]).toMatchObject({ type: 'block', damage: 5 });
    expect(low.slice[1].health).toBe(0);
  });
});

describe('several hits on one tick', () => {
  const twoGroups = (...levels: Level[]) => {
    const move = probe(...levels);
    return updateCombatHits(slice(inMove(move, 3), NEUTRAL, [move]), {
      frame: 0,
      fighters: [P0, P1],
      inputs: [0, RIGHT],
    });
  };

  it('all blocked: blockstun from the first block, chip summed, largest hitstop', () => {
    // Group 0: chip 5, hitstop 3, blockstun 4; group 1: chip 6, hitstop 4, blockstun 5.
    const result = twoGroups('high', 'mid');
    expect(types(result.events)).toEqual(['block P1', 'block P1', 'stun-start P2 blockstun']);
    expect(result.slice[1]).toMatchObject({
      health: 989,
      hitstop: 4,
      action: stun('blockstun', 4, { vx: 800, vy: 0 }),
    });
    expect(result.slice[0].action).toEqual(inMove(probe('high', 'mid'), 3, [0, 1], [0, 1]));
  });

  it('one unblocked: the hit reaction from the first unblocked hit; damage plus chip', () => {
    // Standing guard: group 0 (high) is blocked for chip 5, group 1 (low) hits for 60.
    const result = twoGroups('high', 'low');
    expect(types(result.events)).toEqual([
      'block P1',
      'hit P1',
      'stun-start P2 hitstun',
      'combo P1 1 60',
    ]);
    expect(result.slice[1]).toMatchObject({
      health: 935,
      hitstop: 4,
      action: stun('hitstun', 8, { vx: 1000, vy: 0 }),
    });
    // The other order: the hit comes first and still sets the reaction.
    const reversed = twoGroups('low', 'high');
    expect(types(reversed.events)).toEqual([
      'hit P1',
      'block P1',
      'stun-start P2 hitstun',
      'combo P1 1 50',
    ]);
    expect(reversed.slice[1].health).toBe(1000 - 50 - 6);
  });
});

describe('blockstun', () => {
  it('counts down like hitstun, is pushed while it lasts and ends with stun-end', () => {
    let current = slice(NEUTRAL, stun('blockstun', 2, { vx: 800, vy: 0 }));
    expect(reactionMovement(current, [P0, P1])).toEqual({
      frozen: false,
      velocity: [null, { vx: 800, vy: 0 }],
      pushed: [false, true],
    });
    const table: [CombatAction | undefined, string[], boolean][] = [];
    for (let frame = 0; frame < 3; frame++) {
      const pushed = reactionMovement(current, [P0, P1]).pushed[1];
      const result = updateCombatActions(current, { frame, fighters: [P0, P1], commands: [] });
      current = result.slice;
      table.push([current[1].action, types(result.events), pushed]);
    }
    expect(table).toEqual([
      [stun('blockstun', 1), [], true],
      [stun('blockstun', 0), [], true],
      [NEUTRAL, ['stun-end P2'], false],
    ]);
  });

  it('round-trips through combatSliceSchema; an unknown stun kind is rejected', () => {
    const value = slice(NEUTRAL, stun('blockstun', 12, { vx: 600, vy: 0 }));
    expect(combatSliceSchema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    const bad = combatSliceSchema.safeParse([
      value[0],
      { ...value[1], action: { ...value[1].action, stun: 'guard' } },
    ]);
    expect(bad.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['1.action.stun']);
  });
});

describe('the block fields of a hitbox', () => {
  const BOX = ['hitboxes', 0, 'boxes', 0];
  /** The paths of the issues after setting `field` of the first sweep hitbox. */
  const issues = (field: string, value: unknown) => {
    const boxes = SWEEP.hitboxes[0]?.boxes.map((box) => ({ ...box, [field]: value }));
    const result = moveSchema.safeParse({ ...SWEEP, hitboxes: [{ from: 5, to: 7, boxes }] });
    return result.error?.issues.map((issue) => issue.path.join('.'));
  };

  it('rejects a bad level and negative or fractional blockstun, blockPushback and chip, naming the path', () => {
    expect(issues('level', 'overhead')).toEqual([[...BOX, 'level'].join('.')]);
    expect(issues('level', undefined)).toEqual([[...BOX, 'level'].join('.')]);
    for (const field of ['blockstun', 'blockPushback', 'chip']) {
      expect(issues(field, -1)).toEqual([[...BOX, field].join('.')]);
      expect(issues(field, 0.5)).toEqual([[...BOX, field].join('.')]);
      expect(issues(field, 0)).toBeUndefined();
    }
    expect(issues('blockstun', undefined)).toEqual([[...BOX, 'blockstun'].join('.')]);
    expect(issues('blockPushback', undefined)).toEqual([[...BOX, 'blockPushback'].join('.')]);
    expect(issues('chip', undefined)).toBeUndefined();
    for (const level of ['high', 'mid', 'low']) expect(issues('level', level)).toBeUndefined();
  });

  it('the fixture levels: standing moves mid, the sweep low, airborne moves high', () => {
    const levels = FIXTURE_COMBAT_DATA.moves.map((move) => [
      move.id,
      move.hitboxes.flatMap((range) => range.boxes.map((box) => box.level)),
    ]);
    expect(levels).toEqual([
      ['jab', ['mid']],
      ['flick', ['mid']],
      ['two-hit', ['mid', 'mid', 'high']],
      ['sweep', ['low']],
      ['air-kick', ['high']],
      ['air-jab', ['high']],
    ]);
    expect(AIR_KICK.hitboxes[0]?.boxes[0]?.chip).toBe(8);
  });
});
