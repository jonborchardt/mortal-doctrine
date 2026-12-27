// Throws and throw techs through `step` (ticket 0323): connect and whiff, each throw protection
// rule with its boundary, the forward and back throw frame tables (the combat README's), the
// corner, the tech window and the tech pushback tables, simultaneous throws, strike versus throw,
// mirror symmetry, determinism and restore on every tick; no tech for a fighter grabbed in its
// move's recovery (ticket 0692). The pure rules and the schema are in
// packages/combat/tests/throw.test.ts.
import { combatBoxes, type FighterCombatData, type Move } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  COMBAT_LAB_ARENA,
  MOVE_SET_BACK_THROW,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  MOVE_SET_THROW_DATA,
  moveSetCommands,
  moveSetFighter,
  THROW_SCENARIO,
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
  MOVE_SET_OVERHEAD,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A5 } = InputBit;
const WIDTH = 96_000;
const THROW = MOVE_SET_THROW_DATA;
const { window: WINDOW, recovery: RECOVERY, pushback: PUSHBACK } = THROW.tech;
const PROTECTION = FIGHTER.throwProtection!;
const FRICTION = 400;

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
/** Mid-screen, 7000 apart: in the throw box's reach. */
const MID = () => at(40_000, 47_000);

/** `state` with player 1's action replaced (validated through a serialization round trip). */
function withP1(state: SimulationState, action: SimulationState['combat'][1]['action']) {
  const [c0, c1] = state.combat;
  return deserializeState(serializeState({ ...state, combat: [c0, { ...c1, action }] }));
}

/** `p0` presses on the frames of `presses`; player 1 does `p1`. */
const script =
  (
    presses: Readonly<Record<number, number>>,
    p1: (frame: number) => number = () => 0,
  ): InputProvider =>
  (frame) => [presses[frame] ?? 0, p1(frame)];

/** Player 0's forward throw on frame 0: it connects on its first active frame, tick 3. */
const FORWARD = script({ 0: A5 });
/** Player 0's back throw on frame 0 (back is LEFT for a fighter facing right). */
const BACKWARD = script({ 0: LEFT | A5 });
/** The connect tick of a throw pressed on frame 0. */
const H = MOVE_SET_THROW.startup;

/** `{ type, … }` summaries of the combat events of one tick (commands and movement left out). */
const labels = (events: readonly SimulationEvent[]) =>
  events
    .filter((event) => !['command', 'jump', 'land', 'wall-contact'].includes(event.type))
    .map((event) =>
      event.type === 'stun-start'
        ? `stun-start ${event.kind} P${event.player + 1}`
        : 'player' in event
          ? `${event.type} P${event.player + 1}`
          : event.type,
    );
const actionOf = (tick: Tick | undefined, player: 0 | 1 = 1) => tick?.state.combat[player].action;
const throws = (ticks: readonly Tick[]) =>
  ticks.flatMap((tick) => tick.events.filter((event) => event.type === 'throw'));
/** The first tick with a `throw` event, or -1. */
const thrownOn = (ticks: readonly Tick[]) =>
  ticks.findIndex((tick) => tick.events.some((event) => event.type === 'throw'));

describe('connect and whiff', () => {
  it('connects on a grounded neutral defender: `throw`, `throw` / `thrown` actions', () => {
    const ticks = trace(MID(), FORWARD, H + 2);
    expect(labels(ticks[H]!.events)).toEqual(['throw', 'stun-start thrown P2']);
    expect(throws(ticks)).toEqual([
      { type: 'throw', frame: H, attacker: 0, defender: 1, move: 'throw' },
    ]);
    expect(actionOf(ticks[H], 0)).toEqual({ kind: 'throw', move: 'throw', frame: 0 });
    expect(actionOf(ticks[H])).toEqual({ kind: 'stun', stun: 'thrown', frames: 0, velocity: null });
    // A thrown fighter has no hurtboxes; on the connect tick the thrower still shows the throw box
    // that connected (its move's box at its end-of-tick position), and from the next tick none.
    const boxes = combatBoxes(ticks[H]!.state.combat, ticks[H]!.state.fighters);
    expect(boxes[1].hurtboxes).toEqual([]);
    const thrower = ticks[H]!.state.fighters[0];
    const { box } = MOVE_SET_THROW_DATA;
    expect(thrower.facing).toBe(1);
    expect(boxes[0].throw).toEqual({ ...box, x: thrower.x + box.x, y: thrower.y + box.y });
    const next = combatBoxes(ticks[H + 1]!.state.combat, ticks[H + 1]!.state.fighters);
    expect(actionOf(ticks[H + 1], 0)).toEqual({ kind: 'throw', move: 'throw', frame: 1 });
    expect(next[0].throw).toBeUndefined();
  });

  it.each([
    ['a standing guard', RIGHT],
    ['a crouching guard', RIGHT | DOWN],
  ])('throws a defender holding back (%s), with no `block`', (_name, guard) => {
    // Against the wall, so a standing guard does not walk out of reach.
    const ticks = trace(
      at(),
      script({ 0: A5 }, () => guard),
      H + 1,
    );
    expect(labels(ticks[H]!.events)).toEqual(['throw', 'stun-start thrown P2']);
    expect(ticks.flatMap((tick) => labels(tick.events))).not.toContain('block');
  });

  it('throws a defender in a move: its move ends `interrupted`', () => {
    // Player 1's overhead (12 frames of startup) starts on frame 0 too.
    const ticks = trace(
      MID(),
      script({ 0: A5 }, (f) => (f === 0 ? A2 : 0)),
      H + 1,
    );
    expect(labels(ticks[H]!.events)).toEqual(['throw', 'move-end P2', 'stun-start thrown P2']);
    expect(ticks[H]!.events.find((event) => event.type === 'move-end')).toMatchObject({
      player: 1,
      move: 'overhead',
      reason: 'interrupted',
    });
  });

  it('whiffs out of range and ends `completed` after its 25 frames', () => {
    const ticks = trace(at(40_000, 49_000), FORWARD, 30);
    expect(throws(ticks)).toEqual([]);
    expect(
      ticks.flatMap((tick) => tick.events.filter((event) => event.type === 'move-end')),
    ).toEqual([{ type: 'move-end', frame: 25, player: 0, move: 'throw', reason: 'completed' }]);
    // The box was out (on frames 3 and 4) and just short of the hurtbox: 8000 is out of reach.
    expect(combatBoxes(ticks[H]!.state.combat, ticks[H]!.state.fighters)[0].throw).toEqual({
      x: 41_000,
      y: 5000,
      width: 5000,
      height: 6000,
    });
  });
});

describe('the Combat Lab throw scenario', () => {
  it('whiffs from the lab start: throw box on move frames 3 and 4 only, no contact', () => {
    const { start, inputs, commands, data, move } = THROW_SCENARIO;
    expect(move).toBe(MOVE_SET_THROW);
    const initial = createInitialState({
      commands: commands!,
      combat: [data!, data!],
      arena: COMBAT_LAB_ARENA,
    });
    const ticks = trace(initial, inputs, start + 30);
    const starts = ticks.flatMap((tick) => tick.events.filter((e) => e.type === 'move-start'));
    expect(starts).toEqual([{ type: 'move-start', frame: start, player: 0, move: 'throw' }]);
    // The state after `start + k + 1` ticks shows move frame `k`.
    const throwBox = (k: number) => {
      const { state } = ticks[start + k]!;
      expect(state.combat[0].action).toMatchObject({ kind: 'move', move: 'throw', frame: k });
      return combatBoxes(state.combat, state.fighters)[0].throw;
    };
    expect(throwBox(2)).toBeUndefined();
    expect(throwBox(3)).toBeDefined();
    expect(throwBox(4)).toBeDefined();
    expect(throwBox(5)).toBeUndefined();
    const types = ticks.flatMap((tick) => tick.events.map((event) => event.type));
    expect(types).not.toContain('throw');
    expect(types).not.toContain('hit');
    expect(types).not.toContain('block');
    expect(ticks.flatMap((tick) => tick.events.filter((e) => e.type === 'move-end'))).toEqual([
      { type: 'move-end', frame: start + 25, player: 0, move: 'throw', reason: 'completed' },
    ]);
    expect(ticks.at(-1)!.state.combat[1].health).toBe(data!.maxHealth);
  });
});

describe('throw protection', () => {
  /** The throw with a 60-frame active window from frame 0, so it tests on every tick. */
  const HELD_THROW: Move = { ...MOVE_SET_THROW, startup: 0, active: 60, recovery: 0 };
  const DATA: FighterCombatData = {
    ...FIGHTER,
    moves: FIGHTER.moves.map((move) => (move.id === 'throw' ? HELD_THROW : move)),
  };
  const options = { ...OPTIONS, combat: [DATA, DATA] } as const;
  const THROWING = script({ 0: A5 });
  const stunned = (stun: 'hitstun' | 'blockstun' | 'down', frames: number) =>
    trace(
      withP1(at(86_000, 93_000, options), { kind: 'stun', stun, frames, velocity: null }),
      THROWING,
      40,
    );

  it('is not thrown while airborne, though the box overlaps its hurtbox', () => {
    const ticks = trace(
      at(40_000, 47_000, options),
      script({ 0: A5 }, (f) => (f === 0 ? UP : 0)),
      60,
    );
    const landed = ticks.findIndex((tick, i) => i > 0 && tick.state.fighters[1].grounded);
    expect(landed).toBeGreaterThan(20);
    for (let tick = 0; tick < landed; tick++) {
      expect(ticks[tick]!.state.fighters[1].grounded, `tick ${tick}`).toBe(false);
    }
    const overlapping = ticks.slice(0, landed).filter(({ state }) => {
      const [own, other] = combatBoxes(state.combat, state.fighters);
      return other.hurtboxes.some(
        (box) =>
          own.throw &&
          own.throw.x < box.x + box.width &&
          box.x < own.throw.x + own.throw.width &&
          own.throw.y < box.y + box.height &&
          box.y < own.throw.y + own.throw.height,
      );
    });
    expect(overlapping.length).toBeGreaterThan(0);
    // Thrown on the landing tick: grounded at the end of it, and a jump's landing is not a stun.
    expect(thrownOn(ticks)).toBe(landed);
  });

  it('is not thrown while in hitstun', () => {
    // Hitstun 3: stun-end on 3.
    const ticks = stunned('hitstun', 3);
    for (let tick = 0; tick < 3; tick++) {
      expect(actionOf(ticks[tick]), `tick ${tick}`).toMatchObject({ stun: 'hitstun' });
    }
    expect(thrownOn(ticks)).toBeGreaterThan(2);
  });

  it('is not thrown while in blockstun', () => {
    const ticks = stunned('blockstun', 3);
    for (let tick = 0; tick < 3; tick++) {
      expect(actionOf(ticks[tick]), `tick ${tick}`).toMatchObject({ stun: 'blockstun' });
    }
    expect(thrownOn(ticks)).toBeGreaterThan(2);
  });

  it('is not thrown on any tick of `down` and `wakeup`', () => {
    // Down 10: down on 0..9, wakeup on 10..21, stun-end on 22.
    const ticks = stunned('down', 10);
    for (let tick = 0; tick <= 21; tick++) {
      expect(actionOf(ticks[tick]), `tick ${tick}`).toMatchObject({
        stun: tick < 10 ? 'down' : 'wakeup',
      });
    }
    expect(thrownOn(ticks)).toBeGreaterThan(21);
  });

  it.each([
    ['hitstun', 3, 3],
    ['blockstun', 3, 3],
    ['wake-up', 10, 22],
  ] as const)(
    'after %s ends on E: protected through E + throwProtection − 1, thrown on E + throwProtection',
    (kind, frames, E) => {
      const ticks = stunned(kind === 'wake-up' ? 'down' : kind, frames);
      expect(labels(ticks[E]!.events)).toEqual(['stun-end P2']);
      expect(ticks[E]!.state.combat[1].throwProtected).toBe(PROTECTION);
      expect(ticks[E + PROTECTION - 1]!.state.combat[1].throwProtected).toBe(1);
      // The box overlaps the neutral defender's hurtbox on every protected tick.
      for (let tick = E; tick < E + PROTECTION; tick++) {
        const { state, events } = ticks[tick]!;
        expect(state.combat[1].action, `tick ${tick}`).toEqual({ kind: 'neutral' });
        expect(combatBoxes(state.combat, state.fighters)[0].throw, `tick ${tick}`).toBeDefined();
        expect(labels(events), `tick ${tick}`).not.toContain('throw');
      }
      expect(thrownOn(ticks)).toBe(E + PROTECTION);
      expect(ticks[E + PROTECTION]!.state.combat[1]).not.toHaveProperty('throwProtected');
    },
  );
});

describe('throw sequence (combat README frame table)', () => {
  /** Damage, release, down and wake-up ticks of a throw that connected on `H`. */
  const table = (ticks: readonly Tick[], move: string) => {
    const at = (i: number) => labels(ticks[i]!.events);
    expect(at(H)).toEqual(['throw', 'stun-start thrown P2']);
    for (let i = H + 1; i < H + THROW.damageFrame; i++) expect(at(i), `tick ${i}`).toEqual([]);
    expect(ticks[H + THROW.damageFrame]!.events.filter((e) => e.type !== 'command')).toEqual([
      {
        type: 'hit',
        frame: H + THROW.damageFrame,
        attacker: 0,
        defender: 1,
        move,
        damage: THROW.damage,
        contact: { x: ticks[H + THROW.damageFrame - 1]!.state.fighters[1].x, y: 0 },
      },
      { type: 'combo', frame: 23, attacker: 0, defender: 1, hits: 1, damage: THROW.damage },
      { type: 'combo-end', frame: 23, attacker: 0, defender: 1, hits: 1, damage: THROW.damage },
      // The thrown fighter's `gainOnBeingHit` (ticket 0635).
      {
        type: 'resource-change',
        frame: 23,
        player: 1,
        resource: 'meter',
        amount: 5,
        value: 5,
        cause: 'being-hit',
      },
    ]);
    expect(ticks[H + THROW.damageFrame - 1]!.state.combat[1].health).toBe(1000);
    expect(ticks[H + THROW.damageFrame]!.state.combat[1].health).toBe(1000 - THROW.damage);
    for (let i = H + THROW.damageFrame + 1; i < H + THROW.frames; i++) {
      expect(at(i), `tick ${i}`).toEqual([]);
      expect(actionOf(ticks[i], 0), `tick ${i}`).toEqual({ kind: 'throw', move, frame: i - H });
    }
    const release = H + THROW.frames;
    expect(at(release)).toEqual(['move-end P1', 'stun-start down P2']);
    expect(ticks[release]!.events.find((e) => e.type === 'move-end')).toMatchObject({
      move,
      reason: 'completed',
    });
    expect(actionOf(ticks[release], 0)).toEqual({ kind: 'neutral' });
    expect(actionOf(ticks[release])).toEqual({
      kind: 'stun',
      stun: 'down',
      frames: THROW.knockdown,
      velocity: null,
    });
    // Down for 30, wake-up 12: `stun-start wakeup` on release + 31, `stun-end` 12 ticks later.
    expect(at(release + THROW.knockdown + 1)).toEqual(['stun-start wakeup P2']);
    expect(at(release + THROW.knockdown + 13)).toEqual(['stun-end P2']);
    expect([H, 23, 43, 74, 86]).toEqual([
      H,
      H + THROW.damageFrame,
      release,
      release + THROW.knockdown + 1,
      release + THROW.knockdown + 13,
    ]);
    return release;
  };

  it('forward throw: damage on H + 20, release on H + 40, the defender 8000 in front', () => {
    const ticks = trace(MID(), FORWARD, 90);
    const release = table(ticks, 'throw');
    expect(ticks[release - 1]!.state.fighters.map((f) => f.x)).toEqual([40_000, 47_000]);
    expect(ticks[release]!.state.fighters.map((f) => [f.x, f.facing])).toEqual([
      [40_000, 1],
      [48_000, -1],
    ]);
  });

  it('back throw: the same table, the defender 8000 behind; the thrower turns, it does not', () => {
    const ticks = trace(MID(), BACKWARD, 90);
    const release = table(ticks, 'back-throw');
    expect(ticks[release]!.state.fighters.map((f) => [f.x, f.facing])).toEqual([
      [40_000, -1],
      [32_000, -1],
    ]);
    // The downed defender keeps its old facing until control returns, then turns.
    expect(ticks[release + THROW.knockdown + 13]!.state.fighters[1].facing).toBe(1);
  });

  it('back throw with the thrower’s back to the wall: movement puts the defender in front', () => {
    // Player 0 at its left wall clamp (3000): placed at −5000, clamped to 3000, then the pushbox
    // rule (left by start-of-tick x on a tie) pushes it out to the right, the full overlap.
    const ticks = trace(at(3000, 10_000), BACKWARD, 50);
    const release = H + THROW.frames;
    expect(labels(ticks[release]!.events)).toEqual(['move-end P1', 'stun-start down P2']);
    expect(ticks[release - 1]!.state.fighters.map((f) => f.x)).toEqual([3000, 10_000]);
    expect(ticks[release]!.state.fighters.map((f) => [f.x, f.facing])).toEqual([
      [3000, 1],
      [9000, -1],
    ]);
  });
});

describe('throw tech', () => {
  /** Player 0's throw on 0; player 1 presses `input` on `tech`. */
  const teching = (tech: number, input = A5, state = MID()) =>
    trace(
      state,
      script({ 0: A5 }, (f) => (f === tech ? input : 0)),
      H + RECOVERY + 20,
    );
  const techs = (ticks: readonly Tick[]) =>
    ticks.flatMap((tick) => tick.events.filter((event) => event.type === 'throw-tech'));

  it.each([H + 1, H + WINDOW])('the defender’s throw command on %i breaks the throw', (tech) => {
    const ticks = teching(tech);
    expect(techs(ticks)).toEqual([{ type: 'throw-tech', frame: tech, player: 1 }]);
    expect(ticks.flatMap((tick) => tick.events).some((e) => e.type === 'hit')).toBe(false);
  });

  it('on H + window + 1 it does not', () => {
    const ticks = teching(H + WINDOW + 1);
    expect(techs(ticks)).toEqual([]);
    expect(actionOf(ticks[H + WINDOW + 1], 0)).toMatchObject({ kind: 'throw' });
  });

  it('back + A5 (both throw commands fire) is one tech', () => {
    const ticks = teching(H + 2, RIGHT | A5);
    const commands = ticks[H + 2]!.events.flatMap((e) =>
      e.type === 'command' && e.player === 1 ? [e.command] : [],
    );
    expect(commands.sort()).toEqual(['back-throw', 'throw']);
    expect(techs(ticks)).toEqual([{ type: 'throw-tech', frame: H + 2, player: 1 }]);
  });

  it('pins the tech tick, the stun-ends, no damage and the pushback table mid-screen', () => {
    const T = H + 2;
    const ticks = teching(T);
    expect(labels(ticks[T]!.events)).toEqual([
      'throw-tech P2',
      'move-end P1',
      'stun-start blockstun P1',
      'stun-start blockstun P2',
    ]);
    expect(ticks[T]!.events.find((e) => e.type === 'move-end')).toMatchObject({
      move: 'throw',
      reason: 'interrupted',
    });
    for (const player of [0, 1] as const) {
      expect(actionOf(ticks[T], player)).toEqual({
        kind: 'stun',
        stun: 'blockstun',
        frames: RECOVERY,
        velocity: { vx: PUSHBACK, vy: 0 },
      });
    }
    expect(labels(ticks[T + 1 + RECOVERY]!.events)).toEqual(['stun-end P1', 'stun-end P2']);
    for (let i = T + 1; i < T + 1 + RECOVERY; i++) expect(labels(ticks[i]!.events)).toEqual([]);
    expect(ticks.at(-1)!.state.combat.map((c) => c.health)).toEqual([1000, 1000]);
    // [p0 x, p0 vx, p1 x, p1 vx] from T to T + 1 + recovery.
    const rows = ticks.slice(T, T + 2 + RECOVERY).map(({ state }) => {
      const [p0, p1] = state.fighters;
      return [p0.x, p0.vx, p1.x, p1.vx];
    });
    const still = [38_800, 0, 48_200, 0];
    expect(rows).toEqual([
      [40_000, 0, 47_000, 0],
      [40_000 - PUSHBACK, -PUSHBACK, 47_000 + PUSHBACK, PUSHBACK],
      [38_800, -PUSHBACK + FRICTION, 48_200, PUSHBACK - FRICTION],
      ...Array.from({ length: RECOVERY - 1 }, () => still),
    ]);
  });

  it('with the defender’s back to the wall: it stays, the thrower moves 2 × pushback', () => {
    const T = H + 2;
    // Player 1 at its right wall clamp (93000).
    const ticks = teching(T, A5, at(86_000, 93_000));
    const rows = ticks.slice(T, T + 4).map(({ state }) => state.fighters.map((f) => [f.x, f.vx]));
    expect(rows).toEqual([
      [
        [86_000, 0],
        [93_000, 0],
      ],
      [
        [86_000 - 2 * PUSHBACK, -PUSHBACK],
        [93_000, PUSHBACK],
      ],
      [
        [86_000 - 2 * PUSHBACK - 2 * (PUSHBACK - FRICTION), -PUSHBACK + FRICTION],
        [93_000, PUSHBACK - FRICTION],
      ],
      [
        [86_000 - 2 * PUSHBACK - 2 * (PUSHBACK - FRICTION), 0],
        [93_000, 0],
      ],
    ]);
  });
});

/**
 * Player 0's heavy (19 frames: recovery on move frames 7..18) on frame 0 against player 1 at its
 * wall, blocked standing (blockstun ends on tick 20). Player 1 presses throw on `press`; player 0
 * presses its own throw command on `tech`.
 */
const blockedHeavy = (press: number, tech: number): InputProvider =>
  script({ 0: A3, [tech]: A5 }, (f) => (f < press ? RIGHT : f === press ? A5 : 0));
/** Player 1's throw pressed on 20 connects on 23 (heavy frame 18), on 21 one tick later. */
const LAST_RECOVERY = 23;
const RECOVERY_THROW = blockedHeavy(20, LAST_RECOVERY + 1);

describe('a throw that grabs a fighter in its move’s recovery (ticket 0692)', () => {
  const techs = (ticks: readonly Tick[]) =>
    ticks.flatMap((tick) => tick.events.filter((event) => event.type === 'throw-tech'));

  it('cannot be teched: no `throw-tech`, the throw deals its damage on its damage frame', () => {
    const ticks = trace(at(), RECOVERY_THROW, LAST_RECOVERY + THROW.frames + 1);
    const H = LAST_RECOVERY;
    expect(ticks[4]!.events.some((event) => event.type === 'block')).toBe(true);
    expect(actionOf(ticks[H - 1], 0)).toMatchObject({ kind: 'move', move: 'heavy', frame: 17 });
    expect(throws(ticks)).toEqual([
      { type: 'throw', frame: H, attacker: 1, defender: 0, move: 'throw' },
    ]);
    expect(labels(ticks[H]!.events)).toEqual(['throw', 'move-end P1', 'stun-start thrown P1']);
    expect(actionOf(ticks[H], 0)).toEqual({
      kind: 'stun',
      stun: 'thrown',
      frames: 0,
      velocity: null,
      untechable: true,
    });
    // Player 0's throw command fires inside the window, and does nothing.
    expect(H + 1).toBeLessThanOrEqual(H + WINDOW);
    expect(
      ticks[H + 1]!.events.some(
        (event) => event.type === 'command' && event.player === 0 && event.command === 'throw',
      ),
    ).toBe(true);
    expect(techs(ticks)).toEqual([]);
    expect(ticks[H + THROW.damageFrame]!.events[0]).toMatchObject({
      type: 'hit',
      frame: H + THROW.damageFrame,
      attacker: 1,
      defender: 0,
      move: 'throw',
      damage: THROW.damage,
    });
    expect(ticks[H + THROW.damageFrame]!.state.combat[0].health).toBe(1000 - THROW.damage);
  });

  it.each([1, WINDOW])('cannot be teched on connect + %i either', (offset) => {
    const ticks = trace(at(), blockedHeavy(20, LAST_RECOVERY + offset), LAST_RECOVERY + 30);
    expect(thrownOn(ticks)).toBe(LAST_RECOVERY);
    expect(techs(ticks)).toEqual([]);
  });

  it('boundary: grabbed on the last recovery frame no tech, grabbed neutral one tick later a tech', () => {
    const late = trace(at(), blockedHeavy(21, LAST_RECOVERY + 2), LAST_RECOVERY + 10);
    // Player 1's throw connects on 24, the tick player 0's heavy ends.
    expect(thrownOn(late)).toBe(LAST_RECOVERY + 1);
    expect(labels(late[LAST_RECOVERY + 1]!.events)).toEqual([
      'move-end P1',
      'throw',
      'stun-start thrown P1',
    ]);
    expect(actionOf(late[LAST_RECOVERY + 1], 0)).toEqual({
      kind: 'stun',
      stun: 'thrown',
      frames: 0,
      velocity: null,
    });
    expect(techs(late)).toEqual([{ type: 'throw-tech', frame: LAST_RECOVERY + 2, player: 0 }]);
    const early = trace(at(), RECOVERY_THROW, LAST_RECOVERY + 10);
    expect(thrownOn(early)).toBe(LAST_RECOVERY);
    expect(techs(early)).toEqual([]);
  });

  describe('a throw that grabs a fighter outside recovery still techs', () => {
    /** The heavy with no hitbox, on player 0 only: it never touches the thrower. */
    const HITLESS: FighterCombatData = {
      ...FIGHTER,
      moves: FIGHTER.moves.map((move) => (move.id === 'heavy' ? { ...move, hitboxes: [] } : move)),
    };
    const options = { ...OPTIONS, combat: [HITLESS, FIGHTER] } as const;
    /** Player 1's throw on 10 connects on 13; player 0's heavy on `heavy`, the tech on 14. */
    const grabbed = (heavy: number) =>
      trace(
        at(40_000, 47_000, options),
        script({ [heavy]: A3, 14: A5 }, (f) => (f === 10 ? A5 : 0)),
        40,
      );

    it.each([
      ['startup', 12, 1, true],
      ['active', 8, 5, true],
      ['recovery', 4, 9, false],
    ] as const)('in its %s (heavy frame on the connect tick)', (_phase, heavy, frame, tech) => {
      const ticks = grabbed(heavy);
      expect(thrownOn(ticks)).toBe(13);
      expect(actionOf(ticks[12], 0)).toMatchObject({
        kind: 'move',
        move: 'heavy',
        frame: frame - 1,
      });
      expect(techs(ticks)).toEqual(tech ? [{ type: 'throw-tech', frame: 14, player: 0 }] : []);
    });

    it('not in a move', () => {
      const ticks = grabbed(99);
      expect(thrownOn(ticks)).toBe(13);
      expect(techs(ticks)).toEqual([{ type: 'throw-tech', frame: 14, player: 0 }]);
    });
  });

  it('round-trips the untechable thrown stun at version 13 and rejects version 12', () => {
    const ticks = trace(at(), RECOVERY_THROW, LAST_RECOVERY + 2);
    const { state } = ticks[LAST_RECOVERY]!;
    expect(state.combat[0].action).toMatchObject({ untechable: true });
    const json = serializeState(state);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 13 });
    expect(deserializeState(json)).toEqual(state);
    expect(() => deserializeState(JSON.stringify({ schemaVersion: 12, state }))).toThrow(
      'Unsupported simulation state schemaVersion 12; supported: 13',
    );
  });
});

/** The players swapped and the arena mirrored. */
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
const swapped =
  (inputs: InputProvider): InputProvider =>
  (frame) => {
    const [p0, p1] = mirrorInputs(inputs(frame));
    return [p1, p0];
  };
/**
 * `event` as the mirrored run emits it. A throw's `hit` contact is the defender's origin, so it
 * mirrors exactly; a strike's mirrors to W − x or W − x − 1 by parity and is left out.
 */
const mirrorOf = (event: SimulationEvent): SimulationEvent => {
  if (event.type === 'hit' || event.type === 'block') {
    const contact =
      event.move === 'throw' || event.move === 'back-throw'
        ? { x: WIDTH - event.contact.x, y: event.contact.y }
        : { x: 0, y: event.contact.y };
    return {
      ...event,
      attacker: swapPlayer(event.attacker),
      defender: swapPlayer(event.defender),
      contact,
    };
  }
  if (event.type === 'combo' || event.type === 'combo-end' || event.type === 'throw') {
    return { ...event, attacker: swapPlayer(event.attacker), defender: swapPlayer(event.defender) };
  }
  if (!('player' in event)) throw new Error('free play has no match event');
  return { ...mirrorEvent(event), player: swapPlayer(event.player) };
};
const noStrikeContact = (event: SimulationEvent): SimulationEvent =>
  (event.type === 'hit' || event.type === 'block') &&
  event.move !== 'throw' &&
  event.move !== 'back-throw'
    ? { ...event, contact: { x: 0, y: event.contact.y } }
    : event;
function expectMirrored(state: SimulationState, inputs: InputProvider, count: number) {
  const ticks = trace(state, inputs, count);
  const mirrored = trace(mirrorState(state), swapped(inputs), count);
  ticks.forEach((tick, i) => {
    const { fighters, combat } = mirrorState(tick.state);
    expect(mirrored[i]!.state.fighters, `tick ${i}`).toEqual(fighters);
    expect(mirrored[i]!.state.combat, `tick ${i}`).toEqual(combat);
    expect(sorted(mirrored[i]!.events.map(noStrikeContact)), `tick ${i}`).toEqual(
      sorted(tick.events.map(mirrorOf)),
    );
  });
  return ticks;
}

describe('simultaneous throws and strike versus throw', () => {
  it('two throws connecting on one tick tech each other, identically when mirrored', () => {
    const both = script({ 0: A5 }, (f) => (f === 0 ? A5 : 0));
    const ticks = expectMirrored(MID(), both, 30);
    expect(labels(ticks[H]!.events)).toEqual([
      'throw-tech P1',
      'throw-tech P2',
      'move-end P1',
      'stun-start blockstun P1',
      'move-end P2',
      'stun-start blockstun P2',
    ]);
    expect(throws(ticks)).toEqual([]);
    for (const player of [0, 1] as const) {
      expect(actionOf(ticks[H], player)).toEqual({
        kind: 'stun',
        stun: 'blockstun',
        frames: RECOVERY,
        velocity: { vx: PUSHBACK, vy: 0 },
      });
    }
    expect(labels(ticks[H + 1 + RECOVERY]!.events)).toEqual(['stun-end P1', 'stun-end P2']);
  });

  it('a strike hitting the thrower on the connect tick wins: `hit`, no `throw`, hitstun', () => {
    // Player 1's light (3 frames of startup) hits player 0 on tick 3, the throw's connect tick.
    const ticks = trace(
      MID(),
      script({ 0: A5 }, (f) => (f === 0 ? A1 : 0)),
      H + 1,
    );
    expect(throws(ticks)).toEqual([]);
    expect(labels(ticks[H]!.events)).toEqual([
      'hit',
      'resource-change P1',
      'move-end P1',
      'stun-start hitstun P1',
      'combo',
    ]);
    expect(ticks[H]!.events[0]).toMatchObject({ type: 'hit', attacker: 1, move: 'light' });
    expect(actionOf(ticks[H], 0)).toMatchObject({ kind: 'stun', stun: 'hitstun' });
  });
});

describe('determinism and restore', () => {
  /**
   * A forward throw that connects (frame 0), a whiff from afar after player 1 wakes up (frame
   * 100, player 1 walks away first), a back throw (frame 160, after walking back in), which puts
   * player 1 behind player 0, and a throw that player 1 techs (frame 260, after walking left to
   * it; the tech on 265).
   */
  const SESSION: InputProvider = (frame) => {
    const p0 =
      { 0: A5, 100: A5, 160: LEFT | A5, 260: A5 }[frame] ??
      (frame >= 130 && frame < 155 ? RIGHT : frame >= 215 && frame < 240 ? LEFT : 0);
    const p1 = frame >= 90 && frame < 98 ? RIGHT : frame === 265 ? A5 : 0;
    return [p0, p1];
  };
  const COUNT = 320;
  const start = () => at(30_000, 37_000);
  const run = () => trace(start(), SESSION, COUNT);
  const ticks = run();

  it('covers a connect, a whiff, a back throw and a tech', () => {
    const all = ticks.flatMap((tick) => tick.events);
    expect(all.filter((e) => e.type === 'throw').map((e) => 'move' in e && e.move)).toEqual([
      'throw',
      'back-throw',
      'throw',
    ]);
    expect(all.filter((e) => e.type === 'throw-tech')).toHaveLength(1);
    const ends = all.flatMap((e) =>
      e.type === 'move-end' && e.player === 0 ? [`${e.move} ${e.reason}`] : [],
    );
    expect(ends).toEqual([
      'throw completed',
      'throw completed',
      'back-throw completed',
      'throw interrupted',
    ]);
  });

  /** The session, and the untechable throw out of a blocked heavy's recovery (ticket 0692). */
  const SCENARIOS = [
    ['the session', start, SESSION, COUNT],
    ['the recovery throw', () => at(), RECOVERY_THROW, LAST_RECOVERY + THROW.frames + 1],
  ] as const;

  // A second 320-tick trace plus a serialize, validated restore and step on every tick: longer than
  // Vitest's 5 s default on a loaded runner.
  it.each(SCENARIOS)(
    '%s is deterministic and equal tick by tick when restored on every tick',
    { timeout: 60_000 },
    (_name, initial, inputs, count) => {
      const expected = trace(initial(), inputs, count);
      expect(trace(initial(), inputs, count).map((t) => serializeState(t.state))).toEqual(
        expected.map((t) => serializeState(t.state)),
      );
      let state = initial();
      expected.forEach((tick, i) => {
        const restored = deserializeState(serializeState(state));
        expect(restored, `tick ${i}`).toEqual(state);
        const result = step(restored, inputs(state.frame));
        expect(serializeState(result.state), `tick ${i}`).toBe(serializeState(tick.state));
        expect(result.events, `tick ${i}`).toEqual(tick.events);
        state = tick.state;
      });
    },
  );

  it.each(SCENARIOS)(
    '%s mirrors exactly with the players swapped',
    (_name, initial, inputs, count) => {
      expectMirrored(initial(), inputs, count);
    },
  );

  it('writes the current schemaVersion and rejects version-3 input with the found and supported versions', () => {
    const json = serializeState(ticks[30]!.state);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 13 });
    expect(() =>
      deserializeState(JSON.stringify({ schemaVersion: 3, state: ticks[30]!.state })),
    ).toThrow('Unsupported simulation state schemaVersion 3; supported: 13');
  });
});
