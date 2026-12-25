// The Testament on the fighter: on every frame of every move clip, the prop slots and the face
// shown are the ones of the move's `requires`. New Testament (and both-Testament) moves carry the
// pole in the crook and the box at the belt with the smug face; Old Testament moves hold the pole
// in the left hand and the box in the right with the stern face; the two switches change over.
import { sample } from '@mortal-doctrine/animation';
import { moveFrames } from '@mortal-doctrine/combat';
import { evaluate } from '@mortal-doctrine/rig';
import { describe, expect, it } from 'vitest';
import { modeOf, MOVES } from './harness';
import { CLIPS, RIG } from './poses';

type Shown = { pole: string; box: string; head: string };

/** What the clip of `id` shows on `frame`: which pole slot, which box slot, which face. */
function shownOn(id: string, frame: number): Shown {
  const { slots } = evaluate(RIG, sample(CLIPS.moves.get(id)!, frame));
  const on = (slot: string) => slots.find((entry) => entry.id === slot)!.attachment !== null;
  const one = (a: string, b: string) => {
    expect(on(a) !== on(b), `${id} ${frame}: exactly one of ${a} and ${b}`).toBe(true);
    return on(a) ? a : b;
  };
  return {
    pole: one('pole-held', 'pole-crook'),
    box: one('box-held', 'box-belt'),
    head: slots.find((entry) => entry.id === 'head')!.attachment!,
  };
}

const NEW: Shown = { pole: 'pole-crook', box: 'box-belt', head: 'head' };
const OLD: Shown = { pole: 'pole-held', box: 'box-held', head: 'head-stern' };

/** What the move `id` must show on `frame`, or the parts of it that are fixed there. */
function expected(id: string, frame: number): Partial<Shown> {
  switch (id) {
    case 'turn-old':
      if (frame === 0) return { head: 'head' };
      return frame >= 7 ? { pole: 'pole-held', head: 'head-stern' } : {};
    case 'turn-new':
      if (frame === 0) return { head: 'head-stern' };
      return frame >= 7 ? NEW : {};
    case 'collection':
      return { ...OLD, box: 'box-belt' };
    case 'chain-swing':
      return { ...OLD, box: frame <= 7 ? 'box-belt' : 'box-held' };
    default:
      return modeOf(id) === 'old' ? OLD : NEW;
  }
}

describe('the Testament on the fighter', () => {
  it('has 9 New, 11 Old and 7 both-Testament moves', () => {
    const count = (mode: string | undefined) => MOVES.filter(({ id }) => modeOf(id) === mode);
    expect([count('new').length, count('old').length, count(undefined).length]).toEqual([9, 11, 7]);
  });

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'shows the props and face of its Testament on every frame: %s',
    (id, move) => {
      for (let frame = 0; frame < moveFrames(move); frame++) {
        const shown = shownOn(id, frame);
        expect(shown, `${id} ${frame}`).toMatchObject(expected(id, frame));
      }
    },
  );

  it.each(['turn-old', 'turn-new'])('changes the face inside the switch: %s', (id) => {
    const move = MOVES.find((entry) => entry.id === id)!;
    const faces = new Set(
      Array.from({ length: moveFrames(move) }, (_, frame) => shownOn(id, frame).head),
    );
    expect([...faces].sort()).toEqual(['head', 'head-stern']);
  });
});
