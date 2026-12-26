// Projectiles on the combat slice alone (ticket 0327): the `projectile` move data and the
// projectile list in the schemas, the projectile step (travel, the `expired` and `off-screen`
// boundaries, the spawn and its limit, the clash), the world boxes, the defender hold in phases 3
// and 5 and in `reactionMovement`, and a hit in phase 6. Through `step`:
// packages/simulation/tests/projectiles.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  heldFighters,
  initialCombat,
  moveSchema,
  projectileBoxes,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  updateProjectiles,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type Projectile,
} from '../src/index';
import {
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetFighter,
  TWO_HIT_FIREBALL,
} from '../src/testing';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_BURST,
);

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const FIREBALL = MOVE_SET_FIREBALL.projectile!;
const WIDTH = 96_000;
const P0: CombatFighter = { x: 20_000, y: 0, grounded: true, crouching: false, facing: 1 };
const P1: CombatFighter = { x: 70_000, y: 0, grounded: true, crouching: false, facing: -1 };
const FIGHTERS = [P0, P1] as const;

/** A fireball of player `owner`'s at `x`, flying its way, with `patch`. */
const ball = (x: number, facing: 1 | -1, patch: Partial<Projectile> = {}): Projectile => ({
  id: 0,
  move: 'fireball',
  x,
  y: 10_000,
  vx: facing * 600,
  vy: 0,
  facing,
  age: 0,
  hits: 1,
  ...patch,
});

/** The move-set slice with each player's projectiles and actions. */
function slice(
  projectiles: readonly [readonly Projectile[], readonly Projectile[]] = [[], []],
  actions: readonly (CombatAction | undefined)[] = [],
): CombatSlice {
  const [c0, c1] = initialCombat([FIGHTER, FIGHTER]);
  const entry = (fighter: typeof c0, player: 0 | 1) => ({
    ...fighter,
    ...(actions[player] && { action: actions[player] }),
    ...(projectiles[player].length > 0 && { projectiles: projectiles[player] }),
  });
  return [entry(c0, 0), entry(c1, 1)];
}
const fly = (s: CombatSlice, frame = 100) =>
  updateProjectiles(s, { frame, fighters: FIGHTERS, width: WIDTH });

describe('schema', () => {
  it('accepts the fixture fireball, with hits and limit defaulting to 1', () => {
    expect(moveSchema.parse(MOVE_SET_FIREBALL)).toEqual(MOVE_SET_FIREBALL);
    const { frame, offset, velocity, hitbox, lifetime } = FIREBALL;
    const bare = { frame, offset, velocity, hitbox, lifetime };
    expect(moveSchema.parse({ ...MOVE_SET_FIREBALL, projectile: bare }).projectile).toMatchObject({
      hits: 1,
      limit: 1,
    });
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
  });

  it('rejects malformed projectile data with its path', () => {
    const paths = (patch: object) =>
      pathsOf(
        moveSchema.safeParse({ ...MOVE_SET_FIREBALL, projectile: { ...FIREBALL, ...patch } }),
      );
    // The move has 42 frames: 0..41.
    expect(paths({ frame: 42 })).toEqual(['projectile.frame']);
    expect(paths({ frame: 41 })).toBeUndefined();
    expect(paths({ lifetime: 0 })).toEqual(['projectile.lifetime']);
    expect(paths({ hits: 0 })).toEqual(['projectile.hits']);
    expect(paths({ limit: -1 })).toEqual(['projectile.limit']);
    expect(paths({ hitbox: { ...FIREBALL.hitbox, width: 0 } })).toEqual([
      'projectile.hitbox.width',
    ]);
    // A projectile gain names a declared resource.
    const gaining = {
      ...FIGHTER,
      moves: [
        {
          ...MOVE_SET_FIREBALL,
          projectile: {
            ...FIREBALL,
            hitbox: { ...FIREBALL.hitbox, gainOnHit: [{ resource: 'ki', amount: 1 }] },
          },
        },
      ],
    };
    expect(pathsOf(fighterCombatDataSchema.safeParse(gaining))).toEqual([
      'moves.0.projectile.hitbox.gainOnHit.0.resource',
    ]);
  });

  it('accepts projectiles in flight and rejects duplicate ids and a move without projectile', () => {
    const flying = slice([[ball(30_000, 1, { id: 15 }), ball(40_000, 1, { id: 16 })], []]);
    expect(combatSliceSchema.parse(flying)).toEqual(flying);
    expect(pathsOf(combatSliceSchema.safeParse(slice([[ball(1, 1), ball(2, 1)], []])))).toEqual([
      '0.projectiles.1.id',
    ]);
    // Ids are per owner: the same id on both sides is fine.
    expect(combatSliceSchema.safeParse(slice([[ball(1, 1)], [ball(2, -1)]])).success).toBe(true);
    expect(
      pathsOf(combatSliceSchema.safeParse(slice([[], [ball(1, -1, { move: 'heavy' })]]))),
    ).toEqual(['1.projectiles.0.move']);
    expect(pathsOf(combatSliceSchema.safeParse(slice([[ball(1, 1, { age: 160 })], []])))).toEqual([
      '0.projectiles.0.age',
    ]);
    expect(pathsOf(combatSliceSchema.safeParse(slice([[ball(1, 1, { hits: 0 })], []])))).toEqual([
      '0.projectiles.0.hits',
    ]);
  });
});

describe('the projectile step', () => {
  it('moves and ages each projectile not held; a held one waits', () => {
    const { slice: next, events } = fly(
      slice([[ball(30_000, 1), ball(50_000, 1, { id: 1, hold: 2 })], []]),
    );
    expect(events).toEqual([]);
    expect(next[0].projectiles).toEqual([
      ball(30_600, 1, { age: 1 }),
      ball(50_000, 1, { id: 1, hold: 2 }),
    ]);
  });

  it('expires at its lifetime: alive at lifetime − 1, gone at lifetime', () => {
    const aged = fly(slice([[ball(30_000, 1, { age: FIREBALL.lifetime - 2 })], []]));
    expect(aged.slice[0].projectiles).toMatchObject([{ age: FIREBALL.lifetime - 1 }]);
    const gone = fly(aged.slice);
    expect(gone.slice[0].projectiles).toBeUndefined();
    expect(gone.events).toEqual([
      { type: 'projectile-remove', frame: 100, player: 0, id: 0, reason: 'expired' },
    ]);
  });

  it.each([
    // The box is x − 1500 .. x + 1500.
    { name: 'right, still touching', player: 0, x: WIDTH + 1500 - 600 - 1, gone: false },
    { name: 'right, at the edge', player: 0, x: WIDTH + 1500 - 600, gone: true },
    { name: 'left, still touching', player: 1, x: -1500 + 600 + 1, gone: false },
    { name: 'left, at the edge', player: 1, x: -1500 + 600, gone: true },
  ] as const)('off-screen once wholly outside the arena ($name)', ({ player, x, gone }) => {
    const facing = player === 0 ? 1 : -1;
    const lists: [Projectile[], Projectile[]] = [[], []];
    lists[player] = [ball(x, facing)];
    const { slice: next, events } = fly(slice(lists));
    expect(next[player].projectiles?.length ?? 0).toBe(gone ? 0 : 1);
    expect(events).toEqual(
      gone ? [{ type: 'projectile-remove', frame: 100, player, id: 0, reason: 'off-screen' }] : [],
    );
  });

  it('spawns on the spawn frame at the mirrored offset, within the limit', () => {
    const throwing: CombatAction = {
      kind: 'move',
      move: 'fireball',
      frame: 12,
      connected: [],
      blocked: [],
    };
    const { slice: next, events } = fly(slice([[], []], [throwing, throwing]), 50);
    expect(events).toEqual([
      {
        type: 'projectile-spawn',
        frame: 50,
        player: 0,
        id: 50,
        move: 'fireball',
        x: 26_000,
        y: 10_000,
      },
      {
        type: 'projectile-spawn',
        frame: 50,
        player: 1,
        id: 50,
        move: 'fireball',
        x: 64_000,
        y: 10_000,
      },
    ]);
    expect(next[1].projectiles).toEqual([ball(64_000, -1, { id: 50 })]);
    // One already flying: no spawn, no event.
    const full = fly(slice([[ball(40_000, 1)], []], [throwing]), 50);
    expect(full.events).toEqual([]);
    expect(full.slice[0].projectiles).toEqual([ball(40_600, 1, { age: 1 })]);
    // On any other frame: nothing.
    expect(fly(slice([[], []], [{ ...throwing, frame: 11 }])).events).toEqual([]);
  });

  it('clashes opposing projectiles that overlap: each loses the smaller hits count', () => {
    // After moving, 41_000 and 43_400: the boxes overlap by 600.
    const one = fly(slice([[ball(40_400, 1)], [ball(44_000, -1)]]));
    expect(one.events).toEqual([
      { type: 'projectile-remove', frame: 100, player: 0, id: 0, reason: 'clash' },
      { type: 'projectile-remove', frame: 100, player: 1, id: 0, reason: 'clash' },
    ]);
    expect(one.slice.map(({ projectiles }) => projectiles)).toEqual([undefined, undefined]);
    // Touching edges only (41_000 and 44_000) do not clash.
    expect(fly(slice([[ball(40_400, 1)], [ball(44_600, -1)]])).events).toEqual([]);
    // Two hits against one: one hit left.
    const data = { ...FIGHTER, moves: [TWO_HIT_FIREBALL] };
    const [c0, c1] = slice([[ball(40_400, 1, { hits: 2 })], [ball(44_000, -1)]]);
    const two = fly([{ ...c0, data }, c1]);
    expect(two.events).toEqual([
      { type: 'projectile-remove', frame: 100, player: 1, id: 0, reason: 'clash' },
    ]);
    expect(two.slice[0].projectiles).toEqual([ball(41_000, 1, { hits: 1, age: 1 })]);
  });

  it('does nothing during hitstop', () => {
    const [c0, c1] = slice([[ball(30_000, 1)], []]);
    const frozen: CombatSlice = [
      { ...c0, hitstop: 3 },
      { ...c1, hitstop: 3 },
    ];
    expect(fly(frozen)).toEqual({ slice: frozen, events: [] });
  });
});

describe('projectileBoxes', () => {
  it('places each hitbox around its projectile, mirrored by its facing, in list order', () => {
    const boxes = projectileBoxes(
      slice([[ball(30_000, 1), ball(50_000, 1, { id: 1 })], [ball(60_000, -1)]]),
    );
    expect(
      boxes.map((list) => list.map(({ x, y, width, height }) => [x, y, width, height])),
    ).toEqual([
      [
        [28_500, 8500, 3000, 3000],
        [48_500, 8500, 3000, 3000],
      ],
      [[58_500, 8500, 3000, 3000]],
    ]);
    expect(boxes[0][0]).toMatchObject({ damage: 60, level: 'mid' });
  });
});

describe('the hold', () => {
  const free: CombatAction = {
    kind: 'stun',
    stun: 'hitstun',
    frames: 18,
    velocity: { vx: 900, vy: 0 },
    projectile: true,
  };
  const stunned: CombatAction = { ...free, hold: 2 };

  it('phase 3 only buffers the held fighter; movement holds it, never pushed', () => {
    const held = slice([[], []], [undefined, stunned]);
    const commands = [{ player: 1 as const, command: 'burst' }];
    const { slice: next, events } = updateCombatActions(held, {
      frame: 5,
      fighters: FIGHTERS,
      commands,
    });
    expect(events).toEqual([]);
    expect(next[1].action).toEqual(stunned);
    expect(next[1].buffered).toEqual([{ command: 'burst', frames: FIGHTER.buffer }]);
    expect(heldFighters(held)).toEqual([false, true]);
    expect(reactionMovement(held, FIGHTERS)).toEqual({
      frozen: false,
      velocity: [null, null],
      pushed: [false, false],
    });
    // After the hold: the velocity, but never pushed (a projectile caused the stun).
    const released = slice([[], []], [undefined, free]);
    expect(heldFighters(released)).toEqual([false, false]);
    expect(reactionMovement(released, FIGHTERS)).toEqual({
      frozen: false,
      velocity: [null, { vx: 900, vy: 0 }],
      pushed: [false, false],
    });
  });

  it('phase 5 leaves a held fighter alone; phase 6 counts the hold down', () => {
    const air: CombatAction = { ...stunned, stun: 'air', frames: 0 };
    const held = slice([[], []], [undefined, air]);
    expect(
      updateCombatLanding(held, { frame: 5, fighters: FIGHTERS, walls: [null, null] }),
    ).toEqual({
      slice: held,
      events: [],
    });
    const inputs = [0, 0] as const;
    const once = updateCombatHits(held, { frame: 5, fighters: FIGHTERS, inputs });
    expect(once.slice[1].action).toEqual({ ...air, hold: 1 });
    const twice = updateCombatHits(once.slice, { frame: 6, fighters: FIGHTERS, inputs });
    expect(twice.slice[1].action).not.toHaveProperty('hold');
  });

  it('phase 6: a hit holds the defender and the surviving projectile, not the shared hitstop', () => {
    // A two-hit fireball overlapping player 1's standing hurtbox (68_000..72_000).
    const data = { ...FIGHTER, moves: [TWO_HIT_FIREBALL] };
    const [c0, c1] = slice([[ball(68_000, 1, { hits: 2 })], []]);
    const { slice: next, events } = updateCombatHits([{ ...c0, data }, c1], {
      frame: 9,
      fighters: FIGHTERS,
      inputs: [0, 0],
    });
    expect(events.map(({ type }) => type)).toEqual([
      'hit',
      'resource-change',
      'stun-start',
      'combo',
    ]);
    expect(events[0]).toMatchObject({ attacker: 0, defender: 1, move: 'fireball', projectile: 0 });
    expect(next.map(({ hitstop }) => hitstop)).toEqual([0, 0]);
    expect(next[1].action).toEqual({
      kind: 'stun',
      stun: 'hitstun',
      frames: 18,
      velocity: { vx: 900, vy: 0 },
      projectile: true,
      hold: 10,
    });
    expect(next[0].projectiles).toEqual([ball(68_000, 1, { hits: 1, hold: 10 })]);
    // Its owner's action is untouched.
    expect(next[0].action).toEqual(c0.action);
  });
});
