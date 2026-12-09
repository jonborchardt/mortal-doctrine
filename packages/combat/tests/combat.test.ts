// The combat package on its own: schemas, the two updates, the box query and the cross-check.
// Timing, locks, events and determinism through `step` are in packages/simulation/tests.
import { commandListSchema } from '@mortal-doctrine/commands';
import { describe, expect, it } from 'vitest';
import {
  combatBoxes,
  combatSliceSchema,
  DEFAULT_FIGHTER_COMBAT_DATA,
  fighterCombatDataSchema,
  initialCombat,
  LANDING_RECOVERY,
  lockedFighters,
  moveFrames,
  movePhase,
  moveSchema,
  unknownMoveCommands,
  updateCombatActions,
  updateCombatLanding,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import {
  AIR_JAB,
  AIR_KICK,
  COMBAT_SCENARIOS,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  FLICK,
  JAB,
  mirrorBoxes,
  SWEEP,
  TWO_HIT,
} from '../src/testing';

const DATA = [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA] as const;

const standing = (x: number, facing: 1 | -1): CombatFighter => ({
  x,
  y: 0,
  grounded: true,
  crouching: false,
  facing,
});
/** Player 0 at x 24000 facing right, player 1 at x 72000 facing left. */
const FIGHTERS = [standing(24_000, 1), standing(72_000, -1)] as const;

const withActions = (p0: CombatAction, p1: CombatAction): CombatSlice => [
  { data: FIXTURE_COMBAT_DATA, action: p0, health: 1000, hitstop: 0, buffered: [], combo: null },
  { data: FIXTURE_COMBAT_DATA, action: p1, health: 1000, hitstop: 0, buffered: [], combo: null },
];
const inMove = (move: Move, frame: number, connected: readonly number[] = []): CombatAction => ({
  kind: 'move',
  move: move.id,
  frame,
  connected,
  blocked: [],
});
const NEUTRAL: CombatAction = { kind: 'neutral' };

describe('fixtures', () => {
  it('are valid data, every move has a scenario and scenario ids are unique', () => {
    expect(fighterCombatDataSchema.parse(FIXTURE_COMBAT_DATA)).toEqual(FIXTURE_COMBAT_DATA);
    expect(fighterCombatDataSchema.parse(DEFAULT_FIGHTER_COMBAT_DATA)).toEqual({
      maxHealth: 1000,
      buffer: 0,
      moves: [],
      hurtboxes: { standing: [], crouching: [], airborne: [] },
    });
    expect(commandListSchema.parse(FIXTURE_COMMANDS)).toEqual(FIXTURE_COMMANDS);
    // One scenario per move from the initial positions (id = move id), then the walk-ins.
    expect(COMBAT_SCENARIOS.slice(0, 6).map((scenario) => scenario.move)).toEqual(
      FIXTURE_COMBAT_DATA.moves,
    );
    expect(COMBAT_SCENARIOS.slice(0, 6).every((s) => s.id === s.move.id)).toBe(true);
    expect(COMBAT_SCENARIOS.slice(6).map((s) => [s.id, s.move.id])).toEqual([
      ['jab-close', 'jab'],
      ['two-hit-close', 'two-hit'],
      ['sweep-close', 'sweep'],
      ['jab-corner', 'jab'],
    ]);
    expect(combatSliceSchema.parse(initialCombat(DATA))).toEqual(withActions(NEUTRAL, NEUTRAL));
    expect(initialCombat()[1]).toEqual({
      data: DEFAULT_FIGHTER_COMBAT_DATA,
      action: NEUTRAL,
      health: 1000,
      hitstop: 0,
      buffered: [],
      combo: null,
    });
  });
});

describe('movePhase and moveFrames', () => {
  // One letter per move frame: Startup, Active, Recovery.
  const TABLES: [id: string, move: Move, table: string][] = [
    ['jab', JAB, 'SSSAARRRR'],
    ['flick', FLICK, 'AAARR'],
    ['two-hit', TWO_HIT, 'SSAAAAARRR'],
    ['sweep', SWEEP, 'SSSSSAAARRRRRRRR'],
    ['air-jab', AIR_JAB, 'SSAARR'],
    ['air-kick', AIR_KICK, `SSSSAAAAAA${'R'.repeat(50)}`],
  ];

  it.each(TABLES)('%s follows its frame table', (_id, move, table) => {
    expect(moveFrames(move)).toBe(table.length);
    const letters = Array.from({ length: table.length }, (_, frame) =>
      movePhase(move, frame).charAt(0).toUpperCase(),
    );
    expect(letters.join('')).toBe(table);
  });
});

describe('updateCombatActions', () => {
  const run = (slice: CombatSlice, commands: [player: 0 | 1, command: string][], frame = 7) =>
    updateCombatActions(slice, {
      frame,
      fighters: FIGHTERS,
      commands: commands.map(([player, command]) => ({ player, command })),
    });

  it('starts the first matching move per player and emits frozen events in player order', () => {
    const { slice, events } = run(initialCombat(DATA), [
      [0, 'kick'],
      [0, 'punch'],
      [1, 'heavy'],
    ]);
    expect(slice.map((fighter) => fighter.action)).toEqual([inMove(JAB, 0), inMove(TWO_HIT, 0)]);
    expect(events).toEqual([
      { type: 'move-start', frame: 7, player: 0, move: 'jab' },
      { type: 'move-start', frame: 7, player: 1, move: 'two-hit' },
    ]);
    expect(events.every((event) => Object.isFrozen(event))).toBe(true);
    expect(lockedFighters(slice)).toEqual([true, true]);
    expect(lockedFighters(initialCombat(DATA))).toEqual([false, false]);
  });

  it('advances a running move, ignores commands during it and ends it after its last frame', () => {
    const middle = run(withActions(inMove(JAB, 3), NEUTRAL), [[0, 'kick']]);
    expect(middle.slice[0].action).toEqual(inMove(JAB, 4));
    expect(middle.events).toEqual([]);

    const last = run(withActions(inMove(JAB, 8), inMove(FLICK, 4)), []);
    expect(last.slice.map((fighter) => fighter.action)).toEqual([NEUTRAL, NEUTRAL]);
    expect(last.events).toEqual([
      { type: 'move-end', frame: 7, player: 0, move: 'jab', reason: 'completed' },
      { type: 'move-end', frame: 7, player: 1, move: 'flick', reason: 'completed' },
    ]);

    // The tick a move ends can start the next: move-end, then move-start.
    const chained = run(withActions(inMove(JAB, 8), NEUTRAL), [[0, 'kick']]);
    expect(chained.slice[0].action).toEqual(inMove(FLICK, 0));
    expect(chained.events).toEqual([
      { type: 'move-end', frame: 7, player: 0, move: 'jab', reason: 'completed' },
      { type: 'move-start', frame: 7, player: 0, move: 'flick' },
    ]);
  });

  it('selects by the start-of-tick stance and does not mutate its input', () => {
    const slice = initialCombat(DATA);
    const before = JSON.stringify(slice);
    const stances: [Partial<CombatFighter>, string, string | null][] = [
      [{}, 'punch', 'jab'],
      [{ crouching: true }, 'punch', 'sweep'],
      [{ grounded: false, y: 5000 }, 'punch', 'air-jab'],
      [{ grounded: false, y: 5000 }, 'kick', 'air-kick'],
      [{ crouching: true }, 'kick', null],
      [{ crouching: true }, 'heavy', null],
    ];
    for (const [change, command, expected] of stances) {
      const { events } = updateCombatActions(slice, {
        frame: 0,
        fighters: [{ ...FIGHTERS[0], ...change }, FIGHTERS[1]],
        commands: [{ player: 0, command }],
      });
      expect(events).toEqual(
        expected === null ? [] : [{ type: 'move-start', frame: 0, player: 0, move: expected }],
      );
    }
    expect(JSON.stringify(slice)).toBe(before);
  });
});

describe('updateCombatLanding', () => {
  it('ends only airborne moves of grounded fighters, with reason landed', () => {
    const airborne = { ...FIGHTERS[0], grounded: false, y: 800 };
    const slice = withActions(inMove(AIR_KICK, 20), inMove(JAB, 2));
    expect(
      updateCombatLanding(slice, {
        frame: 3,
        fighters: [airborne, FIGHTERS[1]],
        walls: [null, null],
      }),
    ).toEqual({
      slice,
      events: [],
    });
    const landed = updateCombatLanding(slice, {
      frame: 3,
      fighters: FIGHTERS,
      walls: [null, null],
    });
    expect(landed.slice.map((fighter) => fighter.action)).toEqual([NEUTRAL, inMove(JAB, 2)]);
    expect(landed.events).toEqual([
      { type: 'move-end', frame: 3, player: 0, move: 'air-kick', reason: 'landed' },
    ]);
    expect(Object.isFrozen(landed.events[0])).toBe(true);
  });
});

describe('combatBoxes', () => {
  // World rectangles [x (left), y (bottom), width, height] for player 0 (x 24000, facing 1)
  // and player 1 (x 72000, facing -1), worked out by hand from the fixture data:
  // facing 1: x = 24000 + box.x; facing -1: x = 72000 - box.x - box.width.
  // Hitboxes also carry [group, damage] and the reaction data of the fixture box with that
  // damage (the two-hit boxes, then the jab and the air kick): hitstop, hitstun, pushback, launch
  // and the block data.
  type Rect = [x: number, y: number, width: number, height: number, ...hit: [number, number] | []];
  const REACTIONS: Record<number, object> = {
    40: {
      hitstop: 2,
      hitstun: 5,
      pushback: 800,
      launch: { vx: 200, vy: 600 },
      level: 'mid',
      blockstun: 4,
      blockPushback: 600,
      chip: 4,
    },
    60: {
      hitstop: 4,
      hitstun: 12,
      pushback: 1600,
      launch: { vx: 500, vy: 1000 },
      level: 'mid',
      blockstun: 6,
      blockPushback: 1200,
      chip: 6,
    },
    30: {
      hitstop: 4,
      hitstun: 9,
      pushback: 1000,
      launch: { vx: 300, vy: 700 },
      level: 'high',
      blockstun: 5,
      blockPushback: 800,
      chip: 3,
    },
    // jab
    50: {
      hitstop: 3,
      hitstun: 8,
      pushback: 1000,
      launch: { vx: 300, vy: 800 },
      level: 'mid',
      blockstun: 4,
      blockPushback: 800,
      chip: 5,
    },
    // air kick
    80: {
      hitstop: 3,
      hitstun: 10,
      pushback: 800,
      launch: { vx: 400, vy: 600 },
      level: 'high',
      blockstun: 8,
      blockPushback: 600,
      chip: 8,
    },
  };
  const rects = (list: readonly Rect[]) =>
    list.map(([x, y, width, height, group, damage]) =>
      group === undefined
        ? { x, y, width, height }
        : { x, y, width, height, group, damage, ...REACTIONS[damage ?? -1] },
    );
  const STAND: [Rect, Rect] = [
    [22_000, 0, 5000, 12_000],
    [69_000, 0, 5000, 12_000],
  ];
  const OVERRIDE: [Rect, Rect] = [
    [22_500, 0, 6500, 11_000],
    [67_000, 0, 6500, 11_000],
  ];
  const HIT_A: [Rect, Rect] = [
    [27_000, 9000, 4000, 2000, 0, 40],
    [65_000, 9000, 4000, 2000, 0, 40],
  ];
  const HIT_B: [Rect, Rect] = [
    [27_000, 5000, 6000, 3000, 1, 60],
    [63_000, 5000, 6000, 3000, 1, 60],
  ];
  const HIT_C: [Rect, Rect] = [
    [23_000, 12_000, 2000, 1500, 1, 30],
    [71_000, 12_000, 2000, 1500, 1, 30],
  ];
  /** Per two-hit frame: [hurtboxes, hitboxes], each entry a [player 0, player 1] pair. */
  const TWO_HIT_FRAMES: [hurt: [Rect, Rect][], hit: [Rect, Rect][]][] = [
    [[STAND], []],
    [[OVERRIDE], []],
    [[OVERRIDE], [HIT_A]],
    [[OVERRIDE], [HIT_A]],
    [[OVERRIDE], []], // the gap between the two hitbox ranges
    [[STAND], [HIT_B, HIT_C]],
    [[STAND], [HIT_B, HIT_C]],
    [[STAND], []],
    [[], []], // the empty override: no hurtboxes
    [[STAND], []],
  ];

  it('returns the literal rectangles on every frame of two-hit, for both facings', () => {
    expect(TWO_HIT_FRAMES).toHaveLength(moveFrames(TWO_HIT));
    TWO_HIT_FRAMES.forEach(([hurt, hit], frame) => {
      const action = inMove(TWO_HIT, frame);
      const boxes = combatBoxes(withActions(action, action), FIGHTERS);
      for (const player of [0, 1] as const) {
        expect(boxes[player], `frame ${frame} player ${player}`).toEqual({
          hurtboxes: rects(hurt.map((pair) => pair[player])),
          hitboxes: rects(hit.map((pair) => pair[player])),
        });
      }
    });
  });

  it('returns the default hurtboxes of the stance and no hitboxes when neutral', () => {
    const neutral = withActions(NEUTRAL, NEUTRAL);
    expect(combatBoxes(neutral, FIGHTERS)).toEqual([
      { hurtboxes: rects([STAND[0]]), hitboxes: [] },
      { hurtboxes: rects([STAND[1]]), hitboxes: [] },
    ]);
    const crouching = [
      { ...FIGHTERS[0], crouching: true },
      { ...FIGHTERS[1], crouching: true },
    ] as const;
    expect(combatBoxes(neutral, crouching)).toEqual([
      { hurtboxes: rects([[21_500, 0, 6000, 7000]]), hitboxes: [] },
      { hurtboxes: rects([[68_500, 0, 6000, 7000]]), hitboxes: [] },
    ]);
    const airborne = [
      { ...FIGHTERS[0], grounded: false, y: 5000 },
      { ...FIGHTERS[1], grounded: false, y: 300 },
    ] as const;
    expect(combatBoxes(neutral, airborne)).toEqual([
      { hurtboxes: rects([[22_500, 6000, 4000, 8000]]), hitboxes: [] },
      { hurtboxes: rects([[69_500, 1300, 4000, 8000]]), hitboxes: [] },
    ]);
    // A move without an override keeps the stance default; fighter y offsets the hitbox.
    const kicking = combatBoxes(withActions(inMove(AIR_KICK, 4), inMove(AIR_KICK, 3)), airborne);
    expect(kicking).toEqual([
      {
        hurtboxes: rects([[22_500, 6000, 4000, 8000]]),
        hitboxes: rects([[25_000, 3500, 4500, 3000, 0, 80]]),
      },
      { hurtboxes: rects([[69_500, 1300, 4000, 8000]]), hitboxes: [] },
    ]);
  });

  it('mirrorBoxes maps one facing onto the other in a 96000 arena', () => {
    const action = inMove(TWO_HIT, 5);
    const boxes = combatBoxes(withActions(action, action), FIGHTERS);
    // The fixture fighters are mirror images of each other, so mirroring swaps their boxes.
    expect(mirrorBoxes(boxes, 96_000)).toEqual([boxes[1], boxes[0]]);
  });

  it('stays exact beyond int32', () => {
    const far = { ...FIGHTERS[0], x: 2_147_483_647 };
    const [boxes] = combatBoxes(withActions(inMove(JAB, 3), NEUTRAL), [far, FIGHTERS[1]]);
    expect(boxes.hitboxes).toEqual(rects([[2_147_486_647, 8000, 5000, 2000, 0, 50]]));
  });
});

describe('unknownMoveCommands', () => {
  it('lists moves whose command is not defined, in player then move order', () => {
    const ids = FIXTURE_COMMANDS.map((command) => command.id);
    expect(unknownMoveCommands(DATA, ids)).toEqual([]);
    expect(unknownMoveCommands(DATA, ['punch', 'heavy'])).toEqual([
      { player: 0, move: 1, command: 'kick' },
      { player: 0, move: 4, command: 'kick' },
      { player: 1, move: 1, command: 'kick' },
      { player: 1, move: 4, command: 'kick' },
    ]);
    const second: FighterCombatData = {
      ...FIXTURE_COMBAT_DATA,
      moves: [{ ...JAB, command: 'missing' }, FLICK],
    };
    expect(unknownMoveCommands([FIXTURE_COMBAT_DATA, second], ids)).toEqual([
      { player: 1, move: 0, command: 'missing' },
    ]);
    expect(unknownMoveCommands([second, DEFAULT_FIGHTER_COMBAT_DATA], [])).toEqual([
      { player: 0, move: 0, command: 'missing' },
      { player: 0, move: 1, command: 'kick' },
    ]);
  });
});

describe('schemas', () => {
  /** The first issue path after setting `path` to `value` in a copy of `source`. */
  const issuePath = (
    schema: typeof moveSchema | typeof fighterCombatDataSchema | typeof combatSliceSchema,
    source: unknown,
    path: (string | number)[],
    value: unknown,
  ) => {
    const copy = JSON.parse(JSON.stringify(source)) as Record<string, unknown>;
    let node = copy;
    for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>;
    node[path.at(-1) ?? ''] = value;
    return schema.safeParse(copy).error?.issues[0]?.path;
  };
  /** Asserts that setting `path` to `value` in `source` is rejected at `failing`. */
  const rejecter =
    (schema: Parameters<typeof issuePath>[0], source: unknown) =>
    (path: (string | number)[], value: unknown, failing = path) =>
      expect(issuePath(schema, source, path, value), path.join('.')).toEqual(failing);
  const rejectsMove = rejecter(moveSchema, TWO_HIT);

  it('reject bad frame counts, stances, keys and boxes, naming the path', () => {
    const rejects = rejectsMove;
    rejects(['startup'], 1.5);
    rejects(['startup'], -1);
    rejects(['recovery'], 2 ** 31);
    rejects(['active'], 0);
    rejects(['stance'], 'prone');
    rejects(['id'], '');
    rejects(['command'], '');
    rejects(['damage'], 10, []);
    rejects(['hitboxes', 0, 'boxes', 0, 'width'], 0);
    rejects(['hurtboxes', 0, 'boxes', 0, 'height'], -5);
    rejects(['hurtboxes', 0, 'boxes', 0, 'x'], 0.5);
    rejects(['hitboxes', 0, 'boxes', 0, 'depth'], 1, ['hitboxes', 0, 'boxes', 0]);
    // The total must be an int32 too.
    expect(issuePath(moveSchema, { ...TWO_HIT, hitboxes: [] }, ['startup'], 2 ** 31 - 1)).toEqual([
      'recovery',
    ]);
  });

  it('reject ranges that are reversed, overlapping, out of the move or out of the active window', () => {
    const rejects = rejectsMove;
    // Hurtbox overrides are at 1..4 and 8..8; hitboxes at 2..3 and 5..6; active is 2..6 of 10.
    rejects(['hurtboxes', 0, 'from'], 5, ['hurtboxes', 0, 'to']);
    rejects(['hurtboxes', 1, 'from'], 4);
    rejects(['hurtboxes', 1, 'to'], 10);
    rejects(['hitboxes', 1, 'from'], 3);
    rejects(['hitboxes', 0, 'from'], 1);
    rejects(['hitboxes', 1, 'to'], 7);
    rejects(['hitboxes', 0, 'boxes'], []);
    // The boundaries themselves are fine.
    expect(issuePath(moveSchema, TWO_HIT, ['hurtboxes', 1, 'to'], 9)).toBeUndefined();
    expect(issuePath(moveSchema, TWO_HIT, ['hitboxes', 0, 'to'], 4)).toBeUndefined();
    expect(issuePath(moveSchema, TWO_HIT, ['hurtboxes', 0, 'from'], 0)).toBeUndefined();
  });

  it('reject duplicate move ids and bad default hurtboxes', () => {
    const rejects = rejecter(fighterCombatDataSchema, FIXTURE_COMBAT_DATA);
    rejects(['moves', 3, 'id'], 'jab');
    rejects(['hurtboxes', 'crouching', 0, 'width'], 0);
    rejects(['hurtboxes', 'airborne'], undefined);
  });

  it('reject bad hitbox groups and damage, and a bad maxHealth', () => {
    rejectsMove(['hitboxes', 0, 'boxes', 0, 'damage'], -1);
    rejectsMove(['hitboxes', 0, 'boxes', 0, 'damage'], undefined);
    rejectsMove(['hitboxes', 1, 'boxes', 1, 'damage'], 2.5);
    rejectsMove(['hitboxes', 0, 'boxes', 0, 'group'], -1);
    rejectsMove(['hitboxes', 1, 'boxes', 0, 'group'], undefined);
    // Hurtboxes keep the plain box shape.
    rejectsMove(['hurtboxes', 0, 'boxes', 0, 'damage'], 5, ['hurtboxes', 0, 'boxes', 0]);
    const rejects = rejecter(fighterCombatDataSchema, FIXTURE_COMBAT_DATA);
    rejects(['maxHealth'], 0);
    rejects(['maxHealth'], -10);
    rejects(['maxHealth'], undefined);
  });

  it('reject health out of 0..maxHealth and bad connected-group records', () => {
    const slice = withActions(inMove(TWO_HIT, 6, [0, 1]), NEUTRAL);
    expect(combatSliceSchema.parse(slice)).toEqual(slice);
    const rejects = rejecter(combatSliceSchema, slice);
    rejects([0, 'health'], -1);
    rejects([1, 'health'], 1001);
    rejects([1, 'health'], undefined);
    rejects([0, 'action', 'connected'], [1, 0], [0, 'action', 'connected', 1]);
    rejects([0, 'action', 'connected'], [0, 0], [0, 'action', 'connected', 1]);
    rejects([0, 'action', 'connected'], [0, 2], [0, 'action', 'connected', 1]);
    rejects([0, 'action', 'connected'], [-1], [0, 'action', 'connected', 0]);
    rejects([0, 'action', 'connected'], undefined);
    // The boundaries themselves are fine.
    expect(issuePath(combatSliceSchema, slice, [1, 'health'], 1000)).toBeUndefined();
    expect(issuePath(combatSliceSchema, slice, [1, 'health'], 0)).toBeUndefined();
  });

  it('reject an action naming an unknown move or a frame past its end', () => {
    const slice = withActions(inMove(JAB, 8), NEUTRAL);
    expect(combatSliceSchema.parse(slice)).toEqual(slice);
    const rejects = rejecter(combatSliceSchema, slice);
    rejects([0, 'action', 'frame'], 9);
    rejects([0, 'action', 'frame'], -1);
    rejects([0, 'action', 'move'], 'uppercut');
    rejects([1, 'action', 'kind'], 'stunned');
  });

  it('reject bad hitstop, hitstun, pushback and launch values in a hitbox', () => {
    const box = ['hitboxes', 0, 'boxes', 0];
    for (const field of ['hitstop', 'hitstun', 'pushback']) {
      rejectsMove([...box, field], -1);
      rejectsMove([...box, field], 1.5);
      rejectsMove([...box, field], undefined);
      expect(issuePath(moveSchema, TWO_HIT, [...box, field], 0)).toBeUndefined();
    }
    rejectsMove([...box, 'launch'], undefined);
    rejectsMove([...box, 'launch', 'vx'], 0.5);
    rejectsMove([...box, 'launch', 'vy'], 2 ** 31);
    rejectsMove([...box, 'launch', 'vz'], 1, [...box, 'launch']);
    // A launch may point down or toward the attacker.
    expect(
      issuePath(moveSchema, TWO_HIT, [...box, 'launch'], { vx: -100, vy: -900 }),
    ).toBeUndefined();
    // Through the fighter data, the path names the move.
    rejecter(fighterCombatDataSchema, FIXTURE_COMBAT_DATA)(['moves', 0, ...box, 'hitstun'], -3);
  });

  it('reject an out-of-range stun counter, a bad stun kind or velocity, and unequal hitstop', () => {
    const stun = (kind: 'hitstun' | 'air' | 'landing', frames: number): CombatAction => ({
      kind: 'stun',
      stun: kind,
      frames,
      velocity: null,
    });
    const slice = withActions(stun('hitstun', 8), stun('landing', LANDING_RECOVERY));
    expect(combatSliceSchema.parse(slice)).toEqual(slice);
    const rejects = rejecter(combatSliceSchema, slice);
    rejects([0, 'action', 'frames'], -1);
    rejects([0, 'action', 'frames'], 2.5);
    rejects([0, 'action', 'frames'], undefined);
    rejects([1, 'action', 'frames'], LANDING_RECOVERY + 1);
    rejects([1, 'action', 'frames'], -1);
    rejects([0, 'action', 'stun'], 'dizzy');
    rejects([0, 'action', 'velocity'], undefined);
    rejects([0, 'action', 'velocity'], { vx: 1.5, vy: 0 }, [0, 'action', 'velocity', 'vx']);
    rejects([0, 'action', 'connected'], [], [0, 'action']);
    // An air stun ends by landing: its counter is always 0.
    const air = withActions(stun('air', 0), NEUTRAL);
    expect(combatSliceSchema.parse(air)).toEqual(air);
    rejecter(combatSliceSchema, air)([0, 'action', 'frames'], 1);
    // Hitstop: a frame count, the same for both fighters.
    rejects([0, 'hitstop'], -1);
    rejects([1, 'hitstop'], 0.5);
    rejects([0, 'hitstop'], undefined);
    rejects([0, 'hitstop'], 3, [1, 'hitstop']);
    const frozen = slice.map((fighter) => ({ ...fighter, hitstop: 3 }));
    expect(combatSliceSchema.parse(frozen)).toEqual(frozen);
  });
});
