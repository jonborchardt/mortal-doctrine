// Blocking through `step`: the blockstun frame table, measured block advantage, a blocked
// multi-hit move, block pushback mid-screen and in the corner, mirror symmetry, determinism,
// restore mid-blockstun and validation. The pure guard rules are in
// packages/combat/tests/blocking.test.ts.
import { moveFrames, type Move } from '@mortal-doctrine/combat';
import {
  combatBlockScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  FLICK,
  JAB,
  SWEEP,
  TWO_HIT,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';
import { sorted } from './sorted-events';

const { RIGHT, DOWN, A1, A2, A3 } = InputBit;
/** Player 1 starts on the right: back is RIGHT. */
const STAND_GUARD = RIGHT;
const CROUCH_GUARD = RIGHT | DOWN;

const OPTIONS = {
  commands: FIXTURE_COMMANDS,
  combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
} satisfies InitialStateOptions;
const WIDTH = 96_000;
/** Standing and crouching pushboxes are 6000 wide: the walls hold x in 3000..93000. */
const LEFT_WALL = 3000;
const RIGHT_WALL = WIDTH - 3000;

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

/** The initial state with the fighters moved to `x0` and `x1`, facing each other. */
function at(x0: number, x1: number): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [p0, p1] = initial.fighters;
  const facing = x0 < x1 ? 1 : -1;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0, facing },
      { ...p1, x: x1, facing: facing === 1 ? -1 : 1 },
    ],
  };
}

/** Player 0 presses `button` on frame 0; player 1 holds `guard`. */
const attack =
  (button: number, guard: number): InputProvider =>
  (frame) => [frame === 0 ? button : 0, guard];
/** Player 0 crouches on frame 0 and sweeps on frame 1; player 1 holds `guard`. */
const sweepAttack =
  (guard: number): InputProvider =>
  (frame) => [frame === 1 ? DOWN | A1 : frame < 20 ? DOWN : 0, guard];

const ofType = <T extends SimulationEvent['type']>(events: readonly SimulationEvent[], type: T) =>
  events.filter((event): event is Extract<SimulationEvent, { type: T }> => event.type === type);
const names = (events: readonly SimulationEvent[]) =>
  events.flatMap((event) => {
    if (event.type === 'command') return [];
    if (event.type === 'hit' || event.type === 'block') {
      return [`${event.type} P${event.attacker + 1}>P${event.defender + 1}`];
    }
    if (event.type === 'combo' || event.type === 'combo-end') {
      return [`${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`];
    }
    if (event.type === 'throw') return [event.type];
    const detail = 'reason' in event ? ` ${event.reason}` : 'kind' in event ? ` ${event.kind}` : '';
    if (!('player' in event)) throw new Error('free play has no match event');
    return [`${event.type} P${event.player + 1}${detail}`];
  });
const action = (state: SimulationState, player: 0 | 1) => {
  const current = state.combat[player].action;
  if (current.kind === 'neutral') return 'neutral';
  if (current.kind === 'move') return `${current.move} ${current.frame}`;
  if (current.kind === 'throw') return `throw ${current.move} ${current.frame}`;
  return current.stun === 'air' ? 'air' : `${current.stun} ${current.frames}`;
};
const stateAt = (ticks: readonly Tick[], index: number): SimulationState => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick.state;
};

describe('blockstun', () => {
  it('lasts exactly `blockstun` unfrozen ticks: stun-end on tick U + blockstun', () => {
    // The jab (hitstop 3, blockstun 4, block pushback 800, chip 5) against player 1 pinned at
    // the right wall holding back: blocked on tick H = 3, frozen 4..6, U = 7, stun-end on 11.
    const ticks = trace(at(RIGHT_WALL - 6000, RIGHT_WALL), attack(A1, STAND_GUARD), 13);
    const table = ticks.map(({ state, events }, tick) => [
      tick,
      state.combat[0].hitstop,
      action(state, 0),
      action(state, 1),
      state.fighters[0].x,
      state.combat[1].health,
      names(events).join(', '),
    ]);
    expect(table.slice(2)).toEqual([
      [2, 0, 'jab 2', 'neutral', 87_000, 1000, ''],
      [3, 3, 'jab 3', 'blockstun 4', 87_000, 995, 'block P1>P2, stun-start P2 blockstun'],
      [4, 2, 'jab 3', 'blockstun 4', 87_000, 995, ''],
      [5, 1, 'jab 3', 'blockstun 4', 87_000, 995, ''],
      [6, 0, 'jab 3', 'blockstun 4', 87_000, 995, ''],
      // U: the defender is pinned, so the attacker takes the block pushback: 800, then 400.
      [7, 0, 'jab 4', 'blockstun 3', 86_200, 995, ''],
      [8, 0, 'jab 5', 'blockstun 2', 85_800, 995, ''],
      [9, 0, 'jab 6', 'blockstun 1', 85_800, 995, ''],
      [10, 0, 'jab 7', 'blockstun 0', 85_800, 995, ''],
      [11, 0, 'jab 8', 'neutral', 85_800, 995, 'stun-end P2'],
      [12, 0, 'neutral', 'neutral', 85_800, 995, 'move-end P1 completed'],
    ]);
    expect(ticks[3]?.events).toContainEqual({
      type: 'block',
      frame: 3,
      attacker: 0,
      defender: 1,
      move: 'jab',
      damage: 5,
      // Hitbox x 90000..95000 against hurtbox x 90000..95000; y 8000..10000.
      contact: { x: 92_500, y: 9000 },
    });
    expect(
      ofType(
        ticks.flatMap((tick) => tick.events),
        'hit',
      ),
    ).toEqual([]);
  });

  /**
   * Measured from the events: the tick the defender can act again (`stun-end`) minus the tick
   * the attacker can (`move-end`).
   */
  const measure = (ticks: readonly Tick[]) => {
    const events = ticks.flatMap((tick) => tick.events);
    const attackerFree = ofType(events, 'move-end').at(-1);
    const defenderFree = ofType(events, 'stun-end').at(-1);
    if (attackerFree?.player !== 0 || attackerFree.reason !== 'completed') throw new Error('p0');
    if (defenderFree?.player !== 1) throw new Error('p1');
    expect(ofType(events, 'hit')).toEqual([]);
    expect(ofType(events, 'block').length).toBeGreaterThan(0);
    return defenderFree.frame - attackerFree.frame;
  };
  /** `blockstun − (T − 1 − k)` from the move data, for the block of range `range` on frame `k`. */
  const formula = (move: Move, range: number, k: number) => {
    const blockstun = move.hitboxes[range]?.boxes[0]?.blockstun ?? Number.NaN;
    return blockstun - (moveFrames(move) - 1 - k);
  };

  it.each([
    // [move, the range blocked last, its move frame k, block advantage, start, inputs]
    ['jab', JAB, 0, 3, -1, at(RIGHT_WALL - 6000, RIGHT_WALL), attack(A1, STAND_GUARD)], // 4 − (9 − 1 − 3)
    ['flick', FLICK, 0, 0, -2, at(40_000, 46_000), attack(A2, CROUCH_GUARD)], // 2 − (5 − 1 − 0)
    ['two-hit', TWO_HIT, 1, 5, 2, at(RIGHT_WALL - 6000, RIGHT_WALL), attack(A3, STAND_GUARD)], // 6 − 4
    ['sweep', SWEEP, 0, 5, -4, at(40_000, 46_000), sweepAttack(CROUCH_GUARD)], // 6 − (16 − 1 − 5)
  ] as const)(
    '%s on block → advantage blockstun − (T − 1 − k)',
    (_id, move, range, k, expected, start, inputs) => {
      expect(measure(trace(start, inputs, 50))).toBe(expected);
      expect(formula(move, range, k)).toBe(expected);
    },
  );
});

describe('a blocked multi-hit move', () => {
  it('holding back through the two-hit blocks both groups; the second lands in blockstun', () => {
    // Pinned at the right wall: group 0 is blocked on tick 2 (hitstop 2, blockstun 4), the
    // defender is in blockstun on ticks 5..8, and group 1 arrives on tick 7.
    const ticks = trace(at(RIGHT_WALL - 6000, RIGHT_WALL), attack(A3, STAND_GUARD), 30);
    const events = ticks.flatMap((tick, frame) => names(tick.events).map((n) => `${frame} ${n}`));
    expect(events).toEqual([
      '0 move-start P1',
      '2 block P1>P2',
      '2 stun-start P2 blockstun',
      '7 block P1>P2',
      '7 stun-start P2 blockstun',
      // Group 1: hitstop 4 (ticks 8..11), U = 12, blockstun 6: stun-end on 18.
      // The move's 10 frames plus 2 + 4 frozen ticks.
      '16 move-end P1 completed',
      '18 stun-end P2',
    ]);
    expect(action(stateAt(ticks, 6), 1)).toBe('blockstun 2');
    expect(ticks.at(-1)?.state.combat[1].health).toBe(1000 - 4 - 6);
  });
});

describe('block pushback', () => {
  /** Both x displacements after the attack, at rest, and the block count. */
  const displacement = (x0: number, x1: number, inputs: InputProvider) => {
    const ticks = trace(at(x0, x1), inputs, 50);
    const end = stateAt(ticks, 49);
    expect(end.fighters.map((fighter) => fighter.vx)).toEqual([0, 0]);
    expect(end.combat.map((fighter) => fighter.action.kind)).toEqual(['neutral', 'neutral']);
    const events = ticks.flatMap((t) => t.events);
    expect(ofType(events, 'hit')).toEqual([]);
    expect(ofType(events, 'block').length).toBeGreaterThan(0);
    return [end.fighters[0].x - x0, end.fighters[1].x - x1];
  };

  // Crouching guard, so the defender never walks; ground friction 400.
  it.each([
    ['flick, block pushback 300: 300', attack(A2, CROUCH_GUARD), 300],
    ['sweep, block pushback 1000: 1000 + 600 + 200', sweepAttack(CROUCH_GUARD), 1800],
    // Group 0 passes over a crouching fighter; group 1: 1200 + 800 + 400.
    ['two-hit, block pushback 1200: 1200 + 800 + 400', attack(A3, CROUCH_GUARD), 2400],
  ])('mid-screen: %s moves the defender only', (_name, inputs, distance) => {
    expect(displacement(40_000, 46_000, inputs)).toEqual([0, distance]);
  });

  it('corner: the wall’s share moves the attacker, under the M2.03 rule', () => {
    // Pinned: the attacker takes all of the jab's 800 + 400.
    expect(displacement(RIGHT_WALL - 6000, RIGHT_WALL, attack(A1, STAND_GUARD))).toEqual([
      -1200, 0,
    ]);
    // The sweep against a crouching defender 500 from the wall: 500 / 500 on the first step,
    // then 600 + 200 to the attacker.
    expect(displacement(RIGHT_WALL - 6500, RIGHT_WALL - 500, sweepAttack(CROUCH_GUARD))).toEqual([
      -1300, 500,
    ]);
  });
});

describe('mirror symmetry', () => {
  const mirrorState = (state: SimulationState): SimulationState => {
    const [p0, p1] = state.fighters;
    return { ...state, fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)] };
  };
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  /** Every fixture intersection here has an even `l + r`: contact x → W − x (combat README). */
  const mirrorOf = (event: SimulationEvent): SimulationEvent => {
    if (event.type === 'hit' || event.type === 'block') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
        contact: { x: WIDTH - event.contact.x, y: event.contact.y },
      };
    }
    if (event.type === 'combo' || event.type === 'combo-end') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (event.type === 'throw') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (!('player' in event)) throw new Error('free play has no match event');
    return { ...mirrorEvent(event), player: swapPlayer(event.player) };
  };

  const CASES: [name: string, state: SimulationState, inputs: InputProvider, ticks: number][] = [
    [
      'a standing block at the right wall',
      at(RIGHT_WALL - 6000, RIGHT_WALL),
      attack(A1, RIGHT),
      20,
    ],
    ['a crouching block mid-screen', at(40_000, 46_000), sweepAttack(CROUCH_GUARD), 30],
    ['the two-hit blocked twice', at(RIGHT_WALL - 6000, RIGHT_WALL), attack(A3, RIGHT), 30],
    [
      'a crouching block 500 from the wall',
      at(RIGHT_WALL - 6500, RIGHT_WALL - 500),
      sweepAttack(CROUCH_GUARD),
      30,
    ],
    ['the block script', createInitialState(OPTIONS), combatBlockScript, 720],
  ];

  it.each(CASES)('%s mirrors exactly', (_name, state, inputs, count) => {
    const swapped: InputProvider = (frame) => {
      const [p0, p1] = mirrorInputs(inputs(frame));
      return [p1, p0];
    };
    const ticks = trace(state, inputs, count);
    const mirrored = trace(mirrorState(state), swapped, count);
    expect(
      ofType(
        ticks.flatMap((t) => t.events),
        'block',
      ).length,
    ).toBeGreaterThan(0);
    ticks.forEach((tick, i) => {
      const other = mirrored[i] as Tick;
      const [f0, f1] = tick.state.fighters;
      const [c0, c1] = tick.state.combat;
      expect(other.state.fighters, `tick ${i}`).toEqual([
        mirrorFighter(f1, WIDTH),
        mirrorFighter(f0, WIDTH),
      ]);
      expect(other.state.combat, `tick ${i}`).toEqual([c1, c0]);
      expect(sorted(other.events), `tick ${i}`).toEqual(sorted(tick.events.map(mirrorOf)));
    });
  });
});

describe('determinism and restore', () => {
  const FRAMES = 3600;

  it('two runs of the block script are byte-identical and contain blocks of both guards and hits', () => {
    const a = trace(createInitialState(OPTIONS), combatBlockScript, FRAMES);
    const b = trace(createInitialState(OPTIONS), combatBlockScript, FRAMES);
    expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
    expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
      JSON.stringify(b.flatMap((t) => t.events)),
    );
    // Not vacuous: blocks while standing and crouching, chip, and hits.
    const blocked = a.filter((tick) => tick.events.some((event) => event.type === 'block'));
    const crouching = blocked.map((tick) => tick.state.fighters[1].crouching);
    expect(new Set(crouching)).toEqual(new Set([true, false]));
    const events = a.flatMap((t) => t.events);
    expect(ofType(events, 'block').some((event) => event.damage > 0)).toBe(true);
    expect(ofType(events, 'hit').length).toBeGreaterThan(0);
    for (const tick of a.filter((_, i) => i % 97 === 0)) {
      expect(deserializeState(serializeState(tick.state))).toEqual(tick.state);
    }
  });

  it.each([
    [
      'mid-blockstun, with the block pushback still to slide',
      ({ combat, fighters }: SimulationState) =>
        combat[0].hitstop === 0 &&
        combat[1].action.kind === 'stun' &&
        combat[1].action.stun === 'blockstun' &&
        fighters[1].vx !== 0,
    ],
    [
      'in the hitstop of a block',
      ({ combat }: SimulationState) =>
        combat[0].hitstop === 1 &&
        combat[1].action.kind === 'stun' &&
        combat[1].action.stun === 'blockstun',
    ],
  ])('restoring %s continues exactly as the uninterrupted run', (_name, when) => {
    const uninterrupted = trace(createInitialState(OPTIONS), combatBlockScript, 720);
    const index = uninterrupted.findIndex((tick) => when(tick.state));
    expect(index).toBeGreaterThan(0);
    const middle = stateAt(uninterrupted, index);
    const restored = deserializeState(serializeState(middle));
    expect(restored).toEqual(middle);
    const rest = trace(restored, combatBlockScript, 720 - index - 1);
    expect(rest.map((t) => serializeState(t.state))).toEqual(
      uninterrupted.slice(index + 1).map((t) => serializeState(t.state)),
    );
    expect(rest.map((t) => t.events)).toEqual(uninterrupted.slice(index + 1).map((t) => t.events));
  });
});

describe('validation', () => {
  /** `createInitialState` with `field` of player 1's first flick hitbox set to `value`. */
  const withField = (field: string, value: unknown) => () =>
    createInitialState({
      ...OPTIONS,
      combat: [
        FIXTURE_COMBAT_DATA,
        {
          ...FIXTURE_COMBAT_DATA,
          moves: [
            {
              ...FLICK,
              hitboxes: FLICK.hitboxes.map((range) => ({
                ...range,
                boxes: range.boxes.map((box) => ({ ...box, [field]: value })),
              })),
            },
          ],
        },
      ],
    });

  it('rejects a bad level and negative block fields, naming the path', () => {
    const path = 'state.combat.1.data.moves.0.hitboxes.0.boxes.0';
    expect(withField('level', 'overhead')).toThrow(`${path}.level`);
    for (const field of ['blockstun', 'blockPushback', 'chip']) {
      expect(withField(field, -1)).toThrow(`${path}.${field}`);
    }
    expect(withField('chip', 0)).not.toThrow();
  });

  it('a stored blockstun round-trips; an unknown stun kind is rejected', () => {
    const ticks = trace(at(LEFT_WALL + 20_000, LEFT_WALL + 26_000), attack(A2, CROUCH_GUARD), 2);
    const blocked = stateAt(ticks, 0);
    expect(blocked.combat[1].action).toEqual({
      kind: 'stun',
      stun: 'blockstun',
      frames: 2,
      velocity: { vx: 300, vy: 0 },
    });
    expect(deserializeState(serializeState(blocked))).toEqual(blocked);
    const json = JSON.parse(serializeState(blocked)) as {
      state: { combat: { action: Record<string, unknown> }[] };
    };
    const p1 = json.state.combat[1];
    if (p1) p1.action = { ...p1.action, stun: 'guard' };
    expect(() => deserializeState(JSON.stringify(json))).toThrow('state.combat.1.action.stun');
  });
});
