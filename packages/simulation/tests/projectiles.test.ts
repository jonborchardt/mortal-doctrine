// Projectiles through `step` with the fixture move set (ticket 0327): the fireball's spawn and
// flight, each removal, the limit, the hit rules (combo scaling, guard, counter-hit, juggle limit,
// never the owner), the defender-only hitstop (with the burst and `elapsed`), the corner, the
// clash, the owner hit or thrown, and the state round trip, version 10 and restore on every tick.
// The pure rules and the schema: packages/combat/tests/projectiles.test.ts.
import type { FighterCombatData, Move, Projectile } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_LUNGE,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
  TWO_HIT_FIREBALL,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  SCHEMA_VERSION,
  serializeState,
  simulationStateSchema,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_LAUNCHER,
  MOVE_SET_THROW,
  MOVE_SET_BURST,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, UP, DOWN, A1, A3, A4, A5, A6 } = InputBit;
const FIREBALL = MOVE_SET_FIREBALL.projectile!;
const HITBOX = FIREBALL.hitbox;

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

function trace(state: SimulationState, script: InputProvider, count: number): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

/** The move set with its fireball move swapped for `fireball` and the rest of `patch` applied. */
const withData = (fireball: Move = MOVE_SET_FIREBALL, patch: Partial<FighterCombatData> = {}) => ({
  ...FIGHTER,
  ...patch,
  moves: FIGHTER.moves.map((move) => (move.id === 'fireball' ? fireball : move)),
});
/** `MOVE_SET_FIREBALL` with its projectile data patched. */
const fireballWith = (patch: Partial<typeof FIREBALL>): Move => ({
  ...MOVE_SET_FIREBALL,
  projectile: { ...FIREBALL, ...patch },
});

/** The move-set match with the fighters at `x0` and `x1` and the given combat data. */
function at(
  x0 = 24_000,
  x1 = 72_000,
  data: readonly [FighterCombatData, FighterCombatData] = [withData(), withData()],
): SimulationState {
  const initial = createInitialState({
    commands: COMMANDS,
    combat: data,
  } satisfies InitialStateOptions);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0 },
      { ...p1, x: x1 },
    ],
  };
}
/** Player 1 against the right wall and player 0 7000 away. */
const close = (data?: readonly [FighterCombatData, FighterCombatData]) => at(86_000, 93_000, data);

/** A script from each player's inputs by frame (0 where none is given). */
const script =
  (p0: Record<number, InputFrame>, p1: Record<number, InputFrame> = {}): InputProvider =>
  (frame) => [p0[frame] ?? 0, p1[frame] ?? 0];
/** `input` held on frames `from..to`. */
const held = (from: number, to: number, input: InputFrame): Record<number, InputFrame> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, input]));
/**
 * Quarter-circle forward + A3 from frame `from`, toward `forward`: the fireball starts on
 * `from + 3` and spawns on `from + 15`.
 */
const qcf = (from: number, forward = RIGHT): Record<number, InputFrame> => ({
  [from]: DOWN,
  [from + 1]: DOWN | forward,
  [from + 2]: forward,
  [from + 3]: forward | A3,
});

const eventsOf = (ticks: readonly Tick[], ...types: SimulationEvent['type'][]) =>
  ticks.flatMap(({ events }) => events.filter((event) => types.includes(event.type)));
const spawnsOf = (ticks: readonly Tick[]) =>
  ticks.flatMap(({ events }) => events.flatMap((e) => (e.type === 'projectile-spawn' ? [e] : [])));
const projectilesOf = (state: SimulationState, player: 0 | 1): readonly Projectile[] =>
  state.combat[player].projectiles ?? [];

describe('spawn and flight', () => {
  it('spawns on the spawn frame at the owner plus the mirrored offset, in both facings', () => {
    const ticks = trace(at(), script(qcf(0), qcf(30, LEFT)), 50);
    expect(eventsOf(ticks, 'move-start').map((e) => [e.frame, 'player' in e && e.player])).toEqual([
      [3, 0],
      [33, 1],
    ]);
    const spawns = spawnsOf(ticks);
    expect(spawns).toEqual([
      {
        type: 'projectile-spawn',
        frame: 15,
        player: 0,
        id: 15,
        move: 'fireball',
        x: ticks[15]!.state.fighters[0].x + 6000,
        y: 10_000,
      },
      {
        type: 'projectile-spawn',
        frame: 45,
        player: 1,
        id: 45,
        move: 'fireball',
        x: ticks[45]!.state.fighters[1].x - 6000,
        y: 10_000,
      },
    ]);
    // The move shows its spawn frame on the spawn tick.
    expect(ticks[15]!.state.combat[0].action).toMatchObject({ move: 'fireball', frame: 12 });
    expect(projectilesOf(ticks[15]!.state, 0)).toEqual([
      {
        id: 15,
        move: 'fireball',
        x: spawns[0]!.x,
        y: 10_000,
        vx: 600,
        vy: 0,
        facing: 1,
        age: 0,
        hits: 1,
      },
    ]);
    expect(projectilesOf(ticks[45]!.state, 1)).toEqual([
      {
        id: 45,
        move: 'fireball',
        x: spawns[1]!.x,
        y: 10_000,
        vx: -600,
        vy: 0,
        facing: -1,
        age: 0,
        hits: 1,
      },
    ]);
  });

  it('moves by its velocity and ages one tick on each unfrozen tick', () => {
    const ticks = trace(at(), script(qcf(0)), 60);
    for (let tick = 16; tick < 60; tick++) {
      const [before] = projectilesOf(ticks[tick - 1]!.state, 0);
      const [after] = projectilesOf(ticks[tick]!.state, 0);
      expect(after, `tick ${tick}`).toEqual({
        ...before,
        x: before!.x + 600,
        age: before!.age + 1,
      });
    }
  });

  it('gives identical ids on repeated runs and distinct ids per owner', () => {
    const run = () =>
      eventsOf(
        trace(at(), script({ ...qcf(0), ...qcf(130) }, qcf(60, LEFT)), 160),
        'projectile-spawn',
      );
    const ids = run().map((event) => 'id' in event && [event.player, event.id]);
    expect(ids).toEqual(run().map((event) => 'id' in event && [event.player, event.id]));
    expect(ids).toEqual([
      [0, 15],
      [1, 75],
      [0, 145],
    ]);
  });
});

describe('removal', () => {
  it('a hit removes it (`hit`) with the hit, the owner as attacker and the projectile id', () => {
    const ticks = trace(at(), script(qcf(0)), 90);
    const tick = ticks.findIndex(({ events }) => events.some((e) => e.type === 'hit'));
    expect(eventsOf(ticks, 'hit', 'block', 'projectile-remove')).toEqual([
      {
        type: 'hit',
        frame: tick,
        attacker: 0,
        defender: 1,
        move: 'fireball',
        damage: HITBOX.damage,
        // The box (67_300..70_300 at x 68_800) against the hurtbox (70_000..74_000).
        contact: { x: 70_150, y: 10_000 },
        projectile: 15,
      },
      { type: 'projectile-remove', frame: tick, player: 0, id: 15, reason: 'hit' },
    ]);
    expect(projectilesOf(ticks[tick]!.state, 0)).toEqual([]);
    expect(ticks[tick]!.state.combat[0].projectiles).toBeUndefined();
  });

  it('a block removes it (`block`): the defender at the wall holds back', () => {
    const ticks = trace(at(24_000, 93_000), script(qcf(0), held(0, 120, RIGHT)), 120);
    const removed = eventsOf(ticks, 'projectile-remove');
    expect(removed).toEqual([
      { type: 'projectile-remove', frame: removed[0]!.frame, player: 0, id: 15, reason: 'block' },
    ]);
    expect(eventsOf(ticks, 'block')).toEqual([
      expect.objectContaining({ frame: removed[0]!.frame, damage: HITBOX.chip, projectile: 15 }),
    ]);
  });

  it('removes it at its lifetime (`expired`): alive at lifetime − 1, gone at lifetime', () => {
    const data = withData(fireballWith({ lifetime: 20 }));
    const ticks = trace(at(24_000, 72_000, [data, data]), script(qcf(0)), 40);
    // Spawned on 15 at age 0.
    expect(projectilesOf(ticks[34]!.state, 0)).toMatchObject([{ age: 19 }]);
    expect(projectilesOf(ticks[35]!.state, 0)).toEqual([]);
    expect(eventsOf(ticks, 'projectile-remove')).toEqual([
      { type: 'projectile-remove', frame: 35, player: 0, id: 15, reason: 'expired' },
    ]);
  });

  it('removes it once its hitbox is wholly outside the arena (`off-screen`)', () => {
    // Flying over player 1's head (offset 20000 up), it leaves at the right edge.
    const data = withData(fireballWith({ offset: { x: 6000, y: 20_000 } }));
    const ticks = trace(at(24_000, 72_000, [data, data]), script(qcf(0)), 140);
    const [removed] = eventsOf(ticks, 'projectile-remove');
    expect(removed).toMatchObject({ player: 0, id: 15, reason: 'off-screen' });
    const last = projectilesOf(ticks[removed!.frame - 1]!.state, 0)[0]!;
    const width = ticks[0]!.state.arena.width;
    // The box's left edge: still inside on the last tick, at or past the edge one move later.
    expect(last.x + HITBOX.x).toBeLessThan(width);
    expect(last.x + 600 + HITBOX.x).toBeGreaterThanOrEqual(width);
    expect(eventsOf(ticks, 'hit', 'block')).toEqual([]);
  });

  it('a clash of one hit against one hit removes both (`clash`); nobody is hit, no hitstop', () => {
    const ticks = trace(at(), script(qcf(0), qcf(0, LEFT)), 120);
    const removed = eventsOf(ticks, 'projectile-remove');
    expect(removed).toEqual([
      { type: 'projectile-remove', frame: removed[0]!.frame, player: 0, id: 15, reason: 'clash' },
      { type: 'projectile-remove', frame: removed[0]!.frame, player: 1, id: 15, reason: 'clash' },
    ]);
    expect(eventsOf(ticks, 'hit', 'block')).toEqual([]);
    expect(ticks.every(({ state }) => state.combat[0].hitstop === 0)).toBe(true);
    expect(ticks.at(-1)!.state.combat.map(({ health }) => health)).toEqual([1000, 1000]);
  });

  it('a clash of two hits against one leaves the two-hit one flying with 1 hit', () => {
    const ticks = trace(
      at(24_000, 72_000, [withData(TWO_HIT_FIREBALL), withData()]),
      script(qcf(0), qcf(0, LEFT)),
      120,
    );
    const [removed] = eventsOf(ticks, 'projectile-remove');
    expect(removed).toMatchObject({ player: 1, id: 15, reason: 'clash' });
    const clash = removed!.frame;
    const [survivor] = projectilesOf(ticks[clash]!.state, 0);
    expect(survivor).toMatchObject({ id: 15, hits: 1 });
    expect(survivor!.hold).toBeUndefined();
    // No hitstop: it moves on the next tick and goes on to hit player 1.
    expect(projectilesOf(ticks[clash + 1]!.state, 0)[0]!.x).toBe(survivor!.x + 600);
    expect(ticks[clash]!.state.combat[0].hitstop).toBe(0);
    expect(eventsOf(ticks, 'hit')).toEqual([
      expect.objectContaining({ attacker: 0, defender: 1, projectile: 15 }),
    ]);
    expect(eventsOf(ticks, 'projectile-remove').slice(1)).toEqual([
      expect.objectContaining({ player: 0, id: 15, reason: 'hit' }),
    ]);
  });
});

describe('limit', () => {
  it('a second fireball while the first flies spawns nothing; after removal one spawns again', () => {
    // The first hits player 1 on 79; the second (started on 53) runs while it flies, the third
    // (started on 103) after.
    const ticks = trace(at(), script({ ...qcf(0), ...qcf(50), ...qcf(100) }), 140);
    expect(
      eventsOf(ticks, 'move-start').map((event) => 'move' in event && [event.frame, event.move]),
    ).toEqual([
      [3, 'fireball'],
      [53, 'fireball'],
      [103, 'fireball'],
    ]);
    expect(ticks[65]!.state.combat[0].action).toMatchObject({ move: 'fireball', frame: 12 });
    expect(eventsOf(ticks, 'projectile-spawn').map(({ frame }) => frame)).toEqual([15, 115]);
    expect(eventsOf(ticks, 'projectile-remove')).toEqual([
      expect.objectContaining({ frame: 79, id: 15, reason: 'hit' }),
    ]);
  });
});

describe('hit rules', () => {
  it('scales its damage as the next hit of the owner combo', () => {
    // The two-hit fireball: its second hit is hit 2 of the combo, at 50 %.
    const data = withData(TWO_HIT_FIREBALL, { scaling: [100, 50] });
    const ticks = trace(at(24_000, 72_000, [data, data]), script(qcf(0)), 120);
    expect(eventsOf(ticks, 'hit', 'combo').map((e) => [e.type, 'damage' in e && e.damage])).toEqual(
      [
        ['hit', 60],
        ['combo', 60],
        ['hit', 30],
        ['combo', 90],
      ],
    );
    expect(ticks.at(-1)!.state.combat[1].health).toBe(1000 - 90);
  });

  it.each([
    { level: 'high', stand: true, crouch: false },
    { level: 'mid', stand: true, crouch: true },
    { level: 'low', stand: false, crouch: true },
  ] as const)('$level: blocked by the guard rows of its level', ({ level, stand, crouch }) => {
    const data = withData(fireballWith({ hitbox: { ...HITBOX, level } }));
    for (const [guard, blocks] of [
      [RIGHT, stand],
      [RIGHT | DOWN, crouch],
      [0, false],
    ] as const) {
      // Player 1 crouches (or not) from the start and guards at the wall.
      const ticks = trace(close([data, data]), script(qcf(0), held(0, 40, guard)), 40);
      const [first] = eventsOf(ticks, 'hit', 'block');
      expect(first, `guard ${guard}`).toMatchObject({ type: blocks ? 'block' : 'hit' });
      const defender = ticks[first!.frame]!.state.combat[1];
      if (blocks) {
        expect(first).toMatchObject({ damage: HITBOX.chip });
        expect(defender.action).toMatchObject({ stun: 'blockstun', frames: HITBOX.blockstun });
        expect(defender.health).toBe(1000 - HITBOX.chip);
      } else {
        expect(defender.action).toMatchObject({ stun: 'hitstun', frames: HITBOX.hitstun });
      }
    }
  });

  it('counter-hits a defender in the startup or active frames of its move', () => {
    // The fireball reaches player 1 on 79 (`removal`); its heavy (4 startup) from 77, 75 or 72.
    const counterOn = (press: number) => {
      const ticks = trace(at(), script(qcf(0), { [press]: A3 }), 90);
      return eventsOf(ticks, 'hit')[0];
    };
    expect(counterOn(77)).toMatchObject({ projectile: 15, counter: true });
    expect(counterOn(75)).toMatchObject({ projectile: 15, counter: true });
    expect(counterOn(40)).not.toHaveProperty('counter');
  });

  it('respects maxAirHits: its second hit on an airborne defender misses at the limit', () => {
    /** Each hit's tick and whether player 1 was airborne on it. */
    const run = (maxAirHits?: number) => {
      const data = withData(TWO_HIT_FIREBALL, maxAirHits ? { maxAirHits } : {});
      // Player 1 jumps on 77: airborne when the fireball arrives, and still on its second hit.
      const ticks = trace(at(24_000, 72_000, [data, data]), script(qcf(0), { 77: UP }), 130);
      return eventsOf(ticks, 'hit').map(({ frame }) => [
        frame,
        !ticks[frame]!.state.fighters[1].grounded,
      ]);
    };
    expect(run()).toEqual([
      [80, true],
      [91, true],
    ]);
    // At the limit the second air hit misses: the projectile flies on.
    const limited = run(1);
    expect(limited[0]).toEqual([80, true]);
    expect(limited.slice(1).filter(([, airborne]) => airborne)).toEqual([]);
  });

  it('never hits its owner', () => {
    // Player 0's projectile placed on player 0 itself, flying toward player 1.
    const initial = at();
    const { x } = initial.fighters[0];
    const own = {
      id: 0,
      move: 'fireball',
      x,
      y: 10_000,
      vx: 600,
      vy: 0,
      facing: 1,
      age: 0,
      hits: 1,
    } as const;
    const state = {
      ...initial,
      combat: [{ ...initial.combat[0], projectiles: [own] }, initial.combat[1]] as const,
    };
    const ticks = trace(simulationStateSchema.parse(state), script({}), 3);
    expect(eventsOf(ticks, 'hit', 'block', 'projectile-remove')).toEqual([]);
    expect(projectilesOf(ticks[2]!.state, 0)).toMatchObject([{ x: x + 1800, hits: 1 }]);
  });
});

describe('the projectile hitstop', () => {
  // Close: the fireball spawns on 15 inside player 1's hurtbox and hits at once.
  const HIT = 15;
  const h = HITBOX.hitstop;

  it('holds only the defender and the projectile, never the shared hitstop', () => {
    const data = withData(TWO_HIT_FIREBALL);
    const ticks = trace(close([data, data]), script(qcf(0)), 60);
    const hits = eventsOf(ticks, 'hit');
    expect(hits.map(({ frame }) => frame)).toEqual([HIT, HIT + h + 1]);
    const struck = ticks[HIT]!.state;
    expect(struck.combat[1].action).toMatchObject({ stun: 'hitstun', projectile: true, hold: h });
    expect(projectilesOf(struck, 0)).toMatchObject([{ hits: 1, hold: h }]);
    for (let tick = HIT; tick <= HIT + h; tick++) {
      const { state } = ticks[tick]!;
      expect(state.combat[0].hitstop, `tick ${tick}`).toBe(0);
      expect(state.combat[0].action, `tick ${tick}`).toMatchObject({ frame: 12 + tick - HIT });
      expect(state.fighters[1].x, `tick ${tick}`).toBe(struck.fighters[1].x);
      expect(state.combat[1].action, `tick ${tick}`).toMatchObject({ frames: HITBOX.hitstun });
      expect(projectilesOf(state, 0)[0]!.x, `tick ${tick}`).toBe(projectilesOf(struck, 0)[0]!.x);
    }
  });

  it('then the stun lasts its authored length', () => {
    const ticks = trace(close(), script(qcf(0)), 60);
    expect(eventsOf(ticks, 'hit', 'stun-end').map((e) => [e.type, e.frame])).toEqual([
      ['hit', HIT],
      ['stun-end', HIT + h + HITBOX.hitstun + 1],
    ]);
  });

  it('the pushback waits for the hold', () => {
    // Away from the wall: the fireball hits player 1 on 79.
    const ticks = trace(at(), script(qcf(0)), 100);
    const xs = ticks.slice(79, 79 + h + 2).map(({ state }) => state.fighters[1].x);
    expect(new Set(xs.slice(0, h + 1)).size).toBe(1);
    expect(xs[h + 1]).toBe(xs[0]! + HITBOX.pushback);
  });

  it('a burst pressed during the hold starts on the first tick after it', () => {
    for (const press of [HIT + 1, HIT + 4, HIT + h]) {
      const ticks = trace(close(), script(qcf(0), { [press]: A4 | A6 }), 40);
      const starts = eventsOf(ticks, 'move-start').filter((e) => 'player' in e && e.player === 1);
      expect(starts, `pressed on ${press}`).toEqual([
        { type: 'move-start', frame: HIT + h + 1, player: 1, move: 'burst' },
      ]);
    }
  });

  it('leaves the stun elapsed unchanged on the held ticks', () => {
    // A test-local burst that waits 3 unfrozen ticks of hitstun.
    const burst = FIGHTER.moves.find(({ id }) => id === 'burst')!;
    const waiting = {
      ...withData(),
      moves: withData().moves.map((move) =>
        move.id === 'burst' ? { ...burst, fromStun: { hitstun: { after: 3 } } } : move,
      ),
    };
    const ticks = trace(close([withData(), waiting]), script(qcf(0)), 40);
    for (let tick = HIT; tick <= HIT + h; tick++) {
      expect(ticks[tick]!.state.combat[1].action, `tick ${tick}`).not.toHaveProperty('elapsed');
    }
    expect(ticks[HIT + h + 1]!.state.combat[1].action).toMatchObject({ elapsed: 1 });
  });
});

describe('corner', () => {
  it('a blocked fireball at the wall leaves its owner in place; a blocked strike pushes it', () => {
    const owner = (inputs: Record<number, InputFrame>) => {
      const ticks = trace(close(), script(inputs, held(0, 60, RIGHT)), 60);
      const [block] = eventsOf(ticks, 'block');
      return ticks.slice(block!.frame).map(({ state }) => state.fighters[0].x);
    };
    const fireball = owner(qcf(0));
    expect(new Set(fireball).size).toBe(1);
    const strike = owner({ 0: A1 });
    expect(new Set(strike).size).toBeGreaterThan(1);
  });
});

describe('the owner after the release', () => {
  /** Player 0 at 20000 and player 1 at 27000, with player 0's projectile at `x` behind both. */
  function behind(x: number, data = withData()): SimulationState {
    const initial = at(20_000, 27_000, [data, data]);
    const projectile = {
      id: 0,
      move: 'fireball',
      x,
      y: 10_000,
      vx: 0,
      vy: 0,
      facing: 1,
      age: 0,
      hits: 1,
    };
    const vx = data.moves.find(({ id }) => id === 'fireball')!.projectile!.velocity.vx;
    const combat = [
      { ...initial.combat[0], projectiles: [{ ...projectile, vx }] },
      initial.combat[1],
    ] as const;
    return simulationStateSchema.parse({ ...initial, combat });
  }

  it('the owner hit: the projectile keeps flying and still hits', () => {
    const ticks = trace(behind(10_000), script({}, { 0: A1 }), 40);
    expect(eventsOf(ticks, 'hit')).toEqual([
      expect.objectContaining({ attacker: 1, defender: 0, move: 'light' }),
      expect.objectContaining({ attacker: 0, defender: 1, move: 'fireball', projectile: 0 }),
    ]);
  });

  it('the owner thrown: the projectile keeps flying and hits after the throw', () => {
    // A slow one: it reaches player 1 after the 40-tick throw sequence.
    const slow = withData(fireballWith({ velocity: { vx: 300, vy: 0 } }));
    const ticks = trace(behind(2000, slow), script({}, { 0: A5 }), 120);
    expect(
      eventsOf(ticks, 'throw', 'hit').map((e) => [e.type, 'attacker' in e && e.attacker]),
    ).toEqual([
      ['throw', 1],
      ['hit', 1],
      ['hit', 0],
    ]);
    expect(eventsOf(ticks, 'hit')[1]).toMatchObject({ projectile: 0 });
  });

  it('crossing a throw in progress, it hits neither fighter; the state stays valid', () => {
    const ticks = trace(behind(10_000), script({}, { 0: A5 }), 60);
    expect(eventsOf(ticks, 'throw')).toHaveLength(1);
    // The throw's own damage is the only hit.
    expect(eventsOf(ticks, 'hit', 'block')).toEqual([
      expect.objectContaining({ attacker: 1, move: 'throw' }),
    ]);
    for (const { state } of ticks) {
      expect(simulationStateSchema.safeParse(state).success).toBe(true);
    }
    // It flew through both and on.
    expect(projectilesOf(ticks[59]!.state, 0)[0]!.x).toBeGreaterThan(40_000);
  });

  it('the owner hit before the spawn frame: no projectile', () => {
    // Player 1's light (3 startup) hits player 0 in the fireball's startup.
    const ticks = trace(close(), script(qcf(0), { 5: A1 }), 40);
    expect(eventsOf(ticks, 'move-end')).toContainEqual(
      expect.objectContaining({ player: 0, move: 'fireball', reason: 'interrupted' }),
    );
    expect(eventsOf(ticks, 'projectile-spawn')).toEqual([]);
  });
});

describe('state', () => {
  const ticks = trace(at(), script(qcf(0), qcf(10, LEFT)), 70);
  const flying = ticks[40]!.state;

  it('round-trips projectiles in flight at version 10 and refuses version 7', () => {
    expect(projectilesOf(flying, 0)).toHaveLength(1);
    expect(projectilesOf(flying, 1)).toHaveLength(1);
    const json = serializeState(flying);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 10 });
    expect(deserializeState(json)).toEqual(flying);
    expect(serializeState(deserializeState(json))).toBe(json);
    expect(SCHEMA_VERSION).toBe(10);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 7, state: flying }))).toThrow(
      'Unsupported simulation state schemaVersion 7; supported: 10',
    );
  });

  it('round-trips a held defender and a held projectile', () => {
    const data = withData(TWO_HIT_FIREBALL);
    // Hit on 15 with a hold of 10: 8 ticks of it to come after tick 17.
    const held = trace(close([data, data]), script(qcf(0)), 20)[17]!.state;
    expect(held.combat[1].action).toMatchObject({ projectile: true, hold: 8 });
    expect(projectilesOf(held, 0)).toMatchObject([{ hold: 8 }]);
    const json = serializeState(held);
    expect(serializeState(deserializeState(json))).toBe(json);
  });

  // A live step plus a serialize, validated restore and second step on each of 160 ticks: longer
  // than Vitest's 5 s default on a loaded runner.
  it(
    'restored from serialized state on every tick, continues to identical states and events',
    { timeout: 60_000 },
    () => {
      const inputs = script(
        { ...qcf(0), ...qcf(90) },
        { ...qcf(10, LEFT), ...held(100, 140, LEFT) },
      );
      let state = at();
      let restored = at();
      for (let i = 0; i < 160; i++) {
        const live = step(state, inputs(state.frame));
        const again = step(deserializeState(serializeState(restored)), inputs(restored.frame));
        expect(again.events, `tick ${i}`).toEqual(live.events);
        expect(serializeState(again.state), `tick ${i}`).toBe(serializeState(live.state));
        state = live.state;
        restored = again.state;
      }
    },
  );
});
