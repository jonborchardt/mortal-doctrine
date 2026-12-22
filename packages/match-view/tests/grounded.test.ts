// Ticket 0302: the placeholder match's drawn mannequin reaches down to the fighter's origin, the
// pushbox bottom, instead of floating 110 world units above it on its spine.
import { evaluate, loadRig, type Pose } from '@mortal-doctrine/rig';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { fighterPose, PRESENTATION, STAGE } from '../src/testing';

const { DOWN } = InputBit;
const MANNEQUIN = loadRig(MANNEQUIN_RIG);
const CROUCHING = step(step(PRESENTATION.initial, [DOWN, DOWN]).state, [DOWN, DOWN]).state;

/** The lowest and highest y, rig space, of the bone segments under the drawn slots. */
function drawnSpan(rig: typeof MANNEQUIN, pose: Pose) {
  const { slots } = evaluate(rig, pose);
  const ys = slots
    .filter((slot) => slot.attachment !== null)
    .flatMap(({ bone, transform: { b, ty } }) => {
      const length = rig.bones.find((candidate) => candidate.id === bone)?.length ?? 0;
      return [ty, ty + b * length];
    });
  return { lowest: Math.min(...ys), highest: Math.max(...ys) };
}

describe('placeholder mannequin', () => {
  it.each([
    { name: 'standing', state: PRESENTATION.initial, crouching: false, highest: 175 },
    { name: 'crouching', state: CROUCHING, crouching: true, highest: 105 },
  ])('reaches the ground, its pushbox bottom: $name', ({ state, crouching, highest }) => {
    expect(state.fighters.map((fighter) => fighter.crouching)).toEqual([crouching, crouching]);
    for (const player of [0, 1] as const) {
      const pose = fighterPose(state, player);
      const span = drawnSpan(STAGE.characters[0].rig, pose);
      expect(Math.abs(span.lowest)).toBeLessThanOrEqual(1);
      // Nothing was shifted: the top is still the bare mannequin's, the face's bone.
      expect(span.highest).toBeCloseTo(drawnSpan(MANNEQUIN, pose).highest, 9);
      expect(span.highest).toBeCloseTo(highest, 9);
    }
  });
});
