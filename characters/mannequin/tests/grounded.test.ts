// Ticket 0302: the drawn mannequin reaches down to the fighter's origin, the
// pushbox bottom, instead of floating 110 world units above it on its spine.
import { loadCharacter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { evaluate, loadRig, type Pose } from '@mortal-doctrine/rig';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { MANNEQUIN as DEFINITION } from '../src/index';

const LOADED = loadCharacter(DEFINITION);
const INITIAL = createInitialState(sessionOptions([LOADED, LOADED]));
const fighterPose = (state: SimulationState, player: 0 | 1) => poseFor(LOADED.clips, state, player);

const { DOWN } = InputBit;
// The engine's reference skeleton, without the drawn limbs.
const MANNEQUIN = loadRig(MANNEQUIN_RIG);
const CROUCHING = step(step(INITIAL, [DOWN, DOWN]).state, [DOWN, DOWN]).state;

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

describe('mannequin', () => {
  it.each([
    { name: 'standing', state: INITIAL, crouching: false, highest: 175 },
    { name: 'crouching', state: CROUCHING, crouching: true, highest: 105 },
  ])('reaches the ground, its pushbox bottom: $name', ({ state, crouching, highest }) => {
    expect(state.fighters.map((fighter) => fighter.crouching)).toEqual([crouching, crouching]);
    for (const player of [0, 1] as const) {
      const pose = fighterPose(state, player);
      const span = drawnSpan(LOADED.rig, pose);
      expect(Math.abs(span.lowest)).toBeLessThanOrEqual(1);
      // Nothing was shifted: the top is still the bare mannequin's, the face's bone.
      expect(span.highest).toBeCloseTo(drawnSpan(MANNEQUIN, pose).highest, 9);
      expect(span.highest).toBeCloseTo(highest, 9);
    }
  });
});
