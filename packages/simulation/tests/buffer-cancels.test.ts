// Input buffering and cancels through `step`: the buffer boundary in recovery, hitstun,
// blockstun and landing recovery, single use and ageing, the light → heavy → special chain as a
// true combo, a command during hitstop, a cancel on block, mirror symmetry, determinism, restore
// and validation. The pure rules and the window/condition tables are in
// packages/combat/tests/buffer.test.ts and cancels.test.ts.
import type { FighterCombatData } from '@mortal-doctrine/combat';
import {
  CHAIN_COMBAT_DATA,
  CHAIN_COMMANDS,
  CHAIN_LIGHT,
  COMBAT_LAB_ARENA,
  combatChainScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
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

const { RIGHT, UP, DOWN, A1, A2, A3 } = InputBit;
/** Default arena: standing pushboxes are 6000 wide, so the right wall holds x at 93000. */
const RIGHT_WALL = 96_000 - 3000;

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

/** `initial` with the fighters moved to `x0` and `x1`, facing each other. */
function at(initial: SimulationState, x0: number, x1: number): SimulationState {
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0, facing: 1 },
      { ...p1, x: x1, facing: -1 },
    ],
  };
}

const names = (events: readonly SimulationEvent[]) =>
  events.flatMap((event) => {
    if (event.type === 'command' || event.type === 'wall-contact') return [];
    if (event.type === 'hit' || event.type === 'block') {
      return [`${event.frame} ${event.type} P${event.attacker + 1} ${event.move}`];
    }
    if (event.type === 'combo' || event.type === 'combo-end') {
      return [`${event.frame} ${event.type} P${event.attacker + 1} ${event.hits} ${event.damage}`];
    }
    if (event.type === 'throw') return [event.type];
    const detail = [
      'move' in event ? event.move : '',
      'reason' in event ? event.reason : '',
      'kind' in event ? event.kind : '',
    ].filter(Boolean);
    if (!('player' in event)) throw new Error('free play has no match event');
    return [[event.frame, event.type, `P${event.player + 1}`, ...detail].join(' ')];
  });
const allNames = (ticks: readonly Tick[]) => ticks.flatMap((tick) => names(tick.events));
const action = (state: SimulationState, player: 0 | 1) => {
  const current = state.combat[player].action;
  if (current.kind === 'neutral') return 'neutral';
  if (current.kind === 'move') return `${current.move} ${current.frame}`;
  if (current.kind === 'throw') return `throw ${current.move} ${current.frame}`;
  return current.stun === 'air' ? 'air' : `${current.stun} ${current.frames}`;
};
const buffer = (state: SimulationState, player: 0 | 1) =>
  state.combat[player].buffered.map((entry) => `${entry.command} ${entry.frames}`).join();
const stateAt = (ticks: readonly Tick[], index: number): SimulationState => {
  const tick = ticks[index];
  if (!tick) throw new Error(`no tick ${index}`);
  return tick.state;
};
/** `base` with `bits` added to `player`'s frame on tick `tick`. */
const pressing =
  (base: InputProvider, player: 0 | 1, tick: number, bits: number): InputProvider =>
  (frame) => {
    const inputs = base(frame);
    if (frame !== tick) return inputs;
    return player === 0 ? [inputs[0] | bits, inputs[1]] : [inputs[0], inputs[1] | bits];
  };

describe('the buffer boundary', () => {
  /** The M2.01 to M2.04 fixtures with a buffer of `frames`. */
  const fixture = (frames: number): SimulationState => {
    const data: FighterCombatData = { ...FIXTURE_COMBAT_DATA, buffer: frames };
    return createInitialState({ commands: FIXTURE_COMMANDS, combat: [data, data] });
  };
  const jabOnZero =
    (p1: (frame: number) => number): InputProvider =>
    (frame) => [frame === 0 ? A1 : 0, p1(frame)];

  // [what the fighter is in, the fighter, the first tick A it can act on, positions, script].
  // The frame tables these ticks come from are in the combat README (D2, D9, D10).
  const CASES: [string, 0 | 1, number, [number, number], InputProvider][] = [
    // The jab (9 frames) whiffs: player 0 is free on tick 9.
    ['recovery', 0, 9, [20_000, 60_000], jabOnZero(() => 0)],
    // The jab hits on tick 3, hitstop 3, hitstun 8: player 1 is free on tick 15.
    ['hitstun', 1, 15, [40_000, 48_000], jabOnZero(() => 0)],
    // Blocked at the wall: blockstun 4, player 1 is free on tick 11.
    ['blockstun', 1, 11, [RIGHT_WALL - 6000, RIGHT_WALL], jabOnZero(() => RIGHT)],
    // Player 1 jumps on tick 0, is hit in the air, lands on tick 30 and is free on tick 37.
    ['landing recovery', 1, 37, [40_000, 48_000], jabOnZero((frame) => (frame === 0 ? UP : 0))],
  ];

  it.each(CASES)(
    '%s: a command on tick A − B starts its move on tick A; on A − B − 1 it starts nothing',
    (_name, player, A, [x0, x1], script) => {
      const starts = (frames: number, tick: number) =>
        allNames(trace(at(fixture(frames), x0, x1), pressing(script, player, tick, A2), 60))
          .filter((name) => name.includes(`move-start P${player + 1}`))
          .filter((name) => !name.startsWith('0 '));
      // The first tick the fighter can act on, measured: its move or stun ends there.
      const baseline = allNames(trace(at(fixture(0), x0, x1), script, 60));
      expect(baseline).toContain(
        player === 0 ? `${A} move-end P1 jab completed` : `${A} stun-end P2`,
      );
      const table = [0, 1, 3].map((frames) => [
        frames,
        starts(frames, A - frames),
        starts(frames, A - frames - 1),
      ]);
      const start = `${A} move-start P${player + 1} flick`;
      // B | pressed on A − B | pressed on A − B − 1
      expect(table).toEqual([
        [0, [start], []],
        [1, [start], []],
        [3, [start], []],
      ]);
    },
  );

  it('with buffer 0 nothing is ever buffered', () => {
    const mash: InputProvider = (frame) => [frame % 2 ? A1 : A2, frame % 3 ? A3 : A1];
    const ticks = trace(at(fixture(0), 40_000, 48_000), mash, 240);
    expect(ticks.every(({ state }) => state.combat.every((f) => f.buffered.length === 0))).toBe(
      true,
    );
    expect(ticks.some((tick) => tick.events.some((event) => event.type === 'hit'))).toBe(true);
  });

  // Player 1 in the jab's hitstun on ticks 7..14 (free on 15), buffer 3.
  const stunned = (...presses: number[]) =>
    trace(
      at(fixture(3), 40_000, 48_000),
      presses.reduce(
        (script, tick) => pressing(script, 1, tick, A2),
        jabOnZero(() => 0),
      ),
      80,
    );

  it('an unused entry counts B..1 and is gone; pressing again resets it to B', () => {
    const frames = (ticks: readonly Tick[]) =>
      ticks.slice(8, 15).map(({ state }) => buffer(state, 1));
    const once = stunned(8);
    expect(frames(once)).toEqual(['kick 3', 'kick 2', 'kick 1', '', '', '', '']);
    expect(allNames(once).filter((name) => name.includes('move-start P2'))).toEqual([]);
    expect(frames(stunned(8, 10))).toEqual([
      'kick 3',
      'kick 2',
      'kick 3',
      'kick 2',
      'kick 1',
      '',
      '',
    ]);
  });

  it('a buffered command starts exactly one move', () => {
    const ticks = stunned(13);
    expect(allNames(ticks).filter((name) => name.includes('P2'))).toEqual([
      '3 stun-start P2 hitstun',
      '15 stun-end P2',
      '15 move-start P2 flick',
      '20 move-end P2 flick completed',
    ]);
    expect(buffer(stateAt(ticks, 14), 1)).toBe('kick 2');
    expect(buffer(stateAt(ticks, 15), 1)).toBe('');
  });
});

const CHAIN_OPTIONS = {
  commands: CHAIN_COMMANDS,
  combat: [CHAIN_COMBAT_DATA, CHAIN_COMBAT_DATA],
  arena: COMBAT_LAB_ARENA,
} satisfies InitialStateOptions;
const WIDTH = COMBAT_LAB_ARENA.width;

describe('the chain: light → heavy → special', () => {
  const ticks = trace(createInitialState(CHAIN_OPTIONS), combatChainScript, 100);
  const events = ticks.flatMap((tick) => tick.events);

  it('is three hits, two cancels and one completed move', () => {
    expect(allNames(ticks)).toEqual([
      '30 move-start P1 light',
      '33 hit P1 light',
      '33 stun-start P2 hitstun',
      '33 combo P1 1 30',
      // The heavy was pressed on tick 34, in the light's hitstop, and waited in the buffer.
      '37 move-end P1 light cancelled',
      '37 move-start P1 heavy',
      '41 hit P1 heavy',
      '41 stun-start P2 hitstun',
      '41 combo P1 2 100',
      // The special's motion ends on tick 48, inside the heavy's window.
      '48 move-end P1 heavy cancelled',
      '48 move-start P1 special',
      '54 hit P1 special',
      '54 stun-start P2 hitstun',
      '54 combo P1 3 220',
      '81 stun-end P2',
      '81 combo-end P1 3 220',
      '83 move-end P1 special completed',
    ]);
    expect(events.filter((event) => event.type === 'hit')).toHaveLength(3);
    expect(events.filter((event) => event.type === 'block')).toEqual([]);
    expect(stateAt(ticks, 99).combat[1].health).toBe(1000 - 30 - 70 - 120);
  });

  it('is a true combo: player 2 is stunned on every tick from the first hit to the last', () => {
    const between = ticks.slice(33, 55);
    expect(between.every(({ state }) => state.combat[1].action.kind === 'stun')).toBe(true);
    expect(between.flatMap((tick) => tick.events).some((e) => e.type === 'stun-end')).toBe(false);
  });

  it('frame table of the first cancel: buffered in hitstop, out on the first unfrozen tick', () => {
    const table = ticks
      .slice(32, 39)
      .map(({ state }, i) => [
        i + 32,
        state.combat[0].hitstop,
        action(state, 0),
        buffer(state, 0),
        action(state, 1),
      ]);
    expect(table).toEqual([
      [32, 0, 'light 2', '', 'neutral'],
      [33, 3, 'light 3', '', 'hitstun 12'],
      [34, 2, 'light 3', 'heavy 5', 'hitstun 12'],
      [35, 1, 'light 3', 'heavy 5', 'hitstun 12'],
      [36, 0, 'light 3', 'heavy 5', 'hitstun 12'],
      // U: the light would show move frame 4, the first frame of its window.
      [37, 0, 'heavy 0', '', 'hitstun 11'],
      [38, 0, 'heavy 1', '', 'hitstun 10'],
    ]);
  });

  it('frame table of the second cancel: a command inside the window, nothing buffered', () => {
    const table = ticks
      .slice(46, 50)
      .map(({ state }, i) => [i + 46, action(state, 0), buffer(state, 0)]);
    expect(table).toEqual([
      [46, 'heavy 4', ''],
      [47, 'heavy 5', ''],
      [48, 'special 0', ''],
      [49, 'special 1', ''],
    ]);
  });
});

describe('a command during hitstop', () => {
  /** Walks in, light on 30 (hits on 33, frozen 34..36, U = 37), heavy on `tick`. */
  const heavyOn =
    (tick: number): InputProvider =>
    (frame) => [frame < 28 ? RIGHT : frame === 30 ? A1 : frame === tick ? A3 : 0, 0];
  const starts = (options: InitialStateOptions, tick: number) =>
    allNames(trace(createInitialState(options), heavyOn(tick), 60)).filter((name) =>
      name.includes('move-start'),
    );

  it.each([
    ['first', 34],
    ['last', 36],
  ])('on the %s frozen tick starts its move on U and not before', (_name, tick) => {
    expect(starts(CHAIN_OPTIONS, tick)).toEqual([
      '30 move-start P1 light',
      '37 move-start P1 heavy',
    ]);
  });

  it('frozen ticks do not age the buffer: a buffer of 1 is enough', () => {
    const short = { ...CHAIN_COMBAT_DATA, buffer: 1 };
    const options = { ...CHAIN_OPTIONS, combat: [short, short] } satisfies InitialStateOptions;
    expect(starts(options, 34)).toEqual(['30 move-start P1 light', '37 move-start P1 heavy']);
  });

  it('with buffer 0 the same command is lost', () => {
    const none = { ...CHAIN_COMBAT_DATA, buffer: 0 };
    const options = { ...CHAIN_OPTIONS, combat: [none, none] } satisfies InitialStateOptions;
    expect(starts(options, 34)).toEqual(['30 move-start P1 light']);
  });
});

/**
 * Player 1 pinned at the right wall holding back. Player 0: light on 0 (blocked on 3, so its
 * `hit` cancel never opens), heavy on 12, buffered in the light's recovery, and the special's
 * motion on 22..24, which cancels the blocked heavy (`either`).
 */
const blockedChain: InputProvider = (frame): FrameInputs => [
  { 0: A1, 12: A3, 22: DOWN, 23: DOWN | RIGHT, 24: RIGHT | A2 }[frame] ?? 0,
  RIGHT,
];
const blockedStart = () => at(createInitialState(CHAIN_OPTIONS), WIDTH - 9000, WIDTH - 3000);

describe('a blocked chain', () => {
  it('does not cancel a hit-only window, buffers through recovery and cancels on block', () => {
    const ticks = trace(blockedStart(), blockedChain, 80);
    expect(allNames(ticks).filter((name) => !name.includes('P2'))).toEqual([
      '0 move-start P1 light',
      '3 block P1 light',
      // 11 frames plus 3 frozen ticks; the heavy pressed on tick 12 comes out of the buffer.
      '14 move-end P1 light completed',
      '14 move-start P1 heavy',
      '18 block P1 heavy',
      '24 move-end P1 heavy cancelled',
      '24 move-start P1 special',
      '30 block P1 special',
      '59 move-end P1 special completed',
    ]);
    expect(stateAt(ticks, 20).combat[0].action).toEqual({
      kind: 'move',
      move: 'heavy',
      frame: 4,
      connected: [0],
      blocked: [0],
    });
    expect(buffer(stateAt(ticks, 12), 0)).toBe('heavy 5');
    expect(buffer(stateAt(ticks, 13), 0)).toBe('heavy 4');
    expect(buffer(stateAt(ticks, 14), 0)).toBe('');
  });
});

describe('mirror symmetry', () => {
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  /** Every intersection here has an even `l + r`: contact x → W − x (combat README). */
  const mirrorOf = (event: SimulationEvent, width: number): SimulationEvent => {
    if (event.type === 'hit' || event.type === 'block') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
        contact: { x: width - event.contact.x, y: event.contact.y },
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

  it.each([
    ['the chain', createInitialState(CHAIN_OPTIONS), combatChainScript, WIDTH, 360],
    ['the blocked chain', blockedStart(), blockedChain, WIDTH, 80],
  ] as const)('%s mirrors exactly', (_name, state, inputs, width, count) => {
    const [p0, p1] = state.fighters;
    const mirroredState: SimulationState = {
      ...state,
      fighters: [mirrorFighter(p1, width), mirrorFighter(p0, width)],
    };
    const swapped: InputProvider = (frame) => {
      const [i0, i1] = mirrorInputs(inputs(frame));
      return [i1, i0];
    };
    const ticks = trace(state, inputs, count);
    const mirrored = trace(mirroredState, swapped, count);
    expect(allNames(ticks).filter((name) => name.includes('cancelled')).length).toBeGreaterThan(0);
    ticks.forEach((tick, i) => {
      const other = mirrored[i] as Tick;
      const [f0, f1] = tick.state.fighters;
      const [c0, c1] = tick.state.combat;
      expect(other.state.fighters, `tick ${i}`).toEqual([
        mirrorFighter(f1, width),
        mirrorFighter(f0, width),
      ]);
      expect(other.state.combat, `tick ${i}`).toEqual([c1, c0]);
      expect(sorted(other.events), `tick ${i}`).toEqual(
        sorted(tick.events.map((event) => mirrorOf(event, width))),
      );
    });
  });
});

describe('determinism and restore', () => {
  it('two 3,600-frame runs of the chain script are identical and keep cancelling', () => {
    const a = trace(createInitialState(CHAIN_OPTIONS), combatChainScript, 3600);
    const b = trace(createInitialState(CHAIN_OPTIONS), combatChainScript, 3600);
    expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
    expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
      JSON.stringify(b.flatMap((t) => t.events)),
    );
    // Not vacuous: both cancels and a buffered command in each of the 30 loops.
    expect(allNames(a).filter((name) => name.includes('cancelled'))).toHaveLength(60);
    expect(a.filter(({ state }) => state.combat[0].buffered.length > 0)).toHaveLength(90);
    for (const tick of a.filter((_, i) => i % 97 === 0)) {
      expect(deserializeState(serializeState(tick.state))).toEqual(tick.state);
    }
  });

  const CASES: [string, () => SimulationState, InputProvider, (s: SimulationState) => boolean][] = [
    [
      'with a command in the buffer',
      () => createInitialState(CHAIN_OPTIONS),
      combatChainScript,
      ({ combat }) => combat[0].buffered.length > 0,
    ],
    [
      'inside a cancel window, before the cancel',
      () => createInitialState(CHAIN_OPTIONS),
      combatChainScript,
      ({ combat: [{ action, hitstop }] }) =>
        hitstop === 0 && action.kind === 'move' && action.move === 'heavy' && action.frame === 5,
    ],
    [
      'with a blocked record',
      blockedStart,
      blockedChain,
      ({ combat: [{ action }] }) =>
        action.kind === 'move' && action.move === 'heavy' && action.blocked.length > 0,
    ],
  ];

  it.each(CASES)(
    'restoring %s continues exactly as the uninterrupted run',
    (_n, start, script, when) => {
      const uninterrupted = trace(start(), script, 240);
      const index = uninterrupted.findIndex((tick) => when(tick.state));
      expect(index).toBeGreaterThan(0);
      const middle = stateAt(uninterrupted, index);
      const restored = deserializeState(serializeState(middle));
      expect(restored).toEqual(middle);
      const rest = trace(restored, script, 240 - index - 1);
      // The cancel is still to come in the restored run.
      expect(allNames(rest).some((name) => name.includes('cancelled'))).toBe(true);
      expect(rest.map((t) => serializeState(t.state))).toEqual(
        uninterrupted.slice(index + 1).map((t) => serializeState(t.state)),
      );
      expect(rest.map((t) => t.events)).toEqual(
        uninterrupted.slice(index + 1).map((t) => t.events),
      );
    },
  );
});

describe('validation', () => {
  it('rejects bad cancel and buffer data, naming the path', () => {
    const withLight = (change: object) => () =>
      createInitialState({
        ...CHAIN_OPTIONS,
        combat: [
          CHAIN_COMBAT_DATA,
          { ...CHAIN_COMBAT_DATA, moves: [{ ...CHAIN_LIGHT, ...change }] },
        ],
      });
    const cancel = { into: 'light', from: 4, to: 7, on: 'hit' };
    const path = 'state.combat.1.data.moves.0.cancels.0';
    expect(withLight({ cancels: [cancel] })).not.toThrow();
    expect(withLight({ cancels: [{ ...cancel, into: 'heavy' }] })).toThrow(`${path}.into`);
    expect(withLight({ cancels: [{ ...cancel, from: 8 }] })).toThrow(`${path}.to`);
    expect(withLight({ cancels: [{ ...cancel, to: 11 }] })).toThrow(`${path}.to`);
    expect(withLight({ cancels: [{ ...cancel, on: 'counter' }] })).toThrow(`${path}.on`);
    expect(() =>
      createInitialState({
        ...CHAIN_OPTIONS,
        combat: [{ ...CHAIN_COMBAT_DATA, buffer: -1 }, CHAIN_COMBAT_DATA],
      }),
    ).toThrow('state.combat.0.data.buffer');
  });

  it('rejects a serialized state with a bad buffer or blocked record', () => {
    const blocked = stateAt(trace(blockedStart(), blockedChain, 20), 19);
    const edited = (change: (fighter: Record<string, unknown>) => void) => () => {
      const json = JSON.parse(serializeState(blocked)) as {
        state: { combat: Record<string, unknown>[] };
      };
      const fighter = json.state.combat[0];
      if (fighter) change(fighter);
      return deserializeState(JSON.stringify(json));
    };
    const withAction = (change: object) =>
      edited((fighter) => {
        fighter.action = { ...(fighter.action as object), ...change };
      });
    const withBuffered = (buffered: unknown) =>
      edited((fighter) => {
        fighter.buffered = buffered;
      });
    expect(edited(() => undefined)()).toEqual(blocked);
    expect(withBuffered([{ command: 'punch', frames: 5 }])).not.toThrow();
    expect(withBuffered([{ command: 'punch', frames: 0 }])).toThrow(
      'state.combat.0.buffered.0.frames',
    );
    expect(withBuffered([{ command: 'punch', frames: 6 }])).toThrow(
      'state.combat.0.buffered.0.frames',
    );
    expect(
      withBuffered([
        { command: 'punch', frames: 2 },
        { command: 'punch', frames: 1 },
      ]),
    ).toThrow('state.combat.0.buffered.1.command');
    expect(withAction({ connected: [], blocked: [0] })).toThrow('state.combat.0.action.blocked.0');
    expect(withAction({ blocked: [0, 0] })).toThrow('state.combat.0.action.blocked.1');
  });
});
