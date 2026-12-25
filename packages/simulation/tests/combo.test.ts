// Combos through `step`: the chain and the two-hit as one combo each, a new combo after
// stun-end, scaling, the juggle limit through air and landing, exact event frame tables, mirror
// symmetry, determinism, restore and validation. The pure rules are in
// packages/combat/tests/combo.test.ts.
import type { FighterCombatData } from '@mortal-doctrine/combat';
import {
  CHAIN_COMBAT_DATA,
  CHAIN_COMMANDS,
  COMBAT_LAB_ARENA,
  COMBAT_SCENARIOS,
  combatChainScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  serializeState,
  simulationStateSchema,
  step,
  type InitialStateOptions,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import { sorted } from './sorted-events';

const { RIGHT, UP, A1 } = InputBit;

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

/** Every event but `command` and `wall-contact`, as `frame type P<n> detail`. */
const names = (ticks: readonly Tick[]) =>
  ticks.flatMap(({ events }) =>
    events.flatMap((event) => {
      if (event.type === 'command' || event.type === 'wall-contact') return [];
      if (event.type === 'hit' || event.type === 'block') {
        return [`${event.frame} ${event.type} P${event.attacker + 1} ${event.damage}`];
      }
      if (event.type === 'combo' || event.type === 'combo-end') {
        return [
          `${event.frame} ${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`,
        ];
      }
      if (event.type === 'throw') return [event.type];
      const detail =
        'reason' in event ? ` ${event.reason}` : 'kind' in event ? ` ${event.kind}` : '';
      if (!('player' in event)) throw new Error('free play has no match event');
      return [`${event.frame} ${event.type} P${event.player + 1}${detail}`];
    }),
  );
const tickAt = (ticks: readonly Tick[], index: number): Tick => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick;
};

const chainOptions = (data: FighterCombatData = CHAIN_COMBAT_DATA) =>
  ({
    commands: CHAIN_COMMANDS,
    combat: [data, data],
    arena: COMBAT_LAB_ARENA,
  }) satisfies InitialStateOptions;
const SCALED_CHAIN: FighterCombatData = { ...CHAIN_COMBAT_DATA, scaling: [100, 50, 10] };
const WIDTH = COMBAT_LAB_ARENA.width;

describe('the chain: light → heavy → special is one combo', () => {
  const ticks = trace(createInitialState(chainOptions()), combatChainScript, 240);

  it('counts 1, 2, 3 on the hit ticks, after their hit and stun-start, and ends after stun-end', () => {
    expect(tickAt(ticks, 33).events).toEqual([
      {
        type: 'hit',
        frame: 33,
        attacker: 0,
        defender: 1,
        move: 'light',
        damage: 30,
        contact: { x: 28_100, y: 9000 },
      },
      { type: 'stun-start', frame: 33, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 33, attacker: 0, defender: 1, hits: 1, damage: 30 },
    ]);
    expect(tickAt(ticks, 41).events.slice(-2)).toEqual([
      { type: 'stun-start', frame: 41, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 41, attacker: 0, defender: 1, hits: 2, damage: 100 },
    ]);
    expect(tickAt(ticks, 54).events.slice(-2)).toEqual([
      { type: 'stun-start', frame: 54, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 54, attacker: 0, defender: 1, hits: 3, damage: 220 },
    ]);
    expect(tickAt(ticks, 81).events).toEqual([
      { type: 'stun-end', frame: 81, player: 1 },
      { type: 'combo-end', frame: 81, attacker: 0, defender: 1, hits: 3, damage: 220 },
    ]);
  });

  it('holds the running totals in state while the defender is stunned, and none after', () => {
    const combo = (index: number) => tickAt(ticks, index).state.combat[0].combo;
    expect(combo(32)).toBeNull();
    expect(combo(33)).toEqual({ hits: 1, damage: 30, airHits: 0 });
    expect(combo(40)).toEqual({ hits: 1, damage: 30, airHits: 0 });
    expect(combo(41)).toEqual({ hits: 2, damage: 100, airHits: 0 });
    expect(combo(80)).toEqual({ hits: 3, damage: 220, airHits: 0 });
    expect(combo(81)).toBeNull();
    expect(ticks.every(({ state }) => state.combat[1].combo === null)).toBe(true);
  });

  it('a hit after stun-end starts a new combo at 1 (the second loop)', () => {
    const combos = names(ticks).filter((name) => name.includes('combo'));
    expect(combos).toEqual([
      '33 combo P1 1 30',
      '41 combo P1 2 100',
      '54 combo P1 3 220',
      '81 combo-end P1 3 220',
      '153 combo P1 1 30',
      '161 combo P1 2 100',
      '174 combo P1 3 220',
      '201 combo-end P1 3 220',
    ]);
  });
});

describe('the two-hit’s two groups', () => {
  it('are hits 1 and 2 of one combo', () => {
    const scenario = COMBAT_SCENARIOS.find((candidate) => candidate.id === 'two-hit-close');
    if (!scenario) throw new Error('no two-hit-close scenario');
    const ticks = trace(
      createInitialState({
        commands: FIXTURE_COMMANDS,
        combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
        arena: COMBAT_LAB_ARENA,
      }),
      scenario.inputs,
      80,
    );
    expect(names(ticks).filter((name) => /hit|combo|stun/.test(name))).toEqual([
      '32 hit P1 40',
      '32 stun-start P2 hitstun',
      '32 combo P1 1 40',
      '37 hit P1 60',
      '37 stun-start P2 hitstun',
      '37 combo P1 2 100',
      '54 stun-end P2',
      '54 combo-end P1 2 100',
    ]);
  });
});

describe('scaling through step', () => {
  it('scales hit.damage, health loss and the combo total; the second loop starts at 100 % again', () => {
    const ticks = trace(createInitialState(chainOptions(SCALED_CHAIN)), combatChainScript, 240);
    expect(names(ticks).filter((name) => /hit P|combo/.test(name))).toEqual([
      '33 hit P1 30',
      '33 combo P1 1 30',
      // 70 at 50 %, then 120 at 10 %.
      '41 hit P1 35',
      '41 combo P1 2 65',
      '54 hit P1 12',
      '54 combo P1 3 77',
      '81 combo-end P1 3 77',
      '153 hit P1 30',
      '153 combo P1 1 30',
      '161 hit P1 35',
      '161 combo P1 2 65',
      '174 hit P1 12',
      '174 combo P1 3 77',
      '201 combo-end P1 3 77',
    ]);
    expect(tickAt(ticks, 100).state.combat[1].health).toBe(1000 - 77);
    expect(tickAt(ticks, 239).state.combat[1].health).toBe(1000 - 2 * 77);
  });
});

describe('the juggle limit through step', () => {
  // Player 1 jumps on frame 0; player 0 jabs on 0 (an air hit on 3), walks in and jabs on 18
  // (active on 21 and 22 while player 1 falls), walks in again and jabs on 33 (active on 36, the
  // last frame of player 1's landing recovery).
  const juggle: InputProvider = (frame) => {
    const c = frame % 120;
    const walk = (c >= 12 && c <= 15) || (c >= 28 && c <= 32);
    return [c === 0 || c === 18 || c === 33 ? A1 : walk ? RIGHT : 0, c === 0 ? UP : 0];
  };
  const start = (attacker: FighterCombatData): SimulationState => {
    const initial = createInitialState({
      commands: FIXTURE_COMMANDS,
      combat: [attacker, FIXTURE_COMBAT_DATA],
    });
    const [p0, p1] = initial.fighters;
    return {
      ...initial,
      fighters: [
        { ...p0, x: 40_000, facing: 1 },
        { ...p1, x: 46_000, facing: -1 },
      ],
    };
  };
  const LIMITED: FighterCombatData = { ...FIXTURE_COMBAT_DATA, scaling: [100, 50], maxAirHits: 1 };

  it('the second air hit does not register; the hit in landing recovery does and continues', () => {
    const ticks = trace(start(LIMITED), juggle, 60);
    expect(names(ticks)).toEqual([
      '0 move-start P1',
      '0 jump P2',
      '3 hit P1 50',
      '3 stun-start P2 air',
      '3 combo P1 1 50',
      '12 move-end P1 completed',
      '18 move-start P1',
      // No hit on 21 or 22: no event, no damage, no hitstop, the group stays unconnected.
      '27 move-end P1 completed',
      '30 land P2',
      '30 stun-start P2 landing',
      '33 move-start P1',
      '36 hit P1 25',
      '36 stun-start P2 hitstun',
      '36 combo P1 2 75',
      '45 move-end P1 completed',
      '48 stun-end P2',
      '48 combo-end P1 2 75',
    ]);
    for (const index of [21, 22]) {
      const { state } = tickAt(ticks, index);
      expect(state.combat[0].action).toMatchObject({ move: 'jab', connected: [] });
      expect(state.combat[0].hitstop).toBe(0);
      expect(state.combat[1].health).toBe(950);
      expect(state.combat[0].combo).toEqual({ hits: 1, damage: 50, airHits: 1 });
    }
    expect(tickAt(ticks, 36).state.combat[0].combo).toEqual({ hits: 2, damage: 75, airHits: 1 });
  });

  it('with no limit set, the second air hit registers as before', () => {
    const ticks = trace(start(FIXTURE_COMBAT_DATA), juggle, 60);
    expect(names(ticks).slice(0, 10)).toEqual([
      '0 move-start P1',
      '0 jump P2',
      '3 hit P1 50',
      '3 stun-start P2 air',
      '3 combo P1 1 50',
      '12 move-end P1 completed',
      '18 move-start P1',
      '21 hit P1 50',
      '21 stun-start P2 air',
      '21 combo P1 2 100',
    ]);
    expect(tickAt(ticks, 21).state.combat[0].combo).toEqual({ hits: 2, damage: 100, airHits: 2 });
  });

  describe('mirror symmetry', () => {
    const swap = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
    /** Every intersection here has an even `l + r`: contact x → W − x (combat README). */
    const mirrorOf = (event: SimulationEvent, width: number): SimulationEvent => {
      if (event.type === 'hit' || event.type === 'block') {
        return {
          ...event,
          attacker: swap(event.attacker),
          defender: swap(event.defender),
          contact: { x: width - event.contact.x, y: event.contact.y },
        };
      }
      if (event.type === 'combo' || event.type === 'combo-end') {
        return { ...event, attacker: swap(event.attacker), defender: swap(event.defender) };
      }
      if (event.type === 'throw') {
        return { ...event, attacker: swap(event.attacker), defender: swap(event.defender) };
      }
      if (!('player' in event)) throw new Error('free play has no match event');
      return { ...mirrorEvent(event), player: swap(event.player) };
    };
    /** Player 1 with player 0's data and player 0 with player 1's, the arena mirrored. */
    const mirrored = (state: SimulationState, width: number): SimulationState => {
      const [p0, p1] = state.fighters;
      const [c0, c1] = state.combat;
      return {
        ...state,
        fighters: [mirrorFighter(p1, width), mirrorFighter(p0, width)],
        combat: [c1, c0],
      };
    };

    it.each([
      [
        'the scaled chain',
        createInitialState(chainOptions(SCALED_CHAIN)),
        combatChainScript,
        WIDTH,
      ],
      ['the juggle', start(LIMITED), juggle, 96_000],
    ] as const)('%s mirrors exactly', (_name, state, inputs, width) => {
      const swapped: InputProvider = (frame) => {
        const [i0, i1] = mirrorInputs(inputs(frame));
        return [i1, i0];
      };
      const ticks = trace(state, inputs, 240);
      const other = trace(mirrored(state, width), swapped, 240);
      expect(ticks.filter(({ state: s }) => s.combat[0].combo !== null).length).toBeGreaterThan(0);
      ticks.forEach((tick, i) => {
        const [f0, f1] = tick.state.fighters;
        const [c0, c1] = tick.state.combat;
        const mirror = tickAt(other, i);
        expect(mirror.state.fighters, `tick ${i}`).toEqual([
          mirrorFighter(f1, width),
          mirrorFighter(f0, width),
        ]);
        expect(mirror.state.combat, `tick ${i}`).toEqual([c1, c0]);
        expect(sorted(mirror.events), `tick ${i}`).toEqual(
          sorted(tick.events.map((event) => mirrorOf(event, width))),
        );
      });
    });
  });

  describe('determinism and restore', () => {
    it('two 3,600-frame runs of the scaled chain are identical and combo in every loop', () => {
      const a = trace(createInitialState(chainOptions(SCALED_CHAIN)), combatChainScript, 3600);
      const b = trace(createInitialState(chainOptions(SCALED_CHAIN)), combatChainScript, 3600);
      expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
      expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
        JSON.stringify(b.flatMap((t) => t.events)),
      );
      expect(names(a).filter((name) => name.endsWith('combo-end P1 3 77'))).toHaveLength(30);
    });

    it.each([
      [
        'the scaled chain at hits 2',
        () => createInitialState(chainOptions(SCALED_CHAIN)),
        combatChainScript,
        2,
      ],
      ['the juggle at hits 1, airHits 1', () => start(LIMITED), juggle, 1],
    ] as const)(
      'restoring mid-combo (%s) continues exactly as the uninterrupted run',
      (_name, initial, script, hits) => {
        const uninterrupted = trace(initial(), script, 240);
        const index = uninterrupted.findIndex(
          ({ state }) => state.combat[0].combo?.hits === hits && state.combat[0].hitstop === 0,
        );
        expect(index).toBeGreaterThan(0);
        const middle = tickAt(uninterrupted, index).state;
        const restored = simulationStateSchema.parse(JSON.parse(JSON.stringify(middle)));
        expect(restored).toEqual(middle);
        const rest = trace(restored, script, 240 - index - 1);
        expect(rest.map((t) => serializeState(t.state))).toEqual(
          uninterrupted.slice(index + 1).map((t) => serializeState(t.state)),
        );
        expect(rest.map((t) => t.events)).toEqual(
          uninterrupted.slice(index + 1).map((t) => t.events),
        );
        expect(names(rest).some((name) => name.includes('combo-end'))).toBe(true);
      },
    );
  });
});

describe('refillOnComboEnd: health returns when a combo against the fighter ends', () => {
  const REFILL: FighterCombatData = { ...CHAIN_COMBAT_DATA, refillOnComboEnd: true };
  const health = (ticks: readonly Tick[], index: number) =>
    tickAt(ticks, index).state.combat[1].health;

  it('the chain: 780 until the combo-end tick (81), 1000 after it; unchanged without the flag', () => {
    const ticks = trace(createInitialState(chainOptions(REFILL)), combatChainScript, 240);
    expect(health(ticks, 54)).toBe(780);
    expect(health(ticks, 80)).toBe(780);
    expect(names([tickAt(ticks, 81)])).toContain('81 combo-end P1 3 220');
    expect(health(ticks, 81)).toBe(1000);
    // The second loop's first hit lands on a full bar.
    expect(health(ticks, 153)).toBe(970);
    // Same events as without the flag; there the health only falls.
    const plain = trace(createInitialState(chainOptions()), combatChainScript, 240);
    expect(ticks.map((tick) => tick.events)).toEqual(plain.map((tick) => tick.events));
    expect(health(plain, 81)).toBe(780);
    expect(health(plain, 239)).toBe(560);
  });

  // Player 1 guards the first loop's light on the tick it connects (back is RIGHT).
  const guarded: InputProvider = (frame) => [combatChainScript(frame)[0], frame === 33 ? RIGHT : 0];

  it('chip from a block stays until the next combo against the fighter ends', () => {
    const ticks = trace(createInitialState(chainOptions(REFILL)), guarded, 240);
    expect(names([tickAt(ticks, 33)])[0]).toMatch(/^33 block P1 /);
    const chipped = health(ticks, 33);
    expect(chipped).toBeLessThan(1000);
    const end = ticks.findIndex(({ events }) => events.some((event) => event.type === 'combo-end'));
    expect(end).toBeGreaterThan(33);
    // The blockstun's own end refilled nothing.
    for (let index = 33; index < end; index++)
      expect(health(ticks, index)).toBeLessThanOrEqual(chipped);
    expect(health(ticks, end)).toBe(1000);
  });

  it('round-trips its schema and replays identically, also after a restore mid-combo', () => {
    const run = () => trace(createInitialState(chainOptions(REFILL)), combatChainScript, 240);
    const first = run();
    expect(run().map((tick) => serializeState(tick.state))).toEqual(
      first.map((tick) => serializeState(tick.state)),
    );
    const middle = tickAt(first, 60).state;
    const restored = simulationStateSchema.parse(JSON.parse(JSON.stringify(middle)));
    expect(restored).toEqual(middle);
    expect(restored.combat[1].data.refillOnComboEnd).toBe(true);
    const rest = trace(restored, combatChainScript, 240 - 61);
    expect(rest.map((tick) => serializeState(tick.state))).toEqual(
      first.slice(61).map((tick) => serializeState(tick.state)),
    );
    expect(rest.map((tick) => tick.events)).toEqual(first.slice(61).map((tick) => tick.events));
  });
});

describe('validation', () => {
  it('createInitialState rejects bad combo data, naming the path', () => {
    const create = (change: object) => () =>
      createInitialState({ ...chainOptions({ ...CHAIN_COMBAT_DATA, ...change }) });
    expect(create({ scaling: [] })).toThrow(/scaling/);
    expect(create({ scaling: [101] })).toThrow(/scaling/);
    expect(create({ maxAirHits: 0 })).toThrow(/maxAirHits/);
    expect(createInitialState(chainOptions(SCALED_CHAIN)).combat[0].combo).toBeNull();
  });

  it('the state schema rejects a combo while the opponent is neutral', () => {
    const state = createInitialState(chainOptions());
    const [p0, p1] = state.combat;
    const bad = { ...state, combat: [{ ...p0, combo: { hits: 1, damage: 30, airHits: 0 } }, p1] };
    expect(simulationStateSchema.safeParse(bad).success).toBe(false);
  });
});
