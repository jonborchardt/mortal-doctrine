// The fixture move set through `step`: each move's frame table and its hit and block results, the
// light → heavy → special chain as one combo, the guard levels, and the two throws' whiff and
// connect (their sequences are in throw.test.ts).
import { combatBoxes, moveFrames, setResource, unknownMoveCommands } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  COMBAT_LAB_ARENA,
  combatChainScript,
  MOVE_SET_BACK_THROW,
  MOVE_SET_GROUND_BOUNCE,
  MOVE_SET_HEAVY,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_LAUNCHER,
  MOVE_SET_LOW,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  MOVE_SET_THROW,
  MOVE_SET_WALL_BOUNCE,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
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

// This file's fixture fighter: the fourteen move-set pieces that start from neutral and strike
// or throw, in priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_LOW,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SWEEP,
  MOVE_SET_LAUNCHER,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
  MOVE_SET_WALL_BOUNCE,
  MOVE_SET_GROUND_BOUNCE,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
/** Player 1 stands on the right: back is RIGHT, and at the right wall holding it moves nothing. */
const STAND_GUARD = RIGHT;
const CROUCH_GUARD = RIGHT | DOWN;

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

/** Player 1 against the right wall and player 0 7000 sub-units away: in reach of every move. */
function close(): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: 86_000 },
      { ...p1, x: 93_000 },
    ],
  };
}

/**
 * Player 0's inputs for each move from its command in its stance, and the tick the move starts
 * on. The crouching moves (low, sweep, wall bounce, ground bounce) crouch first, the jumping
 * attack jumps first, and the special's and the super's buttons follow their motion one tick after
 * the first forward tick.
 */
const MOVES: readonly { id: string; start: number; inputs: (frame: number) => InputFrame }[] = [
  { id: 'light', start: 0, inputs: (f) => (f === 0 ? A1 : 0) },
  { id: 'heavy', start: 0, inputs: (f) => (f === 0 ? A3 : 0) },
  { id: 'low', start: 1, inputs: (f) => (f === 1 ? DOWN | A1 : f < 20 ? DOWN : 0) },
  { id: 'jump-attack', start: 1, inputs: (f) => (f === 0 ? UP : f === 1 ? A2 : 0) },
  { id: 'overhead', start: 0, inputs: (f) => (f === 0 ? A2 : 0) },
  { id: 'lunge', start: 0, inputs: (f) => (f === 0 ? A4 : 0) },
  { id: 'sweep', start: 1, inputs: (f) => (f === 1 ? DOWN | A3 : f < 30 ? DOWN : 0) },
  { id: 'launcher', start: 0, inputs: (f) => (f === 0 ? A6 : 0) },
  {
    id: 'special',
    start: 3,
    inputs: (f) => [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A2][f] ?? 0,
  },
  { id: 'super', start: 3, inputs: (f) => [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A1][f] ?? 0 },
  { id: 'wall-bounce', start: 1, inputs: (f) => (f === 1 ? DOWN | A4 : f < 40 ? DOWN : 0) },
  { id: 'ground-bounce', start: 1, inputs: (f) => (f === 1 ? DOWN | A6 : f < 40 ? DOWN : 0) },
];

/** The throws (no hitboxes): player 0 faces right, so back is LEFT. */
const THROWS: readonly { id: string; inputs: (frame: number) => InputFrame }[] = [
  { id: 'throw', inputs: (f) => (f === 0 ? A5 : 0) },
  { id: 'back-throw', inputs: (f) => (f === 0 ? LEFT | A5 : 0) },
];

const moveOf = (id: string) => {
  const move = FIGHTER.moves.find((candidate) => candidate.id === id);
  if (!move) throw new Error(`No move ${id}`);
  return move;
};
const boxOf = (id: string) => {
  const box = moveOf(id).hitboxes[0]?.boxes[0];
  if (!box) throw new Error(`No hitbox for ${id}`);
  return box;
};
const typed = (events: readonly SimulationEvent[], ...types: string[]) =>
  events.filter((event) => types.includes(event.type));

describe('fixture move set', () => {
  it('has a script for exactly the fourteen moves that start from neutral and strike', () => {
    // Not in this fighter: the two moves that start only out of a stun (#339; their scripts are
    // in stun-actions.test.ts) and the fireball, which has no hitbox of its own (#327; its script
    // is in projectiles.test.ts).
    expect([...MOVES, ...THROWS].map(({ id }) => id).sort()).toEqual(
      FIGHTER.moves.map(({ id }) => id).sort(),
    );
    expect(FIGHTER.moves.some(({ fromStun, projectile }) => fromStun || projectile)).toBe(false);
    expect(FIGHTER.moves).toHaveLength(14);
    expect(MOVES).toHaveLength(12);
    expect(THROWS).toHaveLength(2);
  });

  it('gives the bounce moves no command of their own: the crouching lunge and launcher', () => {
    expect(COMMANDS.map(({ id }) => id)).toEqual([
      'punch',
      'kick',
      'heavy',
      'special',
      'super',
      'lunge',
      'launcher',
      'throw',
      'back-throw',
    ]);
    const ids = COMMANDS.map(({ id }) => id);
    expect(unknownMoveCommands([FIGHTER, FIGHTER], ids)).toEqual([]);
    const pairs = FIGHTER.moves.map(({ command, stance }) => `${command} ${stance}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(moveOf('wall-bounce')).toMatchObject({ command: 'lunge', stance: 'crouching' });
    expect(moveOf('ground-bounce')).toMatchObject({ command: 'launcher', stance: 'crouching' });
  });

  describe.each(THROWS)('$id', ({ id, inputs }) => {
    const move = moveOf(id);
    const total = moveFrames(move);

    it('starts from its command and whiffs out of range: its throw box only on active frames', () => {
      const ticks = trace(createInitialState(OPTIONS), (f) => [inputs(f), 0], total + 2);
      expect(ticks.flatMap(({ events }) => typed(events, 'move-start', 'move-end'))).toEqual([
        { type: 'move-start', frame: 0, player: 0, move: id },
        { type: 'move-end', frame: total, player: 0, move: id, reason: 'completed' },
      ]);
      const active = ticks.flatMap(({ state }, tick) =>
        combatBoxes(state.combat, state.fighters)[0].throw ? [tick] : [],
      );
      expect(active).toEqual(Array.from({ length: move.active }, (_, i) => move.startup + i));
      expect(ticks.flatMap(({ events }) => typed(events, 'throw', 'hit'))).toEqual([]);
    });

    it.each([
      ['an unguarded', 0],
      ['a standing-guard', STAND_GUARD],
      ['a crouching-guard', CROUCH_GUARD],
    ])('throws %s defender on its first active frame', (_name, guard) => {
      const ticks = trace(close(), (f) => [inputs(f), guard], move.startup + 1);
      expect(ticks.flatMap(({ events }) => typed(events, 'throw', 'hit', 'block'))).toEqual([
        { type: 'throw', frame: move.startup, attacker: 0, defender: 1, move: id },
      ]);
      const [attacker, defender] = ticks[move.startup]!.state.combat;
      expect(attacker.action).toEqual({ kind: 'throw', move: id, frame: 0 });
      expect(defender.action).toEqual({ kind: 'stun', stun: 'thrown', frames: 0, velocity: null });
    });
  });

  describe.each(MOVES)('$id', ({ id, start, inputs }) => {
    const move = moveOf(id);
    const box = boxOf(id);
    const total = moveFrames(move);
    const firstActive = start + move.startup;
    /** `state` with player 0 holding exactly the move's cost (the super's 50 meter). */
    const paid = (state: SimulationState): SimulationState =>
      move.cost
        ? { ...state, combat: setResource(state.combat, 0, move.cost.resource, move.cost.amount) }
        : state;

    it('starts from its command and runs its startup, active and recovery frames', () => {
      // At the initial distance: nothing connects, so no hitstop stretches the table.
      const ticks = trace(
        paid(createInitialState(OPTIONS)),
        (f) => [inputs(f), 0],
        start + total + 2,
      );
      const moveEvents = ticks.map(({ events }) => typed(events, 'move-start', 'move-end'));
      expect(moveEvents.flat()).toEqual([
        { type: 'move-start', frame: start, player: 0, move: id },
        { type: 'move-end', frame: start + total, player: 0, move: id, reason: 'completed' },
      ]);
      const active: number[] = [];
      ticks.forEach(({ state }, tick) => {
        const { action } = state.combat[0];
        const k = tick - start;
        if (k < 0 || k >= total) expect(action.kind, `tick ${tick}`).toBe('neutral');
        else expect(action, `tick ${tick}`).toMatchObject({ kind: 'move', move: id, frame: k });
        if (combatBoxes(state.combat, state.fighters)[0].hitboxes.length > 0) active.push(tick);
      });
      // The hitbox is out on exactly the active frames.
      expect(active).toEqual(Array.from({ length: move.active }, (_, i) => firstActive + i));
    });

    it('hits an unguarded defender on its first active frame with its authored reaction', () => {
      const ticks = trace(paid(close()), (f) => [inputs(f), 0], firstActive + 1);
      expect(ticks.flatMap(({ events }) => typed(events, 'hit', 'block'))).toEqual([
        expect.objectContaining({
          type: 'hit',
          frame: firstActive,
          attacker: 0,
          defender: 1,
          move: id,
          damage: box.damage,
        }),
      ]);
      const [attacker, defender] = ticks[firstActive]!.state.combat;
      expect(attacker.action).toMatchObject({ kind: 'move', frame: move.startup, connected: [0] });
      // The launcher launches (`falling`: it goes down when it lands), the sweep knocks down.
      const reaction = box.launchGrounded
        ? { stun: box.knockdown ? 'falling' : 'air', frames: 0 }
        : box.knockdown?.on === 'hit'
          ? { stun: 'down', frames: box.knockdown.frames }
          : { stun: 'hitstun', frames: box.hitstun };
      expect(defender.action).toMatchObject({ kind: 'stun', ...reaction });
      expect(defender.health).toBe(FIGHTER.maxHealth - box.damage);
      expect(defender.hitstop).toBe(box.hitstop);
    });

    it('is blocked by the guard for its level with its authored blockstun and chip', () => {
      const guard = box.level === 'low' ? CROUCH_GUARD : STAND_GUARD;
      const ticks = trace(paid(close()), (f) => [inputs(f), guard], firstActive + 1);
      expect(ticks.flatMap(({ events }) => typed(events, 'hit', 'block'))).toEqual([
        expect.objectContaining({ type: 'block', frame: firstActive, move: id, damage: box.chip }),
      ]);
      const defender = ticks[firstActive]!.state.combat[1];
      expect(defender.action).toMatchObject({
        kind: 'stun',
        stun: 'blockstun',
        frames: box.blockstun,
      });
      expect(defender.health).toBe(FIGHTER.maxHealth - box.chip);
    });
  });

  it('chains light → heavy → special into one combo on a standing defender', () => {
    // The chain fixture's script: walk in, light on 30, heavy buffered in its hitstop, then the
    // special's motion. Player 1 gives no input.
    const initial = createInitialState({ ...OPTIONS, arena: COMBAT_LAB_ARENA });
    const ticks = trace(initial, combatChainScript, 90);
    const hits = ticks.flatMap(({ events }) => typed(events, 'hit', 'block'));
    expect(hits.map((event) => [event.type, 'move' in event && event.move, event.frame])).toEqual([
      ['hit', 'light', 33],
      ['hit', 'heavy', 41],
      ['hit', 'special', 54],
    ]);
    expect(
      ticks.flatMap(({ events }) => typed(events, 'move-start', 'move-end')).slice(0, 5),
    ).toEqual([
      { type: 'move-start', frame: 30, player: 0, move: 'light' },
      { type: 'move-end', frame: 37, player: 0, move: 'light', reason: 'cancelled' },
      { type: 'move-start', frame: 37, player: 0, move: 'heavy' },
      { type: 'move-end', frame: 48, player: 0, move: 'heavy', reason: 'cancelled' },
      { type: 'move-start', frame: 48, player: 0, move: 'special' },
    ]);
    // Uninterrupted: from the light's hit to the special's, the defender never leaves hitstun.
    for (let tick = 33; tick <= 54; tick++) {
      expect(ticks[tick]!.state.combat[1].action, `tick ${tick}`).toMatchObject({
        kind: 'stun',
        stun: 'hitstun',
      });
    }
    expect(ticks.slice(33, 55).flatMap(({ events }) => typed(events, 'stun-end'))).toEqual([]);
    const damage = ['light', 'heavy', 'special'].reduce((sum, id) => sum + boxOf(id).damage, 0);
    expect(ticks[54]!.state.combat[1].health).toBe(FIGHTER.maxHealth - damage);
  });

  describe('special from neutral', () => {
    /**
     * The move player 0 starts: down and down-forward for `each` ticks each, then forward (held
     * on if `hold`, else for one tick), and A2 pressed `delay` ticks after the first forward
     * tick.
     */
    const script = (each: number, delay: number, hold: boolean): InputProvider => {
      const press = 2 * each + delay;
      return (f) => {
        const forward = hold || f === 2 * each ? RIGHT : 0;
        const direction = f < each ? DOWN : f < 2 * each ? DOWN | RIGHT : forward;
        return [direction | (f === press ? A2 : 0), 0];
      };
    };
    const started = (each: number, delay: number, hold: boolean) =>
      trace(createInitialState(OPTIONS), script(each, delay, hold), 2 * each + delay + 2)
        .flatMap(({ events }) => events)
        .find((event) => event.type === 'move-start')?.move;

    // The motion's 12 frames run from the last down tick to the button: a roll of N ticks per
    // direction leaves 10 - N ticks after the first forward tick.
    it.each([
      { each: 1, last: 9 },
      { each: 2, last: 8 },
      { each: 3, last: 7 },
      { each: 4, last: 6 },
    ])(
      'a $each-tick roll starts it with the button 1 to $last ticks after forward',
      ({ each, last }) => {
        for (const hold of [true, false]) {
          const table = Array.from({ length: 13 }, (_, delay) => started(each, delay, hold));
          // With the forward itself: the fighter is still crouching from the down-forward at the
          // start of that tick, so no standing move starts then; the neutral fighter buffers the
          // command and the special starts on the next tick (ticket 0303).
          expect(table[0], `hold ${hold}`).toBe('special');
          expect(table.slice(1, last + 1), `hold ${hold}`).toEqual(
            Array.from({ length: last }, () => 'special'),
          );
          // Too late for the motion: the button alone is the overhead.
          expect(table.slice(last + 1), `hold ${hold}`).toEqual(
            Array.from({ length: 12 - last }, () => 'overhead'),
          );
        }
      },
    );

    it('with the button on the first forward tick T, starts on T + 1 (ticket 0303)', () => {
      for (const each of [1, 2, 3, 4]) {
        for (const hold of [true, false]) {
          const press = 2 * each;
          const ticks = trace(createInitialState(OPTIONS), script(each, 0, hold), press + 2);
          expect(typed(ticks[press]!.events, 'move-start'), `each ${each}`).toEqual([]);
          expect(ticks[press]!.state.combat[0].buffered.length, `each ${each}`).toBeGreaterThan(0);
          expect(typed(ticks[press + 1]!.events, 'move-start'), `each ${each}`).toEqual([
            { type: 'move-start', frame: press + 1, player: 0, move: 'special' },
          ]);
        }
      }
    });

    it('is deterministic and restores from the tick with a neutral buffer (ticket 0303)', () => {
      const each = 2;
      const press = 2 * each;
      const count = 40;
      const run = () => trace(createInitialState(OPTIONS), script(each, 0, true), count);
      const a = run();
      expect(a.map((t) => serializeState(t.state))).toEqual(
        run().map((t) => serializeState(t.state)),
      );
      for (const tick of a)
        expect(deserializeState(serializeState(tick.state))).toEqual(tick.state);
      const middle = a[press]!.state;
      expect(middle.combat[0].action.kind).toBe('neutral');
      expect(middle.combat[0].buffered.length).toBeGreaterThan(0);
      const restored = deserializeState(serializeState(middle));
      expect(restored).toEqual(middle);
      const rest = trace(restored, script(each, 0, true), count - press - 1);
      expect(rest.map((t) => serializeState(t.state))).toEqual(
        a.slice(press + 1).map((t) => serializeState(t.state)),
      );
      expect(rest.map((t) => t.events)).toEqual(a.slice(press + 1).map((t) => t.events));
    });

    it('holds the press tick over the crouching low, deterministically and restorably (ticket 0633)', () => {
      // The super's button (A1) is also the low's (crouching `punch`): pressed on the first
      // forward tick, still crouching, the tick is held and the super starts on the next one.
      const initial = createInitialState(OPTIONS);
      const start = { ...initial, combat: setResource(initial.combat, 0, 'meter', 100) };
      const script: InputProvider = (f) => [
        f === 2 ? RIGHT | A1 : f > 2 ? RIGHT : f ? DOWN | RIGHT : DOWN,
        0,
      ];
      const count = 40;
      const a = trace(start, script, count);
      expect(a.flatMap((t) => typed(t.events, 'move-start'))[0]).toEqual({
        type: 'move-start',
        frame: 3,
        player: 0,
        move: 'super',
      });
      expect(a.map((t) => serializeState(t.state))).toEqual(
        trace(start, script, count).map((t) => serializeState(t.state)),
      );
      const held = a[2]!.state;
      expect(held.combat[0].action.kind).toBe('neutral');
      expect(held.combat[0].buffered.map((entry) => entry.command)).toEqual(['punch', 'super']);
      const restored = deserializeState(serializeState(held));
      expect(restored).toEqual(held);
      const rest = trace(restored, script, count - 3);
      expect(rest.map((t) => serializeState(t.state))).toEqual(
        a.slice(3).map((t) => serializeState(t.state)),
      );
      expect(rest.map((t) => t.events)).toEqual(a.slice(3).map((t) => t.events));
    });

    it('is the mirrored motion for player 1, who faces left: forward is LEFT', () => {
      const motion = [DOWN, DOWN | LEFT, LEFT, LEFT | A2];
      const events = trace(createInitialState(OPTIONS), (f) => [0, motion[f] ?? 0], 4).flatMap(
        (tick) => tick.events,
      );
      expect(typed(events, 'move-start')).toEqual([
        { type: 'move-start', frame: 3, player: 1, move: 'special' },
      ]);
    });
  });

  describe('guard levels', () => {
    const scriptOf = (id: string) => MOVES.find((move) => move.id === id)!.inputs;
    /** Jumps on frame 0 and attacks on the way down, low enough to reach a crouching fighter. */
    const jumpIn = (f: number) => (f === 0 ? UP : f === 28 ? A2 : 0);
    /** The first hit or block of player 0's attack against player 1 holding `guard`. */
    const outcome = (inputs: (frame: number) => InputFrame, guard: InputFrame) =>
      trace(close(), (f) => [inputs(f), guard], 45)
        .flatMap(({ events }) => typed(events, 'hit', 'block'))
        .map((event) => [event.type, 'move' in event && event.move])[0];

    it('the crouching low hits a standing guard and is blocked by a crouching guard', () => {
      expect(outcome(scriptOf('low'), STAND_GUARD)).toEqual(['hit', 'low']);
      expect(outcome(scriptOf('low'), CROUCH_GUARD)).toEqual(['block', 'low']);
    });

    it.each([
      { name: 'overhead', inputs: scriptOf('overhead'), id: 'overhead' },
      { name: 'jumping attack', inputs: jumpIn, id: 'jump-attack' },
    ])('the $name hits a crouching guard and is blocked by a standing guard', ({ inputs, id }) => {
      expect(outcome(inputs, CROUCH_GUARD)).toEqual(['hit', id]);
      expect(outcome(inputs, STAND_GUARD)).toEqual(['block', id]);
    });
  });
});
