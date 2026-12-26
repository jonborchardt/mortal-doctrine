// Knockdown, wake-up and launching a grounded defender through `step` (ticket 0322): every
// transition with its exact ticks and events, invulnerability while down, the reversal table, a
// launcher juggle under scaling and the juggle limit, the move set's sweep and launcher frame
// tables (the combat README's), mirror symmetry, determinism and restore on every tick. The pure
// rules are in packages/combat/tests/knockdown.test.ts.
import {
  combatBoxes,
  WAKE_UP_FRAMES,
  type FighterCombatData,
  type Move,
} from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  HOP,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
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

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_SWEEP,
  MOVE_SET_LAUNCHER,
  MOVE_SET_THROW,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, UP, DOWN, A1, A5, A6 } = InputBit;
const WIDTH = 96_000;
type HitboxData = Move['hitboxes'][number]['boxes'][number];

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

/** Player 0 at `x0` and player 1 at `x1` (default: player 1 against the right wall, 7000 apart). */
function at(x0 = 86_000, x1 = 93_000, options: InitialStateOptions = OPTIONS): SimulationState {
  const initial = createInitialState(options);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0 },
      { ...p1, x: x1 },
    ],
  };
}

/** `p0` presses on the frames of `presses` (holding `hold` on the others); player 1 does `p1`. */
const script =
  (
    presses: Readonly<Record<number, number>>,
    p1: (frame: number) => number = () => 0,
    hold: (frame: number) => number = () => 0,
  ): InputProvider =>
  (frame) => [presses[frame] ?? hold(frame), p1(frame)];

/** Sweep on frame 1 after crouching on 0 (move frame 6, its first active one, on tick 7). */
const SWEEP = script({ 1: DOWN | InputBit.A3 }, undefined, (f) => (f < 30 ? DOWN : 0));
/** Launcher on frame 0: hits on tick 6. */
const LAUNCH = script({ 0: A6 });

/** `{ type, … }` summaries of the combat events of one tick (commands and movement left out). */
const labels = (events: readonly SimulationEvent[]) =>
  events
    .filter((event) => event.type !== 'command')
    .map((event) => (event.type === 'stun-start' ? `stun-start ${event.kind}` : event.type));
const actionOf = (tick: Tick | undefined, player: 0 | 1 = 1) => tick?.state.combat[player].action;
const stunOf = (tick: Tick | undefined, player: 0 | 1 = 1) => {
  const action = actionOf(tick, player);
  return action?.kind === 'stun' ? `${action.stun} ${action.frames}` : action?.kind;
};

/** The move set with the launcher's box changed by `patch` (`undefined` removes a field). */
function launcherWith(patch: Partial<HitboxData>): FighterCombatData {
  const box = { ...MOVE_SET_LAUNCHER.hitboxes[0]!.boxes[0]!, ...patch };
  for (const key of Object.keys(patch) as (keyof HitboxData)[]) {
    if (patch[key] === undefined) delete box[key];
  }
  const launcher: Move = { ...MOVE_SET_LAUNCHER, hitboxes: [{ from: 6, to: 8, boxes: [box] }] };
  return {
    ...FIGHTER,
    moves: FIGHTER.moves.map((move) => (move.id === 'launcher' ? launcher : move)),
  };
}
const withData = (data: FighterCombatData): InitialStateOptions => ({
  ...OPTIONS,
  combat: [data, data],
});

describe('transitions', () => {
  const sweep = trace(at(), SWEEP, 60);
  const launch = trace(at(), LAUNCH, 80);

  it('hit → down (`on: hit`, grounded): on the hit tick, with the pushback pending', () => {
    expect(labels(sweep[7]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start down',
      'combo',
      'combo-end',
    ]);
    expect(actionOf(sweep[7])).toEqual({
      kind: 'stun',
      stun: 'down',
      frames: 30,
      velocity: { vx: 600, vy: 0 },
    });
    expect(sweep.slice(0, 7).every((tick) => actionOf(tick)?.kind === 'neutral')).toBe(true);
  });

  it('hit → falling (launched): `launchGrounded` with either `on` value', () => {
    expect(labels(launch[6]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start falling',
      'combo',
    ]);
    expect(actionOf(launch[6])).toEqual({
      kind: 'stun',
      stun: 'falling',
      frames: 0,
      velocity: { vx: 150, vy: 1800 },
      down: 12,
    });
    const onHit = trace(
      at(86_000, 93_000, withData(launcherWith({ knockdown: { on: 'hit', frames: 12 } }))),
      LAUNCH,
      7,
    );
    expect(labels(onHit[6]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start falling',
      'combo',
    ]);
    // It lifts off on the first unfrozen tick (hitstop 5: tick 12).
    expect(launch[11]!.state.fighters[1].grounded).toBe(true);
    expect(launch[12]!.state.fighters[1]).toMatchObject({ grounded: false, y: 1800 });
  });

  it.each(['hit', 'landing'] as const)('hit → falling (airborne): `on: %s`', (on) => {
    // Player 1 jumps on frame 4: airborne and low enough for the launcher on tick 6.
    const data = launcherWith({ launchGrounded: undefined, knockdown: { on, frames: 12 } });
    const ticks = trace(
      at(86_000, 93_000, withData(data)),
      script({ 0: A6 }, (f) => (f === 4 ? UP : 0)),
      7,
    );
    expect(ticks[6]!.state.fighters[1].grounded).toBe(false);
    expect(labels(ticks[6]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start falling',
      'combo',
    ]);
    expect(actionOf(ticks[6])).toMatchObject({ stun: 'falling', down: 12 });
  });

  it('`on: landing` on a grounded, unlaunched defender → hitstun', () => {
    const data = launcherWith({ launchGrounded: undefined });
    const ticks = trace(at(86_000, 93_000, withData(data)), LAUNCH, 7);
    expect(labels(ticks[6]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start hitstun',
      'combo',
    ]);
    expect(actionOf(ticks[6])).toMatchObject({ stun: 'hitstun', frames: 16 });
  });

  it('falling → down on the landing tick: `land`, `stun-start down`, no `landing`', () => {
    const landed = launch.findIndex(
      (tick) => tick.state.fighters[1].grounded && tick.state.frame > 13,
    );
    expect(landed).toBe(48);
    expect(labels(launch[48]!.events)).toEqual(['land', 'stun-start down', 'combo-end']);
    expect(actionOf(launch[48])).toEqual({
      kind: 'stun',
      stun: 'down',
      frames: 12,
      velocity: null,
    });
    for (let tick = 6; tick < 48; tick++)
      expect(stunOf(launch[tick]), `tick ${tick}`).toBe('falling 0');
    expect(launch.flatMap((tick) => labels(tick.events))).not.toContain('stun-start landing');
  });

  it('down → wakeup: the tick phase 3 finds `down` at 0, without `stun-end`', () => {
    // Sweep: hit on 7, first unfrozen tick U = 12, down 30 → 0 on U + 29 = 41.
    expect(stunOf(sweep[41])).toBe('down 0');
    expect(labels(sweep[42]!.events)).toEqual(['stun-start wakeup']);
    expect(stunOf(sweep[42])).toBe(`wakeup ${WAKE_UP_FRAMES - 1}`);
    // Launcher: landed on L = 48, down 12 → 0 on 60, wakeup on 61.
    expect(stunOf(launch[60])).toBe('down 0');
    expect(labels(launch[61]!.events)).toEqual(['stun-start wakeup']);
  });

  it('wakeup → neutral: `stun-end` WAKE_UP_FRAMES ticks later, without `combo-end`', () => {
    expect(stunOf(sweep[53])).toBe('wakeup 0');
    expect(labels(sweep[54]!.events)).toEqual(['stun-end']);
    expect(actionOf(sweep[54])).toEqual({ kind: 'neutral' });
    expect(labels(launch[73]!.events)).toEqual(['stun-end']);
    expect(stunOf(launch[72])).toBe('wakeup 0');
  });

  it('re-hit of falling without a knockdown → air → landing', () => {
    // The light hits the falling defender on 44: air stun; it lands on 70 into landing recovery.
    const ticks = trace(at(), script({ 0: A6, 41: A1 }), 80);
    expect(labels(ticks[44]!.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start air',
      'combo',
    ]);
    expect(actionOf(ticks[44])).not.toHaveProperty('down');
    expect(labels(ticks[70]!.events)).toEqual(['land', 'stun-start landing']);
    expect(labels(ticks[77]!.events)).toEqual(['stun-end', 'combo-end']);
    expect(ticks.flatMap((tick) => labels(tick.events))).not.toContain('stun-start down');
  });

  it('none of them advances during hitstop', () => {
    // The sweep's hitstop (ticks 8..11): down stays at 30; the launcher's (7..11): falling, grounded.
    for (let tick = 8; tick <= 11; tick++) expect(stunOf(sweep[tick])).toBe('down 30');
    for (let tick = 7; tick <= 11; tick++) {
      expect(actionOf(launch[tick])).toMatchObject({ stun: 'falling', velocity: { vy: 1800 } });
      expect(launch[tick]!.state.fighters[1].y).toBe(0);
    }
    // A frozen `down` at 0 and `wakeup` at 0 wait out the hitstop, then move on.
    for (const [action, next, event] of [
      [{ kind: 'stun', stun: 'down', frames: 0, velocity: null }, 'wakeup 11', 'stun-start wakeup'],
      [{ kind: 'stun', stun: 'wakeup', frames: 0, velocity: null }, 'neutral', 'stun-end'],
    ] as const) {
      const base = at();
      const [c0, c1] = base.combat;
      const frozen = deserializeState(
        serializeState({
          ...base,
          combat: [
            { ...c0, hitstop: 3 },
            { ...c1, action, hitstop: 3 },
          ],
        }),
      );
      const ticks = trace(frozen, () => [0, 0], 4);
      expect(ticks.slice(0, 3).map((tick) => stunOf(tick))).toEqual([
        `${action.stun} 0`,
        `${action.stun} 0`,
        `${action.stun} 0`,
      ]);
      expect(ticks.slice(0, 3).flatMap((tick) => tick.events)).toEqual([]);
      expect(stunOf(ticks[3])).toBe(next);
      expect(labels(ticks[3]!.events)).toEqual([event]);
    }
  });
});

describe('invulnerability while down', () => {
  /** Standing A5: a 70-frame active box along the ground in front of the fighter, `mid`. */
  const STAKE: Move = {
    id: 'stake',
    command: 'hop',
    stance: 'standing',
    startup: 0,
    active: 70,
    recovery: 0,
    hitboxes: [
      {
        from: 0,
        to: 69,
        boxes: [
          {
            ...MOVE_SET_SWEEP.hitboxes[0]!.boxes[0]!,
            knockdown: undefined,
            y: 0,
            height: 12_000,
            level: 'mid',
          },
        ],
      },
    ],
    hurtboxes: [],
    cancels: [],
  };
  const data: FighterCombatData = {
    ...FIGHTER,
    // First: A5 also fires the move set's `throw` (ticket 0323).
    moves: [JSON.parse(JSON.stringify(STAKE)) as Move, ...FIGHTER.moves],
  };
  /** Player 1 down for 10 frames, player 0 starting the stake on frame 0. */
  const downed = (): SimulationState => {
    const base = at(86_000, 93_000, { commands: [...COMMANDS, HOP], combat: [data, data] });
    const [c0, c1] = base.combat;
    const action = { kind: 'stun', stun: 'down', frames: 10, velocity: null } as const;
    return deserializeState(serializeState({ ...base, combat: [c0, { ...c1, action }] }));
  };

  it.each([
    ['does nothing', 0, 'hit'],
    ['holds back', RIGHT, 'block'],
  ] as const)(
    'nothing hits it while down or waking up; on `stun-end` the box hits one that %s',
    (_name, p1, outcome) => {
      const ticks = trace(
        downed(),
        script({ 0: A5 }, () => p1),
        30,
      );
      // Down on 0..9, wakeup on 10..21 (stun-start on 10), control on 22.
      expect(labels(ticks[10]!.events)).toEqual(['stun-start wakeup']);
      for (let tick = 0; tick <= 21; tick++) {
        const { state, events } = ticks[tick]!;
        expect(state.combat[0].action, `tick ${tick}`).toMatchObject({ move: 'stake' });
        expect(combatBoxes(state.combat, state.fighters)[0].hitboxes, `tick ${tick}`).toHaveLength(
          1,
        );
        expect(combatBoxes(state.combat, state.fighters)[1].hurtboxes, `tick ${tick}`).toEqual([]);
        expect(
          events.filter((e) => e.type === 'hit' || e.type === 'block'),
          `tick ${tick}`,
        ).toEqual([]);
      }
      expect(labels(ticks[22]!.events).slice(0, 2)).toEqual(['stun-end', outcome]);
    },
  );
});

describe('reversal on wake-up', () => {
  // The sweep from `at()` gives player 1 control on A = 54.
  const A = 54;
  const startOf = (command: number, buffer = 5) => {
    const p1Data = { ...FIGHTER, buffer };
    const options = { ...OPTIONS, combat: [FIGHTER, p1Data] } as const;
    const ticks = trace(
      at(86_000, 93_000, options),
      script(
        { 1: DOWN | InputBit.A3 },
        (f) => (f === command ? A1 : 0),
        (f) => (f < 30 ? DOWN : 0),
      ),
      A + 3,
    );
    expect(labels(ticks[A]!.events)[0], `command ${command}`).toBe('stun-end');
    return ticks.flatMap((tick) =>
      tick.events.filter((event) => event.type === 'move-start' && event.player === 1),
    );
  };
  const started = [{ type: 'move-start', frame: A, player: 1, move: 'light' }];

  it('with buffer 5: a command on A − 6 starts nothing; on A − 5 … A it starts on A', () => {
    expect(startOf(A - 6)).toEqual([]);
    for (let command = A - 5; command <= A; command++) {
      expect(startOf(command), `command ${command}`).toEqual(started);
    }
  });

  it('with buffer 0: only a command on A starts', () => {
    for (let command = A - 6; command < A; command++) {
      expect(startOf(command, 0), `command ${command}`).toEqual([]);
    }
    expect(startOf(A, 0)).toEqual(started);
  });
});

describe('combos', () => {
  const COMBO_DATA: FighterCombatData = {
    ...FIGHTER,
    scaling: [100, 50, 25],
    maxAirHits: 2,
  };
  /** Launcher on 0, re-launched in the air on 37 and 78, and a fourth launcher on 121. */
  const JUGGLE = script({ 0: A6, 37: A6, 78: A6, 121: A6 });
  const juggle = (data: FighterCombatData) =>
    trace(at(86_000, 93_000, { ...OPTIONS, combat: [data, FIGHTER] }), JUGGLE, 150);

  it('a launcher juggle: scaled damage, the juggle limit and one `combo-end` at the knockdown', () => {
    const ticks = juggle(COMBO_DATA);
    const events = ticks.flatMap((tick) => tick.events);
    const of = (type: string) => events.filter((event) => event.type === type);
    expect(of('hit').map((e) => [e.frame, 'damage' in e && e.damage])).toEqual([
      [6, 60],
      [43, 30],
      [85, 15],
    ]);
    // airHits leaves the launching hit out.
    expect([6, 43, 85].map((tick) => ticks[tick]!.state.combat[0].combo)).toEqual([
      { hits: 1, damage: 60, airHits: 0 },
      { hits: 2, damage: 90, airHits: 1 },
      { hits: 3, damage: 105, airHits: 2 },
    ]);
    // The fourth launcher overlaps the falling defender on 127..129 but does not hit.
    const boxes = (tick: number) =>
      combatBoxes(ticks[tick]!.state.combat, ticks[tick]!.state.fighters);
    expect(boxes(127)[0].hitboxes).toHaveLength(1);
    expect(ticks[129]!.state.combat[0].action).toMatchObject({ move: 'launcher', connected: [] });
    // Without the limit the same launcher hits.
    const unlimited = juggle({ ...COMBO_DATA, maxAirHits: undefined });
    expect(unlimited.flatMap((t) => t.events).filter((e) => e.type === 'hit')).toHaveLength(4);

    expect(of('combo-end')).toEqual([
      { type: 'combo-end', frame: 131, attacker: 0, defender: 1, hits: 3, damage: 105 },
    ]);
    expect(labels(ticks[131]!.events)).toEqual(['land', 'stun-start down', 'combo-end']);
    expect(ticks[131]!.state.combat[0].combo).toBeNull();
    expect(ticks[131]!.state.combat[1].health).toBe(1000 - 105);
  });

  it('a sweep gives `combo` then `combo-end` on its hit tick, and none at the wake-up', () => {
    const ticks = trace(at(), SWEEP, 60);
    expect(ticks[7]!.events.filter((e) => e.type === 'combo' || e.type === 'combo-end')).toEqual([
      { type: 'combo', frame: 7, attacker: 0, defender: 1, hits: 1, damage: 70 },
      { type: 'combo-end', frame: 7, attacker: 0, defender: 1, hits: 1, damage: 70 },
    ]);
    expect(ticks[7]!.state.combat[0].combo).toBeNull();
    expect(ticks.slice(8).flatMap((t) => labels(t.events))).not.toContain('combo-end');
    // A training dummy is back at full health on the knockdown tick.
    const refill = { ...FIGHTER, refillOnComboEnd: true };
    const dummy = trace(at(86_000, 93_000, { ...OPTIONS, combat: [FIGHTER, refill] }), SWEEP, 8);
    expect(dummy[7]!.state.combat[1].health).toBe(1000);
  });
});

describe('move-set frame tables (combat README)', () => {
  const first = (ticks: readonly Tick[], match: (event: SimulationEvent) => boolean) =>
    ticks.flatMap((tick) => tick.events).find(match)?.frame;

  it('sweep: knockdown advantage = knockdown.frames + WAKE_UP_FRAMES − (T − 1 − k)', () => {
    const ticks = trace(at(), SWEEP, 60);
    const hit = first(ticks, (e) => e.type === 'hit');
    const attackerFree = first(ticks, (e) => e.type === 'move-end' && e.player === 0);
    const defenderFree = first(ticks, (e) => e.type === 'stun-end' && e.player === 1);
    expect([hit, attackerFree, defenderFree]).toEqual([7, 32, 54]);
    const T = 27;
    const k = 6;
    const knockdown = MOVE_SET_SWEEP.hitboxes[0]!.boxes[0]!.knockdown!.frames;
    expect(defenderFree! - attackerFree!).toBe(knockdown + WAKE_UP_FRAMES - (T - 1 - k));
    expect(defenderFree! - attackerFree!).toBe(22);
  });

  it('launcher: lands on L, control on L + knockdown.frames + 1 + WAKE_UP_FRAMES', () => {
    const ticks = trace(at(), LAUNCH, 80);
    const L = first(ticks, (e) => e.type === 'land' && e.player === 1)!;
    const knockdown = MOVE_SET_LAUNCHER.hitboxes[0]!.boxes[0]!.knockdown!.frames;
    expect(L).toBe(48);
    expect(first(ticks, (e) => e.type === 'move-end' && e.player === 0)).toBe(28);
    expect(first(ticks, (e) => e.type === 'stun-end' && e.player === 1)).toBe(
      L + knockdown + 1 + WAKE_UP_FRAMES,
    );
    expect(L + knockdown + 1 + WAKE_UP_FRAMES).toBe(73);
  });

  describe('mirror symmetry', () => {
    const swapPlayer = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
    const mirrorState = (state: SimulationState): SimulationState => {
      const [p0, p1] = state.fighters;
      return { ...state, fighters: [mirrorFighter(p1, WIDTH), mirrorFighter(p0, WIDTH)] };
    };
    /** Contact x mirrors to W − x or W − x − 1 by the parity of the intersection (README). */
    const mirrorOf = (event: SimulationEvent): SimulationEvent => {
      if (event.type === 'hit' || event.type === 'block') {
        return {
          ...event,
          attacker: swapPlayer(event.attacker),
          defender: swapPlayer(event.defender),
          contact: { x: 0, y: event.contact.y },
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
    const noContact = (event: SimulationEvent): SimulationEvent =>
      event.type === 'hit' || event.type === 'block'
        ? { ...event, contact: { x: 0, y: event.contact.y } }
        : event;

    it.each([
      ['sweep', SWEEP],
      ['launcher', LAUNCH],
    ] as const)('the %s mirrors exactly with the players swapped', (_name, inputs) => {
      const state = at(40_000, 46_000);
      const swapped: InputProvider = (frame) => {
        const [p0, p1] = mirrorInputs(inputs(frame));
        return [p1, p0];
      };
      const ticks = trace(state, inputs, 80);
      const mirrored = trace(mirrorState(state), swapped, 80);
      expect(ticks.some((tick) => labels(tick.events).includes('stun-start wakeup'))).toBe(true);
      ticks.forEach((tick, i) => {
        const other = mirrored[i]!;
        const [f0, f1] = tick.state.fighters;
        const [c0, c1] = tick.state.combat;
        expect(other.state.fighters, `tick ${i}`).toEqual([
          mirrorFighter(f1, WIDTH),
          mirrorFighter(f0, WIDTH),
        ]);
        expect(other.state.combat, `tick ${i}`).toEqual([c1, c0]);
        expect(sorted(other.events.map(noContact)), `tick ${i}`).toEqual(
          sorted(tick.events.map(mirrorOf)),
        );
        const contacts = (events: readonly SimulationEvent[]) =>
          events.flatMap((event) => (event.type === 'hit' ? [event.contact.x] : []));
        contacts(other.events).forEach((x, n) => {
          expect(WIDTH - contacts(tick.events)[n]! - x, `tick ${i}`).toBeOneOf([0, 1]);
        });
      });
    });
  });
});

describe('determinism and restore', () => {
  /**
   * Launcher on 0 and a juggle re-launch on 37 (player 1 lands on 89 and goes down), then a
   * sweep on 120 after crouching on 119 against the woken-up player 1 (down from 126), which
   * reverses with a light pressed on 170, during its second wake-up: buffered, it starts on 173,
   * the tick control returns.
   */
  const SESSION: InputProvider = (frame) => {
    const p0 =
      { 0: A6, 37: A6, 120: DOWN | InputBit.A3 }[frame] ?? (frame >= 119 && frame < 150 ? DOWN : 0);
    return [p0, frame === 170 ? A1 : 0];
  };
  const COUNT = 220;
  const run = () => trace(at(), SESSION, COUNT);
  const ticks = run();

  it('covers falling, down, wakeup, a juggle, a sweep and a reversal', () => {
    const kinds = new Set(
      ticks.flatMap((tick) =>
        tick.events.flatMap((e) => (e.type === 'stun-start' ? [e.kind] : [])),
      ),
    );
    for (const kind of ['falling', 'down', 'wakeup'] as const) expect(kinds).toContain(kind);
    const hits = ticks.flatMap((tick) => tick.events.filter((e) => e.type === 'hit'));
    expect(hits.slice(0, 3).map((e) => [e.frame, 'move' in e && e.move])).toEqual([
      [6, 'launcher'],
      [43, 'launcher'],
      [126, 'sweep'],
    ]);
    const reversal = ticks.flatMap((tick) =>
      tick.events.filter((e) => e.type === 'move-start' && e.player === 1),
    );
    expect(reversal).toHaveLength(1);
    const wake = ticks.findIndex((tick, i) => i > 126 && labels(tick.events).includes('stun-end'));
    expect(wake).toBe(173);
    expect(reversal[0]).toMatchObject({ frame: 173, move: 'light' });
  });

  // A second full trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    () => {
      expect(run().map((t) => serializeState(t.state))).toEqual(
        ticks.map((t) => serializeState(t.state)),
      );
      let state = at();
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

  it('writes the current schemaVersion (12) and rejects version-2 input', () => {
    const json = serializeState(ticks[50]!.state);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 12 });
    expect(() =>
      deserializeState(JSON.stringify({ schemaVersion: 2, state: ticks[50]!.state })),
    ).toThrow('Unsupported simulation state schemaVersion 2; supported: 12');
  });
});
