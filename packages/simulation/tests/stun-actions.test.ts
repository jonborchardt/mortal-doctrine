// Actions out of stun through `step` with the fixture move set (ticket 0339): the burst out of
// hitstun and the guard cancel out of blockstun with their costs, the events of the start tick, a
// hit on that tick, the counterplay of each (it beats an attacker who keeps attacking; one who
// stops blocks it and punishes), and a session with the `after` and `limit` restrictions under
// restore on every tick. The combat slice alone: packages/combat/tests/stun-actions.test.ts.
import { movePhase, setResource } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  MOVE_SET_BURST,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  SCHEMA_VERSION,
  serializeState,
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
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_LAUNCHER,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A6 } = InputBit;
/** The burst's input: `burst`, and with it `lunge` and `launcher`. */
const BURST = A4 | A6;
/** The guard cancel's input: `guard-cancel`, and with it `heavy` and `lunge`. */
const GUARD_CANCEL = A3 | A4;

const OPTIONS = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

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

/**
 * Player 1 against the right wall with `meter` and player 0 7000 away: in reach of the light, the
 * heavy, the burst and the guard cancel.
 */
function close(meter = 0): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    combat: setResource(initial.combat, 1, 'meter', meter),
    fighters: [
      { ...p0, x: 86_000 },
      { ...p1, x: 93_000 },
    ],
  };
}

/** A script from each player's inputs by frame (0 where none is given). */
const script =
  (p0: Record<number, InputFrame>, p1: Record<number, InputFrame>): InputProvider =>
  (frame) => [p0[frame] ?? 0, p1[frame] ?? 0];
/** `input` held on frames `from..to`. */
const held = (from: number, to: number, input: InputFrame): Record<number, InputFrame> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, input]));

/** The combat events of tick `tick`, in order, as short strings. */
function combatEvents({ events }: Tick): string[] {
  return events.flatMap((event) => {
    switch (event.type) {
      case 'move-start':
        return [`P${event.player} move-start ${event.move}`];
      case 'move-end':
        return [`P${event.player} move-end ${event.move} ${event.reason}`];
      case 'stun-start':
        return [`P${event.player} stun-start ${event.kind}`];
      case 'stun-end':
        return [`P${event.player} stun-end`];
      case 'hit':
        return [
          `P${event.attacker} hit ${event.move} ${event.damage}${event.counter ? ' counter' : ''}`,
        ];
      case 'block':
        return [`P${event.attacker} block ${event.move}`];
      case 'combo':
      case 'combo-end':
        return [`P${event.attacker} ${event.type} ${event.hits} ${event.damage}`];
      default:
        return [];
    }
  });
}
/** Every tick with combat events, as `tick: events`. */
const timeline = (ticks: readonly Tick[]) =>
  ticks.flatMap((tick, index) => {
    const events = combatEvents(tick);
    return events.length > 0 ? [`${index}: ${events.join(', ')}`] : [];
  });
const resources = (tick: Tick | undefined, player: 0 | 1) => tick?.state.combat[player].resources;
const action = (tick: Tick | undefined, player: 0 | 1) => tick?.state.combat[player].action;
const moveOf = (id: string) => {
  const move = FIGHTER.moves.find((candidate) => candidate.id === id);
  if (!move) throw new Error(`no move ${id}`);
  return move;
};

describe('the burst, out of hitstun for 1 focus', () => {
  // Player 0's light (A1 on 0) hits on tick 3; hitstop 3 (ticks 4..6), so U is tick 7.
  it('starts on the first unfrozen tick from a press during hitstop, and spends its focus there', () => {
    const ticks = trace(close(), script({ 0: A1 }, { 5: BURST }), 9);
    expect(timeline(ticks)).toEqual([
      '0: P0 move-start light',
      '3: P0 hit light 30, P1 stun-start hitstun, P0 combo 1 30',
      '7: P1 stun-end, P0 combo-end 1 30, P1 move-start burst',
    ]);
    // Frozen ticks start nothing: the command waits in the buffer with its full life.
    expect(ticks[6]?.state.combat[1].buffered).toEqual([
      { command: 'lunge', frames: 5 },
      { command: 'launcher', frames: 5 },
      { command: 'burst', frames: 5 },
    ]);
    expect(action(ticks[6], 1)).toMatchObject({ kind: 'stun', stun: 'hitstun', frames: 12 });
    expect(resources(ticks[6], 1)).toEqual({ meter: 5, focus: 1 });
    expect(resources(ticks[7], 1)).toEqual({ meter: 5, focus: 0 });
    expect(action(ticks[7], 1)).toEqual({
      kind: 'move',
      move: 'burst',
      frame: 0,
      connected: [],
      blocked: [],
    });
    expect(ticks[7]?.state.combat[1].buffered).toEqual([]);
    expect(ticks[7]?.state.combat[0].combo).toBeNull();
    // No limit and no `after` in the move set: the state has neither counter.
    expect('stunUses' in ticks[7]!.state.combat[1]).toBe(false);
    expect(ticks.some((tick) => 'elapsed' in tick.state.combat[1].action)).toBe(false);
  });

  it('does not start without focus: the stun runs out and the buffered input starts the lunge', () => {
    const initial = close();
    const broke = { ...initial, combat: setResource(initial.combat, 1, 'focus', 0) };
    // Pressed on the last-but-four tick of the stun (12 frames from U = 7: free on tick 19).
    const ticks = trace(broke, script({ 0: A1 }, { 15: BURST }), 21);
    expect(timeline(ticks).slice(2)).toEqual([
      '14: P0 move-end light completed',
      '19: P1 stun-end, P0 combo-end 1 30, P1 move-start lunge',
    ]);
    expect(ticks[15]?.state.combat[1].buffered).toEqual([
      { command: 'lunge', frames: 5 },
      { command: 'launcher', frames: 5 },
      { command: 'burst', frames: 5 },
    ]);
    expect(resources(ticks[19], 1)).toEqual({ meter: 5, focus: 0 });
  });

  it('does not start out of blockstun', () => {
    const ticks = trace(close(), script({ 0: A1 }, { ...held(0, 3, RIGHT), 5: BURST }), 14);
    expect(timeline(ticks).slice(1, 2)).toEqual(['3: P0 block light, P1 stun-start blockstun']);
    expect(ticks.slice(4, 13).every((tick) => action(tick, 1)?.kind === 'stun')).toBe(true);
    expect(resources(ticks[13], 1)).toEqual({ meter: 0, focus: 1 });
  });

  it('never starts from neutral in the move set: the lunge comes first', () => {
    const ticks = trace(createInitialState(OPTIONS), script({ 0: BURST }, {}), 2);
    expect(timeline(ticks)).toEqual(['0: P0 move-start lunge']);
  });

  it('a hit on the tick it starts: counter-hit, interrupted, a new combo of 1, the focus is gone', () => {
    // Player 0 cancels the light into the heavy (A3 on 4, out on U = 7), active from tick 11;
    // player 1 presses the burst on exactly that tick.
    const ticks = trace(close(), script({ 0: A1, 4: A3 }, { 11: BURST }), 13);
    expect(timeline(ticks).slice(2)).toEqual([
      '7: P0 move-end light cancelled, P0 move-start heavy',
      '11: P1 stun-end, P0 combo-end 1 30, P1 move-start burst, ' +
        'P0 hit heavy 70 counter, P1 move-end burst interrupted, P1 stun-start hitstun, ' +
        'P0 combo 1 70',
    ]);
    expect(ticks[11]?.state.combat[0].combo).toEqual({ hits: 1, damage: 70, airHits: 0 });
    expect(action(ticks[11], 1)).toMatchObject({ kind: 'stun', stun: 'hitstun', frames: 16 });
    // 5 meter for each of the two hits taken; the focus is not refunded.
    expect(resources(ticks[11], 1)).toEqual({ meter: 10, focus: 0 });
    expect(ticks[11]?.state.combat[1].health).toBe(900);
  });

  describe('counterplay', () => {
    it('hits an attacker who keeps attacking: the cancelled heavy is counter-hit in its startup', () => {
      const ticks = trace(close(), script({ 0: A1, 4: A3 }, { 5: BURST }), 12);
      expect(timeline(ticks).slice(2)).toEqual([
        '7: P0 move-end light cancelled, P0 move-start heavy, ' +
          'P1 stun-end, P0 combo-end 1 30, P1 move-start burst',
        '10: P1 hit burst 20 counter, P0 move-end heavy interrupted, P0 stun-start down, ' +
          'P1 combo 1 20, P1 combo-end 1 20',
      ]);
      expect(ticks[10]?.state.combat[0].health).toBe(980);
    });

    it('is blocked by an attacker who stops and holds back, and punished in its recovery', () => {
      // The light ends on tick 14. Player 1 bursts late (tick 12, active on 15); player 0 holds
      // back from 14, blocks on 15, is free on 30 and punishes with the heavy.
      const ticks = trace(
        close(),
        script({ 0: A1, ...held(14, 15, LEFT), 30: A3 }, { 12: BURST }),
        40,
      );
      expect(timeline(ticks).slice(2)).toEqual([
        '12: P1 stun-end, P0 combo-end 1 30, P1 move-start burst',
        '14: P0 move-end light completed',
        '15: P1 block burst, P0 stun-start blockstun',
        '30: P0 stun-end, P0 move-start heavy',
        '34: P0 hit heavy 70, P1 move-end burst interrupted, P1 stun-start hitstun, P0 combo 1 70',
      ]);
      // A punish, not a counter-hit: the burst was in its recovery.
      const burst = action(ticks[33], 1);
      if (burst?.kind !== 'move') throw new Error('player 1 is not in a move');
      expect(burst.move).toBe('burst');
      expect(movePhase(moveOf('burst'), burst.frame)).toBe('recovery');
      expect(ticks[34]?.state.combat[1].health).toBe(900);
    });
  });
});

describe('the guard cancel, out of blockstun for 25 meter', () => {
  // Player 1 guards (holds back, RIGHT). Player 0's heavy (A3 on 0) is blocked on tick 4; hitstop
  // 5 (ticks 5..9), so U is tick 10.
  const guard = held(0, 4, RIGHT);

  it('starts on the first unfrozen tick from a press during hitstop, and spends its meter there', () => {
    const ticks = trace(close(25), script({ 0: A3 }, { ...guard, 8: GUARD_CANCEL }), 12);
    expect(timeline(ticks)).toEqual([
      '0: P0 move-start heavy',
      '4: P0 block heavy, P1 stun-start blockstun',
      '10: P1 stun-end, P1 move-start guard-cancel',
    ]);
    expect(resources(ticks[9], 1)).toEqual({ meter: 25, focus: 1 });
    expect(resources(ticks[10], 1)).toEqual({ meter: 0, focus: 1 });
    expect(ticks[10]?.state.combat[1].throwProtected).toBe(6);
  });

  it('does not start with 24 meter, and not out of hitstun', () => {
    const poor = trace(close(24), script({ 0: A3 }, { ...guard, 8: GUARD_CANCEL }), 16);
    expect(timeline(poor).slice(2)).toEqual([]);
    expect(poor.slice(4, 16).every((tick) => action(tick, 1)?.kind === 'stun')).toBe(true);
    expect(resources(poor[15], 1)).toEqual({ meter: 24, focus: 1 });

    const hit = trace(close(25), script({ 0: A3 }, { 8: GUARD_CANCEL }), 16);
    expect(timeline(hit).slice(1, 2)).toEqual([
      '4: P0 hit heavy 70, P1 stun-start hitstun, P0 combo 1 70',
    ]);
    expect(hit.slice(4, 16).every((tick) => action(tick, 1)?.kind === 'stun')).toBe(true);
    expect(resources(hit[15], 1)).toEqual({ meter: 30, focus: 1 });
  });

  it('never starts from neutral in the move set: the heavy comes first', () => {
    const ticks = trace(close(25), script({}, { 0: GUARD_CANCEL }), 2);
    expect(timeline(ticks)).toEqual(['0: P1 move-start heavy']);
    expect(resources(ticks[1], 1)).toEqual({ meter: 25, focus: 1 });
  });

  describe('counterplay', () => {
    it('hits an attacker who keeps attacking: the special cancelled into is counter-hit', () => {
      // Player 0 cancels the blocked heavy into the special (motion on 6..9, out on U = 10).
      const special = { 6: DOWN, 7: DOWN | RIGHT, 8: RIGHT, 9: RIGHT | A2 };
      const ticks = trace(
        close(25),
        script({ 0: A3, ...special }, { ...guard, 8: GUARD_CANCEL }),
        16,
      );
      expect(timeline(ticks).slice(2)).toEqual([
        '10: P0 move-end heavy cancelled, P0 move-start special, ' +
          'P1 stun-end, P1 move-start guard-cancel',
        '14: P1 hit guard-cancel 40 counter, P0 move-end special interrupted, ' +
          'P0 stun-start hitstun, P1 combo 1 40',
      ]);
      expect(ticks[14]?.state.combat[0].health).toBe(960);
    });

    it('is blocked by an attacker who stops and holds back, and punished in its recovery', () => {
      // Player 0's light (A1 on 0) is blocked on tick 3 and ends on tick 14. Player 1 guard
      // cancels late (tick 11, active on 15); player 0 holds back from 14, blocks on 15, is free
      // on 29 and punishes with the heavy.
      const ticks = trace(
        close(25),
        script({ 0: A1, ...held(14, 15, LEFT), 29: A3 }, { ...guard, 11: GUARD_CANCEL }),
        40,
      );
      expect(timeline(ticks).slice(1)).toEqual([
        '3: P0 block light, P1 stun-start blockstun',
        '11: P1 stun-end, P1 move-start guard-cancel',
        '14: P0 move-end light completed',
        '15: P1 block guard-cancel, P0 stun-start blockstun',
        '29: P0 stun-end, P0 move-start heavy',
        '33: P0 hit heavy 70, P1 move-end guard-cancel interrupted, P1 stun-start hitstun, ' +
          'P0 combo 1 70',
      ]);
      const cancel = action(ticks[32], 1);
      if (cancel?.kind !== 'move') throw new Error('player 1 is not in a move');
      expect(cancel.move).toBe('guard-cancel');
      expect(movePhase(moveOf('guard-cancel'), cancel.frame)).toBe('recovery');
    });
  });
});

describe('a session with after and limit', () => {
  const restricted =
    (id: string, stun: 'hitstun' | 'blockstun', entry: object) =>
    (move: (typeof FIGHTER.moves)[number]) =>
      move.id === id ? { ...move, fromStun: { [stun]: entry } } : move;
  /**
   * The move set with restrictions: the burst no earlier than the stun's third unfrozen tick and
   * once a round, the guard cancel no earlier than the second and twice. Player 1 starts with 60
   * meter.
   */
  const RESTRICTED = {
    ...FIGHTER,
    moves: FIGHTER.moves
      .map(
        restricted('burst', 'hitstun', {
          cost: { resource: 'focus', amount: 1 },
          after: 2,
          limit: 1,
        }),
      )
      .map(
        restricted('guard-cancel', 'blockstun', {
          cost: { resource: 'meter', amount: 25 },
          after: 1,
          limit: 2,
        }),
      ),
    resources: [
      { id: 'meter', max: 100, start: 60 },
      { id: 'focus', max: 3, start: 2 },
    ],
  };
  const SESSION_OPTIONS = {
    seed: 339,
    commands: COMMANDS,
    combat: [FIGHTER, RESTRICTED],
  } satisfies InitialStateOptions;
  /**
   * Player 1 walks back to the wall (0..24) and player 0 walks in (0..126). Its light (A1 on 130)
   * hits on 133; U is 137. Player 1's burst, pressed in the hitstop (135), is refused on 137 and
   * 138 (`after: 2`) and starts on 139; it hits player 0 on 142 and knocks it down. Player 0 walks
   * in again (200..259) and hits with the light on 263 (A1 on 260): the burst pressed on 265 is
   * refused (`limit: 1`). Player 1 then guards (300..333); the light of 330 is blocked on 333, U is
   * 337, and the guard cancel pressed on 335 is refused on 337 (`after: 1`) and starts on 338.
   */
  const SESSION: InputProvider = (frame) => {
    const p0 =
      frame < 127 || (frame >= 200 && frame < 260) || (frame >= 290 && frame < 328)
        ? RIGHT
        : frame === 130 || frame === 260 || frame === 330
          ? A1
          : 0;
    const p1 =
      frame < 25 || (frame >= 300 && frame < 334)
        ? RIGHT
        : frame === 135 || frame === 265
          ? BURST
          : frame === 335
            ? RIGHT | GUARD_CANCEL
            : 0;
    return [p0, p1];
  };
  const COUNT = 380;
  const initial = () => createInitialState(SESSION_OPTIONS);
  const ticks = trace(initial(), SESSION, COUNT);

  it('applies both restrictions and keeps their counters in the state', () => {
    expect(timeline(ticks)).toEqual([
      '130: P0 move-start light',
      '133: P0 hit light 30, P1 stun-start hitstun, P0 combo 1 30',
      '139: P1 stun-end, P0 combo-end 1 30, P1 move-start burst',
      '142: P1 hit burst 20, P0 move-end light interrupted, P0 stun-start down, ' +
        'P1 combo 1 20, P1 combo-end 1 20',
      '175: P1 move-end burst completed',
      '179: P0 stun-start wakeup',
      '191: P0 stun-end',
      '260: P0 move-start light',
      '263: P0 hit light 30, P1 stun-start hitstun, P0 combo 1 30',
      '274: P0 move-end light completed',
      '279: P1 stun-end, P0 combo-end 1 30',
      '330: P0 move-start light',
      '333: P0 block light, P1 stun-start blockstun',
      '338: P1 stun-end, P1 move-start guard-cancel',
      '342: P1 hit guard-cancel 40, P0 move-end light interrupted, P0 stun-start hitstun, ' +
        'P1 combo 1 40',
      '370: P1 move-end guard-cancel completed',
      '372: P0 stun-end, P1 combo-end 1 40',
    ]);
    // `after: 2`: the hitstun's unfrozen ticks are counted up to 2, from U = 137 (frozen ticks
    // are not counted), and the burst buffered on 135 waits for them.
    const elapsed = (tick: number) => {
      const stun = action(ticks[tick], 1);
      return stun?.kind === 'stun' ? (stun.elapsed ?? 0) : undefined;
    };
    expect([133, 136, 137, 138, 139].map(elapsed)).toEqual([0, 0, 1, 2, undefined]);
    expect(ticks[138]?.state.combat[1].buffered).toContainEqual({ command: 'burst', frames: 3 });
    expect(resources(ticks[138], 1)).toEqual({ meter: 65, focus: 2 });
    expect(resources(ticks[139], 1)).toEqual({ meter: 65, focus: 1 });
    expect(ticks[139]?.state.combat[1].stunUses).toEqual([
      { move: 'burst', stun: 'hitstun', uses: 1 },
    ]);
    // `limit: 1`: the second burst is refused with focus to spare; its count and the focus stay.
    expect([267, 268, 269, 278].map(elapsed)).toEqual([1, 2, 2, 2]);
    expect(resources(ticks[279], 1)).toEqual({ meter: 70, focus: 1 });
    // `after: 1` on the guard cancel: refused on U = 337, out on 338 for 25 meter.
    expect([336, 337].map(elapsed)).toEqual([0, 1]);
    expect(resources(ticks[338], 1)).toEqual({ meter: 45, focus: 1 });
    expect(ticks[338]?.state.combat[1].stunUses).toEqual([
      { move: 'burst', stun: 'hitstun', uses: 1 },
      { move: 'guard-cancel', stun: 'blockstun', uses: 1 },
    ]);
  });

  it('round-trips the counters at version 11 and refuses version 6', () => {
    const counted = ticks[138]!.state;
    expect(counted.combat[1].action).toMatchObject({ stun: 'hitstun', elapsed: 2 });
    const used = ticks[339]!.state;
    expect(used.combat[1].stunUses).toEqual([
      { move: 'burst', stun: 'hitstun', uses: 1 },
      { move: 'guard-cancel', stun: 'blockstun', uses: 1 },
    ]);
    for (const state of [counted, used]) {
      const json = serializeState(state);
      expect(JSON.parse(json)).toMatchObject({ schemaVersion: 11 });
      expect(deserializeState(json)).toEqual(state);
      expect(serializeState(deserializeState(json))).toBe(json);
    }
    expect(SCHEMA_VERSION).toBe(11);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 6, state: used }))).toThrow(
      'Unsupported simulation state schemaVersion 6; supported: 11',
    );
  });

  it('rejects a counter the data does not allow, naming its path', () => {
    const { state } = ticks[138]!;
    const [p0, p1] = state.combat;
    const elapsed = { ...state, combat: [p0, { ...p1, action: { ...p1.action, elapsed: 3 } }] };
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 11, state: elapsed }))).toThrow(
      'state.combat.1.action.elapsed',
    );
    const uses = [{ move: 'burst', stun: 'hitstun', uses: 2 }];
    const over = { ...state, combat: [p0, { ...p1, stunUses: uses }] };
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 11, state: over }))).toThrow(
      'state.combat.1.stunUses.0.uses',
    );
  });

  // A second 380-tick trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    () => {
      expect(trace(initial(), SESSION, COUNT).map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      let state = initial();
      ticks.forEach((tick, i) => {
        const restored = deserializeState(serializeState(state));
        expect(restored, `tick ${i}`).toEqual(state);
        const result = step(restored, SESSION(state.frame));
        expect(serializeState(result.state), `tick ${i}`).toBe(serializeState(tick.state));
        expect(result.events, `tick ${i}`).toEqual(tick.events);
        state = tick.state;
      });
    },
  );
});
