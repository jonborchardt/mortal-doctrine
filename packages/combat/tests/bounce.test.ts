// Wall and ground bounces on the combat slice alone (ticket 0324): the `bounce` schema and its
// rules, the pending rebound a hit leaves on `air` / `falling` stun, the rebound in phase 5 (wall
// contact, ground contact, the per-combo limit per surface, the direction away from the wall
// whichever way the attacker faces), the juggle limit and the event order. Through `step`:
// packages/simulation/tests/bounce.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type Combo,
  type FighterCombatData,
  type Move,
  type WallSide,
} from '../src/index';
import {
  MOVE_SET_GROUND_BOUNCE,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_WALL_BOUNCE,
  moveSetFighter,
} from '../src/testing';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_WALL_BOUNCE,
  MOVE_SET_GROUND_BOUNCE,
);

type HitboxData = Move['hitboxes'][number]['boxes'][number];
type Stun = CombatAction & { kind: 'stun' };
type Bounce = NonNullable<Stun['bounce']>;

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const WALL_BOX = MOVE_SET_WALL_BOUNCE.hitboxes[0]!.boxes[0]!;
const GROUND_BOX = MOVE_SET_GROUND_BOUNCE.hitboxes[0]!.boxes[0]!;
const WALL: Bounce = WALL_BOX.bounce!;
const GROUND: Bounce = GROUND_BOX.bounce!;

/** The move set with the wall bounce's box changed by `patch` (`undefined` removes a field). */
function wallBounceWith(patch: Partial<HitboxData>): FighterCombatData {
  const box = { ...WALL_BOX, ...patch };
  for (const key of Object.keys(patch) as (keyof HitboxData)[]) {
    if (patch[key] === undefined) delete box[key];
  }
  const move: Move = { ...MOVE_SET_WALL_BOUNCE, hitboxes: [{ from: 7, to: 9, boxes: [box] }] };
  return {
    ...FIGHTER,
    moves: FIGHTER.moves.map((other) => (other.id === move.id ? move : other)),
  };
}
const WALL_INDEX = FIGHTER.moves.findIndex(({ id }) => id === 'wall-bounce');

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: true, facing: 1 };
/** 6000 in front of player 0, standing: inside both bounce moves' boxes. */
const GROUNDED: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };
/** 6000 in front of player 0 and 3000 up. */
const AIRBORNE: CombatFighter = { ...GROUNDED, y: 3000, grounded: false };

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});
const stun = (kind: Stun['stun'], extra: Partial<Stun> = {}): Stun => ({
  kind: 'stun',
  stun: kind,
  frames: 0,
  velocity: null,
  ...extra,
});
const COMBO: Combo = { hits: 1, damage: 50, airHits: 0 };

/** Player 0 in `p0` (with `combo`), player 1 in `p1`; both use `data`. */
function slice(
  p0: CombatAction,
  p1: CombatAction,
  { data = FIGHTER, combo = null as Combo | null } = {},
): CombatSlice {
  const [a, b] = initialCombat([data, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0, combo },
    { ...b, action: p1 },
  ]);
}
const hits = (value: CombatSlice, defender: CombatFighter) =>
  updateCombatHits(value, { frame: 9, fighters: [P0, defender], inputs: [0, 0] });
const land = (
  value: CombatSlice,
  defender: CombatFighter,
  walls: readonly [WallSide | null, WallSide | null] = [null, null],
  attacker: CombatFighter = P0,
) => updateCombatLanding(value, { frame: 20, fighters: [attacker, defender], walls });
/** Player 1 airborne at the right wall. */
const AT_WALL: readonly [null, WallSide] = [null, 'right'];

describe('schema', () => {
  const paths = (patch: Partial<HitboxData> | object) =>
    pathsOf(fighterCombatDataSchema.safeParse(wallBounceWith(patch)));
  const at = `moves.${WALL_INDEX}.hitboxes.0.boxes.0`;

  it('parses the fixture bounces and leaves `bounce` out when absent', () => {
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
    expect(WALL).toEqual({ surface: 'wall', vx: 700, vy: 1300, max: 1 });
    expect(GROUND).toEqual({ surface: 'ground', vx: 100, vy: 1200, max: 1 });
    expect(paths({ bounce: undefined })).toBe(undefined);
    // A wall bounce may leave downward or straight; `vx` may point back to the wall.
    expect(paths({ bounce: { ...WALL, vx: -100, vy: -500 } })).toBe(undefined);
  });

  it('rejects invalid bounce data with its path', () => {
    expect(paths({ bounce: { ...WALL, surface: 'ceiling' } })).toEqual([`${at}.bounce.surface`]);
    expect(paths({ bounce: { ...WALL, max: 0 } })).toEqual([`${at}.bounce.max`]);
    expect(paths({ bounce: { ...WALL, vx: 1.5 } })).toEqual([`${at}.bounce.vx`]);
    expect(paths({ bounce: { ...WALL, extra: 1 } })).toEqual([`${at}.bounce`]);
    // A ground bounce must leave the ground.
    expect(paths({ bounce: { ...GROUND, vy: 0 }, knockdown: undefined })).toEqual([
      `${at}.bounce.vy`,
    ]);
    expect(paths({ bounce: GROUND, knockdown: undefined })).toBe(undefined);
  });

  it('rejects a wall bounce without a knockdown, with its path', () => {
    expect(paths({ knockdown: undefined, counter: undefined })).toEqual([`${at}.knockdown`]);
    // The fixture's counter bonus merges into the same wall bounce without one.
    expect(paths({ knockdown: undefined })).toEqual([`${at}.knockdown`, `${at}.counter.knockdown`]);
  });

  it('allows a pending rebound on `air` and `falling` stun only, and bounce counts on a combo', () => {
    const p1 = (action: unknown, combo: unknown = COMBO) => {
      const [a, b] = slice(NEUTRAL, NEUTRAL);
      return pathsOf(
        combatSliceSchema.safeParse([
          { ...a, combo },
          { ...b, action },
        ]),
      );
    };
    expect(p1(stun('air', { bounce: WALL }))).toBe(undefined);
    expect(p1(stun('falling', { down: 20, bounce: GROUND }))).toBe(undefined);
    expect(p1(stun('hitstun', { frames: 5, bounce: WALL }))).toEqual(['1.action.bounce']);
    expect(p1(stun('landing', { frames: 5, bounce: WALL }))).toEqual(['1.action.bounce']);
    expect(p1(stun('air', { bounce: { ...GROUND, vy: -1 } }))).toEqual(['1.action.bounce.vy']);
    const counted = { ...COMBO, bounces: { wall: 1, ground: 2 } };
    expect(p1(stun('air'), counted)).toBe(undefined);
    expect(p1(stun('air'), { ...COMBO, bounces: { wall: -1, ground: 0 } })).toEqual([
      '0.combo.bounces.wall',
    ]);
    expect(p1(stun('air'), { ...COMBO, bounces: { wall: 1 } })).toEqual(['0.combo.bounces.ground']);
  });
});

describe('the pending rebound of a hit', () => {
  it('a launching hit leaves the bounce on the `falling` stun', () => {
    const result = hits(slice(inMove('wall-bounce', 7), NEUTRAL), GROUNDED);
    expect(result.slice[1].action).toEqual(
      stun('falling', { velocity: WALL_BOX.launch, down: 20, bounce: WALL }),
    );
  });

  it('an airborne defender gets it too, on `air` stun without a knockdown', () => {
    const data = wallBounceWith({
      bounce: GROUND,
      knockdown: undefined,
      launchGrounded: undefined,
    });
    const result = hits(slice(inMove('wall-bounce', 7), NEUTRAL, { data }), AIRBORNE);
    expect(result.slice[1].action).toEqual(
      stun('air', { velocity: WALL_BOX.launch, bounce: GROUND }),
    );
  });

  it('is ignored on a plain grounded reaction', () => {
    const data = wallBounceWith({ launchGrounded: undefined });
    const result = hits(slice(inMove('wall-bounce', 7), NEUTRAL, { data }), GROUNDED);
    expect(result.slice[1].action).toEqual(
      stun('hitstun', { frames: WALL_BOX.hitstun, velocity: { vx: WALL_BOX.pushback, vy: 0 } }),
    );
  });

  it("a re-hit replaces it with the new hitbox's, or with none", () => {
    const pending = stun('falling', { down: 20, bounce: WALL });
    const again = hits(slice(inMove('ground-bounce', 8), pending, { combo: COMBO }), AIRBORNE);
    expect(again.slice[1].action).toMatchObject({ stun: 'falling', bounce: GROUND, down: 16 });
    const plain = hits(slice(inMove('heavy', 4), pending, { combo: COMBO }), AIRBORNE);
    expect(plain.slice[1].action).toMatchObject({ stun: 'air' });
    expect(plain.slice[1].action).not.toHaveProperty('bounce');
  });

  it('a later hit of the combo keeps its bounce counts', () => {
    const combo = { ...COMBO, bounces: { wall: 1, ground: 0 } };
    const pending = stun('falling', { down: 20 });
    const again = hits(slice(inMove('heavy', 4), pending, { combo }), AIRBORNE);
    expect(again.slice[0].combo).toEqual({
      hits: 2,
      damage: 120,
      airHits: 1,
      bounces: { wall: 1, ground: 0 },
    });
  });

  it('counts down with the stun in phase 3 and is kept until contact', () => {
    const pending = stun('falling', { down: 20, bounce: WALL, velocity: { vx: 1, vy: 2 } });
    const result = updateCombatActions(slice(NEUTRAL, pending, { combo: COMBO }), {
      frame: 10,
      fighters: [P0, AIRBORNE],
      commands: [],
    });
    expect(result.slice[1].action).toEqual({ ...pending, velocity: null });
    expect(land(result.slice, AIRBORNE).slice).toEqual(result.slice);
  });
});

describe('wall bounce', () => {
  const pending = stun('falling', { down: 20, bounce: WALL });

  it('rebounds at a wall: `bounce`, the stun and its `down` go on, the count rises', () => {
    const result = land(slice(NEUTRAL, pending, { combo: COMBO }), AIRBORNE, AT_WALL);
    expect(result.events).toEqual([{ type: 'bounce', frame: 20, player: 1, surface: 'wall' }]);
    expect(result.slice[1].action).toEqual(
      stun('falling', { down: 20, velocity: { vx: -700, vy: 1300 } }),
    );
    expect(result.slice[0].combo).toEqual({ ...COMBO, bounces: { wall: 1, ground: 0 } });
  });

  it('leaves away from the wall touched, whichever side the attacker is on and faces', () => {
    // [defender's wall, attacker's facing] → world vx on the next tick (`reactionMovement`).
    for (const [wall, facing, vx] of [
      ['right', 1, -700],
      ['right', -1, -700],
      ['left', 1, 700],
      ['left', -1, 700],
    ] as const) {
      const attacker = { ...P0, facing } as const;
      const walls = [null, wall] as const;
      const result = land(slice(NEUTRAL, pending, { combo: COMBO }), AIRBORNE, walls, attacker);
      const next = reactionMovement(result.slice, [attacker, AIRBORNE]);
      expect(next.velocity[1], `${wall} ${facing}`).toEqual({ vx, vy: 1300 });
    }
    // A `vx` of 0 stays +0 (state compares equal after a round trip).
    const straight = stun('falling', { down: 20, bounce: { ...WALL, vx: 0 } });
    const result = land(slice(NEUTRAL, straight, { combo: COMBO }), AIRBORNE, AT_WALL);
    expect(Object.is((result.slice[1].action as Stun).velocity?.vx, 0)).toBe(true);
  });

  it('happens once: the consumed rebound does not repeat while still at the wall', () => {
    const first = land(slice(NEUTRAL, pending, { combo: COMBO }), AIRBORNE, AT_WALL);
    const second = land(first.slice, AIRBORNE, AT_WALL);
    expect(second.events).toEqual([]);
    expect(second.slice).toEqual(first.slice);
  });

  it('at the limit: no rebound and no event, the pending rebound is dropped', () => {
    const combo = { ...COMBO, bounces: { wall: 1, ground: 0 } };
    const result = land(slice(NEUTRAL, pending, { combo }), AIRBORNE, AT_WALL);
    expect(result.events).toEqual([]);
    expect(result.slice[1].action).toEqual(stun('falling', { down: 20 }));
    expect(result.slice[0].combo).toEqual(combo);
    // With `max: 2` the second one still rebounds.
    const twice = stun('falling', { down: 20, bounce: { ...WALL, max: 2 } });
    expect(land(slice(NEUTRAL, twice, { combo }), AIRBORNE, AT_WALL).slice[0].combo).toEqual({
      ...COMBO,
      bounces: { wall: 2, ground: 0 },
    });
  });

  it('nothing happens away from the wall, and landing first drops it into `down`', () => {
    const value = slice(NEUTRAL, pending, { combo: COMBO });
    expect(land(value, AIRBORNE)).toEqual({ slice: value, events: [] });
    const landed = land(value, GROUNDED);
    expect(landed.events.map((event) => event.type)).toEqual(['stun-start', 'combo-end']);
    expect(landed.slice[1].action).toEqual(stun('down', { frames: 20 }));
  });

  it('grounded at a wall at the limit, the landing rule runs', () => {
    const combo = { ...COMBO, bounces: { wall: 1, ground: 0 } };
    const result = land(slice(NEUTRAL, pending, { combo }), GROUNDED, AT_WALL);
    expect(result.events.map((event) => event.type)).toEqual(['stun-start', 'combo-end']);
    expect(result.slice[1].action).toEqual(stun('down', { frames: 20 }));
  });

  it('does nothing during hitstop', () => {
    const [a, b] = slice(NEUTRAL, pending, { combo: COMBO });
    const frozen: CombatSlice = [
      { ...a, hitstop: 3 },
      { ...b, hitstop: 3 },
    ];
    expect(land(frozen, AIRBORNE, AT_WALL)).toEqual({ slice: frozen, events: [] });
  });
});

describe('ground bounce', () => {
  const pending = stun('falling', { down: 16, bounce: GROUND });

  it('rebounds on landing: `bounce` only, no landing, no `down`, no `combo-end`', () => {
    const result = land(slice(NEUTRAL, pending, { combo: COMBO }), GROUNDED);
    expect(result.events).toEqual([{ type: 'bounce', frame: 20, player: 1, surface: 'ground' }]);
    expect(result.slice[1].action).toEqual(
      stun('falling', { down: 16, velocity: { vx: 100, vy: 1200 } }),
    );
    expect(result.slice[0].combo).toEqual({ ...COMBO, bounces: { wall: 0, ground: 1 } });
    // `vx` is away from the attacker: on the next tick it points the way the attacker faces.
    expect(reactionMovement(result.slice, [P0, GROUNDED]).velocity[1]).toEqual({
      vx: 100,
      vy: 1200,
    });
    // An `air` stun keeps going too.
    const air = land(slice(NEUTRAL, stun('air', { bounce: GROUND }), { combo: COMBO }), GROUNDED);
    expect(air.slice[1].action).toEqual(stun('air', { velocity: { vx: 100, vy: 1200 } }));
  });

  it('at the limit the same landing is normal: `down` and `combo-end`, or `landing`', () => {
    const combo = { ...COMBO, bounces: { wall: 0, ground: 1 } };
    const result = land(slice(NEUTRAL, pending, { combo }), GROUNDED);
    expect(result.events.map((event) => event.type)).toEqual(['stun-start', 'combo-end']);
    expect(result.slice[1].action).toEqual(stun('down', { frames: 16 }));
    expect(result.slice[0].combo).toBeNull();
    const air = land(slice(NEUTRAL, stun('air', { bounce: GROUND }), { combo }), GROUNDED);
    expect(air.events).toEqual([{ type: 'stun-start', frame: 20, player: 1, kind: 'landing' }]);
  });

  it('counts apart from wall bounces: either surface still rebounds after the other', () => {
    const afterWall = { ...COMBO, bounces: { wall: 1, ground: 0 } };
    const ground = land(slice(NEUTRAL, pending, { combo: afterWall }), GROUNDED);
    expect(ground.events.map((event) => event.type)).toEqual(['bounce']);
    expect(ground.slice[0].combo?.bounces).toEqual({ wall: 1, ground: 1 });
    const afterGround = { ...COMBO, bounces: { wall: 0, ground: 1 } };
    const wallPending = stun('falling', { down: 20, bounce: WALL });
    const wall = land(slice(NEUTRAL, wallPending, { combo: afterGround }), AIRBORNE, AT_WALL);
    expect(wall.events.map((event) => event.type)).toEqual(['bounce']);
    expect(wall.slice[0].combo?.bounces).toEqual({ wall: 1, ground: 1 });
  });

  it('a pending wall bounce on the ground, or a ground bounce at a wall, is no contact', () => {
    const atWall = land(slice(NEUTRAL, pending, { combo: COMBO }), AIRBORNE, AT_WALL);
    expect(atWall.events).toEqual([]);
    expect(atWall.slice[1].action).toEqual(pending);
  });
});

describe('juggle limit and event order', () => {
  it('a rebounding defender past the juggle limit still rebounds but is not hit again', () => {
    const data: FighterCombatData = { ...FIGHTER, maxAirHits: 1 };
    const combo = { hits: 2, damage: 110, airHits: 1 };
    const pending = stun('falling', { down: 16, bounce: GROUND });
    const bounced = land(slice(NEUTRAL, pending, { data, combo }), GROUNDED);
    expect(bounced.events.map((event) => event.type)).toEqual(['bounce']);
    // Rebounding, airborne: the launcher's box overlaps but the combo has its air hits.
    const [a, b] = bounced.slice;
    const value = combatSliceSchema.parse([{ ...a, action: inMove('launcher', 6) }, b]);
    expect(hits(value, AIRBORNE).events).toEqual([]);
    // It lands into `down` and the combo ends.
    const landed = land(value, GROUNDED);
    expect(landed.events.map((event) => event.type)).toEqual(['stun-start', 'combo-end']);
  });

  it('rebounds of both fighters on one tick come in player order', () => {
    const [a, b] = slice(NEUTRAL, NEUTRAL);
    const value = combatSliceSchema.parse([
      { ...a, action: stun('air', { bounce: GROUND }), combo: COMBO },
      { ...b, action: stun('falling', { down: 20, bounce: WALL }), combo: COMBO },
    ]);
    const ground = { ...P0, crouching: false };
    const result = updateCombatLanding(value, {
      frame: 20,
      fighters: [ground, AIRBORNE],
      walls: [null, 'right'],
    });
    expect(result.events).toEqual([
      { type: 'bounce', frame: 20, player: 0, surface: 'ground' },
      { type: 'bounce', frame: 20, player: 1, surface: 'wall' },
    ]);
  });
});
