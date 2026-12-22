// The placeholder match's pose mapping: the fixture data it rests on, a clip for every combat
// state, and the hold during hitstop. Replay and restore equivalence of the poses is in
// `apps/studio/tests/integration-poses.test.ts`.
import { loadClip, sample, type AnimatedPose } from '@mortal-doctrine/animation';
import { MOVE_CLIPS, THROW_CLIPS } from '@mortal-doctrine/animation/testing';
import { fighterCombatDataSchema, moveFrames, type CombatAction } from '@mortal-doctrine/combat';
import { MOVE_SET_COMBAT_DATA, MOVE_SET_COMMANDS } from '@mortal-doctrine/combat/testing';
import { GENERIC_COMMANDS } from '@mortal-doctrine/commands/testing';
import { evaluate } from '@mortal-doctrine/rig';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { clipCoverage } from '../src/index';
import { CLIPS, fighterClip, fighterPose, SESSION_OPTIONS, STAGE } from '../src/testing';

const { LEFT, RIGHT, UP, DOWN, A1, A2 } = InputBit;
const INITIAL = createInitialState(SESSION_OPTIONS);
const REST = fighterPose(INITIAL, 0);
const MOVE_IDS = [
  'back-throw',
  'burst',
  'fireball',
  'ground-bounce',
  'guard-cancel',
  'heavy',
  'jump-attack',
  'launcher',
  'light',
  'low',
  'lunge',
  'overhead',
  'special',
  'super',
  'sweep',
  'throw',
  'wall-bounce',
];

const STANCES = {
  standing: { grounded: true, crouching: false },
  crouching: { grounded: true, crouching: true },
  airborne: { grounded: false, crouching: false, y: 9000 },
};
type Stance = keyof typeof STANCES;

/** The fixture with player 0 in `action` and `stance`. */
function posed(action: CombatAction, stance: Stance, patch: object = {}): SimulationState {
  const [p0, p1] = INITIAL.fighters;
  const [c0, c1] = INITIAL.combat;
  return {
    ...INITIAL,
    fighters: [{ ...p0, ...STANCES[stance], ...patch }, p1],
    combat: [{ ...c0, action }, c1],
  };
}

describe('placeholder match fixture', () => {
  it('carries a valid move set of exactly the seventeen moves', () => {
    const data = fighterCombatDataSchema.parse(MOVE_SET_COMBAT_DATA);
    expect(data.moves.map((move) => move.id).sort()).toEqual(MOVE_IDS);
    expect(INITIAL.combat.map((fighter) => fighter.data)).toEqual([data, data]);
  });

  it('defines every generic command and every move command once', () => {
    const ids = SESSION_OPTIONS.commands.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { id } of GENERIC_COMMANDS) expect(ids).toContain(id);
    for (const { id } of MOVE_SET_COMMANDS) expect(ids).toContain(id);
    for (const { command } of MOVE_SET_COMBAT_DATA.moves) expect(ids).toContain(command);
    expect(INITIAL.commands.definitions.map((definition) => definition.id)).toEqual(ids);
  });
});

describe('fighterPose', () => {
  it('has a clip as long as the move for every move, and no other move clip', () => {
    // A move added to the set without a clip fails here (and `fighterClip` throws for it).
    expect(clipCoverage(MOVE_SET_COMBAT_DATA.moves, CLIPS)).toEqual([]);
    expect(Object.keys(MOVE_CLIPS).sort()).toEqual(
      MOVE_SET_COMBAT_DATA.moves.map((move) => move.id).sort(),
    );
    for (const move of MOVE_SET_COMBAT_DATA.moves) {
      const data = MOVE_CLIPS[move.id];
      expect(data?.id, move.id).toBe(move.id);
      expect(data?.duration, move.id).toBe(moveFrames(move));
    }
    const unknown: CombatAction = { kind: 'move', move: 'x', frame: 0, connected: [], blocked: [] };
    expect(() => fighterPose(posed(unknown, 'standing'), 0)).toThrow('No clip for move "x"');
  });

  it('samples a move clip on every frame of the move, by the action frame alone', () => {
    for (const move of MOVE_SET_COMBAT_DATA.moves) {
      const clip = loadClip(MOVE_CLIPS[move.id]);
      const poses = Array.from({ length: moveFrames(move) }, (_, frame) => {
        const action: CombatAction = {
          kind: 'move',
          move: move.id,
          frame,
          connected: [],
          blocked: [],
        };
        const state = posed(action, move.stance);
        expect(fighterClip(state, 0)).toEqual({ clip, frame });
        const pose = fighterPose(state, 0);
        expect(pose, `${move.id} ${frame}`).toEqual(sample(clip, frame));
        expect(pose, `${move.id} ${frame}`).not.toEqual(REST);
        // The clip fits the rig: every bone and attachment it names exists.
        expect(() => evaluate(STAGE.characters[0].rig, pose)).not.toThrow();
        // The simulation frame is not an input.
        expect(fighterPose({ ...state, frame: state.frame + 17 }, 0)).toEqual(pose);
        return JSON.stringify(pose);
      });
      // The move animates: startup, strike and recovery are different poses.
      expect(new Set(poses).size, move.id).toBeGreaterThan(3);
    }
  });

  it.each(['hitstun', 'blockstun', 'air', 'landing'] as const)(
    'maps %s stun to a stun clip in every stance, by the frames left alone',
    (stun) => {
      const frames = stun === 'air' ? 0 : 4;
      const ids = (Object.keys(STANCES) as Stance[]).map((stance) => {
        const state = posed({ kind: 'stun', stun, frames, velocity: null }, stance);
        const { clip, frame } = fighterClip(state, 0);
        const pose = fighterPose(state, 0);
        expect(pose, stance).toEqual(sample(clip, frame));
        expect(pose, stance).not.toEqual(REST);
        expect(pose, stance).not.toEqual(fighterPose(posed({ kind: 'neutral' }, stance), 0));
        expect(() => evaluate(STAGE.characters[0].rig, pose)).not.toThrow();
        expect(fighterPose({ ...state, frame: state.frame + 17 }, 0)).toEqual(pose);
        if (stun !== 'air') {
          expect(frame).toBe(clip.duration - frames);
          const later = posed({ kind: 'stun', stun, frames: frames - 1, velocity: null }, stance);
          expect(fighterPose(later, 0), stance).not.toEqual(pose);
        }
        return clip.id;
      });
      const expected = {
        hitstun: ['hitstun-standing', 'hitstun-crouching', 'hitstun-standing'],
        blockstun: ['blockstun-standing', 'blockstun-crouching', 'blockstun-standing'],
        air: ['hitstun-air', 'hitstun-air', 'hitstun-air'],
        landing: ['landing', 'landing', 'landing'],
      };
      expect(ids).toEqual(expected[stun]);
    },
  );

  it('maps falling and down to held poses and wake-up by the frames left, in every stance', () => {
    const rest = (stance: Stance) => fighterPose(posed({ kind: 'neutral' }, stance), 0);
    for (const stance of Object.keys(STANCES) as Stance[]) {
      const falling = posed(
        { kind: 'stun', stun: 'falling', frames: 0, velocity: null, down: 12 },
        stance,
      );
      const down = (frames: number) =>
        posed({ kind: 'stun', stun: 'down', frames, velocity: null }, stance);
      const wakeup = (frames: number) =>
        posed({ kind: 'stun', stun: 'wakeup', frames, velocity: null }, stance);
      expect(fighterClip(falling, 0)).toMatchObject({ frame: 0, clip: { id: 'falling' } });
      expect(fighterClip(down(30), 0)).toMatchObject({ frame: 0, clip: { id: 'down' } });
      expect(fighterPose(down(0), 0)).toEqual(fighterPose(down(30), 0));
      expect(fighterClip(wakeup(11), 0)).toMatchObject({ frame: 1, clip: { id: 'wakeup' } });
      expect(fighterPose(wakeup(10), 0)).not.toEqual(fighterPose(wakeup(11), 0));
      for (const state of [falling, down(5), wakeup(5)]) {
        const pose = fighterPose(state, 0);
        expect(pose, stance).not.toEqual(REST);
        expect(pose, stance).not.toEqual(rest(stance));
        expect(() => evaluate(STAGE.characters[0].rig, pose)).not.toThrow();
        expect(fighterPose({ ...state, frame: state.frame + 17 }, 0)).toEqual(pose);
      }
    }
  });

  it('maps a connected throw to its sequence clip on every sequence frame, and thrown to a held pose', () => {
    const throwMoves = MOVE_SET_COMBAT_DATA.moves.filter((move) => move.throw);
    expect(Object.keys(THROW_CLIPS).sort()).toEqual(throwMoves.map((move) => move.id).sort());
    const sequences = throwMoves.map((move) => {
      const clip = loadClip(THROW_CLIPS[move.id]);
      expect(clip.duration, move.id).toBe(move.throw?.frames);
      const poses = Array.from({ length: clip.duration }, (_, frame) => {
        const state = posed({ kind: 'throw', move: move.id, frame }, 'standing');
        expect(fighterClip(state, 0)).toEqual({ clip, frame });
        const pose = fighterPose(state, 0);
        expect(pose, `${move.id} ${frame}`).toEqual(sample(clip, frame));
        expect(() => evaluate(STAGE.characters[0].rig, pose)).not.toThrow();
        expect(fighterPose({ ...state, frame: state.frame + 17 }, 0)).toEqual(pose);
        return JSON.stringify(pose);
      });
      expect(new Set(poses).size, move.id).toBeGreaterThan(3);
      return poses.join();
    });
    // The forward and back throws animate differently.
    expect(new Set(sequences).size).toBe(throwMoves.length);
    for (const stance of Object.keys(STANCES) as Stance[]) {
      const thrown = posed({ kind: 'stun', stun: 'thrown', frames: 0, velocity: null }, stance);
      expect(fighterClip(thrown, 0)).toMatchObject({ frame: 0, clip: { id: 'thrown' } });
      const pose = fighterPose(thrown, 0);
      expect(pose, stance).not.toEqual(REST);
      expect(pose, stance).not.toEqual(fighterPose(posed({ kind: 'neutral' }, stance), 0));
      expect(() => evaluate(STAGE.characters[0].rig, pose)).not.toThrow();
    }
  });

  it('clamps a stun longer than its clip to the first frame of the clip', () => {
    const state = posed({ kind: 'stun', stun: 'hitstun', frames: 500, velocity: null }, 'standing');
    expect(fighterClip(state, 0).frame).toBe(0);
  });

  it('maps a neutral fighter by its movement state', () => {
    const neutral: CombatAction = { kind: 'neutral' };
    const clipOf = (state: SimulationState) => fighterClip(state, 0).clip.id;
    expect(clipOf(posed(neutral, 'standing'))).toBe('idle');
    expect(clipOf(posed(neutral, 'standing', { vx: 400 }))).toBe('walk-cycle');
    expect(clipOf(posed(neutral, 'crouching'))).toBe('crouch');
    expect(clipOf(posed(neutral, 'airborne'))).toBe('raise-staff');
    // The walk cycle runs on the simulation frame.
    const walking = posed(neutral, 'standing', { vx: 400 });
    expect(fighterPose({ ...walking, frame: 8 }, 0)).not.toEqual(fighterPose(walking, 0));
    expect(fighterPose({ ...walking, frame: 32 }, 0)).toEqual(fighterPose(walking, 0));
  });

  it('shows the guard pose of the stance while the proximity guard holds, through `step`', () => {
    // Player 0 starts the overhead (proximity box 16000 in front) on frame 0; player 1 stands
    // `distance` in front of it and holds `held` (its back is RIGHT) for 3 ticks.
    const shown = (distance: number, held: number) => {
      const [p0, p1] = INITIAL.fighters;
      let state: SimulationState = { ...INITIAL, fighters: [p0, { ...p1, x: p0.x + distance }] };
      for (let frame = 0; frame < 3; frame++) {
        state = step(state, [frame === 0 ? A2 : 0, held]).state;
      }
      const { clip, frame } = fighterClip(state, 1);
      expect(fighterPose(state, 1)).toEqual(sample(clip, frame));
      return [state.combat[1].guarding === true, clip.id, frame];
    };
    expect(shown(15_000, RIGHT)).toEqual([true, 'blockstun-standing', 0]);
    expect(shown(15_000, DOWN | RIGHT)).toEqual([true, 'blockstun-crouching', 0]);
    // Outside the box, or without back: the movement poses of before.
    expect(shown(20_000, RIGHT)).toEqual([false, 'walk-cycle', 3]);
    expect(shown(15_000, 0)).toEqual([false, 'idle', 0]);
    expect(shown(15_000, DOWN)).toEqual([false, 'crouch', 0]);
  });

  it('shows air blockstun in the standing blockstun clip', () => {
    const state = posed(
      { kind: 'stun', stun: 'air-blockstun', frames: 4, velocity: null },
      'airborne',
    );
    const { clip, frame } = fighterClip(state, 0);
    expect([clip.id, frame]).toEqual(['blockstun-standing', clip.duration - 4]);
    expect(() => evaluate(STAGE.characters[0].rig, fighterPose(state, 0))).not.toThrow();
  });
});

describe('hitstop', () => {
  /** Both walk in; player 0 then attacks with `button` on frame 115 against `guard`. */
  const fight =
    (button: number, guard: number) =>
    (frame: number): FrameInputs => [
      frame < 110 ? RIGHT : frame === 115 ? button : 0,
      frame < 110 ? LEFT : guard,
    ];
  /** Player 0 jumps in on a jumping player 1: an air hit. */
  const airFight = (frame: number): FrameInputs => [
    frame < 100 ? RIGHT : frame === 110 ? UP : frame === 112 ? A2 : 0,
    frame < 100 ? LEFT : frame === 110 ? UP : 0,
  ];

  it.each([
    { name: 'a hit', script: fight(A1, 0), stun: 'hitstun' },
    { name: 'a blocked hit', script: fight(A1, RIGHT | DOWN), stun: 'blockstun' },
    { name: 'a crouching hit', script: fight(A2, DOWN), stun: 'hitstun' },
    { name: 'an air hit', script: airFight, stun: 'air' },
  ])('holds both poses through the freeze of $name', ({ script, stun }) => {
    let state = INITIAL;
    let held: AnimatedPose[] | undefined;
    let frozen = 0;
    for (let frame = 0; frame < 160; frame++) {
      const before = state;
      state = step(state, script(frame)).state;
      if (state.combat[0].hitstop === 0) continue;
      const poses = [fighterPose(state, 0), fighterPose(state, 1)];
      if (before.combat[0].hitstop === 0) {
        // The tick the hitstop started on.
        expect(held, 'one hit in the run').toBeUndefined();
        expect(state.combat[1].action).toMatchObject({ kind: 'stun', stun });
        held = poses;
      } else {
        expect(state.frame).toBeGreaterThan(before.frame);
        expect(poses, `frame ${state.frame}`).toEqual(held);
        frozen += 1;
      }
    }
    expect(frozen).toBeGreaterThanOrEqual(2);
  });

  it('holds the walk cycle of a neutral fighter too', () => {
    // No fixture move leaves a fighter neutral during hitstop; the mapping must not rely on it.
    const [p0, p1] = INITIAL.fighters;
    const [c0, c1] = INITIAL.combat;
    const frozen: SimulationState = {
      ...INITIAL,
      fighters: [{ ...p0, vx: 400 }, p1],
      combat: [
        { ...c0, hitstop: 3 },
        { ...c1, hitstop: 3 },
      ],
    };
    expect(fighterClip(frozen, 0).clip.id).toBe('walk-cycle');
    expect(fighterPose({ ...frozen, frame: 9 }, 0)).toEqual(fighterPose(frozen, 0));
    expect(fighterPose({ ...frozen, frame: 9 }, 0)).not.toEqual(REST);
  });
});
