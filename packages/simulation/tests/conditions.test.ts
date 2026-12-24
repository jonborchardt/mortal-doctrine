// Typed conditions on moves and cancels through `step` (ticket 0543) with the fixture fighter
// `CONDITION_COMBAT_DATA`: frame tables for the mode-switched command, the counter gate, the
// resource condition and the conditional cancel; the availability query against what `step`
// does on every tick of a long run; mirror symmetry, determinism and restore.
// On the combat slice alone: packages/combat/tests/conditions.test.ts.
import { moveAvailability } from '@mortal-doctrine/combat';
import {
  CONDITION_COMBAT_DATA,
  conditionScript,
  CONDITION_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { mirrorEvent, mirrorFighter, mirrorInputs } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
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

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const WIDTH = 96_000;
const DATA = CONDITION_COMBAT_DATA;

const OPTIONS = {
  commands: CONDITION_COMMANDS,
  combat: [DATA, DATA],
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

/** The start positions (48000 apart: nothing connects). */
const apart = () => createInitialState(OPTIONS);
/** Player 0's `inputs`; player 1 does nothing. */
const solo =
  (inputs: (frame: number) => InputFrame): InputProvider =>
  (frame): FrameInputs => [inputs(frame), 0];
const press = (button: InputFrame, at: number) => (frame: number) => (frame === at ? button : 0);
/** Crouches from `at - 1` and presses `button` on `at`: a crouching move starts on `at`. */
const crouching = (button: InputFrame, at: number) => (frame: number) =>
  frame === at ? DOWN | button : frame === at - 1 ? DOWN : 0;
const all =
  (...parts: ((frame: number) => InputFrame)[]) =>
  (frame: number) =>
    parts.reduce((input, part) => input | part(frame), 0);
/** `frame move` of every move player 0 starts. */
const starts = (ticks: readonly Tick[], player: 0 | 1 = 0) =>
  ticks.flatMap(({ events }) =>
    events.flatMap((e) =>
      e.type === 'move-start' && e.player === player ? [`${e.frame} ${e.move}`] : [],
    ),
  );
const focusAfter = (ticks: readonly Tick[], tick: number) =>
  ticks[tick]!.state.combat[0].resources?.focus;

describe('frame tables', () => {
  it('the crouching kick is the fury kick through the last fury tick and the calm kick after', () => {
    // The overhead on 0 enters fury for 90 ticks: the mode is back on tick 90.
    const kickOn = (at: number) =>
      starts(trace(apart(), solo(all(press(A2, 0), crouching(A2, at))), at + 1)).at(-1);
    expect([40, 88, 89, 90, 91].map(kickOn)).toEqual([
      '40 fury-kick',
      '88 fury-kick',
      '89 fury-kick',
      '90 calm-kick',
      '91 calm-kick',
    ]);
    expect(starts(trace(apart(), solo(crouching(A2, 1)), 2))).toEqual(['1 calm-kick']);
  });

  it('the release starts only with a streak of at least 2', () => {
    // Crouching throughout. Each calm kick adds 1: refused on 20 (streak 1), it starts on 60
    // (streak 2) and clears the streak, so it is refused again on 80.
    const script = all(
      () => DOWN,
      press(A2, 1),
      press(A5, 20),
      press(A2, 40),
      press(A5, 60),
      press(A5, 80),
    );
    const ticks = trace(apart(), solo(script), 90);
    expect(starts(ticks)).toEqual(['1 calm-kick', '40 calm-kick', '60 release']);
    expect([59, 60].map((tick) => ticks[tick]!.state.combat[0].state?.streak)).toEqual([2, 0]);
  });

  it('the focus jab reads focus before its cost and after the whiff gain', () => {
    // 1 focus: the cost is affordable, the condition (2) is not met; the light starts.
    const low = trace(apart(), solo(press(A1, 0)), 2);
    expect(starts(low)).toEqual(['0 light']);
    expect(focusAfter(low, 1)).toBe(1);
    // The overhead on 0 whiffs and completes on tick 30, gaining 1. A punch on 27 waits in the
    // buffer (5 ticks) and starts the focus jab on 30, which spends 1.
    const buffered = trace(apart(), solo(all(press(A2, 0), press(A1, 27))), 40);
    expect(starts(buffered)).toEqual(['0 overhead', '30 focus-jab']);
    expect([29, 30].map((tick) => focusAfter(buffered, tick))).toEqual([1, 1]);
    // One tick earlier, the buffer runs out on 29: nothing starts, and the gain stays.
    const late = trace(apart(), solo(all(press(A2, 0), press(A1, 24))), 40);
    expect(starts(late)).toEqual(['0 overhead']);
    expect([29, 30].map((tick) => focusAfter(late, tick))).toEqual([1, 2]);
    // With 2 focus the punch starts the jab at once.
    expect(starts(trace(late.at(-1)!.state, solo(press(A1, 40)), 2))).toEqual(['40 focus-jab']);
  });

  it('the calm kick cancels into the sweep only in its window with the flag set', () => {
    // The calm kick on 20 is on move frame k on tick 20 + k; the window is frames 2..6.
    const kick = (heavy: number, marked: boolean) =>
      starts(
        trace(
          apart(),
          solo(
            all(
              marked ? crouching(A1, 1) : () => 0,
              (frame) => (frame >= 19 && frame <= heavy ? DOWN : 0),
              press(A2, 20),
              press(A3, heavy),
            ),
          ),
          34,
        ),
      ).slice(marked ? 1 : 0);
    expect(kick(22, true)).toEqual(['20 calm-kick', '22 sweep']);
    expect(kick(26, true)).toEqual(['20 calm-kick', '26 sweep']);
    // On 21 (frame 1) the heavy is early: buffered, it cancels on the window's first tick.
    expect(kick(21, true)).toEqual(['20 calm-kick', '22 sweep']);
    // After the window nothing cancels: the kick completes on 32, where the heavy, still in the
    // buffer, starts the sweep from neutral.
    expect(kick(27, true)).toEqual(['20 calm-kick', '32 sweep']);
    // Flag unset: nothing cancels on any tick of the window.
    for (const heavy of [22, 24, 26]) expect(kick(heavy, false)).toEqual(['20 calm-kick']);
  });
});

/** A hash of `n`: the long run's deterministic choice of what a player does next. */
const pick = (n: number) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
/**
 * Eight ticks of one of the plans below, picked per player and block: walking in, guarding,
 * and each of the fixture's moves (the crouching kick with a heavy inside its cancel window).
 */
const PLANS: readonly ((tick: number, forward: InputFrame, back: InputFrame) => InputFrame)[] = [
  (_tick, forward) => forward,
  (_tick, forward) => forward,
  (_tick, _forward, back) => back,
  (tick) => (tick < 5 ? DOWN : 0) | (tick === 1 ? A2 : 0) | (tick === 4 ? A3 : 0),
  (tick) => (tick < 2 ? DOWN : 0) | (tick === 1 ? A2 : 0),
  (tick) => (tick < 2 ? DOWN : 0) | (tick === 1 ? A1 : 0),
  (tick) => (tick < 2 ? DOWN : 0) | (tick === 1 ? A5 : 0),
  (tick) => (tick === 0 ? A1 : 0),
  (tick) => (tick === 0 ? A2 : 0),
  (tick) => (tick === 0 ? A4 : 0),
  (tick) => (tick === 0 ? A4 | A6 : 0),
  (tick) => (tick === 0 ? A3 | A4 : 0),
  () => 0,
];
const longScript: InputProvider = (frame) => {
  const plan = (player: 0 | 1) =>
    PLANS[pick((frame >> 3) * 2 + player) % PLANS.length]!(
      frame & 7,
      player === 0 ? RIGHT : LEFT,
      player === 0 ? LEFT : RIGHT,
    );
  return [plan(0), plan(1)];
};
const LONG = 3600;

describe('moveAvailability against step on every tick of a long run', () => {
  const FIXTURES = ['fury-kick', 'calm-kick', 'release', 'focus-jab', 'calm-kick > sweep'];
  const started = new Map(FIXTURES.map((id) => [id, 0]));
  const refused = new Map(FIXTURES.map((id) => [id, 0]));
  const actions = new Set<string>();
  const count = (map: Map<string, number>, id: string) => {
    if (map.has(id)) map.set(id, (map.get(id) ?? 0) + 1);
  };
  /** Only conditions keep the entry from starting. */
  const onlyRequires = (reasons: readonly { kind: string }[]) =>
    reasons.length > 0 && reasons.every((reason) => reason.kind === 'requires');
  const mismatches: string[] = [];
  let checked = 0;
  let state = apart();
  for (let i = 0; i < LONG; i++) {
    const result = step(state, longScript(state.frame));
    for (const player of [0, 1] as const) {
      const { action, buffered, hitstop } = state.combat[player];
      // Frozen for this fighter: selection does not run.
      if (hitstop > 0 || (action.kind === 'stun' && action.hold !== undefined)) continue;
      checked++;
      actions.add(action.kind === 'stun' ? action.stun : action.kind);
      const query = moveAvailability(state.combat, state.fighters, player);
      const candidates = new Set([
        ...buffered.map((entry) => entry.command),
        ...result.events.flatMap((e) =>
          e.type === 'command' && e.player === player ? [e.command] : [],
        ),
      ]);
      const open = DATA.moves.filter(
        (move, index) => candidates.has(move.command) && query.moves[index]?.reasons.length === 0,
      );
      const start = result.events.flatMap((e) =>
        e.type === 'move-start' && e.player === player ? [e.move] : [],
      );
      // What starts is the first available move whose command is a candidate; nothing starts
      // exactly when there is none.
      const expected = open[0] ? [open[0].id] : [];
      if (JSON.stringify(start) !== JSON.stringify(expected)) {
        mismatches.push(`tick ${state.frame} P${player + 1}: ${start[0]} vs ${expected[0]}`);
      }
      const cancelled = result.events.some(
        (e) => e.type === 'move-end' && e.player === player && e.reason === 'cancelled',
      );
      if (start[0])
        count(
          started,
          cancelled ? `${action.kind === 'move' ? action.move : ''} > ${start[0]}` : start[0],
        );
      DATA.moves.forEach((move, index) => {
        const reasons = query.moves[index]?.reasons ?? [];
        if (candidates.has(move.command) && onlyRequires(reasons) && action.kind !== 'move') {
          count(refused, move.id);
        }
      });
      for (const cancel of query.cancels) {
        const target = DATA.moves.find((move) => move.id === cancel.into);
        if (target && candidates.has(target.command) && onlyRequires(cancel.reasons)) {
          count(refused, `${action.kind === 'move' ? action.move : ''} > ${cancel.into}`);
        }
      }
    }
    state = result.state;
  }

  it('step starts exactly the first available move whose command is a candidate', () => {
    expect(mismatches).toEqual([]);
    expect(checked).toBeGreaterThan(2 * 3000);
  });

  it('reaches neutral, moves, hitstun and blockstun', () => {
    expect([...actions]).toEqual(
      expect.arrayContaining(['neutral', 'move', 'hitstun', 'blockstun']),
    );
  });

  it.each(FIXTURES)('starts %s at least once and refuses it at least once', (id) => {
    expect(started.get(id)).toBeGreaterThan(0);
    expect(refused.get(id)).toBeGreaterThan(0);
  });
});

// An explicit budget (ticket 0562): these tests serialize, restore and deeply compare a full
// state per tick over 420 ticks, which exceeds Vitest's 5 s default on a loaded machine.
describe('mirror symmetry, determinism and restore', { timeout: 60_000 }, () => {
  const COUNT = 420;
  const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
  const mirrorState = (state: SimulationState): SimulationState => {
    const [p0, p1] = state.fighters;
    const [c0, c1] = state.combat;
    return {
      ...state,
      fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)],
      combat: [c1, c0],
    };
  };
  /** A strike's contact mirrors to W − x or W − x − 1 by parity, so it is left out. */
  const mirrorOf = (event: SimulationEvent): SimulationEvent => {
    if (event.type === 'hit' || event.type === 'block') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
        contact: { x: 0, y: event.contact.y },
      };
    }
    if (event.type === 'combo' || event.type === 'combo-end' || event.type === 'throw') {
      return {
        ...event,
        attacker: swapPlayer(event.attacker),
        defender: swapPlayer(event.defender),
      };
    }
    if (event.type === 'projectile-spawn') throw new Error('the session has no projectile');
    if (!('player' in event)) throw new Error('free play has no match event');
    return { ...mirrorEvent(event), player: swapPlayer(event.player) };
  };
  const noContact = (event: SimulationEvent): SimulationEvent =>
    event.type === 'hit' || event.type === 'block'
      ? { ...event, contact: { x: 0, y: event.contact.y } }
      : event;
  const ticks = trace(apart(), conditionScript, COUNT);

  it('the session starts every conditional move, for both players', () => {
    expect(starts(ticks)).toEqual([
      '0 overhead',
      '30 focus-jab',
      '50 fury-kick',
      '95 calm-kick',
      '110 calm-kick',
      '125 release',
      '140 low',
      '160 calm-kick',
      '163 sweep',
      '270 lunge',
      '300 lunge',
      '330 overhead',
    ]);
    expect(starts(ticks, 1)).toEqual([
      '7 overhead',
      '37 focus-jab',
      '57 fury-kick',
      '102 calm-kick',
      '117 calm-kick',
      '132 release',
      '147 low',
      '167 calm-kick',
      '170 sweep',
      '340 lunge',
    ]);
    const types = new Set(ticks.flatMap(({ events }) => events.map((event) => event.type)));
    expect([...types]).toEqual(expect.arrayContaining(['hit', 'block']));
  });

  it('mirrors exactly with the players swapped', () => {
    const mirrored = trace(
      mirrorState(apart()),
      (frame) => {
        const [p0, p1] = mirrorInputs(conditionScript(frame));
        return [p1, p0];
      },
      COUNT,
    );
    ticks.forEach((tick, i) => {
      const { fighters, combat } = mirrorState(tick.state);
      expect(mirrored[i]!.state.fighters, `tick ${i}`).toEqual(fighters);
      expect(mirrored[i]!.state.combat, `tick ${i}`).toEqual(combat);
      expect(sorted(mirrored[i]!.events.map(noContact)), `tick ${i}`).toEqual(
        sorted(tick.events.map(mirrorOf)),
      );
    });
  });

  // A second full trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    () => {
      const again = trace(apart(), conditionScript, COUNT);
      expect(again.map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      expect(again.map((t) => t.events)).toEqual(ticks.map((t) => t.events));
      let state = apart();
      ticks.forEach((tick, i) => {
        const restored = deserializeState(serializeState(state));
        expect(restored, `tick ${i}`).toEqual(state);
        const result = step(restored, conditionScript(state.frame));
        expect(serializeState(result.state), `tick ${i}`).toBe(serializeState(tick.state));
        expect(result.events, `tick ${i}`).toEqual(tick.events);
        state = tick.state;
      });
    },
  );

  it.each([
    ['in the middle of the timed mode', 45],
    ['inside the conditional cancel window, the flag unset', 112],
    ['inside the conditional cancel window, the flag set', 162],
  ])('restored %s, the rest of the run is the live one', (_name, at) => {
    const before = ticks[at - 1]!.state;
    if (at === 45) expect(before.combat[0].stateTimers).toEqual({ stance: 46 });
    else expect(before.combat[0].action).toMatchObject({ kind: 'move', move: 'calm-kick' });
    let state = deserializeState(serializeState(before));
    for (let i = at; i < COUNT; i++) {
      const result = step(state, conditionScript(state.frame));
      state = result.state;
      expect(serializeState(state), `tick ${i}`).toBe(serializeState(ticks[i]!.state));
      expect(result.events, `tick ${i}`).toEqual(ticks[i]!.events);
    }
  });
});
