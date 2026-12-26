// The drawn Bishop stands on the ground line (the fighter's origin, the pushbox bottom) in every
// grounded clip, on every frame, and lies on the floor when he is down or knocked out.
import { sample } from '@mortal-doctrine/animation';
import { poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { CLIPS, drawnSpan, framesOf, GROUNDED_CLIPS, LOADED } from './poses';

const { DOWN } = InputBit;
const INITIAL = createInitialState(sessionOptions([LOADED, LOADED]));
const CROUCHING = step(step(INITIAL, [DOWN, DOWN]).state, [DOWN, DOWN]).state;

describe('the Bishop on the ground', () => {
  it('covers the neutral, stun, move, throw and match clips', () => {
    const keys = GROUNDED_CLIPS.map(([key]) => key);
    // 24 grounded moves (27 less the three air moves), 2 throw sequences, 4 stuns, the landing,
    // 3 neutral clips, the 3 of the Old Testament (#663) and 3 match clips.
    expect(keys).toHaveLength(40);
    expect(keys).toEqual(
      expect.arrayContaining(['idle', 'walk', 'crouch', 'landing', 'intro', 'win', 'timeOutLoss']),
    );
    expect(keys).toEqual(
      expect.arrayContaining(['neutral.old.idle', 'neutral.old.walk', 'neutral.old.crouch']),
    );
    // The Old air clip is off the ground, as `air` is.
    expect(keys).not.toContain('neutral.old.air');
  });

  it.each(GROUNDED_CLIPS)('has its lowest drawn point on the ground line: %s', (key, clip) => {
    for (const frame of framesOf(clip)) {
      expect(Math.abs(drawnSpan(sample(clip, frame)).lowest), `${key} ${frame}`).toBeLessThan(1);
    }
  });

  it.each([
    { name: 'standing', state: INITIAL, crouching: false },
    { name: 'crouching', state: CROUCHING, crouching: true },
  ])('reaches the ground in a session, $name', ({ state, crouching }) => {
    expect(state.fighters.map((fighter) => fighter.crouching)).toEqual([crouching, crouching]);
    for (const player of [0, 1] as const) {
      const span = drawnSpan(poseFor(CLIPS, state, player));
      expect(Math.abs(span.lowest)).toBeLessThan(1);
      // The crouch is a pose, not a squashed stand: well below the standing height.
      if (crouching) expect(span.highest).toBeLessThan(200);
      else expect(span.highest).toBeGreaterThan(200);
    }
  });

  it.each(['down', 'ko'] as const)('lies on the floor: %s', (key) => {
    const span = drawnSpan(sample(CLIPS[key]!, 0));
    // On the floor, not under it: the lowest bone is a few units up, the lying body's thickness.
    expect(span.lowest).toBeGreaterThanOrEqual(0);
    expect(span.lowest).toBeLessThan(12);
    // Lying down: far below the standing height.
    expect(span.highest).toBeLessThan(60);
  });

  it('gets up from the floor without sinking into it', () => {
    for (const frame of framesOf(CLIPS.wakeup)) {
      const { lowest } = drawnSpan(sample(CLIPS.wakeup, frame));
      // Between the ground line and the lying body's thickness, as in `down`.
      expect(lowest, `wakeup ${frame}`).toBeGreaterThan(-1);
      expect(lowest, `wakeup ${frame}`).toBeLessThan(12);
    }
    expect(Math.abs(drawnSpan(sample(CLIPS.wakeup, CLIPS.wakeup.duration)).lowest)).toBeLessThan(1);
  });
});
