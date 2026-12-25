// The trance on the fighter: on every frame of every move clip the `head` slot shows the face of
// the trance (`head-trance`) exactly in the four trance moves and from frame 17 of `enter-trance`,
// and his everyday face (`head`) otherwise. In neutral (`clips.neutral`) he wears it for as long
// as the trance runs: the same idle, walk, crouch and air clips with the other face.
import { sample, type AnimatedPose } from '@mortal-doctrine/animation';
import { moveFrames } from '@mortal-doctrine/combat';
import { clipFor, poseFor } from '@mortal-doctrine/match-view';
import { evaluate } from '@mortal-doctrine/rig';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import { step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  DOWN,
  inTrance as tranceRunning,
  LEFT,
  MOVES,
  session,
  START,
  TRANCE_FRAMES,
  UP,
  whirlOf,
} from './harness';
import { CLIPS, framesOf, RIG } from './poses';

/** The face a pose shows. */
const face = (pose: AnimatedPose) =>
  evaluate(RIG, pose).slots.find((slot) => slot.id === 'head')!.attachment;

/** The face the clip of `id` shows on `frame`. */
const faceOn = (id: string, frame: number) => face(sample(CLIPS.moves.get(id)!, frame));

/** Whether a move needs the trance on: read from its data. */
const inTrance = (id: string) =>
  (MOVES.find((move) => move.id === id)?.requires ?? []).some(
    (condition) => condition.kind === 'mode' && condition.value === 'on',
  );

/** The frame of `enter-trance` on which he first wears the face of the trance. */
const ENTERED = 17;

describe('the trance on the fighter', () => {
  it('has four trance moves', () => {
    expect(
      MOVES.filter(({ id }) => inTrance(id))
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['trance-over-turn', 'trance-reel', 'trance-spin', 'trance-under-turn']);
  });

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'shows the face of its trance value on every frame: %s',
    (id, move) => {
      for (let frame = 0; frame <= moveFrames(move); frame++) {
        const trance = inTrance(id) || (id === 'enter-trance' && frame >= ENTERED);
        expect(faceOn(id, frame), `${id} ${frame}`).toBe(trance ? 'head-trance' : 'head');
      }
    },
  );

  it('changes the face inside `enter-trance`, on the frame the move is active', () => {
    const move = MOVES.find(({ id }) => id === 'enter-trance')!;
    expect(move.startup).toBe(ENTERED);
    expect(faceOn('enter-trance', ENTERED - 1)).toBe('head');
    expect(faceOn('enter-trance', ENTERED)).toBe('head-trance');
  });
});

const NEUTRAL = ['idle', 'walk', 'crouch', 'air'] as const;

describe('the trance on the neutral fighter', () => {
  const neutral = CLIPS.neutral!;

  it('picks the neutral clips by the trance, for `on` only', () => {
    expect(neutral.state).toBe('trance');
    expect(Object.keys(neutral.values)).toEqual(['on']);
  });

  it.each(NEUTRAL)('is the plain clip with the face of the trance: %s', (key) => {
    const plain = CLIPS[key];
    const trance = neutral.values.on![key];
    expect(trance.duration).toBe(plain.duration);
    for (const frame of framesOf(plain)) {
      const at = `${key} ${frame}`;
      expect(evaluate(RIG, sample(trance, frame)).bones, at).toEqual(
        evaluate(RIG, sample(plain, frame)).bones,
      );
      expect(face(sample(plain, frame)), at).toBe('head');
      expect(face(sample(trance, frame)), at).toBe('head-trance');
    }
  });

  it('wears it in a session while the trance runs, and his everyday face before and after', () => {
    // Apart, with the 3 whirl `enter-trance` needs.
    let state = session({ whirl: [3, 0], gap: 30_000 });
    /** Whether player 0 is free: neutral and not held in the proximity guard. */
    const free = () => state.combat[0].action.kind === 'neutral' && !state.combat[0].guarding;
    /** Steps player 0's inputs. On every tick: the opponent's face, and his own when free. */
    const play = (inputs: readonly InputFrame[]) => {
      for (const input of inputs) {
        state = step(state, [input, 0]).state;
        expect(tranceRunning(state, 1)).toBe(false);
        expect(face(poseFor(CLIPS, state, 1)), `opponent ${state.frame}`).toBe('head');
        if (free()) {
          expect(face(poseFor(CLIPS, state, 0)), `${state.frame}`).toBe(
            tranceRunning(state) ? 'head-trance' : 'head',
          );
        }
      }
    };
    const shown = () => clipFor(CLIPS, state, 0).clip;
    const hold = (input: InputFrame, ticks: number) => Array<InputFrame>(ticks).fill(input);

    play([0]);
    expect(shown()).toBe(CLIPS.idle);
    expect(face(poseFor(CLIPS, state, 0))).toBe('head');

    play(START['enter-trance']!);
    expect(state.combat[0].action).toMatchObject({ kind: 'move', move: 'enter-trance' });
    expect(whirlOf(state)).toBe(0);
    while (!free()) play([0]);
    expect(tranceRunning(state)).toBe(true);

    const on = neutral.values.on!;
    const seen = new Set([shown()]);
    expect(shown()).toBe(on.idle);
    play(hold(LEFT, 4));
    expect(shown()).toBe(on.walk);
    seen.add(shown());
    play(hold(DOWN, 4));
    expect(shown()).toBe(on.crouch);
    seen.add(shown());
    play([0, 0, UP, 0, 0, 0]);
    expect(state.fighters[0].grounded).toBe(false);
    expect(shown()).toBe(on.air);
    seen.add(shown());
    expect(seen.size).toBe(4);
    expect(tranceRunning(state)).toBe(true);
    expect(face(poseFor(CLIPS, state, 0))).toBe('head-trance');

    // The trance runs out by its timer alone.
    for (let tick = 0; tranceRunning(state) && tick <= TRANCE_FRAMES; tick++) play([0]);
    expect(tranceRunning(state)).toBe(false);
    while (!free() || !state.fighters[0].grounded) play([0]);
    expect(shown()).toBe(CLIPS.idle);
    expect(face(poseFor(CLIPS, state, 0))).toBe('head');
  });
});
