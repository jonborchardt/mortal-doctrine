// Hit reactions on the combat slice alone: hitstop, the stun states and their counters, the
// interrupt, trades, re-hits and what the reactions ask of movement. Positions, pushback
// distances and air trajectories through `step` are in packages/simulation/tests.
import { describe, expect, it } from 'vitest';
import {
  combatBoxes,
  combatSliceSchema,
  LANDING_RECOVERY,
  lockedFighters,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  type CombatAction,
  type CombatEvent,
  type CombatFighter,
  type CombatSlice,
  type Move,
} from '../src/index';
import { AIR_KICK, FIXTURE_COMBAT_DATA, JAB, TWO_HIT } from '../src/testing';

const standing = (x: number, facing: 1 | -1): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching: false,
  facing,
});
/** 8000 apart, facing each other: every standing fixture move of either fighter connects. */
const FIGHTERS = [standing(40_000, 1), standing(48_000, -1)] as const;
const AIRBORNE = { ...FIGHTERS[1], y: 4000, grounded: false };

/** Nobody holds a direction: no hit is blocked. */
const NO_INPUT = [0, 0] as const;

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: Move, frame: number, connected: readonly number[] = []): CombatAction => ({
  kind: 'move',
  move: move.id,
  frame,
  connected,
  blocked: [],
});
const stun = (
  kind: 'hitstun' | 'air' | 'landing',
  frames: number,
  velocity: { vx: number; vy: number } | null = null,
): CombatAction => ({ kind: 'stun', stun: kind, frames, velocity });
const slice = (p0: CombatAction, p1: CombatAction, hitstop = 0): CombatSlice => {
  const value: CombatSlice = [
    { data: FIXTURE_COMBAT_DATA, action: p0, health: 1000, hitstop, buffered: [], combo: null },
    { data: FIXTURE_COMBAT_DATA, action: p1, health: 1000, hitstop, buffered: [], combo: null },
  ];
  expect(combatSliceSchema.parse(value)).toEqual(value);
  return value;
};
const actions = (value: CombatSlice) => value.map((fighter) => fighter.action);
const types = (events: readonly CombatEvent[]) =>
  events.map((event) =>
    event.type === 'hit' || event.type === 'block' || event.type === 'throw'
      ? `${event.type} P${event.attacker + 1}`
      : event.type === 'combo' || event.type === 'combo-end'
        ? `${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`
        : `${event.type} P${event.player + 1}${'reason' in event ? ` ${event.reason}` : ''}${'kind' in event ? ` ${event.kind}` : ''}`,
  );

/** The three combat phases of one tick with the fighters standing still. */
function tick(
  value: CombatSlice,
  frame: number,
  commands: [player: 0 | 1, command: string][] = [],
  fighters: readonly [CombatFighter, CombatFighter] = FIGHTERS,
) {
  const first = updateCombatActions(value, {
    frame,
    fighters,
    commands: commands.map(([player, command]) => ({ player, command })),
  });
  const second = updateCombatLanding(first.slice, { frame, fighters, walls: [null, null] });
  const third = updateCombatHits(second.slice, { inputs: NO_INPUT, frame, fighters });
  return { slice: third.slice, events: [...first.events, ...second.events, ...third.events] };
}

describe('the reaction to a hit', () => {
  it('a grounded defender enters hitstun with the hitbox’s data; both get its hitstop', () => {
    // Jab move frame 3 is active; its box: hitstop 3, hitstun 8, pushback 1000.
    const before = slice(inMove(JAB, 3), NEUTRAL);
    const result = updateCombatHits(before, { inputs: NO_INPUT, frame: 20, fighters: FIGHTERS });
    expect(result.slice).toEqual([
      {
        ...before[0],
        action: inMove(JAB, 3, [0]),
        hitstop: 3,
        combo: { hits: 1, damage: 50, airHits: 0 },
      },
      {
        ...before[1],
        health: 950,
        hitstop: 3,
        action: stun('hitstun', 8, { vx: 1000, vy: 0 }),
      },
    ]);
    expect(combatSliceSchema.parse(result.slice)).toEqual(result.slice);
    expect(result.events.slice(1)).toEqual([
      { type: 'stun-start', frame: 20, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 20, attacker: 0, defender: 1, hits: 1, damage: 50 },
    ]);
    expect(result.events.every((event) => Object.isFrozen(event))).toBe(true);
    expect(types(result.events)).toEqual(['hit P1', 'stun-start P2 hitstun', 'combo P1 1 50']);
    expect(lockedFighters(result.slice)).toEqual([true, true]);
  });

  it('an airborne defender enters air stun with the launch instead', () => {
    // The jab box (world y 8000..10000) overlaps the airborne hurtbox at y 4000 (5000..13000).
    const before = slice(inMove(JAB, 3), NEUTRAL);
    const result = updateCombatHits(before, {
      inputs: NO_INPUT,
      frame: 20,
      fighters: [FIGHTERS[0], AIRBORNE],
    });
    expect(result.slice[1].action).toEqual(stun('air', 0, { vx: 300, vy: 800 }));
    expect(result.slice.map((fighter) => fighter.hitstop)).toEqual([3, 3]);
    expect(types(result.events)).toEqual(['hit P1', 'stun-start P2 air', 'combo P1 1 50']);
  });

  it.each([
    ['startup', inMove(JAB, 1)],
    ['active', inMove(JAB, 3)],
    ['recovery', inMove(JAB, 6)],
  ])('a hit during the defender’s %s ends its move: hit, move-end, stun-start', (_phase, p1) => {
    // Player 1's own jab hits too while it is active (move frame 3): then it is a trade.
    const result = updateCombatHits(slice(inMove(JAB, 3), p1), {
      inputs: NO_INPUT,
      frame: 9,
      fighters: FIGHTERS,
    });
    const trade = p1.kind === 'move' && p1.frame === 3;
    expect(result.events.filter((event) => event.type !== 'hit')).toEqual([
      ...(trade
        ? [
            { type: 'move-end', frame: 9, player: 0, move: 'jab', reason: 'interrupted' },
            { type: 'stun-start', frame: 9, player: 0, kind: 'hitstun' },
          ]
        : []),
      { type: 'move-end', frame: 9, player: 1, move: 'jab', reason: 'interrupted' },
      { type: 'stun-start', frame: 9, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 9, attacker: 0, defender: 1, hits: 1, damage: 50 },
      ...(trade
        ? [{ type: 'combo', frame: 9, attacker: 1, defender: 0, hits: 1, damage: 50 }]
        : []),
    ]);
    expect(types(result.events).slice(0, trade ? 2 : 1)).toEqual(
      trade ? ['hit P1', 'hit P2'] : ['hit P1'],
    );
    expect(result.slice[1].action).toEqual(stun('hitstun', 8, { vx: 1000, vy: 0 }));
  });

  it('a trade stuns both, each by the other’s hitbox, and both freeze for the larger hitstop', () => {
    // Jab (hitstop 3, hitstun 8, pushback 1000) against two-hit group 0 (2, 5, 800).
    const result = updateCombatHits(slice(inMove(JAB, 3), inMove(TWO_HIT, 2)), {
      inputs: NO_INPUT,
      frame: 4,
      fighters: FIGHTERS,
    });
    expect(types(result.events)).toEqual([
      'hit P1',
      'hit P2',
      'move-end P1 interrupted',
      'stun-start P1 hitstun',
      'move-end P2 interrupted',
      'stun-start P2 hitstun',
      'combo P1 1 50',
      'combo P2 1 40',
    ]);
    expect(actions(result.slice)).toEqual([
      stun('hitstun', 5, { vx: 800, vy: 0 }),
      stun('hitstun', 8, { vx: 1000, vy: 0 }),
    ]);
    expect(result.slice.map((fighter) => [fighter.health, fighter.hitstop])).toEqual([
      [960, 3],
      [950, 3],
    ]);
    // Swapping the fighters' moves swaps the result.
    const swapped = updateCombatHits(slice(inMove(TWO_HIT, 2), inMove(JAB, 3)), {
      inputs: NO_INPUT,
      frame: 4,
      fighters: FIGHTERS,
    });
    expect(swapped.slice).toEqual([result.slice[1], result.slice[0]]);
  });

  it('two groups hitting on one tick: the first hit sets the stun, the largest hitstop wins', () => {
    const both: Move = {
      ...TWO_HIT,
      id: 'both',
      hitboxes: [
        {
          from: 2,
          to: 3,
          boxes: [
            { ...at(TWO_HIT, 0, 0), hitstop: 1 },
            { ...at(TWO_HIT, 1, 0), hitstop: 6 },
          ],
        },
      ],
    };
    const data = { ...FIXTURE_COMBAT_DATA, moves: [both] };
    const before: CombatSlice = [
      { data, action: inMove(both, 2), health: 1000, hitstop: 0, buffered: [], combo: null },
      { data, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
    ];
    const result = updateCombatHits(before, { inputs: NO_INPUT, frame: 0, fighters: FIGHTERS });
    expect(types(result.events)).toEqual([
      'hit P1',
      'hit P1',
      'stun-start P2 hitstun',
      'combo P1 2 100',
    ]);
    expect(result.slice[1].action).toEqual(stun('hitstun', 5, { vx: 800, vy: 0 }));
    expect(result.slice.map((fighter) => [fighter.health, fighter.hitstop])).toEqual([
      [1000, 6],
      [900, 6],
    ]);
  });

  it('a hit on a stunned defender restarts the stun with stun-start only', () => {
    // Two-hit group 1 (hitstun 12, pushback 1600) on a defender still stunned by group 0.
    const before = slice(inMove(TWO_HIT, 5, [0]), stun('hitstun', 2));
    const result = updateCombatHits(before, { inputs: NO_INPUT, frame: 30, fighters: FIGHTERS });
    expect(types(result.events)).toEqual(['hit P1', 'stun-start P2 hitstun', 'combo P1 1 60']);
    expect(result.slice[1].action).toEqual(stun('hitstun', 12, { vx: 1600, vy: 0 }));
    // Landing recovery is grounded: a hit there is a new hitstun; in the air it is a new launch.
    const landing = updateCombatHits(
      slice(inMove(TWO_HIT, 5, [0]), stun('landing', LANDING_RECOVERY)),
      { inputs: NO_INPUT, frame: 30, fighters: FIGHTERS },
    );
    expect(types(landing.events)).toEqual(['hit P1', 'stun-start P2 hitstun', 'combo P1 1 60']);
    const falling = updateCombatHits(slice(inMove(TWO_HIT, 5, [0]), stun('air', 0)), {
      inputs: NO_INPUT,
      frame: 30,
      fighters: [FIGHTERS[0], AIRBORNE],
    });
    expect(types(falling.events)).toEqual(['hit P1', 'stun-start P2 air', 'combo P1 1 60']);
    expect(falling.slice[1].action).toEqual(stun('air', 0, { vx: 500, vy: 1000 }));
  });
});

/** Box `index` of hitbox range `range` of a fixture move. */
function at(move: Move, range: number, index: number) {
  const box = move.hitboxes[range]?.boxes[index];
  if (!box) throw new Error('no such box');
  return box;
}

describe('hitstop', () => {
  it('freezes both actions for exactly `hitstop` ticks; commands start nothing', () => {
    // After the hit tick H = 20 (jab, hitstop 3): frozen on ticks 21, 22, 23; tick 24 advances.
    const hit = updateCombatHits(slice(inMove(JAB, 3), NEUTRAL), {
      inputs: NO_INPUT,
      frame: 20,
      fighters: FIGHTERS,
    });
    let current = hit.slice;
    const table: [frame: number, hitstop: number, p0: number, p1: number, events: string[]][] = [];
    for (let frame = 21; frame <= 25; frame++) {
      // Both press a button on every tick: nothing may start while frozen or stunned.
      const result = tick(current, frame, [
        [0, 'kick'],
        [1, 'punch'],
      ]);
      current = result.slice;
      const [p0, p1] = actions(current);
      table.push([
        frame,
        current[0].hitstop,
        p0?.kind === 'move' ? p0.frame : -1,
        p1?.kind === 'stun' ? p1.frames : -1,
        types(result.events),
      ]);
      expect(current[1].hitstop).toBe(current[0].hitstop);
      if (frame <= 23) {
        // Frozen: only the hitstop counter differs from the state after the hit.
        expect(current.map((fighter) => ({ ...fighter, hitstop: 3 }))).toEqual(hit.slice);
      }
    }
    // [frame, remaining hitstop, jab frame, remaining hitstun, events]
    expect(table).toEqual([
      [21, 2, 3, 8, []],
      [22, 1, 3, 8, []],
      [23, 0, 3, 8, []],
      [24, 0, 4, 7, []],
      [25, 0, 5, 6, []],
    ]);
  });

  it('no phase acts during hitstop: no move ends, no landing, no hit', () => {
    // Player 0's jab is on its last frame, player 1 is in air stun on the ground and player 0's
    // hitbox would overlap on an unfrozen tick: all three wait.
    const frozen = slice(inMove(JAB, 8), stun('air', 0, { vx: 300, vy: 800 }), 1);
    expect(updateCombatActions(frozen, { frame: 5, fighters: FIGHTERS, commands: [] })).toEqual({
      slice: frozen,
      events: [],
    });
    expect(
      updateCombatLanding(frozen, { frame: 5, fighters: FIGHTERS, walls: [null, null] }),
    ).toEqual({
      slice: frozen,
      events: [],
    });
    const overlapping = slice(inMove(JAB, 4), NEUTRAL, 2);
    const counted = updateCombatHits(overlapping, {
      inputs: NO_INPUT,
      frame: 5,
      fighters: FIGHTERS,
    });
    expect(counted.events).toEqual([]);
    expect(counted.slice).toEqual(overlapping.map((fighter) => ({ ...fighter, hitstop: 1 })));
    // The frozen tick over, the next one does all three.
    const next = tick(tick(frozen, 5).slice, 6);
    expect(types(next.events)).toEqual(['move-end P1 completed', 'stun-start P2 landing']);
  });
});

describe('stun counters', () => {
  it('hitstun lasts exactly `frames` ticks; the tick after, the fighter is neutral and may act', () => {
    // Flick's hitstun is 3: stunned on ticks 10, 11, 12; neutral, and jabbing, on tick 13.
    let current = slice(NEUTRAL, stun('hitstun', 3, { vx: 400, vy: 0 }));
    const table: [frame: number, action: CombatAction | undefined, events: string[]][] = [];
    for (let frame = 10; frame <= 13; frame++) {
      const result = tick(current, frame, [[1, 'punch']]);
      current = result.slice;
      table.push([frame, current[1].action, types(result.events)]);
      expect(lockedFighters(current)[1]).toBe(true);
    }
    expect(table).toEqual([
      [10, stun('hitstun', 2), []], // the pending velocity went to movement on this tick
      [11, stun('hitstun', 1), []],
      [12, stun('hitstun', 0), []],
      [13, inMove(JAB, 0), ['stun-end P2', 'move-start P2']],
    ]);
    // Without a command the fighter is simply neutral, and unlocked.
    const idle = tick(slice(NEUTRAL, stun('hitstun', 0)), 13);
    expect(idle.slice[1].action).toEqual(NEUTRAL);
    expect(idle.events).toEqual([{ type: 'stun-end', frame: 13, player: 1 }]);
    expect(Object.isFrozen(idle.events[0])).toBe(true);
    expect(lockedFighters(idle.slice)).toEqual([false, false]);
  });

  it('air stun lasts until the fighter is grounded, then landing recovery runs its frames', () => {
    const falling = [FIGHTERS[0], AIRBORNE] as const;
    let current = slice(NEUTRAL, stun('air', 0, { vx: 300, vy: 800 }));
    for (let frame = 0; frame < 3; frame++) {
      const result = tick(current, frame, [[1, 'heavy']], falling);
      current = result.slice;
      expect(result.events).toEqual([]);
      expect(current[1].action).toEqual(stun('air', 0));
    }
    // Grounded at the end of tick 3: landing recovery starts on that tick.
    const landed = tick(current, 3, [[1, 'heavy']]);
    expect(landed.events).toEqual([{ type: 'stun-start', frame: 3, player: 1, kind: 'landing' }]);
    expect(landed.slice[1].action).toEqual(stun('landing', LANDING_RECOVERY));
    current = landed.slice;
    const table: string[][] = [];
    for (let frame = 4; frame <= 4 + LANDING_RECOVERY; frame++) {
      const result = tick(current, frame, [[1, 'heavy']]);
      current = result.slice;
      table.push(types(result.events));
    }
    expect(LANDING_RECOVERY).toBe(6);
    // Ticks 4..9 without control; tick 10 ends the stun and starts the two-hit.
    expect(table).toEqual([[], [], [], [], [], [], ['stun-end P2', 'move-start P2']]);
    expect(current[1].action).toEqual(inMove(TWO_HIT, 0));
  });

  it('a stunned fighter has the default hurtboxes of its stance and no hitboxes', () => {
    const neutral = combatBoxes(slice(NEUTRAL, NEUTRAL), [FIGHTERS[0], AIRBORNE]);
    for (const action of [stun('air', 0), stun('hitstun', 4)]) {
      expect(combatBoxes(slice(NEUTRAL, action), [FIGHTERS[0], AIRBORNE])).toEqual(neutral);
    }
    expect(neutral[1]).toEqual({
      hurtboxes: [{ x: 45_500, y: 5000, width: 4000, height: 8000 }],
      hitboxes: [],
    });
  });
});

describe('reactionMovement', () => {
  const NONE = { frozen: false, velocity: [null, null], pushed: [false, false] };

  it('asks nothing of movement without a reaction', () => {
    expect(reactionMovement(slice(NEUTRAL, NEUTRAL), FIGHTERS)).toEqual(NONE);
    expect(reactionMovement(slice(inMove(AIR_KICK, 3), inMove(JAB, 2)), FIGHTERS)).toEqual(NONE);
  });

  it('gives the pending velocity the direction the opponent faces, for either side', () => {
    const pending = stun('hitstun', 8, { vx: 1000, vy: 0 });
    // Player 1 is hit by player 0, who faces right: pushed right.
    expect(reactionMovement(slice(inMove(JAB, 3), pending), FIGHTERS)).toEqual({
      frozen: false,
      velocity: [null, { vx: 1000, vy: 0 }],
      pushed: [false, true],
    });
    // Player 0 is hit by player 1, who faces left: pushed left.
    expect(reactionMovement(slice(pending, inMove(JAB, 3)), FIGHTERS)).toEqual({
      frozen: false,
      velocity: [{ vx: -1000, vy: 0 }, null],
      pushed: [true, false],
    });
    // The sides swapped (player 0 on the right, facing left): the mirror image.
    const swapped = [standing(48_000, -1), standing(40_000, 1)] as const;
    expect(reactionMovement(slice(inMove(JAB, 3), pending), swapped).velocity).toEqual([
      null,
      { vx: -1000, vy: 0 },
    ]);
    // A trade pushes both away from each other.
    expect(reactionMovement(slice(pending, pending), FIGHTERS).velocity).toEqual([
      { vx: -1000, vy: 0 },
      { vx: 1000, vy: 0 },
    ]);
    // A launch keeps its vy; an air stun is not pushed against walls.
    const launched = stun('air', 0, { vx: 300, vy: 800 });
    expect(reactionMovement(slice(launched, NEUTRAL), [AIRBORNE, FIGHTERS[0]])).toEqual({
      frozen: false,
      velocity: [{ vx: 300, vy: 800 }, null],
      pushed: [false, false],
    });
  });

  it('is frozen during hitstop, when nothing is applied yet', () => {
    const pending = stun('hitstun', 8, { vx: 1000, vy: 0 });
    expect(reactionMovement(slice(inMove(JAB, 3), pending, 1), FIGHTERS)).toEqual({
      ...NONE,
      frozen: true,
    });
  });

  it('marks a fighter pushed on every tick its hitstun lasts, not on the tick it ends', () => {
    const pushedOn = (frames: number) =>
      reactionMovement(slice(NEUTRAL, stun('hitstun', frames)), FIGHTERS).pushed;
    expect(pushedOn(2)).toEqual([false, true]);
    expect(pushedOn(1)).toEqual([false, true]);
    expect(pushedOn(0)).toEqual([false, false]);
    expect(reactionMovement(slice(NEUTRAL, stun('landing', 3)), FIGHTERS).pushed).toEqual([
      false,
      false,
    ]);
  });
});
