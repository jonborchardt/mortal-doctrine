// For the mannequin's pose tests: the loaded character, the span of what a pose draws and the
// longest still run of a clip.
import { loadCharacter } from '@mortal-doctrine/match-view';
import { evaluate, type Pose } from '@mortal-doctrine/rig';
import { MANNEQUIN } from '../src/index';

export const LOADED = loadCharacter(MANNEQUIN);
const { rig: RIG } = LOADED;

/** The longest run of consecutive frames in `from` to `to` (exclusive) that `shown` draws the same. */
export function longestRun(shown: (frame: number) => string, from: number, to: number): number {
  let longest = 1;
  let run = 1;
  for (let frame = from + 1; frame < to; frame++) {
    run = shown(frame) === shown(frame - 1) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

/**
 * The lowest and highest y and the leftmost and rightmost x, rig space, of the bone segments
 * under the drawn slots (a slot with an attachment).
 */
export function drawnSpan(pose: Pose) {
  const drawn = evaluate(RIG, pose).slots.filter((slot) => slot.attachment !== null);
  const ends = drawn.map(({ bone, transform: { a, b, tx, ty } }) => {
    const length = RIG.bones.find((candidate) => candidate.id === bone)?.length ?? 0;
    return { xs: [tx, tx + a * length], ys: [ty, ty + b * length] };
  });
  const xs = ends.flatMap(({ xs }) => xs);
  const ys = ends.flatMap(({ ys }) => ys);
  return {
    lowest: Math.min(...ys),
    highest: Math.max(...ys),
    left: Math.min(...xs),
    right: Math.max(...xs),
  };
}
