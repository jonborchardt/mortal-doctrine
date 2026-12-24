// Combat through `step`: frame tables, the movement lock, stance and priority, event order,
// symmetry, determinism and validation (the box tables live in packages/combat).
import {
  combatBoxes,
  moveFrames,
  movePhase,
  type FighterCombatData,
  type Move,
} from '@mortal-doctrine/combat';
import {
  AIR_JAB,
  AIR_KICK,
  COMBAT_SCENARIOS,
  combatCycleScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  FLICK,
  HEAVY,
  JAB,
  KICK,
  mirrorBoxes,
  PUNCH,
  SWEEP,
  TWO_HIT,
  type CombatScenario,
} from '@mortal-doctrine/combat/testing';
import type { FighterState } from '@mortal-doctrine/movement';
import {
  mirrorEvent,
  mirrorInputs,
  mirrorSlice,
  RAMPED_MOVEMENT_PARAMETERS,
} from '@mortal-doctrine/movement/testing';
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

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3 } = InputBit;

const OPTIONS = {
  commands: FIXTURE_COMMANDS,
  combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
} satisfies InitialStateOptions;

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/** The state and events after every tick: `ticks[f]` is the result of processing frame `f`. */
function trace(state: SimulationState, script: InputProvider, count: number): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

/** Player 0 plays `frameFor`; player 1 stands still. */
const solo =
  (frameFor: (frame: number) => InputFrame): InputProvider =>
  (frame) => [frameFor(frame), 0];

const run = (frameFor: (frame: number) => InputFrame, count: number, options = OPTIONS) =>
  trace(createInitialState(options), solo(frameFor), count);

const scenario = (move: Move): CombatScenario => {
  const found = COMBAT_SCENARIOS.find((s) => s.id === move.id);
  if (!found) throw new Error(`no scenario ${move.id}`);
  return found;
};

const action = (tick: Tick | undefined, player: 0 | 1 = 0) => tick?.state.combat[player].action;
const NEUTRAL = { kind: 'neutral' };
const combatEvents = (tick: Tick | undefined) =>
  tick?.events.filter((event) => event.type === 'move-start' || event.type === 'move-end');

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

describe('frame tables', () => {
  // One letter per move frame (Startup, Active, Recovery). With the command on frame F the
  // state after tick F + k is in move frame k; the state after tick F + T is neutral.
  const TABLES: [id: string, move: Move, table: string][] = [
    ['jab', JAB, 'SSSAARRRR'],
    ['flick', FLICK, 'AAARR'], // no startup: active on the tick the command fires
    ['two-hit', TWO_HIT, 'SSAAAAARRR'],
    ['sweep', SWEEP, 'SSSSSAAARRRRRRRR'],
    ['air-jab', AIR_JAB, 'SSAARR'],
  ];

  it.each(TABLES)('%s runs exactly its startup, active and recovery frames', (_id, move, table) => {
    const { start, inputs } = scenario(move);
    const total = table.length;
    expect(moveFrames(move)).toBe(total);
    const ticks = trace(createInitialState(OPTIONS), inputs, start + total + 3);

    for (let frame = 0; frame < start; frame++) {
      expect(action(ticks[frame])).toEqual(NEUTRAL);
      expect(combatEvents(ticks[frame])).toEqual([]);
    }
    expect(ticks[start]?.events).toContainEqual({
      type: 'command',
      frame: start,
      player: 0,
      command: move.command,
    });
    expect(combatEvents(ticks[start])).toEqual([
      { type: 'move-start', frame: start, player: 0, move: move.id },
    ]);
    const phases: string[] = [];
    for (let k = 0; k < total; k++) {
      const tick = ticks[start + k];
      expect(tick?.state.frame).toBe(start + k + 1);
      expect(action(tick), `move frame ${k}`).toEqual({
        kind: 'move',
        move: move.id,
        frame: k,
        connected: [],
        blocked: [],
      });
      phases.push(movePhase(move, k).charAt(0).toUpperCase());
      // The hitboxes are out on exactly the active frames of these moves.
      const hitboxes = tick ? combatBoxes(tick.state.combat, tick.state.fighters)[0].hitboxes : [];
      if (move !== TWO_HIT) expect(hitboxes.length > 0).toBe(table[k] === 'A');
      if (k > 0) expect(combatEvents(tick)).toEqual([]);
    }
    expect(phases.join('')).toBe(table);
    expect(action(ticks[start + total])).toEqual(NEUTRAL);
    expect(combatEvents(ticks[start + total])).toEqual([
      { type: 'move-end', frame: start + total, player: 0, move: move.id, reason: 'completed' },
    ]);
    expect(action(ticks[start + total + 1])).toEqual(NEUTRAL);
    // Player 1 never moved.
    expect(ticks.every((tick) => action(tick, 1)?.kind === 'neutral')).toBe(true);
  });
});

describe('movement lock', () => {
  const ramped = {
    ...OPTIONS,
    movement: [RAMPED_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS],
  } satisfies InitialStateOptions;
  // Ten ticks of ramped walking (70, 140, … 490, 500, 500, 500) reach x 27460 at the forward
  // cap; the jab (9 frames) starts on
  // frame 10, so ticks 10..18 are locked and tick 19 is the first free one.
  const F = 10;
  const T = 9;
  const during = (held: InputFrame) => (frame: number) =>
    frame < F ? RIGHT : frame === F ? held | A1 : held;
  // Friction 45 per locked tick, from 500.
  const DECAY = [455, 410, 365, 320, 275, 230, 185, 140, 95];

  it.each([
    ['right', RIGHT],
    ['left', LEFT],
    ['up', UP],
    ['down', DOWN],
    ['up + right', UP | RIGHT],
    ['nothing', 0],
  ])('holding %s during a grounded move only lets vx decay by friction', (_name, held) => {
    const ticks = run(during(held), F + T + 1, ramped);
    expect(ticks[F - 1]?.state.fighters[0]).toMatchObject({ x: 27_460, vx: 500, facing: 1 });
    expect(combatEvents(ticks[F])).toEqual([
      { type: 'move-start', frame: F, player: 0, move: 'jab' },
    ]);
    let x = 27_460;
    DECAY.forEach((vx, k) => {
      x += vx;
      expect(ticks[F + k]?.state.fighters[0], `locked tick ${k}`).toMatchObject({
        x,
        y: 0,
        vx,
        vy: 0,
        grounded: true,
        crouching: false,
        facing: 1,
      });
      expect(ticks[F + k]?.events.some((event) => event.type === 'jump')).toBe(false);
    });
  });

  it('the same inputs act on tick F + T', () => {
    const free = (held: InputFrame) => run(during(held), F + T + 1, ramped)[F + T];
    // 95 left over, then one tick of ramped walking (acceleration 70) or friction (45).
    expect(free(RIGHT)?.state.fighters[0]).toMatchObject({ vx: 165, grounded: true });
    expect(free(LEFT)?.state.fighters[0]).toMatchObject({ vx: 25, grounded: true });
    expect(free(0)?.state.fighters[0]).toMatchObject({ vx: 50, crouching: false });
    expect(free(DOWN)?.state.fighters[0]).toMatchObject({ vx: 50, crouching: true });
    expect(free(UP)?.state.fighters[0]).toMatchObject({ vy: 1750, y: 1750, grounded: false });
    expect(free(UP)?.events).toEqual([
      { type: 'move-end', frame: F + T, player: 0, move: 'jab', reason: 'completed' },
      { type: 'jump', frame: F + T, player: 0 },
    ]);
  });

  it('a crouching move keeps the fighter crouching whatever is held', () => {
    // Crouch from frame 0, sweep (16 frames) on frame 2, then hold up: locked on ticks 2..17.
    const ticks = run((f) => (f < 2 ? DOWN : f === 2 ? DOWN | A1 : UP), 20);
    for (let frame = 2; frame <= 17; frame++) {
      expect(ticks[frame]?.state.fighters[0]).toMatchObject({ crouching: true, grounded: true });
      expect(action(ticks[frame])).toEqual({
        kind: 'move',
        move: 'sweep',
        frame: frame - 2,
        connected: [],
        blocked: [],
      });
    }
    expect(ticks[18]?.events).toEqual([
      { type: 'move-end', frame: 18, player: 0, move: 'sweep', reason: 'completed' },
      { type: 'jump', frame: 18, player: 0 },
    ]);
  });

  it('keeps facing while the opponent crosses over, and turns on tick F + T', () => {
    // Player 1 is in the air just right of player 0 and flying left at 500 per tick: it is on
    // the other side after tick 0 and still airborne on tick 9 (it lands on tick 19).
    const initial = createInitialState(OPTIONS);
    const [p0, p1] = initial.fighters;
    const crossing: FighterState = {
      ...p1,
      x: 40_200,
      y: 20_000,
      vx: -500,
      grounded: false,
      facing: -1,
    };
    const start: SimulationState = { ...initial, fighters: [{ ...p0, x: 40_000 }, crossing] };

    const locked = trace(
      start,
      solo((f) => (f === 0 ? A1 : 0)),
      12,
    );
    for (let frame = 0; frame < 9; frame++) {
      expect(locked[frame]?.state.fighters[1].x).toBe(39_700 - 500 * frame);
      expect(locked[frame]?.state.fighters[0]).toMatchObject({ x: 40_000, facing: 1 });
    }
    expect(locked[9]?.state.fighters[0].facing).toBe(-1);
    expect(locked[9]?.state.fighters[1]).toMatchObject({ x: 35_200, grounded: false });

    // Without the move the grounded fighter turns on the crossing tick.
    const free = trace(start, () => [0, 0], 1);
    expect(free[0]?.state.fighters[0].facing).toBe(-1);
  });

  // Forward jump on frame 0 (lands on frame 39), the move on frame 10.
  const jumping = (button: InputFrame) => (frame: number) =>
    frame === 0 ? UP | RIGHT : frame === 10 ? button : 0;
  const position = (tick: Tick | undefined) => {
    const fighter = tick?.state.fighters[0];
    return [fighter?.x, fighter?.y, fighter?.grounded];
  };

  it('an airborne move keeps the jump trajectory and ends on the landing tick', () => {
    const ticks = run(jumping(A2), 45);
    const free = run(jumping(0), 45);
    expect(free.flatMap((tick) => tick.events)).toEqual([
      { type: 'jump', frame: 0, player: 0 },
      { type: 'land', frame: 39, player: 0 },
    ]);
    expect(ticks.map(position)).toEqual(free.map(position));
    expect(position(ticks[19])).toEqual([34_000, 20_000, false]); // the apex, tick 20 of the jump
    for (let frame = 10; frame < 39; frame++) {
      expect(action(ticks[frame])).toEqual({
        kind: 'move',
        move: 'air-kick',
        frame: frame - 10,
        connected: [],
        blocked: [],
      });
    }
    expect(ticks[39]?.events).toEqual([
      { type: 'land', frame: 39, player: 0 },
      { type: 'move-end', frame: 39, player: 0, move: 'air-kick', reason: 'landed' },
    ]);
    expect(action(ticks[39])).toEqual(NEUTRAL);
    expect(moveFrames(AIR_KICK)).toBeGreaterThan(39 - 10);
  });

  it('a short airborne move completes in the air', () => {
    const ticks = run(jumping(A1), 45);
    expect(ticks.map(position)).toEqual(run(jumping(0), 45).map(position));
    expect(action(ticks[15])).toEqual({
      kind: 'move',
      move: 'air-jab',
      frame: 5,
      connected: [],
      blocked: [],
    });
    expect(ticks[16]?.events).toEqual([
      { type: 'move-end', frame: 16, player: 0, move: 'air-jab', reason: 'completed' },
    ]);
    expect(ticks[16]?.state.fighters[0].grounded).toBe(false);
    expect(ticks[39]?.events).toEqual([{ type: 'land', frame: 39, player: 0 }]);
  });
});

describe('stance and priority', () => {
  const starts = (ticks: readonly Tick[]) =>
    ticks.flatMap((tick) =>
      tick.events.flatMap((event) =>
        event.type === 'move-start' ? [[event.frame, event.move]] : [],
      ),
    );

  it('does not start a move from the wrong stance', () => {
    // `kick` has a standing and an airborne move, `heavy` only a standing one.
    const crouched = run((f) => (f === 2 ? DOWN | A2 : f === 6 ? DOWN | A3 : DOWN), 12);
    expect(crouched.flatMap((tick) => tick.events)).toEqual([
      { type: 'command', frame: 2, player: 0, command: 'kick' },
      { type: 'command', frame: 6, player: 0, command: 'heavy' },
    ]);
    expect(crouched.every((tick) => action(tick)?.kind === 'neutral')).toBe(true);
    const airborne = run((f) => (f === 0 ? UP : f === 10 ? A3 : 0), 45);
    expect(starts(airborne)).toEqual([]);
  });

  it('one command starts the move of the fighter’s stance', () => {
    expect([JAB, SWEEP, AIR_JAB].map((move) => move.command)).toEqual(['punch', 'punch', 'punch']);
    expect(starts(run((f) => (f === 2 ? A1 : 0), 4))).toEqual([[2, 'jab']]);
    expect(starts(run((f) => (f === 2 ? DOWN | A1 : DOWN), 4))).toEqual([[2, 'sweep']]);
    expect(starts(run((f) => (f === 0 ? UP : f === 10 ? A1 : 0), 12))).toEqual([[10, 'air-jab']]);
  });

  it('takes the stance from the start of the tick, not from this tick’s input', () => {
    // Down + punch from standing is the standing move, and the lock then prevents the crouch.
    const ticks = run((f) => (f === 2 ? DOWN | A1 : DOWN * Number(f > 2)), 6);
    expect(starts(ticks)).toEqual([[2, 'jab']]);
    expect(ticks[4]?.state.fighters[0].crouching).toBe(false);
  });

  it('two commands on one frame: the earlier move in the move list wins', () => {
    const both = (f: number) => (f === 2 ? A1 | A2 : 0);
    const reversed: FighterCombatData = { ...FIXTURE_COMBAT_DATA, moves: [FLICK, JAB] };
    for (const commands of [
      [PUNCH, KICK, HEAVY],
      [KICK, HEAVY, PUNCH],
    ]) {
      const order = commands.filter((c) => c !== HEAVY).map((c) => c.id);
      const listed = run(both, 4, { commands, combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA] });
      expect(listed[2]?.events).toEqual([
        { type: 'command', frame: 2, player: 0, command: order[0] },
        { type: 'command', frame: 2, player: 0, command: order[1] },
        { type: 'move-start', frame: 2, player: 0, move: 'jab' },
      ]);
      const swapped = run(both, 4, { commands, combat: [reversed, FIXTURE_COMBAT_DATA] });
      expect(starts(swapped)).toEqual([[2, 'flick']]);
    }
  });

  it('a command during a move starts nothing; one on tick F + T starts a move', () => {
    // Jab on frame 2 runs ticks 2..10; kick on 5 is ignored, kick on 11 starts the flick.
    const ticks = run((f) => (f === 2 ? A1 : f === 5 || f === 11 ? A2 : 0), 14);
    expect(ticks[5]?.events).toEqual([{ type: 'command', frame: 5, player: 0, command: 'kick' }]);
    expect(action(ticks[5])).toEqual({
      kind: 'move',
      move: 'jab',
      frame: 3,
      connected: [],
      blocked: [],
    });
    expect(action(ticks[10])).toEqual({
      kind: 'move',
      move: 'jab',
      frame: 8,
      connected: [],
      blocked: [],
    });
    expect(action(ticks[11])).toEqual({
      kind: 'move',
      move: 'flick',
      frame: 0,
      connected: [],
      blocked: [],
    });
    expect(starts(ticks)).toEqual([
      [2, 'jab'],
      [11, 'flick'],
    ]);
  });
});

describe('combat events', () => {
  it('pins move-start on F and move-end completed on F + T', () => {
    const ticks = run((f) => (f === 2 ? A1 : 0), 13);
    expect(ticks.flatMap((tick) => tick.events)).toEqual([
      { type: 'command', frame: 2, player: 0, command: 'punch' },
      { type: 'move-start', frame: 2, player: 0, move: 'jab' },
      { type: 'move-end', frame: 11, player: 0, move: 'jab', reason: 'completed' },
    ]);
    expect(Object.isFrozen(ticks[2]?.events)).toBe(true);
    expect(ticks[2]?.events.every((event) => Object.isFrozen(event))).toBe(true);
  });

  it('orders command, then per player move-end before move-start, player 0 first', () => {
    // Both jab on frame 2 and kick on frame 11, the tick both jabs end.
    const ticks = trace(
      createInitialState(OPTIONS),
      (f) => (f === 2 ? [A1, A1] : f === 11 ? [A2, A2] : [0, 0]),
      12,
    );
    expect(ticks[2]?.events).toEqual([
      { type: 'command', frame: 2, player: 0, command: 'punch' },
      { type: 'command', frame: 2, player: 1, command: 'punch' },
      { type: 'move-start', frame: 2, player: 0, move: 'jab' },
      { type: 'move-start', frame: 2, player: 1, move: 'jab' },
    ]);
    expect(ticks[11]?.events).toEqual([
      { type: 'command', frame: 11, player: 0, command: 'kick' },
      { type: 'command', frame: 11, player: 1, command: 'kick' },
      { type: 'move-end', frame: 11, player: 0, move: 'jab', reason: 'completed' },
      { type: 'move-start', frame: 11, player: 0, move: 'flick' },
      { type: 'move-end', frame: 11, player: 1, move: 'jab', reason: 'completed' },
      { type: 'move-start', frame: 11, player: 1, move: 'flick' },
    ]);
  });

  it('orders land before move-end landed, for both players', () => {
    const ticks = trace(
      createInitialState(OPTIONS),
      (f) => (f === 0 ? [UP, UP] : f === 10 ? [A2, A2] : [0, 0]),
      40,
    );
    expect(ticks[39]?.events).toEqual([
      { type: 'land', frame: 39, player: 0 },
      { type: 'land', frame: 39, player: 1 },
      { type: 'move-end', frame: 39, player: 0, move: 'air-kick', reason: 'landed' },
      { type: 'move-end', frame: 39, player: 1, move: 'air-kick', reason: 'landed' },
    ]);
  });

  it('landing tick: an airborne move started on the landing frame ends on it', () => {
    // Neutral jump on frame 0: airborne at the start of tick 39, grounded at its end.
    const L = 39;
    const ticks = run((f) => (f === 0 ? UP : f === L ? A2 : 0), L + 2);
    const free = run((f) => (f === 0 ? UP : 0), L + 2);
    expect(ticks[L - 1]?.state.fighters[0].grounded).toBe(false);
    expect(ticks[L]?.events).toEqual([
      { type: 'command', frame: L, player: 0, command: 'kick' },
      { type: 'move-start', frame: L, player: 0, move: 'air-kick' },
      { type: 'land', frame: L, player: 0 },
      { type: 'move-end', frame: L, player: 0, move: 'air-kick', reason: 'landed' },
    ]);
    expect(action(ticks[L])).toEqual(NEUTRAL);
    const landed = ticks[L]?.state.fighters[0];
    expect(landed).toMatchObject({ x: 24_000, y: 0, grounded: true });
    expect([landed?.x, landed?.y]).toEqual([
      free[L]?.state.fighters[0].x,
      free[L]?.state.fighters[0].y,
    ]);
    expect(ticks[L + 1]?.events).toEqual([]);
  });
});

describe('combat symmetry', () => {
  it('mirrored inputs and positions give mirrored fighters, boxes and events, equal actions', () => {
    const FRAMES = 720;
    const initial = createInitialState(OPTIONS);
    const width = initial.arena.width;
    const mirroredStart = { ...initial, fighters: mirrorSlice(initial.fighters, width) };
    const ticks = trace(initial, combatCycleScript, FRAMES);
    const mirrored = trace(mirroredStart, (f) => mirrorInputs(combatCycleScript(f)), FRAMES);
    let hitboxFrames = 0;
    ticks.forEach((tick, i) => {
      const other = mirrored[i];
      if (!other) throw new Error(`no mirrored frame ${i}`);
      expect(other.state.fighters, `frame ${i}`).toEqual(mirrorSlice(tick.state.fighters, width));
      expect(other.state.combat).toEqual(tick.state.combat);
      const boxes = combatBoxes(tick.state.combat, tick.state.fighters);
      expect(combatBoxes(other.state.combat, other.state.fighters)).toEqual(
        mirrorBoxes(boxes, width),
      );
      expect(other.events).toEqual(tick.events.map(mirrorEvent));
      if (boxes.some((own) => own.hitboxes.length > 0)) hitboxFrames++;
    });
    // Not vacuous: moves, walking and jumps all happened, and the fighters never met.
    const types = new Set(ticks.flatMap((tick) => tick.events.map((event) => event.type)));
    expect([...types].sort()).toEqual(['command', 'jump', 'land', 'move-end', 'move-start']);
    expect(hitboxFrames).toBeGreaterThan(100);
    expect(ticks.some((tick) => tick.state.fighters[0].vx !== 0)).toBe(true);
    for (const { state } of ticks) {
      expect(state.fighters[1].x - state.fighters[0].x).toBeGreaterThan(20_000);
    }
  });
});

describe('combat determinism', () => {
  const SEEDED = { ...OPTIONS, seed: 3, historyCapacity: 16 } satisfies InitialStateOptions;
  const FRAMES = 3600;
  const inMove = (state: SimulationState, grounded: boolean) =>
    state.combat.some(
      (fighter, player) =>
        fighter.action.kind === 'move' && state.fighters[player]?.grounded === grounded,
    );

  it('the cycle script starts moves in all three stances and ends them both ways', () => {
    const events = trace(createInitialState(SEEDED), combatCycleScript, FRAMES).flatMap(
      (tick) => tick.events,
    );
    for (const player of [0, 1]) {
      const started = events.flatMap((event) =>
        event.type === 'move-start' && event.player === player ? [event.move] : [],
      );
      expect([...new Set(started)].sort()).toEqual(
        FIXTURE_COMBAT_DATA.moves.map((move) => move.id).sort(),
      );
    }
    const reasons = events.flatMap((event) => (event.type === 'move-end' ? [event.reason] : []));
    expect([...new Set(reasons)].sort()).toEqual(['completed', 'landed']);
  });

  it('is byte-identical over 3,600 frames and restores mid-move to the same run', () => {
    const a = trace(createInitialState(SEEDED), combatCycleScript, FRAMES);
    const b = trace(createInitialState(SEEDED), combatCycleScript, FRAMES);
    expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
    expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
      JSON.stringify(b.flatMap((t) => t.events)),
    );

    for (const grounded of [true, false]) {
      const split = a.findIndex((t, i) => i > 1000 && inMove(t.state, grounded));
      expect(split).toBeGreaterThan(1000);
      const midMove = a[split]?.state;
      if (!midMove) throw new Error('no mid-move frame');
      const restored = deserializeState(serializeState(midMove));
      expect(restored).toEqual(midMove);
      const rest = trace(restored, combatCycleScript, FRAMES - split - 1);
      expect(serializeState(rest.at(-1)?.state ?? restored)).toBe(
        serializeState(a.at(-1)?.state ?? midMove),
      );
      expect(rest.flatMap((t) => t.events)).toEqual(a.slice(split + 1).flatMap((t) => t.events));
    }
  });

  it('steps deep-frozen states without mutating them', () => {
    const ticks = trace(createInitialState(SEEDED), combatCycleScript, FRAMES);
    let midMove = 0;
    for (const { state } of ticks.filter((_, i) => i % 7 === 0)) {
      const frozen = deepFreeze(deserializeState(serializeState(state)));
      const snapshot = serializeState(frozen);
      step(frozen, combatCycleScript(frozen.frame));
      expect(serializeState(frozen)).toBe(snapshot);
      if (inMove(state, true) || inMove(state, false)) midMove++;
    }
    expect(midMove).toBeGreaterThan(50);
  });
});

describe('combat validation', () => {
  /** A copy of the fixture data with `path` set to `value`; deliberately invalid. */
  const withData = (path: (string | number)[], value: unknown) => {
    const data = JSON.parse(JSON.stringify(FIXTURE_COMBAT_DATA)) as FighterCombatData;
    let node = data as unknown as Record<string, unknown>;
    for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>;
    node[path.at(-1) ?? ''] = value;
    return data;
  };
  /** `createInitialState` and `deserializeState` with player `player`'s data replaced. */
  const both = (player: 0 | 1, data: FighterCombatData) => {
    const pair: [FighterCombatData, FighterCombatData] = [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA];
    pair[player] = data;
    const good = JSON.parse(serializeState(createInitialState(OPTIONS))) as {
      state: { combat: { data: unknown }[] };
    };
    const fighter = good.state.combat[player];
    if (fighter) fighter.data = data;
    return [
      () => createInitialState({ ...OPTIONS, combat: pair }),
      () => deserializeState(JSON.stringify(good)),
    ];
  };

  // Moves: 0 jab (3 / 2 / 4), 1 flick, 2 two-hit (2 / 5 / 3; hitboxes 2..3 and 5..6, hurtbox
  // overrides 1..4 and 8..8). The failing path is the changed one unless stated.
  const cases: [string, 0 | 1, (string | number)[], unknown, string?][] = [
    ['a non-integer frame count', 0, ['moves', 1, 'startup'], 1.5],
    ['a frame count out of int32', 1, ['moves', 0, 'recovery'], 2 ** 31],
    ['a negative frame count', 0, ['moves', 2, 'recovery'], -1],
    ['a total out of int32', 0, ['moves', 3, 'startup'], 2 ** 31 - 1, 'moves.3.recovery'],
    ['active: 0', 1, ['moves', 0, 'active'], 0],
    ['an unknown key', 0, ['moves', 0, 'damage'], 5, 'moves.0: Unrecognized key'],
    ['an unknown stance', 1, ['moves', 2, 'stance'], 'prone'],
    ['a duplicate move id', 0, ['moves', 1, 'id'], 'jab'],
    ['a hitbox range starting before the active window', 0, ['moves', 0, 'hitboxes', 0, 'from'], 2],
    ['a hitbox range ending after the active window', 1, ['moves', 0, 'hitboxes', 0, 'to'], 5],
    ['overlapping ranges', 0, ['moves', 2, 'hitboxes', 1, 'from'], 3],
    ['a reversed range', 1, ['moves', 2, 'hurtboxes', 0, 'from'], 5, 'moves.2.hurtboxes.0.to'],
    ['a range past the last frame', 0, ['moves', 2, 'hurtboxes', 1, 'to'], 10],
    ['a hitbox range without boxes', 0, ['moves', 0, 'hitboxes', 0, 'boxes'], []],
    ['a box with width: 0', 0, ['moves', 0, 'hitboxes', 0, 'boxes', 0, 'width'], 0],
    ['a default hurtbox with height: 0', 1, ['hurtboxes', 'standing', 0, 'height'], 0],
  ];

  it.each(cases)('rejects %s, naming the path', (_name, player, path, value, expected) => {
    const failing = `state.combat.${player}.data.${expected ?? path.join('.')}`;
    for (const attempt of both(player, withData(path, value))) expect(attempt).toThrow(failing);
  });

  it('rejects a serialized action naming an unknown move or a frame past the move', () => {
    const jabbing = run((f) => (f === 0 ? A1 : 0), 9).at(-1)?.state;
    if (!jabbing) throw new Error('no state');
    expect(jabbing.combat[0].action).toEqual({
      kind: 'move',
      move: 'jab',
      frame: 8,
      connected: [],
      blocked: [],
    });
    expect(deserializeState(serializeState(jabbing))).toEqual(jabbing);
    const edited = (change: object) => {
      const json = JSON.parse(serializeState(jabbing)) as {
        state: { combat: { action: object }[] };
      };
      const fighter = json.state.combat[0];
      if (fighter) fighter.action = { ...fighter.action, ...change };
      return () => deserializeState(JSON.stringify(json));
    };
    expect(edited({ frame: 9 })).toThrow('state.combat.0.action.frame');
    expect(edited({ move: 'uppercut' })).toThrow('state.combat.0.action.move');
    expect(edited({ frame: 1.5 })).toThrow('state.combat.0.action.frame');
    expect(edited({ extra: 1 })).toThrow('state.combat.0.action');
  });

  it('rejects a move whose command no definition has, naming the path and the id', () => {
    for (const [player, move] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const failing = `state.combat.${player}.data.moves.${move}.command: unknown command "taunt"`;
      for (const attempt of both(player, withData(['moves', move, 'command'], 'taunt'))) {
        expect(attempt).toThrow(failing);
      }
    }
    // The fixture moves need all three commands.
    expect(() => createInitialState({ ...OPTIONS, commands: [PUNCH, HEAVY] })).toThrow(
      'state.combat.0.data.moves.1.command: unknown command "kick"',
    );
    expect(() => createInitialState({ combat: OPTIONS.combat })).toThrow(
      'state.combat.1.data.moves.5.command: unknown command "punch"',
    );
  });

  it('defaults to no moves and no hurtboxes, and accepts different data per player', () => {
    const empty = {
      maxHealth: 1000,
      buffer: 0,
      moves: [],
      hurtboxes: { standing: [], crouching: [], airborne: [] },
    };
    expect(createInitialState().combat).toEqual([
      { data: empty, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
      { data: empty, action: NEUTRAL, health: 1000, hitstop: 0, buffered: [], combo: null },
    ]);
    const lone: FighterCombatData = { ...FIXTURE_COMBAT_DATA, moves: [FLICK] };
    const mixed = createInitialState({ commands: [KICK], combat: [lone, empty] });
    expect(mixed.combat.map((fighter) => fighter.data)).toEqual([lone, empty]);
    expect(deserializeState(serializeState(mixed))).toEqual(mixed);
    // Player 1 has no moves: its commands fire and start nothing.
    const ticks = trace(mixed, () => [A2, A2], 2);
    expect(
      ticks[0]?.events.map((event) => [
        event.type,
        'attacker' in event ? event.attacker : 'player' in event ? event.player : null,
      ]),
    ).toEqual([
      ['command', 0],
      ['command', 1],
      ['move-start', 0],
    ]);
  });
});
