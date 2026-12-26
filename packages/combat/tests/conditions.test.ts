// Typed conditions on moves and cancels on the combat slice alone (ticket 0543): the `requires`
// schema with its failing paths, frame tables for each condition kind, the conditional cancel,
// the skip-to-next rule, the buffer, `fromStun`, and the availability query. Through `step`:
// packages/simulation/tests/conditions.test.ts.
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  moveAvailability,
  setResource,
  updateCombatActions,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import {
  CONDITION_COMBAT_DATA,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetFighter,
} from '../src/testing';

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const STANDING: CombatFighter = { x: 30_000, y: 0, grounded: true, crouching: false, facing: 1 };
const CROUCHING: CombatFighter = { ...STANDING, crouching: true };
/** Far away: nothing connects. */
const P1: CombatFighter = { x: 70_000, y: 0, grounded: true, crouching: false, facing: -1 };
const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: string, frame: number): CombatAction & { kind: 'move' } => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});

type Entry = CombatSlice[number];
/** A valid slice whose player 0 is the initial fighter of `data` with `patch`. */
const sliceOf = (data: FighterCombatData, patch: Partial<Entry> = {}): CombatSlice => {
  const [p0, p1] = initialCombat([data, data]);
  return combatSliceSchema.parse([{ ...p0, ...patch }, p1]);
};
/** Phase 3 with player 0's `commands`, standing or crouching. */
const act = (slice: CombatSlice, commands: readonly string[] = [], self = STANDING) =>
  updateCombatActions(slice, {
    frame: 7,
    fighters: [self, P1],
    commands: commands.map((command) => ({ player: 0, command })),
  });
/** The move player 0 starts on the tick, or `null`. */
const started = (slice: CombatSlice, commands: readonly string[], self = STANDING) =>
  act(slice, commands, self).events.flatMap((event) =>
    event.type === 'move-start' ? [event.move] : [],
  )[0] ?? null;
/** Player 0's `resource-change` on frame 7. */
const change = (resource: string, amount: number, value: number, cause: string, move: string) => ({
  type: 'resource-change',
  frame: 7,
  player: 0,
  resource,
  amount,
  value,
  cause,
  move,
});
/**
 * What player 0 starts on each of `count` ticks: `commands(tick)` fire on tick `tick` (0-based),
 * and the slice of each tick goes on to the next.
 */
const table = (
  slice: CombatSlice,
  count: number,
  commands: (tick: number) => readonly string[],
  self = STANDING,
) =>
  Array.from({ length: count }, (_, tick) => {
    const result = act(slice, commands(tick), self);
    slice = result.slice;
    return result.events.flatMap((event) => (event.type === 'move-start' ? [event.move] : []))[0];
  }).map((move) => move ?? null);

const C = CONDITION_COMBAT_DATA;
const START = { marked: 0, streak: 0, stance: 0 };
const indexOf = (id: string) => C.moves.findIndex((move) => move.id === id);
const reasonsOf = (slice: CombatSlice, id: string, self = STANDING) =>
  moveAvailability(slice, [self, P1], 0).moves.find((entry) => entry.move === id)?.reasons;

describe('the requires schema', () => {
  const jab = indexOf('focus-jab');
  const calm = indexOf('calm-kick');
  /** The issue paths of the fixture with `requires` on the focus jab. */
  const onMove = (...requires: object[]) =>
    pathsOf(
      fighterCombatDataSchema.safeParse({
        ...C,
        moves: C.moves.map((move, index) => (index === jab ? { ...move, requires } : move)),
      }),
    );
  /** The same on the calm kick's cancel entry. */
  const onCancel = (...requires: object[]) =>
    pathsOf(
      fighterCombatDataSchema.safeParse({
        ...C,
        moves: C.moves.map((move, index) =>
          index === calm ? { ...move, cancels: [{ ...move.cancels[0], requires }] } : move,
        ),
      }),
    );
  const at = [
    [onMove, `moves.${jab}.requires`],
    [onCancel, `moves.${calm}.cancels.0.requires`],
  ] as const;
  const mode = { kind: 'mode', state: 'stance', value: 'fury' };
  const counter = { kind: 'counter', state: 'streak', compare: 'gte', value: 2 };
  const resource = { kind: 'resource', resource: 'focus', compare: 'lte', value: 3 };

  it('parses each shape, on a move and on a cancel entry, and keeps the fixture', () => {
    expect(fighterCombatDataSchema.parse(C)).toEqual(C);
    for (const [paths] of at) {
      expect(paths(mode, counter, resource)).toBeUndefined();
      expect(paths({ ...counter, compare: 'eq', value: 0 })).toBeUndefined();
      expect(paths({ ...counter, compare: 'lte', value: 3 })).toBeUndefined();
      expect(paths({ ...resource, compare: 'gte', value: 0 })).toBeUndefined();
    }
    // Data without `requires` parses to data without it.
    const parsed = fighterCombatDataSchema.parse(moveSetFighter(MOVE_SET_SUPER, MOVE_SET_SPECIAL));
    expect(parsed.moves.some((move) => 'requires' in move)).toBe(false);
    expect(parsed.moves.some((move) => move.cancels.some((c) => 'requires' in c))).toBe(false);
  });

  it.each(at)('rejects invalid conditions with the failing path (%#)', (paths, root) => {
    // The second of two: the index is the condition's.
    const second = (condition: object) => paths(mode, condition);
    expect(second({ ...mode, state: 'rage' })).toEqual([`${root}.1.state`]);
    expect(second({ ...counter, state: 'rage' })).toEqual([`${root}.1.state`]);
    expect(second({ ...resource, resource: 'rage' })).toEqual([`${root}.1.resource`]);
    // A state id is not a resource id, and a resource id not a state id.
    expect(second({ ...resource, resource: 'streak' })).toEqual([`${root}.1.resource`]);
    expect(second({ ...counter, state: 'focus' })).toEqual([`${root}.1.state`]);
    // A mode condition naming a counter, a counter condition naming a mode.
    expect(second({ ...mode, state: 'streak' })).toEqual([`${root}.1.state`]);
    expect(second({ ...counter, state: 'stance' })).toEqual([`${root}.1.state`]);
    expect(second({ ...mode, value: 'rage' })).toEqual([`${root}.1.value`]);
    // `streak` is 0..3, `focus` 0..3.
    expect(second({ ...counter, value: 4 })).toEqual([`${root}.1.value`]);
    expect(second({ ...counter, value: -1 })).toEqual([`${root}.1.value`]);
    expect(second({ ...resource, value: 4 })).toEqual([`${root}.1.value`]);
    expect(second({ ...resource, value: -1 })).toEqual([`${root}.1.value`]);
    expect(second({ ...counter, value: 1.5 })).toEqual([`${root}.1.value`]);
    expect(second({ ...counter, compare: 'gt' })).toEqual([`${root}.1.compare`]);
    expect(second({ ...resource, compare: 'ne' })).toEqual([`${root}.1.compare`]);
    expect(second({ ...counter, compare: undefined })).toEqual([`${root}.1.compare`]);
    expect(second({ ...counter, kind: 'flag' })).toEqual([`${root}.1.kind`]);
    expect(second({ ...mode, compare: 'eq' })).toEqual([`${root}.1`]);
    expect(second({ ...counter, not: true })).toEqual([`${root}.1`]);
    expect(paths()).toEqual([root]);
  });

  it('rejects every condition in data that declares no state and no resources', () => {
    const bare = { ...C, state: undefined, resources: undefined, gainOnBeingHit: undefined };
    const moves = [C.moves[calm]!, C.moves[jab]!, C.moves[indexOf('sweep')]!].map((move) => ({
      ...move,
      onStart: undefined,
      cost: undefined,
    }));
    expect(pathsOf(fighterCombatDataSchema.safeParse({ ...bare, moves }))).toEqual([
      'moves.0.requires.0.state',
      'moves.0.cancels.0.requires.0.state',
      'moves.1.requires.0.resource',
    ]);
  });
});

describe('a mode condition: one command, a move per mode value (fixture a)', () => {
  it('starts the fury kick while the mode is fury and the calm kick otherwise', () => {
    expect(started(sliceOf(C), ['kick'], CROUCHING)).toBe('calm-kick');
    const fury = sliceOf(C, { state: { ...START, stance: 1 }, stateTimers: { stance: 40 } });
    expect(started(fury, ['kick'], CROUCHING)).toBe('fury-kick');
    // The stance is the move's too: standing, the same command starts the overhead.
    expect(started(fury, ['kick'])).toBe('overhead');
  });

  it('switches on the exact tick the timed mode returns to its default', () => {
    // 3 ticks of fury left: the mode is fury on ticks 0 and 1 and back on tick 2.
    const fury = sliceOf(C, { state: { ...START, stance: 1 }, stateTimers: { stance: 3 } });
    const each = [0, 1, 2, 3].map((at) => {
      const moves = table(fury, at + 1, (tick) => (tick === at ? ['kick'] : []), CROUCHING);
      return moves[at];
    });
    expect(each).toEqual(['fury-kick', 'fury-kick', 'calm-kick', 'calm-kick']);
    // On tick 2 the expiry comes first, then the start.
    let slice = fury;
    for (let tick = 0; tick < 2; tick++) slice = act(slice, [], CROUCHING).slice;
    expect(act(slice, ['kick'], CROUCHING).events).toEqual([
      { type: 'state-change', frame: 7, player: 0, state: 'stance', value: 0 },
      { type: 'move-start', frame: 7, player: 0, move: 'calm-kick' },
      { type: 'state-change', frame: 7, player: 0, state: 'streak', value: 1 },
    ]);
  });
});

describe('a counter condition (fixture c)', () => {
  it('starts the release only with a streak of at least 2, and clears the streak', () => {
    const at = (streak: number) => sliceOf(C, { state: { ...START, streak } });
    const starts = [0, 1, 2, 3].map((streak) => started(at(streak), ['throw'], CROUCHING));
    expect(starts).toEqual([null, null, 'release', 'release']);
    expect(act(at(3), ['throw'], CROUCHING).slice[0].state).toEqual(START);
    // Refused, the command waits in the buffer and the streak stays.
    const refused = act(at(1), ['throw'], CROUCHING).slice[0];
    expect(refused.buffered).toEqual([{ command: 'throw', frames: 5 }]);
    expect(refused.state).toEqual({ ...START, streak: 1 });
  });

  it('eq and lte compare the current value with the constant', () => {
    const data = (compare: string, value: number) =>
      fighterCombatDataSchema.parse({
        ...C,
        moves: C.moves.map((move) =>
          move.id === 'release'
            ? { ...move, requires: [{ kind: 'counter', state: 'streak', compare, value }] }
            : move,
        ),
      });
    const starts = (compare: string, value: number) =>
      [0, 1, 2, 3].map(
        (streak) =>
          started(
            sliceOf(data(compare, value), { state: { ...START, streak } }),
            ['throw'],
            CROUCHING,
          ) !== null,
      );
    expect(starts('eq', 1)).toEqual([false, true, false, false]);
    expect(starts('lte', 1)).toEqual([true, true, false, false]);
    expect(starts('gte', 1)).toEqual([false, true, true, true]);
  });
});

describe('a resource condition on the resource the cost spends (fixture d)', () => {
  const focus = (amount: number) => sliceOf(C, { resources: { meter: 0, focus: amount } });

  it('reads the amount before the cost is spent', () => {
    // 1 focus pays the cost of 1, but the condition asks for 2: the light starts instead.
    expect(started(focus(1), ['punch'])).toBe('light');
    expect(act(focus(1), ['punch']).slice[0].resources).toEqual({ meter: 0, focus: 1 });
    // With 2 it starts and 1 is left: read after the spend, 1 would never be at least 2.
    expect(started(focus(2), ['punch'])).toBe('focus-jab');
    expect(act(focus(2), ['punch']).slice[0].resources).toEqual({ meter: 0, focus: 1 });
    expect(started(focus(3), ['punch'])).toBe('focus-jab');
  });

  it('reads the amount after the whiff gain of the move that completes on the tick', () => {
    // The overhead (30 frames) on its last but one frame, at 1 focus; its whiff gains 1.
    const overhead = sliceOf(C, {
      action: inMove('overhead', 28),
      state: { ...START, stance: 1 },
      stateTimers: { stance: 60 },
    });
    // The punch enters the buffer on the tick before the overhead completes.
    const waiting = act(overhead, ['punch']);
    expect(waiting.events).toEqual([]);
    expect(waiting.slice[0].buffered).toEqual([{ command: 'punch', frames: 5 }]);
    const done = act(waiting.slice);
    expect(done.events).toEqual([
      { type: 'move-end', frame: 7, player: 0, move: 'overhead', reason: 'completed' },
      change('focus', 1, 2, 'whiff', 'overhead'),
      { type: 'move-start', frame: 7, player: 0, move: 'focus-jab' },
      change('focus', -1, 1, 'cost', 'focus-jab'),
    ]);
    // 1, plus the gain, minus the cost.
    expect(done.slice[0].resources).toEqual({ meter: 0, focus: 1 });
    // An overhead that connected gains nothing: the light starts.
    const connected = sliceOf(C, {
      action: { ...inMove('overhead', 29), connected: [0], blocked: [0] },
      state: { ...START, stance: 1 },
      stateTimers: { stance: 60 },
    });
    expect(started(connected, ['punch'])).toBe('light');
  });
});

describe('a conditional cancel (fixture b)', () => {
  /** In the calm kick on `frame` (the tick advances it to `frame + 1`), crouching. */
  const kicking = (frame: number, marked: number) =>
    sliceOf(C, { action: inMove('calm-kick', frame), state: { ...START, marked, streak: 1 } });

  it('is taken only inside its window while the flag is set', () => {
    // The move has 12 frames; the window is move frames 2..6.
    const frames = Array.from({ length: 11 }, (_, frame) => frame);
    const cancels = (marked: number) =>
      frames.map((frame) => started(kicking(frame, marked), ['heavy'], CROUCHING));
    expect(cancels(1)).toEqual([
      null,
      'sweep',
      'sweep',
      'sweep',
      'sweep',
      'sweep',
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(cancels(0)).toEqual(frames.map(() => null));
  });

  it('cancels with move-end cancelled, and refused it leaves the move running', () => {
    const taken = act(kicking(3, 1), ['heavy'], CROUCHING);
    expect(taken.events).toEqual([
      { type: 'move-end', frame: 7, player: 0, move: 'calm-kick', reason: 'cancelled' },
      { type: 'move-start', frame: 7, player: 0, move: 'sweep' },
      { type: 'state-change', frame: 7, player: 0, state: 'marked', value: 0 },
    ]);
    const refused = act(kicking(3, 0), ['heavy'], CROUCHING);
    expect(refused.events).toEqual([]);
    expect(refused.slice[0].action).toEqual(inMove('calm-kick', 4));
    expect(refused.slice[0].buffered).toEqual([{ command: 'heavy', frames: 5 }]);
  });
});

/**
 * Local data for the buffer and `fromStun`: the flag `armed`, the timed mode `form` (`a`, or `b`
 * for at most 20 ticks) and the resource `charge` (2 of 5). `calm` needs form `a`; `host` (20
 * frames) cancels on every frame into `plain`, the entry needing form `a`; `escape` starts out of
 * hitstun (1 charge, twice a round) and blockstun, and needs `armed`; `first` and `second` share
 * a command, `first` needing `armed`; `dear` and `cheap` share one, `dear` costing 3 charge.
 */
const local = (id: string, command: string, patch: Partial<Move> = {}): Move => ({
  id,
  command,
  stance: 'standing',
  startup: 1,
  active: 1,
  recovery: 18,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  ...patch,
});
const ARMED = [{ kind: 'counter', state: 'armed', compare: 'eq', value: 1 }] as const;
const FORM_A = [{ kind: 'mode', state: 'form', value: 'a' }] as const;
const DATA: FighterCombatData = fighterCombatDataSchema.parse({
  maxHealth: 1000,
  buffer: 3,
  moves: [
    local('calm', 'calm', { requires: FORM_A }),
    local('plain', 'plain'),
    local('host', 'host', {
      cancels: [{ into: 'plain', from: 0, to: 19, on: 'always', requires: FORM_A }],
    }),
    local('escape', 'escape', {
      requires: ARMED,
      fromStun: { hitstun: { cost: { resource: 'charge', amount: 1 }, limit: 2 }, blockstun: {} },
    }),
    local('first', 'pair', { requires: ARMED }),
    local('second', 'pair'),
    local('dear', 'price', { cost: { resource: 'charge', amount: 3 } }),
    local('cheap', 'price'),
  ],
  hurtboxes: moveSetFighter().hurtboxes,
  resources: [{ id: 'charge', max: 5, start: 2 }],
  state: [
    { kind: 'counter', id: 'armed', min: 0, max: 1, start: 0 },
    { kind: 'mode', id: 'form', values: ['a', 'b'], frames: 20 },
  ],
});

describe('skip to the next move', () => {
  it('a move whose requires fails is skipped like one whose cost cannot be paid', () => {
    // Conditions: `first` needs the flag, so the same command starts `second` on that tick.
    expect(started(sliceOf(DATA), ['pair'])).toBe('second');
    expect(started(sliceOf(DATA, { state: { armed: 1, form: 0 } }), ['pair'])).toBe('first');
    // Cost: `dear` costs 3 of the 2 charge, so the same command starts `cheap` on that tick.
    expect(started(sliceOf(DATA), ['price'])).toBe('cheap');
    expect(started(sliceOf(DATA, { resources: { charge: 3 } }), ['price'])).toBe('dear');
    // The fixture shows both: the focus jab (condition) and the super (cost) give way to the light.
    expect(started(sliceOf(C), ['punch'])).toBe('light');
    expect(started(sliceOf(C), ['super', 'punch'])).toBe('light');
  });
});

describe('the buffer', () => {
  /** Form `b` with `left` ticks to go: it is `a` again on tick `left - 1` (0-based). */
  const formB = (left: number, action: CombatAction = NEUTRAL) =>
    sliceOf(DATA, { action, state: { armed: 0, form: 1 }, stateTimers: { form: left } });

  it.each([
    ['from neutral', NEUTRAL, 'calm'],
    ['through a cancel', inMove('host', 0), 'plain'],
  ])('%s: the move starts on the first tick its condition holds', (_name, action, command) => {
    // The mode returns on tick 6. A command of tick 3 can be used through tick 6 (buffer 3).
    const press = (at: number) =>
      table(formB(7, action), 12, (tick) => (tick === at ? [command] : []));
    const onTick = (tick: number) =>
      Array.from({ length: 12 }, (_, i) => (i === tick ? command : null));
    expect(press(3)).toEqual(onTick(6));
    expect(press(5)).toEqual(onTick(6));
    expect(press(6)).toEqual(onTick(6));
    expect(press(8)).toEqual(onTick(8));
    // One tick earlier, the buffer runs out on tick 5: the move never starts.
    expect(press(2)).toEqual(onTick(-1));
  });
});

describe('fromStun', () => {
  const stunned = (stun: 'hitstun' | 'blockstun', armed: number, patch: Partial<Entry> = {}) =>
    sliceOf(DATA, {
      action: { kind: 'stun', stun, frames: 10, velocity: null },
      state: { armed, form: 0 },
      ...patch,
    });

  it('starts out of hitstun only while the condition holds; cost and limit only then', () => {
    const refused = act(stunned('hitstun', 0), ['escape']);
    expect(refused.events).toEqual([]);
    expect(refused.slice[0].resources).toEqual({ charge: 2 });
    expect('stunUses' in refused.slice[0]).toBe(false);
    expect(refused.slice[0].action).toMatchObject({ kind: 'stun', stun: 'hitstun', frames: 9 });

    const taken = act(stunned('hitstun', 1), ['escape']);
    expect(taken.events).toEqual([
      { type: 'stun-end', frame: 7, player: 0 },
      { type: 'move-start', frame: 7, player: 0, move: 'escape' },
      change('charge', -1, 1, 'stun-cost', 'escape'),
    ]);
    expect(taken.slice[0].resources).toEqual({ charge: 1 });
    expect(taken.slice[0].stunUses).toEqual([{ move: 'escape', stun: 'hitstun', uses: 1 }]);
    // Refused ticks counted no use: with the flag set later, both uses are still there.
    let slice = stunned('hitstun', 0);
    for (let tick = 0; tick < 4; tick++) slice = act(slice, ['escape']).slice;
    expect('stunUses' in slice[0]).toBe(false);
  });

  it('starts out of blockstun only while the condition holds', () => {
    expect(started(stunned('blockstun', 0), ['escape'])).toBeNull();
    expect(started(stunned('blockstun', 1), ['escape'])).toBe('escape');
    expect(act(stunned('blockstun', 1), ['escape']).slice[0].resources).toEqual({ charge: 2 });
  });
});

describe('moveAvailability', () => {
  const REQUIRES = { kind: 'requires', list: 'move', index: 0 };

  it('is pure and returns plain data', () => {
    const slice = sliceOf(C, { action: inMove('calm-kick', 3), state: { ...START, streak: 1 } });
    const text = JSON.stringify(slice);
    const result = moveAvailability(slice, [CROUCHING, P1], 0);
    expect(JSON.stringify(slice)).toBe(text);
    expect(moveAvailability(slice, [CROUCHING, P1], 0)).toEqual(result);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(result.moves.map((entry) => entry.move)).toEqual(C.moves.map((move) => move.id));
  });

  it('fixture d: names the condition at 1 focus, and the cost too at 0', () => {
    expect(reasonsOf(sliceOf(C), 'focus-jab')).toEqual([REQUIRES]);
    expect(reasonsOf(setResource(sliceOf(C), 0, 'focus', 0), 'focus-jab')).toEqual([
      REQUIRES,
      { kind: 'cost', resource: 'focus' },
    ]);
    expect(reasonsOf(setResource(sliceOf(C), 0, 'focus', 2), 'focus-jab')).toEqual([]);
    // The light is available either way: the query ignores which command fires.
    expect(reasonsOf(sliceOf(C), 'light')).toEqual([]);
    expect(reasonsOf(sliceOf(C), 'super')).toEqual([{ kind: 'cost', resource: 'meter' }]);
  });

  it('fixtures a and c: names the stance and each failing condition by index', () => {
    const neutral = sliceOf(C);
    expect(reasonsOf(neutral, 'fury-kick', CROUCHING)).toEqual([REQUIRES]);
    expect(reasonsOf(neutral, 'calm-kick', CROUCHING)).toEqual([]);
    expect(reasonsOf(neutral, 'fury-kick')).toEqual([{ kind: 'stance' }, REQUIRES]);
    expect(reasonsOf(neutral, 'release', CROUCHING)).toEqual([REQUIRES]);
    const streak = sliceOf(C, { state: { ...START, streak: 2 } });
    expect(reasonsOf(streak, 'release', CROUCHING)).toEqual([]);
    // Two conditions: only the failing one is named.
    const two = fighterCombatDataSchema.parse({
      ...C,
      moves: C.moves.map((move) =>
        move.id === 'release'
          ? {
              ...move,
              requires: [
                { kind: 'mode', state: 'stance', value: 'neutral' },
                { kind: 'counter', state: 'marked', compare: 'eq', value: 1 },
                ...move.requires!,
              ],
            }
          : move,
      ),
    });
    expect(reasonsOf(sliceOf(two), 'release', CROUCHING)).toEqual([
      { ...REQUIRES, index: 1 },
      { ...REQUIRES, index: 2 },
    ]);
  });

  it('describes the next tick: a timer that runs out on it has run out', () => {
    const last = sliceOf(C, { state: { ...START, stance: 1 }, stateTimers: { stance: 1 } });
    expect(reasonsOf(last, 'calm-kick', CROUCHING)).toEqual([]);
    expect(reasonsOf(last, 'fury-kick', CROUCHING)).toEqual([REQUIRES]);
    const two = sliceOf(C, { state: { ...START, stance: 1 }, stateTimers: { stance: 2 } });
    expect(reasonsOf(two, 'fury-kick', CROUCHING)).toEqual([]);
    // A whiffing overhead on its last frame: the tick completes it and gains the focus.
    const overhead = sliceOf(C, {
      action: inMove('overhead', 29),
      state: { ...START, stance: 1 },
      stateTimers: { stance: 60 },
    });
    expect(reasonsOf(overhead, 'focus-jab')).toEqual([]);
    expect(moveAvailability(overhead, [STANDING, P1], 0).cancels).toEqual([]);
    // One frame earlier it is still running, and has no cancel into anything.
    const running = sliceOf(C, { action: inMove('overhead', 28) });
    expect(reasonsOf(running, 'focus-jab')).toEqual([REQUIRES, { kind: 'no-cancel' }]);
  });

  it('fixture b: lists the cancel entries of the running move with their reasons', () => {
    const kicking = (frame: number, marked: number) =>
      sliceOf(C, { action: inMove('calm-kick', frame), state: { ...START, marked, streak: 1 } });
    const cancels = (slice: CombatSlice, self = CROUCHING) =>
      moveAvailability(slice, [self, P1], 0).cancels;
    const CANCEL = { kind: 'requires', list: 'cancel', index: 0 };
    expect(cancels(kicking(3, 1))).toEqual([{ index: 0, into: 'sweep', reasons: [] }]);
    expect(cancels(kicking(3, 0))).toEqual([{ index: 0, into: 'sweep', reasons: [CANCEL] }]);
    // The tick advances frame 0 to 1, before the window, and 6 to 7, after it.
    expect(cancels(kicking(0, 1))[0]?.reasons).toEqual([{ kind: 'window' }]);
    expect(cancels(kicking(6, 0))[0]?.reasons).toEqual([{ kind: 'window' }, CANCEL]);
    expect(cancels(kicking(3, 1), STANDING)[0]?.reasons).toEqual([{ kind: 'stance' }]);
    // The move entry of the target says the same; a move with no entry says so.
    expect(reasonsOf(kicking(3, 1), 'sweep', CROUCHING)).toEqual([]);
    expect(reasonsOf(kicking(3, 0), 'sweep', CROUCHING)).toEqual([CANCEL]);
    expect(reasonsOf(kicking(3, 1), 'low', CROUCHING)).toEqual([{ kind: 'no-cancel' }]);
    // `on`: the heavy's cancels need a hit or a block.
    const heavy = sliceOf(C, { action: inMove('heavy', 5) });
    expect(reasonsOf(heavy, 'special')).toEqual([{ kind: 'on' }]);
  });

  it('names the fromStun reasons, and an action that selects nothing', () => {
    const stunned = (patch: Partial<Entry> = {}, armed = 0) =>
      sliceOf(DATA, {
        action: { kind: 'stun', stun: 'hitstun', frames: 10, velocity: null },
        state: { armed, form: 0 },
        ...patch,
      });
    const escape = (slice: CombatSlice) =>
      moveAvailability(slice, [STANDING, P1], 0).moves.find((entry) => entry.move === 'escape')
        ?.reasons;
    expect(escape(stunned({}, 1))).toEqual([]);
    expect(escape(stunned())).toEqual([REQUIRES]);
    expect(
      escape(
        stunned({
          resources: { charge: 0 },
          stunUses: [{ move: 'escape', stun: 'hitstun', uses: 2 }],
        }),
      ),
    ).toEqual([REQUIRES, { kind: 'limit' }, { kind: 'cost', resource: 'charge' }]);
    const others = moveAvailability(stunned(), [STANDING, P1], 0).moves;
    expect(others.find((entry) => entry.move === 'plain')?.reasons).toEqual([
      { kind: 'from-stun' },
    ]);
    // The stun ends on the tick: the fighter is neutral on it.
    const ending = stunned({
      action: { kind: 'stun', stun: 'hitstun', frames: 0, velocity: null },
    });
    expect(
      moveAvailability(ending, [STANDING, P1], 0).moves.find((entry) => entry.move === 'plain')
        ?.reasons,
    ).toEqual([]);
    // `after`: the burst variant cannot start on the stun's first 3 ticks.
    const late = fighterCombatDataSchema.parse({
      ...DATA,
      moves: DATA.moves.map((move) =>
        move.id === 'escape' ? { ...move, fromStun: { hitstun: { after: 3 } } } : move,
      ),
    });
    const early = sliceOf(late, {
      action: { kind: 'stun', stun: 'hitstun', frames: 10, velocity: null, elapsed: 2 },
      state: { armed: 1, form: 0 },
    });
    expect(escape(early)).toEqual([{ kind: 'after' }]);
    // Knocked down: nothing is selected.
    const down = sliceOf(DATA, {
      action: { kind: 'stun', stun: 'down', frames: 9, velocity: null },
    });
    expect(moveAvailability(down, [STANDING, P1], 0).moves.map((entry) => entry.reasons)).toEqual(
      DATA.moves.map(() => [{ kind: 'action' }]),
    );
  });

  it('during hitstop or a hold it describes the first tick after', () => {
    const [p0, p1] = sliceOf(C, { state: { ...START, stance: 1 }, stateTimers: { stance: 1 } });
    const frozen = combatSliceSchema.parse([
      { ...p0, hitstop: 4 },
      { ...p1, hitstop: 4 },
    ]);
    // Frozen ticks do not count the timer: the tick after the hitstop is its last.
    expect(reasonsOf(frozen, 'calm-kick', CROUCHING)).toEqual([]);
    // A hold of 2 counts the timer twice before the first tick after it.
    const held = (timer: number) =>
      sliceOf(C, {
        action: { kind: 'stun', stun: 'hitstun', frames: 10, velocity: null, hold: 2 },
        resources: { meter: 0, focus: 1 },
        state: { ...START, stance: 1 },
        stateTimers: { stance: timer },
      });
    const stanceAfter = (timer: number) => {
      // What `step` does: two held ticks, then the first free one.
      let slice = held(timer);
      for (let tick = 0; tick < 2; tick++) slice = act(slice).slice;
      const free: CombatAction = { kind: 'stun', stun: 'hitstun', frames: 10, velocity: null };
      return act([{ ...slice[0], action: free }, slice[1]]).slice[0].state?.stance;
    };
    expect([3, 4].map(stanceAfter)).toEqual([0, 1]);
    // The burst starts out of hitstun for 1 focus; the fury kick's condition shows the mode.
    expect(reasonsOf(held(3), 'burst')).toEqual([]);
    expect(reasonsOf(held(3), 'fury-kick', CROUCHING)).toEqual([REQUIRES, { kind: 'from-stun' }]);
    expect(reasonsOf(held(4), 'fury-kick', CROUCHING)).toEqual([{ kind: 'from-stun' }]);
  });
});
