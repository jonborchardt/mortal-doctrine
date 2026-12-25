// The trance on the fighter: on every frame of every move clip the `head` slot shows the face of
// the trance (`head-trance`) exactly in the four trance moves and from frame 17 of `enter-trance`,
// and his everyday face (`head`) otherwise.
import { sample } from '@mortal-doctrine/animation';
import { moveFrames } from '@mortal-doctrine/combat';
import { evaluate } from '@mortal-doctrine/rig';
import { describe, expect, it } from 'vitest';
import { MOVES } from './harness';
import { CLIPS, RIG } from './poses';

/** The face the clip of `id` shows on `frame`. */
const faceOn = (id: string, frame: number) =>
  evaluate(RIG, sample(CLIPS.moves.get(id)!, frame)).slots.find((slot) => slot.id === 'head')!
    .attachment;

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
