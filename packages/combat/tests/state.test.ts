// Named per-fighter state on the combat slice alone (ticket 0542): the data and slice schemas
// with their failing paths, the initial values, each effect op at each point (`onStart`, `onHit`,
// `onBlock`), the `state-change` events and the timed mode's timer. Through `step`:
// packages/simulation/tests/state.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  updateCombatActions,
  updateCombatHits,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import {
  FIXTURE_COMBAT_DATA,
  MOVE_SET_FIREBALL,
  MOVE_SET_LOW,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_STATE,
  MOVE_SET_SWEEP,
  MOVE_SET_THROW_DATA,
  moveSetFighter,
} from '../src/testing';

// The move-set fixture fighter with the four moves that carry state effects.
const FIGHTER = moveSetFighter(MOVE_SET_LUNGE, MOVE_SET_LOW, MOVE_SET_OVERHEAD, MOVE_SET_SWEEP);

type HitboxData = Move['hitboxes'][number]['boxes'][number];
type Effects = NonNullable<Move['onStart']>;

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

/** `command`: 1 / 1 / 0 (2 frames), no hitbox, with `onStart`. */
const move = (command: string, onStart: Effects, patch: Partial<Move> = {}): Move => ({
  id: command,
  command,
  stance: 'standing',
  startup: 1,
  active: 1,
  recovery: 0,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  onStart,
  ...patch,
});

/** A standing mid poke, 2500..7500 in front: a hit adds 1 to `count`, a block takes 1. */
const POKE_BOX: HitboxData = {
  x: 2500,
  y: 5000,
  width: 5000,
  height: 6000,
  group: 0,
  damage: 40,
  hitstop: 4,
  hitstun: 12,
  pushback: 600,
  launch: { vx: 300, vy: 800 },
  level: 'mid',
  blockstun: 8,
  blockPushback: 600,
  chip: 0,
  onHit: [{ op: 'add', state: 'count', amount: 1 }],
  onBlock: [{ op: 'add', state: 'count', amount: -1 }],
};
const POKE: Move = {
  id: 'poke',
  command: 'poke',
  stance: 'standing',
  startup: 3,
  active: 3,
  recovery: 6,
  hitboxes: [{ from: 3, to: 5, boxes: [POKE_BOX] }],
  hurtboxes: [],
  cancels: [],
};

/**
 * The flag `armed`, the counter `count` (-2..2, starting at 1), the timed mode `form` (a, b or c;
 * 5 ticks) and the untimed mode `style` (x or y).
 */
const DATA: FighterCombatData = fighterCombatDataSchema.parse({
  maxHealth: 1000,
  buffer: 0,
  moves: [
    move('arm', [
      { op: 'set', state: 'armed', value: 1 },
      { op: 'add', state: 'count', amount: 2 },
      { op: 'enter', state: 'form', value: 'b' },
      { op: 'enter', state: 'style', value: 'y' },
    ]),
    move('reset', [
      { op: 'clear', state: 'armed' },
      { op: 'clear', state: 'count' },
      { op: 'clear', state: 'form' },
      { op: 'clear', state: 'style' },
    ]),
    move('calm', [{ op: 'enter', state: 'form', value: 'a' }]),
    move('twice', [
      { op: 'add', state: 'count', amount: -5 },
      { op: 'add', state: 'count', amount: 1 },
    ]),
    move('third', [{ op: 'enter', state: 'form', value: 'c' }]),
    move('escape', [{ op: 'enter', state: 'form', value: 'b' }], {
      fromStun: { hitstun: { limit: 2 } },
    }),
    POKE,
  ],
  hurtboxes: FIGHTER.hurtboxes,
  throwProtection: 3,
  state: [
    { kind: 'counter', id: 'armed', min: 0, max: 1, start: 0 },
    { kind: 'counter', id: 'count', min: -2, max: 2, start: 1 },
    { kind: 'mode', id: 'form', values: ['a', 'b', 'c'], frames: 5 },
    { kind: 'mode', id: 'style', values: ['x', 'y'] },
  ],
});

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0, standing: in the poke's box. */
const P1: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };
const FIGHTERS = [P0, P1] as const;
const NEUTRAL: CombatAction = { kind: 'neutral' };

const fresh = () => initialCombat([DATA, DATA]);
/** `slice` with player 0 in `action` (neutral: free to start the next move). */
const idle = (slice: CombatSlice, action: CombatAction = NEUTRAL): CombatSlice => [
  { ...slice[0], action },
  slice[1],
];
/** Phase 3 with player 0's `commands` on `frame`. */
const act = (slice: CombatSlice, commands: readonly string[] = [], frame = 7) =>
  updateCombatActions(slice, {
    frame,
    fighters: FIGHTERS,
    commands: commands.map((command) => ({ player: 0, command })),
  });
const change = (state: string, value: number, frame = 7, player = 0) => ({
  type: 'state-change',
  frame,
  player,
  state,
  value,
});
/** The slice is what a parse of it gives, key order included: its text survives a round trip. */
const expectCanonical = (slice: CombatSlice) => {
  const parsed = combatSliceSchema.parse(JSON.parse(JSON.stringify(slice)));
  expect(JSON.stringify(parsed)).toBe(JSON.stringify(slice));
};

describe('the data schema', () => {
  const paths = (patch: object) =>
    pathsOf(fighterCombatDataSchema.safeParse({ ...DATA, ...patch }));
  const states = (...state: object[]) => paths({ state });
  const [armed, count, form, style] = DATA.state!;
  /** `DATA` whose first move has `onStart`. */
  const starting = (...onStart: object[]) =>
    paths({ moves: [{ ...DATA.moves[0], onStart }, ...DATA.moves.slice(1)] });
  /** `DATA` whose only move is the poke with `patch` on its hitbox. */
  const withBox = (patch: object) =>
    paths({
      moves: [{ ...POKE, hitboxes: [{ from: 3, to: 5, boxes: [{ ...POKE_BOX, ...patch }] }] }],
    });

  it('accepts counters, modes and effects at the three points, and keeps them through a parse', () => {
    expect(fighterCombatDataSchema.parse(DATA)).toEqual(DATA);
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
    expect(FIGHTER.state).toBe(MOVE_SET_STATE);
    // The fixture uses every op and every point.
    const moves = FIGHTER.moves;
    const boxes = moves.flatMap((entry) => entry.hitboxes.flatMap((range) => range.boxes));
    const ops = [
      ...moves.flatMap((entry) => entry.onStart ?? []),
      ...boxes.flatMap((box) => [...(box.onHit ?? []), ...(box.onBlock ?? [])]),
    ].map((effect) => effect.op);
    expect(new Set(ops)).toEqual(new Set(['set', 'add', 'enter', 'clear']));
    expect(boxes.some((box) => box.onHit)).toBe(true);
    expect(boxes.some((box) => box.onBlock)).toBe(true);
  });

  it('parses data without state and without effects unchanged', () => {
    const parsed = fighterCombatDataSchema.parse(FIXTURE_COMBAT_DATA);
    expect(parsed).toEqual(FIXTURE_COMBAT_DATA);
    expect('state' in parsed).toBe(false);
    expect(parsed.moves.some((entry) => 'onStart' in entry)).toBe(false);
  });

  it('rejects a duplicate id and an empty list', () => {
    expect(states(armed!, { ...armed }, count!, form!, style!)).toEqual(['state.1.id']);
    // Across kinds too.
    expect(states(armed!, count!, form!, style!, { ...style, id: 'count' })).toEqual([
      'state.4.id',
    ]);
    expect(paths({ state: [], moves: [] })).toEqual(['state']);
  });

  it('rejects a counter whose max is not above min or whose start is outside min..max', () => {
    const only = (patch: object) =>
      pathsOf(
        fighterCombatDataSchema.safeParse({
          ...DATA,
          moves: [],
          state: [{ kind: 'counter', id: 'n', min: 0, max: 3, start: 0, ...patch }],
        }),
      );
    expect(only({})).toBeUndefined();
    expect(only({ start: 4 })).toEqual(['state.0.start']);
    expect(only({ start: -1 })).toEqual(['state.0.start']);
    expect(only({ max: 0 })).toEqual(['state.0.max']);
    expect(only({ min: 5 })).toEqual(['state.0.max']);
    expect(only({ start: 1.5 })).toEqual(['state.0.start']);
    expect(only({ min: -3, start: -3 })).toBeUndefined();
  });

  it('rejects a mode with a duplicate value, fewer than two values or frames of 0', () => {
    const only = (patch: object) =>
      pathsOf(
        fighterCombatDataSchema.safeParse({
          ...DATA,
          moves: [],
          state: [{ kind: 'mode', id: 'm', values: ['a', 'b'], ...patch }],
        }),
      );
    expect(only({})).toBeUndefined();
    expect(only({ values: ['a', 'a'] })).toEqual(['state.0.values.1']);
    expect(only({ values: ['a', 'b', 'a'] })).toEqual(['state.0.values.2']);
    expect(only({ values: ['a'] })).toEqual(['state.0.values']);
    expect(only({ values: ['a', ''] })).toEqual(['state.0.values.1']);
    expect(only({ frames: 0 })).toEqual(['state.0.frames']);
    expect(only({ kind: 'flag' })).toEqual(['state.0.kind']);
  });

  it('rejects an effect naming an unknown state, at each point', () => {
    expect(starting({ op: 'clear', state: 'rage' })).toEqual(['moves.0.onStart.0.state']);
    expect(withBox({ onHit: [{ op: 'clear', state: 'rage' }] })).toEqual([
      'moves.0.hitboxes.0.boxes.0.onHit.0.state',
    ]);
    expect(
      withBox({
        onBlock: [
          { op: 'add', state: 'count', amount: 1 },
          { op: 'clear', state: 'rage' },
        ],
      }),
    ).toEqual(['moves.0.hitboxes.0.boxes.0.onBlock.1.state']);
  });

  it('rejects every effect in data that declares no state', () => {
    const bare = { ...DATA, state: undefined, moves: [DATA.moves[2], POKE] };
    expect(pathsOf(fighterCombatDataSchema.safeParse(bare))).toEqual([
      'moves.0.onStart.0.state',
      'moves.1.hitboxes.0.boxes.0.onHit.0.state',
      'moves.1.hitboxes.0.boxes.0.onBlock.0.state',
    ]);
  });

  it('rejects a value out of range: a set outside min..max and an enter of an unknown value', () => {
    expect(starting({ op: 'set', state: 'count', value: 3 })).toEqual(['moves.0.onStart.0.value']);
    expect(starting({ op: 'set', state: 'count', value: -3 })).toEqual(['moves.0.onStart.0.value']);
    expect(starting({ op: 'set', state: 'count', value: -2 })).toBeUndefined();
    expect(starting({ op: 'enter', state: 'form', value: 'z' })).toEqual([
      'moves.0.onStart.0.value',
    ]);
  });

  it('rejects an op on the wrong kind', () => {
    expect(starting({ op: 'enter', state: 'count', value: 'b' })).toEqual(['moves.0.onStart.0.op']);
    expect(starting({ op: 'set', state: 'form', value: 1 })).toEqual(['moves.0.onStart.0.op']);
    expect(starting({ op: 'add', state: 'style', amount: 1 })).toEqual(['moves.0.onStart.0.op']);
    // `clear` works on either kind.
    expect(
      starting({ op: 'clear', state: 'count' }, { op: 'clear', state: 'form' }),
    ).toBeUndefined();
  });

  it('rejects an add of 0, an unknown op, an extra field and an empty effect list', () => {
    expect(starting({ op: 'add', state: 'count', amount: 0 })).toEqual([
      'moves.0.onStart.0.amount',
    ]);
    expect(starting({ op: 'toggle', state: 'armed' })).toEqual(['moves.0.onStart.0.op']);
    expect(starting({ op: 'clear', state: 'armed', value: 1 })).toEqual(['moves.0.onStart.0']);
    expect(starting()).toEqual(['moves.0.onStart']);
    expect(withBox({ onHit: [] })).toEqual(['moves.0.hitboxes.0.boxes.0.onHit']);
  });

  it('rejects effects on a projectile hitbox and in the counter-hit overrides', () => {
    const { projectile } = MOVE_SET_FIREBALL;
    const fireball = (patch: object) =>
      paths({
        moves: [
          {
            ...MOVE_SET_FIREBALL,
            projectile: { ...projectile, hitbox: { ...projectile!.hitbox, ...patch } },
          },
        ],
      });
    expect(fireball({})).toBeUndefined();
    expect(fireball({ onHit: [{ op: 'clear', state: 'armed' }] })).toEqual([
      'moves.0.projectile.hitbox.onHit',
    ]);
    expect(fireball({ onBlock: [{ op: 'clear', state: 'armed' }] })).toEqual([
      'moves.0.projectile.hitbox.onBlock',
    ]);
    expect(withBox({ counter: { onHit: [{ op: 'clear', state: 'armed' }] } })).toEqual([
      'moves.0.hitboxes.0.boxes.0.counter',
    ]);
  });
});

describe('the slice', () => {
  it('starts counters at start and modes at their default, with no timers', () => {
    const [a, b] = initialCombat([FIGHTER, DATA]);
    expect(a.state).toEqual({ marked: 0, streak: 0, stance: 0 });
    expect(Object.keys(a.state ?? {})).toEqual(['marked', 'streak', 'stance']);
    expect(b.state).toEqual({ armed: 0, count: 1, form: 0, style: 0 });
    expect('stateTimers' in a || 'stateTimers' in b).toBe(false);
    // No state declared: no `state` entry at all.
    const [plain] = initialCombat([FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA]);
    expect('state' in plain).toBe(false);
    expectCanonical(fresh());
  });

  it('rejects state that is missing, unknown, out of range or of mismatched presence', () => {
    const [a, b] = fresh();
    const [plain] = initialCombat([FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA]);
    const paths = (first: object) => pathsOf(combatSliceSchema.safeParse([first, b]));
    const state = { armed: 0, count: 1, form: 0, style: 0 };
    expect(paths({ ...a, state })).toBeUndefined();
    expect(paths({ ...a, state: { armed: 0, form: 0, style: 0 } })).toEqual(['0.state.count']);
    expect(paths({ ...a, state: { ...state, rage: 0 } })).toEqual(['0.state.rage']);
    expect(paths({ ...a, state: { ...state, toString: 0 } })).toEqual(['0.state.toString']);
    expect(paths({ ...a, state: { ...state, armed: 2 } })).toEqual(['0.state.armed']);
    expect(paths({ ...a, state: { ...state, count: -3 } })).toEqual(['0.state.count']);
    expect(paths({ ...a, state: { ...state, count: 0.5 } })).toEqual(['0.state.count']);
    // A mode stores the index of its value.
    expect(paths({ ...a, state: { ...state, style: 1 } })).toBeUndefined();
    expect(paths({ ...a, state: { ...state, style: 2 } })).toEqual(['0.state.style']);
    expect(paths({ ...a, state: { ...state, style: -1 } })).toEqual(['0.state.style']);
    expect(paths({ ...a, state: undefined })).toEqual(['0.state']);
    expect(paths({ ...plain, state: {} })).toEqual(['0.state']);
  });

  it('rejects a timer on an untimed mode, a counter, a mode at its default, or above frames', () => {
    const [a, b] = fresh();
    const paths = (state: object, stateTimers?: object) =>
      pathsOf(
        combatSliceSchema.safeParse([{ ...a, state: { ...a.state, ...state }, stateTimers }, b]),
      );
    expect(paths({ form: 2 }, { form: 5 })).toBeUndefined();
    expect(paths({ form: 1 }, { form: 1 })).toBeUndefined();
    expect(paths({ form: 1 }, { form: 6 })).toEqual(['0.stateTimers.form']);
    expect(paths({ form: 1 }, { form: 0 })).toContain('0.stateTimers.form');
    expect(paths({ form: 0 }, { form: 3 })).toEqual(['0.stateTimers.form']);
    expect(paths({ form: 1, style: 1 }, { form: 3, style: 3 })).toEqual(['0.stateTimers.style']);
    expect(paths({ form: 1 }, { form: 3, armed: 3 })).toEqual(['0.stateTimers.armed']);
    expect(paths({ form: 1 }, { form: 3, rage: 3 })).toEqual(['0.stateTimers.rage']);
    expect(paths({}, {})).toEqual(['0.stateTimers']);
    // A timed mode away from its default always has its timer.
    expect(paths({ form: 1 })).toEqual(['0.stateTimers.form']);
    expect(paths({ form: 1, style: 1 }, { style: 1 })).toContain('0.stateTimers.form');
  });
});

describe('onStart effects', () => {
  it('apply in list order on the start tick, each change an event after the move-start', () => {
    const result = act(fresh(), ['arm']);
    expect(result.events).toEqual([
      { type: 'move-start', frame: 7, player: 0, move: 'arm' },
      change('armed', 1),
      // 1 + 2 stops at the max, 2.
      change('count', 2),
      change('form', 1),
      change('style', 1),
    ]);
    expect(result.slice[0].state).toEqual({ armed: 1, count: 2, form: 1, style: 1 });
    // Only the timed mode has a timer, at its full `frames`.
    expect(result.slice[0].stateTimers).toEqual({ form: 5 });
    expect(result.slice[1].state).toEqual({ armed: 0, count: 1, form: 0, style: 0 });
    expect(result.events.every(Object.isFrozen)).toBe(true);
    expectCanonical(result.slice);
  });

  it('emit nothing for a set to the same value, an add at the bound or a re-entered value', () => {
    const armed = idle(act(act(fresh(), ['arm']).slice).slice);
    expect(armed[0].stateTimers).toEqual({ form: 4 });
    const again = act(armed, ['arm']);
    expect(again.events).toEqual([{ type: 'move-start', frame: 7, player: 0, move: 'arm' }]);
    expect(again.slice[0].state).toEqual({ armed: 1, count: 2, form: 1, style: 1 });
    // The timer was 3 after this tick's countdown; re-entering restarts it.
    expect(again.slice[0].stateTimers).toEqual({ form: 5 });
  });

  it('clear returns a counter to start and a mode to its default, and removes the timer', () => {
    const armed = idle(act(fresh(), ['arm']).slice);
    const result = act(armed, ['reset']);
    expect(result.events.slice(1)).toEqual([
      change('armed', 0),
      change('count', 1),
      change('form', 0),
      change('style', 0),
    ]);
    expect(result.slice[0].state).toEqual({ armed: 0, count: 1, form: 0, style: 0 });
    expect('stateTimers' in result.slice[0]).toBe(false);
    expectCanonical(result.slice);
    // Clearing what is already at its start changes nothing.
    expect(act(fresh(), ['reset']).events).toHaveLength(1);
  });

  it('entering the default removes the timer; entering another value restarts it', () => {
    const armed = idle(act(fresh(), ['arm']).slice);
    const third = act(armed, ['third']);
    expect(third.events.slice(1)).toEqual([change('form', 2)]);
    expect(third.slice[0].stateTimers).toEqual({ form: 5 });
    const calm = act(armed, ['calm']);
    expect(calm.events.slice(1)).toEqual([change('form', 0)]);
    expect('stateTimers' in calm.slice[0]).toBe(false);
  });

  it('two effects on one state both apply, each on the value the one before left', () => {
    const result = act(fresh(), ['twice']);
    // 1 − 5 stops at the min, −2; then −2 + 1.
    expect(result.events.slice(1)).toEqual([change('count', -2), change('count', -1)]);
    expect(result.slice[0].state?.count).toBe(-1);
  });

  it('apply to a move started out of a stun, keeping the parse key order with stunUses', () => {
    const stunned = idle(fresh(), { kind: 'stun', stun: 'hitstun', frames: 6, velocity: null });
    const result = act(combatSliceSchema.parse(stunned), ['escape']);
    expect(result.events.map((event) => event.type)).toEqual([
      'stun-end',
      'move-start',
      'state-change',
    ]);
    const [fighter] = result.slice;
    expect(fighter.stunUses).toEqual([{ move: 'escape', stun: 'hitstun', uses: 1 }]);
    expect(fighter.stateTimers).toEqual({ form: 5 });
    expect(fighter.throwProtected).toBe(3);
    expectCanonical(result.slice);
  });

  it('apply to a throw move on its start tick, after its move-start', () => {
    const grab = move('grab', [{ op: 'enter', state: 'form', value: 'b' }], {
      throw: MOVE_SET_THROW_DATA,
    });
    const data = fighterCombatDataSchema.parse({ ...DATA, moves: [grab] });
    const result = act(initialCombat([data, data]), ['grab']);
    expect(result.events).toEqual([
      { type: 'move-start', frame: 7, player: 0, move: 'grab' },
      change('form', 1),
    ]);
    expect(result.slice[0].action).toMatchObject({ kind: 'move', move: 'grab' });
    expect(result.slice[0].state).toEqual({ armed: 0, count: 1, form: 1, style: 0 });
    expect(result.slice[0].stateTimers).toEqual({ form: 5 });
    expectCanonical(result.slice);
  });
});

describe('the timed mode', () => {
  it('counts unfrozen ticks and returns to its default, the expiry first in the tick', () => {
    let slice = act(fresh(), ['arm'], 0).slice;
    const seen: unknown[] = [];
    for (let frame = 1; frame <= 5; frame++) {
      // On the last tick player 0 is free again and starts a move: the expiry comes first.
      const result = act(frame === 5 ? idle(slice) : slice, frame === 5 ? ['twice'] : [], frame);
      slice = result.slice;
      seen.push([slice[0].state?.form, slice[0].stateTimers?.form ?? null]);
      if (frame < 5) expect(result.events.filter((e) => e.type === 'state-change')).toEqual([]);
      else {
        expect(result.events).toEqual([
          change('form', 0, 5),
          { type: 'move-start', frame: 5, player: 0, move: 'twice' },
          change('count', -2, 5),
          change('count', -1, 5),
        ]);
      }
    }
    expect(seen).toEqual([
      [1, 4],
      [1, 3],
      [1, 2],
      [1, 1],
      [0, null],
    ]);
    expectCanonical(slice);
  });

  it('does not count during hitstop', () => {
    const [a, b] = act(fresh(), ['arm'], 0).slice;
    const frozen: CombatSlice = [
      { ...a, hitstop: 2 },
      { ...b, hitstop: 2 },
    ];
    const result = act(frozen, [], 1);
    expect(result.events).toEqual([]);
    expect(result.slice[0].stateTimers).toEqual({ form: 5 });
  });

  it("counts while a projectile's hold freezes only this fighter", () => {
    const [a, b] = act(fresh(), ['arm'], 0).slice;
    const held: CombatAction = {
      kind: 'stun',
      stun: 'hitstun',
      frames: 9,
      velocity: null,
      projectile: true,
      hold: 3,
    };
    const result = act(combatSliceSchema.parse([{ ...a, action: held }, b]), [], 1);
    expect(result.slice[0].action).toEqual(held);
    expect(result.slice[0].stateTimers).toEqual({ form: 4 });
    expectCanonical(result.slice);
  });

  it('expiries of both players come in player order, each before its own events', () => {
    const [a] = act(fresh(), ['arm'], 0).slice;
    const last = { ...a, action: NEUTRAL, stateTimers: { form: 1 } };
    const result = updateCombatActions(combatSliceSchema.parse([last, last]), {
      frame: 9,
      fighters: FIGHTERS,
      commands: [
        { player: 1, command: 'calm' },
        { player: 0, command: 'third' },
      ],
    });
    expect(result.events).toEqual([
      change('form', 0, 9, 0),
      { type: 'move-start', frame: 9, player: 0, move: 'third' },
      change('form', 2, 9, 0),
      change('form', 0, 9, 1),
      // Entering the default it is already at: no event.
      { type: 'move-start', frame: 9, player: 1, move: 'calm' },
    ]);
  });
});

describe('onHit and onBlock effects', () => {
  /** Player 0 on the poke's first active frame; player 1 in `action`. */
  const poking = (p1: CombatAction = NEUTRAL): CombatSlice =>
    combatSliceSchema.parse([
      {
        ...fresh()[0],
        action: { kind: 'move', move: 'poke', frame: 3, connected: [], blocked: [] },
      },
      { ...fresh()[1], action: p1 },
    ]);
  const hits = (slice: CombatSlice, inputs: readonly [number, number] = [0, 0]) =>
    updateCombatHits(slice, { frame: 7, fighters: FIGHTERS, inputs });

  it('a hit applies onHit to the attacker, after every other event of the tick', () => {
    const result = hits(poking());
    expect(result.events.map((event) => event.type)).toEqual([
      'hit',
      'stun-start',
      'combo',
      'state-change',
    ]);
    expect(result.events.at(-1)).toEqual(change('count', 2));
    expect(result.slice[0].state?.count).toBe(2);
    expect(result.slice[1].state?.count).toBe(1);
    expectCanonical(result.slice);
  });

  it('a counter-hit counts as a hit', () => {
    const swinging: CombatAction = {
      kind: 'move',
      move: 'arm',
      frame: 0,
      connected: [],
      blocked: [],
    };
    const result = hits(poking(swinging));
    expect(result.events[0]).toMatchObject({ type: 'hit', counter: true });
    expect(result.events.at(-1)).toEqual(change('count', 2));
  });

  it('a block applies onBlock instead', () => {
    // Player 1 is on the right: back is RIGHT.
    const result = hits(poking(), [0, InputBit.RIGHT]);
    expect(result.events.map((event) => event.type)).toEqual([
      'block',
      'stun-start',
      'state-change',
    ]);
    expect(result.events.at(-1)).toEqual(change('count', 0));
    expect(result.slice[0].state?.count).toBe(0);
  });

  it('applies once per group, and not again while the group stays connected', () => {
    const first = hits(poking()).slice;
    const [a, b] = first;
    // The next active frame, out of hitstop: the group has already hit.
    const next: CombatSlice = [
      { ...a, hitstop: 0 },
      { ...b, hitstop: 0 },
    ];
    expect(hits(next).events).toEqual([]);
  });
});
