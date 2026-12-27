// The public pose mapping and coverage check over a clip table that is not the placeholder's:
// its own move id and its own clips, each of a different length; the match clips (M4.04) too.
import { defineClip, key, loadClip, sample, type Clip } from '@mortal-doctrine/animation';
import type { CombatAction, FighterCombatData, Move } from '@mortal-doctrine/combat';
import { CHAIN_LIGHT, MOVE_SET_STATE, MOVE_SET_THROW } from '@mortal-doctrine/combat/testing';
import { createInitialState, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { clipCoverage, clipFor, poseFor, type ClipTable } from '../src/index';

const clip = (id: string, duration: number): Clip =>
  loadClip(
    defineClip(id, duration, {
      bones: { root: { scale: [key(0, { x: 1, y: 1 }), key(duration, { x: 2, y: 3 })] } },
    }),
  );

/** A move of 3 + 2 + 4 = 9 frames with an id no fixture has. */
const POKE: Move = { ...CHAIN_LIGHT, id: 'poke', startup: 3, active: 2, recovery: 4 };
/** A throw of 1 + 1 + 3 = 5 frames whose connected sequence lasts 40 frames. */
const THROW: Move = { ...MOVE_SET_THROW, id: 'test-throw', startup: 1, active: 1, recovery: 3 };

const TABLE: ClipTable = {
  moves: new Map([
    ['poke', clip('my-poke', 9)],
    ['test-throw', clip('my-throw', 5)],
  ]),
  hitstun: { standing: clip('my-hit-stand', 10), crouching: clip('my-hit-crouch', 11) },
  blockstun: { standing: clip('my-block-stand', 12), crouching: clip('my-block-crouch', 13) },
  airStun: clip('my-air-stun', 14),
  landing: clip('my-landing', 15),
  falling: clip('my-falling', 3),
  down: clip('my-down', 4),
  wakeup: clip('my-wakeup', 12),
  throws: new Map([['test-throw', clip('my-throw-sequence', 40)]]),
  thrown: clip('my-thrown', 2),
  idle: clip('my-idle', 16),
  walk: clip('my-walk', 7),
  crouch: clip('my-crouch', 18),
  air: clip('my-air', 19),
  intro: clip('my-intro', 20),
  win: clip('my-win', 21),
  timeOutLoss: clip('my-time-out-loss', 22),
  ko: clip('my-ko', 5),
};
/** `TABLE` without the `keys` entries (the match clips are optional in the type). */
const without = (...keys: string[]): ClipTable =>
  Object.fromEntries(
    Object.entries(TABLE).filter(([key]) => !keys.includes(key)),
  ) as unknown as ClipTable;

const INITIAL = createInitialState();
const RULES = { roundsToWin: 2, introFrames: 30, roundEndFrames: 40 };
const STANCES = {
  standing: { grounded: true, crouching: false },
  crouching: { grounded: true, crouching: true },
  airborne: { grounded: false, crouching: false, y: 9000 },
};

/** Player 1 in `action` and `stance`; player 0 stays idle. */
function posed(
  action: CombatAction,
  stance: keyof typeof STANCES,
  patch: object = {},
): SimulationState {
  const [p0, p1] = INITIAL.fighters;
  const [c0, c1] = INITIAL.combat;
  return {
    ...INITIAL,
    fighters: [p0, { ...p1, ...STANCES[stance], ...patch }],
    combat: [c0, { ...c1, action }],
  };
}
const shown = (state: SimulationState) => {
  const { clip: found, frame } = clipFor(TABLE, state, 1);
  return [found.id, frame];
};
const move = (id: string, frame: number): CombatAction => ({
  kind: 'move',
  move: id,
  frame,
  connected: [],
  blocked: [],
});
const stun = (kind: (CombatAction & { kind: 'stun' })['stun'], frames: number): CombatAction => ({
  kind: 'stun',
  stun: kind,
  frames,
  velocity: null,
});
const NEUTRAL: CombatAction = { kind: 'neutral' };

describe('clipFor', () => {
  it('shows a move in the clip the table has for it, at the action frame', () => {
    expect(shown(posed(move('poke', 0), 'standing'))).toEqual(['my-poke', 0]);
    // The simulation frame is not an input.
    expect(shown({ ...posed(move('poke', 5), 'standing'), frame: 40 })).toEqual(['my-poke', 5]);
  });

  it('throws for a move the table has no clip for', () => {
    const unknown = posed(move('x', 0), 'standing');
    expect(() => clipFor(TABLE, unknown, 1)).toThrow('No clip for move "x"');
    expect(() => poseFor(TABLE, unknown, 1)).toThrow('No clip for move "x"');
  });

  it('shows hitstun and blockstun by stance and landing, at duration minus frames left', () => {
    expect(shown(posed(stun('hitstun', 4), 'standing'))).toEqual(['my-hit-stand', 6]);
    expect(shown(posed(stun('hitstun', 4), 'crouching'))).toEqual(['my-hit-crouch', 7]);
    expect(shown(posed(stun('hitstun', 4), 'airborne'))).toEqual(['my-hit-stand', 6]);
    expect(shown(posed(stun('blockstun', 4), 'standing'))).toEqual(['my-block-stand', 8]);
    expect(shown(posed(stun('blockstun', 4), 'crouching'))).toEqual(['my-block-crouch', 9]);
    expect(shown(posed(stun('blockstun', 4), 'airborne'))).toEqual(['my-block-stand', 8]);
    expect(shown(posed(stun('landing', 4), 'standing'))).toEqual(['my-landing', 11]);
    expect(shown({ ...posed(stun('landing', 4), 'standing'), frame: 40 })).toEqual([
      'my-landing',
      11,
    ]);
  });

  it('clamps a stun longer than its clip to frame 0', () => {
    expect(shown(posed(stun('hitstun', 500), 'standing'))).toEqual(['my-hit-stand', 0]);
    expect(shown(posed(stun('blockstun', 500), 'crouching'))).toEqual(['my-block-crouch', 0]);
    expect(shown(posed(stun('landing', 500), 'standing'))).toEqual(['my-landing', 0]);
  });

  it('shows air blockstun in the standing blockstun clip, whatever the stance flags', () => {
    expect(shown(posed(stun('air-blockstun', 4), 'airborne'))).toEqual(['my-block-stand', 8]);
    expect(shown(posed(stun('air-blockstun', 4), 'airborne', { crouching: true }))).toEqual([
      'my-block-stand',
      8,
    ]);
    expect(shown(posed(stun('air-blockstun', 500), 'airborne'))).toEqual(['my-block-stand', 0]);
  });

  it('shows a guarding fighter in the blockstun clip of its stance, held on frame 0', () => {
    const guarding = (state: SimulationState): SimulationState => {
      const [c0, c1] = state.combat;
      return { ...state, frame: 33, combat: [c0, { ...c1, guarding: true }] };
    };
    expect(shown(guarding(posed(NEUTRAL, 'standing')))).toEqual(['my-block-stand', 0]);
    expect(shown(guarding(posed(NEUTRAL, 'crouching')))).toEqual(['my-block-crouch', 0]);
    // Still sliding from a walk: the guard pose, not the walk cycle.
    expect(shown(guarding(posed(NEUTRAL, 'standing', { vx: 250 })))).toEqual(['my-block-stand', 0]);
  });

  it('holds an air stun on frame 0', () => {
    expect(shown(posed(stun('air', 0), 'airborne'))).toEqual(['my-air-stun', 0]);
    expect(shown(posed(stun('air', 9), 'standing'))).toEqual(['my-air-stun', 0]);
  });

  it('holds falling and down on frame 0 and shows the wake-up at duration minus frames left', () => {
    const falling: CombatAction = {
      kind: 'stun',
      stun: 'falling',
      frames: 0,
      velocity: null,
      down: 12,
    };
    expect(shown(posed(falling, 'airborne'))).toEqual(['my-falling', 0]);
    expect(shown(posed(stun('down', 30), 'standing'))).toEqual(['my-down', 0]);
    expect(shown(posed(stun('down', 0), 'crouching'))).toEqual(['my-down', 0]);
    expect(shown(posed(stun('wakeup', 11), 'standing'))).toEqual(['my-wakeup', 1]);
    expect(shown(posed(stun('wakeup', 0), 'crouching'))).toEqual(['my-wakeup', 12]);
  });

  it('shows a connected throw in its sequence clip at the sequence frame, the whiff as a move', () => {
    const sequence = (frame: number): CombatAction => ({
      kind: 'throw',
      move: 'test-throw',
      frame,
    });
    expect(shown(posed(sequence(0), 'standing'))).toEqual(['my-throw-sequence', 0]);
    expect(shown({ ...posed(sequence(39), 'standing'), frame: 7 })).toEqual([
      'my-throw-sequence',
      39,
    ]);
    expect(shown(posed(move('test-throw', 2), 'standing'))).toEqual(['my-throw', 2]);
    const unknown = posed({ kind: 'throw', move: 'poke', frame: 0 }, 'standing');
    expect(() => clipFor(TABLE, unknown, 1)).toThrow('No throw clip for move "poke"');
  });

  it('holds the thrown stun on frame 0', () => {
    expect(shown(posed(stun('thrown', 0), 'standing'))).toEqual(['my-thrown', 0]);
    expect(shown({ ...posed(stun('thrown', 0), 'crouching'), frame: 9 })).toEqual(['my-thrown', 0]);
  });

  it('shows a neutral fighter by its movement state', () => {
    const walking = posed(NEUTRAL, 'standing', { vx: -400 });
    expect(shown(walking)).toEqual(['my-walk', 0]);
    // The walk clip runs on the simulation frame, modulo its own duration (7).
    expect(shown({ ...walking, frame: 5 })).toEqual(['my-walk', 5]);
    expect(shown({ ...walking, frame: 16 })).toEqual(['my-walk', 2]);
    // The air clip is held on its last frame, the others on their first.
    expect(shown({ ...posed(NEUTRAL, 'airborne'), frame: 5 })).toEqual(['my-air', 19]);
    expect(shown({ ...posed(NEUTRAL, 'crouching'), frame: 5 })).toEqual(['my-crouch', 0]);
    expect(shown({ ...posed(NEUTRAL, 'standing'), frame: 5 })).toEqual(['my-idle', 0]);
  });

  it('holds the walk clip on frame 0 during hitstop', () => {
    const walking = posed(NEUTRAL, 'standing', { vx: 400 });
    const [c0, c1] = walking.combat;
    const frozen: SimulationState = { ...walking, frame: 5, combat: [c0, { ...c1, hitstop: 3 }] };
    expect(shown(frozen)).toEqual(['my-walk', 0]);
  });

  it('answers for the player asked about', () => {
    const state = posed(stun('landing', 4), 'standing');
    expect(clipFor(TABLE, state, 0).clip.id).toBe('my-idle');
    expect(clipFor(TABLE, state, 1).clip.id).toBe('my-landing');
  });
});

describe('clipFor with neutral clips per mode value (#599)', () => {
  /** `TABLE` with its own neutral clips while the mode `stance` is at `fury`. */
  const BY_STANCE: ClipTable = {
    ...TABLE,
    neutral: {
      state: 'stance',
      values: {
        fury: {
          idle: clip('fury-idle', 6),
          walk: clip('fury-walk', 5),
          crouch: clip('fury-crouch', 8),
          air: clip('fury-air', 9),
        },
      },
    },
  };
  /** `state` with player 1's combat data declaring `named` and its values `values`. */
  const withState = (
    state: SimulationState,
    values: Record<string, number> | undefined,
    named: FighterCombatData['state'] = MOVE_SET_STATE,
  ): SimulationState => {
    const [c0, c1] = state.combat;
    const data = { ...c1.data, state: named };
    return { ...state, combat: [c0, { ...c1, data, ...(values && { state: values }) }] };
  };
  const FURY = { marked: 0, streak: 0, stance: 1 };
  const CALM = { marked: 0, streak: 0, stance: 0 };
  const by = (table: ClipTable, state: SimulationState) => {
    const { clip: found, frame } = clipFor(table, state, 1);
    return [found.id, frame];
  };
  const walking = { ...posed(NEUTRAL, 'standing', { vx: -400 }), frame: 16 };

  it("shows a neutral fighter in the listed value's clips, sampled as the plain ones", () => {
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'standing'), FURY))).toEqual(['fury-idle', 0]);
    // The walk clip on the simulation frame modulo its own duration (5), held during hitstop.
    expect(by(BY_STANCE, withState(walking, FURY))).toEqual(['fury-walk', 1]);
    const [c0, c1] = withState(walking, FURY).combat;
    expect(by(BY_STANCE, { ...walking, combat: [c0, { ...c1, hitstop: 3 }] })).toEqual([
      'fury-walk',
      0,
    ]);
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'crouching'), FURY))).toEqual(['fury-crouch', 0]);
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'airborne'), FURY))).toEqual(['fury-air', 9]);
    // The other player, whose data has no such state, keeps the plain clips.
    expect(clipFor(BY_STANCE, withState(posed(NEUTRAL, 'standing'), FURY), 0).clip.id).toBe(
      'my-idle',
    );
  });

  it('uses the plain clips for an unlisted value, no neutral entry, or no such mode', () => {
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'standing'), CALM))).toEqual(['my-idle', 0]);
    expect(by(BY_STANCE, withState(walking, CALM))).toEqual(['my-walk', 2]);
    expect(by(TABLE, withState(posed(NEUTRAL, 'standing'), FURY))).toEqual(['my-idle', 0]);
    // The fighter's data lacks the state, or has it as a counter.
    expect(by(BY_STANCE, posed(NEUTRAL, 'airborne'))).toEqual(['my-air', 19]);
    const counter = [{ kind: 'counter', id: 'stance', min: 0, max: 3, start: 0 }] as const;
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'crouching'), { stance: 1 }, counter))).toEqual([
      'my-crouch',
      0,
    ]);
    // A value name that is an inherited property name is not a listed value.
    const odd = [{ kind: 'mode', id: 'stance', values: ['constructor', 'fury'] }] as const;
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'standing'), { stance: 0 }, odd))).toEqual([
      'my-idle',
      0,
    ]);
    expect(by(BY_STANCE, withState(posed(NEUTRAL, 'standing'), { stance: 1 }, odd))).toEqual([
      'fury-idle',
      0,
    ]);
  });

  it('leaves moves, stuns, the guard and the match phases unchanged', () => {
    /** `state` with player 2 in the proximity guard. */
    const guarding = (state: SimulationState): SimulationState => ({
      ...state,
      combat: [state.combat[0], { ...state.combat[1], guarding: true }],
    });
    const cases: SimulationState[] = [
      posed(move('poke', 5), 'standing'),
      posed(stun('hitstun', 4), 'crouching'),
      posed(stun('landing', 4), 'standing'),
      posed(stun('down', 0), 'standing'),
      posed({ kind: 'throw', move: 'test-throw', frame: 3 }, 'standing'),
      guarding(posed(NEUTRAL, 'standing')),
      { ...posed(NEUTRAL, 'standing'), match: createInitialState({ match: RULES }).match! },
      {
        ...posed(NEUTRAL, 'standing'),
        match: {
          ...createInitialState({ match: RULES }).match!,
          phase: 'round-end',
          elapsed: 4,
          roundWinner: 1,
        },
      },
    ];
    for (const state of cases) {
      const fury = withState(state, FURY);
      expect(by(BY_STANCE, fury)).toEqual(by(TABLE, fury));
      expect(by(BY_STANCE, fury)[0]).not.toMatch(/^fury-/);
    }
    expect(poseFor(BY_STANCE, withState(walking, FURY), 1)).toEqual(
      sample(BY_STANCE.neutral!.values.fury!.walk, 1),
    );
  });
});

describe('poseFor with a slot attachment per counter value (#664)', () => {
  /** `TABLE` showing `mark-N` in the slot `mark` while the counter `streak` is at N (1 to 3). */
  const MARKED: ClipTable = {
    ...TABLE,
    stateAttachment: {
      state: 'streak',
      slot: 'mark',
      values: { '1': 'mark-1', '2': 'mark-2', '3': 'mark-3' },
    },
  };
  /** `state` with player 1's data declaring `MOVE_SET_STATE` (or `named`) and `streak` at `streak`. */
  const at = (
    state: SimulationState,
    streak: number,
    named: FighterCombatData['state'] = MOVE_SET_STATE,
  ): SimulationState => {
    const [c0, c1] = state.combat;
    const data = { ...c1.data, state: named };
    return { ...state, combat: [c0, { ...c1, data, state: { marked: 0, streak, stance: 0 } }] };
  };
  const CASES: readonly (readonly [string, SimulationState])[] = [
    ['neutral', posed(NEUTRAL, 'standing')],
    ['a move', posed(move('poke', 5), 'standing')],
    ['a stun', posed(stun('hitstun', 4), 'crouching')],
  ];

  it.each(CASES)(
    'shows the listed attachment in the slot for each listed value: %s',
    (_, state) => {
      for (const value of [1, 2, 3]) {
        const sampled = poseFor(TABLE, at(state, value), 1);
        expect(poseFor(MARKED, at(state, value), 1)).toEqual({
          ...sampled,
          attachments: { ...sampled.attachments, mark: `mark-${value}` },
        });
      }
    },
  );

  it.each(CASES)(
    'returns the sampled pose for an unlisted value, no entry, no counter: %s',
    (_, state) => {
      const sampled = poseFor(TABLE, state, 1);
      expect(sampled.attachments).not.toHaveProperty('mark');
      // 0 is not listed.
      expect(poseFor(MARKED, at(state, 0), 1)).toEqual(sampled);
      // A table without the entry, at a value the other table lists.
      expect(poseFor(TABLE, at(state, 2), 1)).toEqual(sampled);
      // The fighter's data lacks the state, or has it as a mode.
      expect(poseFor(MARKED, state, 1)).toEqual(sampled);
      const mode = [{ kind: 'mode', id: 'streak', values: ['off', 'on', 'up'] }] as const;
      expect(poseFor(MARKED, at(state, 1, mode), 1)).toEqual(sampled);
      // The other player, whose data has no such state.
      expect(poseFor(MARKED, at(state, 2), 0)).toEqual(poseFor(TABLE, state, 0));
    },
  );

  it('leaves `clipFor` unchanged', () => {
    for (const [, state] of CASES) {
      for (const value of [0, 1, 2, 3]) {
        expect(clipFor(MARKED, at(state, value), 1)).toEqual(clipFor(TABLE, at(state, value), 1));
      }
    }
  });
});

describe('poseFor with slot attachments per mode value (#666)', () => {
  /** `TABLE` showing `face-fury` and `aura-fury` while the mode `stance` is at `fury`. */
  const BY_MODE: ClipTable = {
    ...TABLE,
    attachmentsByMode: {
      state: 'stance',
      values: { fury: { face: 'face-fury', aura: 'aura-fury' } },
    },
  };
  /** A clip that keys the `face` slot itself. */
  const KEYED = loadClip(
    defineClip('my-keyed', 9, {
      bones: {},
      attachments: { face: [{ frame: 0, attachment: 'face-plain' }] },
    }),
  );
  const KEYED_MOVES = new Map([...TABLE.moves, ['poke', KEYED]]);
  /** `state` with player 1's data declaring `named`, the mode `stance` at `stance`. */
  const at = (
    state: SimulationState,
    stance: number,
    named: FighterCombatData['state'] = MOVE_SET_STATE,
    streak = 0,
  ): SimulationState => {
    const [c0, c1] = state.combat;
    const data = { ...c1.data, state: named };
    return { ...state, combat: [c0, { ...c1, data, state: { marked: 0, streak, stance } }] };
  };
  const guarding = (state: SimulationState): SimulationState => ({
    ...state,
    combat: [state.combat[0], { ...state.combat[1], guarding: true }],
  });
  const roundEnd: SimulationState = {
    ...posed(NEUTRAL, 'standing'),
    match: {
      ...createInitialState({ match: RULES }).match!,
      phase: 'round-end',
      elapsed: 4,
      roundWinner: 1,
    },
  };
  const CASES: readonly (readonly [string, SimulationState])[] = [
    ['neutral', posed(NEUTRAL, 'standing')],
    ['a move', posed(move('poke', 5), 'standing')],
    ['a stun', posed(stun('hitstun', 4), 'crouching')],
    ['the proximity guard', guarding(posed(NEUTRAL, 'standing'))],
    ['a throw', posed({ kind: 'throw', move: 'test-throw', frame: 3 }, 'standing')],
    ['a round-end match clip', roundEnd],
  ];
  const FURY = 1;
  const CALM = 0;

  it('reads the fixture as expected: `stance` is a mode whose value 1 is `fury`', () => {
    const stance = MOVE_SET_STATE.find(({ id }) => id === 'stance');
    expect(stance).toMatchObject({ kind: 'mode' });
    expect(stance?.kind === 'mode' && stance.values[FURY]).toBe('fury');
    expect(clipFor(TABLE, roundEnd, 1).clip.id).toBe('my-win');
  });

  it.each(CASES)('replaces exactly the listed slots at a listed value: %s', (_, state) => {
    const sampled = poseFor(TABLE, at(state, FURY), 1);
    expect(sampled.attachments).not.toHaveProperty('face');
    expect(poseFor(BY_MODE, at(state, FURY), 1)).toEqual({
      ...sampled,
      attachments: { ...sampled.attachments, face: 'face-fury', aura: 'aura-fury' },
    });
  });

  it("overrides a clip's own key for a listed slot", () => {
    const state = at(posed(move('poke', 5), 'standing'), FURY);
    const sampled = poseFor({ ...TABLE, moves: KEYED_MOVES }, state, 1);
    expect(sampled.attachments?.face).toBe('face-plain');
    expect(poseFor({ ...BY_MODE, moves: KEYED_MOVES }, state, 1)).toEqual({
      ...sampled,
      attachments: { ...sampled.attachments, face: 'face-fury', aura: 'aura-fury' },
    });
  });

  it.each(CASES)(
    'returns the sampled pose for an unlisted value, no entry, no mode: %s',
    (_, state) => {
      const sampled = poseFor(TABLE, state, 1);
      // `calm` is not listed.
      expect(poseFor(BY_MODE, at(state, CALM), 1)).toEqual(sampled);
      // A table without the entry, at a value the other table lists.
      expect(poseFor(TABLE, at(state, FURY), 1)).toEqual(sampled);
      // The fighter's data lacks the state, or has it as a counter.
      expect(poseFor(BY_MODE, state, 1)).toEqual(sampled);
      const counter = [{ kind: 'counter', id: 'stance', min: 0, max: 3, start: 0 }] as const;
      expect(poseFor(BY_MODE, at(state, FURY, counter), 1)).toEqual(sampled);
      // A value name that is an inherited property name is not a listed value.
      const odd = [{ kind: 'mode', id: 'stance', values: ['constructor', 'fury'] }] as const;
      expect(poseFor(BY_MODE, at(state, 0, odd), 1)).toEqual(sampled);
      expect(poseFor(BY_MODE, at(state, 1, odd), 1).attachments?.face).toBe('face-fury');
      // The other player, whose data has no such state.
      expect(poseFor(BY_MODE, at(state, FURY), 0)).toEqual(poseFor(TABLE, state, 0));
    },
  );

  it('leaves `clipFor` unchanged', () => {
    for (const [, state] of CASES) {
      for (const value of [CALM, FURY]) {
        expect(clipFor(BY_MODE, at(state, value), 1)).toEqual(clipFor(TABLE, at(state, value), 1));
      }
    }
  });

  it('applies both entries, the counter last: it wins on a shared slot', () => {
    const state = at(posed(stun('hitstun', 4), 'crouching'), FURY, MOVE_SET_STATE, 2);
    const sampled = poseFor(TABLE, state, 1);
    const mark = { state: 'streak', values: { '2': 'mark-2' } };
    // Each sets its own slot.
    expect(poseFor({ ...BY_MODE, stateAttachment: { ...mark, slot: 'mark' } }, state, 1)).toEqual({
      ...sampled,
      attachments: {
        ...sampled.attachments,
        face: 'face-fury',
        aura: 'aura-fury',
        mark: 'mark-2',
      },
    });
    // One shared slot: the counter's attachment is shown.
    expect(poseFor({ ...BY_MODE, stateAttachment: { ...mark, slot: 'face' } }, state, 1)).toEqual({
      ...sampled,
      attachments: { ...sampled.attachments, face: 'mark-2', aura: 'aura-fury' },
    });
  });
});

describe('clipFor in a match (M4.04)', () => {
  const MATCH = createInitialState({ match: RULES }).match!;
  /** `posed` with a match slice patched by `match`, and `ko` on player 1 when asked. */
  const inMatch = (state: SimulationState, match: object, ko = false): SimulationState => ({
    ...state,
    match: { ...MATCH, ...match },
    combat: [state.combat[0], { ...state.combat[1], ...(ko && { ko: true }) }],
  });
  const both = (state: SimulationState) =>
    ([0, 1] as const).map((player) => {
      const { clip: found, frame } = clipFor(TABLE, state, player);
      return [found.id, frame];
    });
  const roundEnd = (elapsed: number, roundWinner: 0 | 1 | null) => ({
    phase: 'round-end',
    elapsed,
    roundWinner,
  });
  const matchEnd = (roundWinner: 0 | 1 | null) => ({ phase: 'match-end', elapsed: 0, roundWinner });

  it('shows both fighters in the intro clip at the phase elapsed, clamped to its duration', () => {
    expect(both(inMatch(posed(NEUTRAL, 'standing'), { elapsed: 0 }))).toEqual([
      ['my-intro', 0],
      ['my-intro', 0],
    ]);
    expect(both(inMatch(posed(NEUTRAL, 'standing'), { elapsed: 7 }))).toEqual([
      ['my-intro', 7],
      ['my-intro', 7],
    ]);
    expect(both(inMatch(posed(NEUTRAL, 'standing'), { elapsed: 29 }))).toEqual([
      ['my-intro', 20],
      ['my-intro', 20],
    ]);
  });

  it('shows the round winner in win and the other in timeOutLoss, at elapsed, clamped', () => {
    expect(both(inMatch(posed(NEUTRAL, 'standing'), roundEnd(4, 1)))).toEqual([
      ['my-time-out-loss', 4],
      ['my-win', 4],
    ]);
    expect(both(inMatch(posed(NEUTRAL, 'standing'), roundEnd(4, 0)))).toEqual([
      ['my-win', 4],
      ['my-time-out-loss', 4],
    ]);
    expect(both(inMatch(posed(NEUTRAL, 'standing'), roundEnd(39, 0)))).toEqual([
      ['my-win', 21],
      ['my-time-out-loss', 22],
    ]);
  });

  it('shows both fighters in timeOutLoss after a drawn time-out', () => {
    expect(both(inMatch(posed(NEUTRAL, 'standing'), roundEnd(6, null)))).toEqual([
      ['my-time-out-loss', 6],
      ['my-time-out-loss', 6],
    ]);
    expect(both(inMatch(posed(NEUTRAL, 'standing'), matchEnd(null)))).toEqual([
      ['my-time-out-loss', 22],
      ['my-time-out-loss', 22],
    ]);
  });

  it('holds the last frame of win and timeOutLoss in match-end', () => {
    expect(both(inMatch(posed(NEUTRAL, 'standing'), matchEnd(1)))).toEqual([
      ['my-time-out-loss', 22],
      ['my-win', 21],
    ]);
  });

  it('holds a knocked-out fighter in down on the ko clip, frame 0, while the winner wins', () => {
    for (const match of [roundEnd(0, 0), roundEnd(25, 0), matchEnd(0)]) {
      expect(both(inMatch(posed(stun('down', 0), 'standing'), match, true))).toEqual([
        ['my-win', match.phase === 'match-end' ? 21 : Math.min(match.elapsed, 21)],
        ['my-ko', 0],
      ]);
    }
  });

  it('keeps today mapping for falling and thrown, stuns and moves after the round ends', () => {
    const falling: CombatAction = {
      kind: 'stun',
      stun: 'falling',
      frames: 0,
      velocity: null,
      down: 12,
    };
    expect(shown(inMatch(posed(falling, 'airborne'), roundEnd(3, 0), true))).toEqual([
      'my-falling',
      0,
    ]);
    expect(shown(inMatch(posed(stun('thrown', 0), 'standing'), roundEnd(3, 0), true))).toEqual([
      'my-thrown',
      0,
    ]);
    // A stun from a hit on the time-up tick, or a move still running after it: not neutral, so
    // not a match pose.
    expect(shown(inMatch(posed(stun('hitstun', 4), 'standing'), roundEnd(3, 1)))).toEqual([
      'my-hit-stand',
      6,
    ]);
    expect(shown(inMatch(posed(move('poke', 5), 'standing'), roundEnd(3, 1)))).toEqual([
      'my-poke',
      5,
    ]);
  });

  it('leaves fight and free play unchanged', () => {
    const fight = { phase: 'fight', elapsed: 9 };
    expect(shown(inMatch(posed(NEUTRAL, 'standing'), fight))).toEqual(['my-idle', 0]);
    expect(shown(inMatch(posed(stun('down', 0), 'standing'), fight))).toEqual(['my-down', 0]);
    expect(shown(posed(NEUTRAL, 'standing'))).toEqual(['my-idle', 0]);
    expect(shown(posed(stun('down', 0), 'standing'))).toEqual(['my-down', 0]);
    // A table without the match clips maps a fight and free play as before.
    const bare = without('intro', 'win', 'timeOutLoss', 'ko');
    expect(clipFor(bare, inMatch(posed(NEUTRAL, 'standing'), fight), 1).clip.id).toBe('my-idle');
    expect(clipFor(bare, posed(stun('down', 0), 'standing'), 1).clip.id).toBe('my-down');
  });

  it('throws for a match clip the table lacks when it is needed', () => {
    const state = inMatch(posed(NEUTRAL, 'standing'), roundEnd(2, 1));
    expect(() => clipFor(without('win'), state, 1)).toThrow('No match clip "win"');
    expect(() => poseFor(without('timeOutLoss'), state, 0)).toThrow('No match clip "timeOutLoss"');
    expect(() => clipFor(without('intro'), inMatch(state, { phase: 'intro' }), 0)).toThrow(
      'No match clip "intro"',
    );
    const down = inMatch(posed(stun('down', 0), 'standing'), roundEnd(2, 0), true);
    expect(() => clipFor(without('ko'), down, 1)).toThrow('No match clip "ko"');
  });

  it('poses each match clip as the mapped clip sampled at the mapped frame', () => {
    for (const state of [
      inMatch(posed(NEUTRAL, 'standing'), { elapsed: 7 }),
      inMatch(posed(NEUTRAL, 'standing'), roundEnd(4, 1)),
      inMatch(posed(stun('down', 0), 'standing'), matchEnd(0), true),
    ]) {
      const { clip: found, frame } = clipFor(TABLE, state, 1);
      expect(poseFor(TABLE, state, 1)).toEqual(sample(found, frame));
    }
  });
});

describe('poseFor', () => {
  it('is the mapped clip sampled at the mapped frame', () => {
    const states = [
      posed(move('poke', 5), 'standing'),
      posed(stun('hitstun', 4), 'crouching'),
      { ...posed(NEUTRAL, 'standing', { vx: 400 }), frame: 5 },
      posed(NEUTRAL, 'airborne'),
    ];
    const poses = states.map((state) => {
      const { clip: found, frame } = clipFor(TABLE, state, 1);
      const pose = poseFor(TABLE, state, 1);
      expect(pose).toEqual(sample(found, frame));
      return JSON.stringify(pose);
    });
    expect(new Set(poses).size).toBe(states.length);
  });
});

describe('clipCoverage', () => {
  const withPoke = (frames: number): ClipTable => ({
    ...TABLE,
    moves: new Map([['poke', clip('my-poke', frames)]]),
  });

  it('reports nothing for a move set whose every move has a clip as long as the move', () => {
    expect(clipCoverage([POKE], TABLE)).toEqual([]);
    expect(clipCoverage([], TABLE)).toEqual([]);
  });

  it('names a move with no clip', () => {
    const problems = clipCoverage([POKE, { ...POKE, id: 'sweep' }], TABLE);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"sweep"');
  });

  it.each([
    { name: 'shorter', frames: 8 },
    { name: 'longer', frames: 10 },
  ])('names a move whose clip is $name than the move', ({ frames }) => {
    const problems = clipCoverage([POKE], withPoke(frames));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"poke"');
    expect(problems[0]).toContain(`${frames} frames`);
  });

  it("checks a throw move's sequence clip against its throw frames", () => {
    expect(clipCoverage([POKE, THROW], TABLE)).toEqual([]);
    expect(clipCoverage([THROW], { ...TABLE, throws: new Map() })).toEqual([
      'No throw clip for move "test-throw"',
    ]);
    const short = { ...TABLE, throws: new Map([['test-throw', clip('my-throw-sequence', 39)]]) };
    expect(clipCoverage([THROW], short)).toEqual([
      'Throw clip for move "test-throw" is 39 frames long; the throw is 40',
    ]);
  });

  it('reports each missing match clip, after the move problems', () => {
    expect(clipCoverage([POKE], without('win'))).toEqual(['No match clip "win"']);
    expect(clipCoverage([], without('intro', 'win', 'timeOutLoss', 'ko'))).toEqual([
      'No match clip "intro"',
      'No match clip "win"',
      'No match clip "timeOutLoss"',
      'No match clip "ko"',
    ]);
    expect(clipCoverage([POKE, { ...POKE, id: 'sweep' }], without('ko'))).toEqual([
      'No clip for move "sweep"',
      'No match clip "ko"',
    ]);
  });

  it('ignores a clip for a move outside the set', () => {
    const extra: ClipTable = {
      ...TABLE,
      moves: new Map([...TABLE.moves, ['unused', clip('my-unused', 3)]]),
    };
    expect(clipCoverage([POKE], extra)).toEqual([]);
  });
});
