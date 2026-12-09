// The public pose mapping and coverage check over a clip table that is not the placeholder's:
// its own move id and its own clips, each of a different length.
import { defineClip, key, loadClip, sample, type Clip } from '@mortal-doctrine/animation';
import type { CombatAction, Move } from '@mortal-doctrine/combat';
import { CHAIN_LIGHT, MOVE_SET_THROW } from '@mortal-doctrine/combat/testing';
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
};

const INITIAL = createInitialState();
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

  it('ignores a clip for a move outside the set', () => {
    const extra: ClipTable = {
      ...TABLE,
      moves: new Map([...TABLE.moves, ['unused', clip('my-unused', 3)]]),
    };
    expect(clipCoverage([POKE], extra)).toEqual([]);
  });
});
