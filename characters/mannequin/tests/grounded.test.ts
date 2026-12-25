// Ticket 0302: the drawn mannequin reaches down to the fighter's origin, the
// pushbox bottom, instead of floating 110 world units above it on its spine. Ticket 0580: the
// KO pose (the `ko` match clip) lies on the floor, as `down` does.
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

const { DOWN, RIGHT, A1 } = InputBit;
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

  it('lies on the floor in its KO pose after a knockout, as in down', () => {
    // Player 1 walks in and lights (30 damage) a 30-health player 2: a KO under match rules.
    const rules = { roundsToWin: 2, introFrames: 5, roundEndFrames: 60 };
    const options = sessionOptions([LOADED, LOADED]);
    let state = createInitialState({
      ...options,
      combat: [options.combat[0], { ...options.combat[1], maxHealth: 30 }],
      match: rules,
    });
    for (let tick = 0; tick < 300 && !state.combat[1].ko; tick++) {
      const near = state.fighters[1].x - state.fighters[0].x <= 9000;
      state = step(state, [near ? (state.frame % 20 === 0 ? A1 : 0) : RIGHT, 0]).state;
    }
    expect(state.combat[1].ko).toBe(true);
    // Stepped until player 2 is down and still, inside round-end.
    for (let tick = 0; tick < 30; tick++) state = step(state, [0, 0]).state;
    expect(state.match).toMatchObject({ phase: 'round-end', roundWinner: 0 });
    const { action } = state.combat[1];
    expect(action.kind === 'stun' && action.stun).toBe('down');
    const ko = drawnSpan(LOADED.rig, fighterPose(state, 1));
    const down = drawnSpan(LOADED.rig, poseFor(LOADED.clips, { ...state, match: undefined }, 1));
    // On the floor, not under it: the lowest drawn bone is the down pose's, a few units up (the
    // lying body's own thickness).
    expect(ko.lowest).toBeCloseTo(down.lowest, 9);
    expect(ko.lowest).toBeGreaterThanOrEqual(0);
    expect(ko.lowest).toBeLessThan(5);
    // Lying down: far below the standing pose's top.
    expect(ko.highest).toBeLessThan(60);
  });
});
