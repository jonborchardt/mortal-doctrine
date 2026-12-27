// The Bishop's default hurtboxes against his drawn figure (#645): in each stance's neutral clip
// the box's top is at the head's crown or at most 10 units above it, and the mitre is above the
// box (costume only: it cannot be hit).
import { sample } from '@mortal-doctrine/animation';
import { evaluate } from '@mortal-doctrine/rig';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';
import { CLIPS, RIG } from './poses';

const { hurtboxes } = BISHOP.gameplay.combat;
const OLD = CLIPS.neutral!.values['old']!;

/** The y of the far end of a slot's bone, rig space (units). */
function boneEnd(slots: ReturnType<typeof evaluate>['slots'], id: string): number {
  const { bone, transform } = slots.find((slot) => slot.id === id)!;
  const length = RIG.bones.find((candidate) => candidate.id === bone)!.length;
  return transform.ty + transform.b * length;
}

describe("the Bishop's default hurtboxes", () => {
  it('has exactly one box per stance, with the recorded values', () => {
    expect(hurtboxes).toEqual({
      standing: [{ x: -2000, y: 0, width: 4000, height: 17_500 }],
      crouching: [{ x: -2000, y: 0, width: 4000, height: 12_000 }],
      airborne: [{ x: -1200, y: 2000, width: 2400, height: 14_000 }],
    });
  });

  it.each([
    { key: 'idle', clip: CLIPS.idle, stance: 'standing' },
    { key: 'crouch', clip: CLIPS.crouch, stance: 'crouching' },
    { key: 'air', clip: CLIPS.air, stance: 'airborne' },
    { key: 'neutral.old.idle', clip: OLD.idle, stance: 'standing' },
    { key: 'neutral.old.crouch', clip: OLD.crouch, stance: 'crouching' },
    { key: 'neutral.old.air', clip: OLD.air, stance: 'airborne' },
  ] as const)('ends at the crown, under the mitre: $key', ({ clip, stance }) => {
    const { slots } = evaluate(RIG, sample(clip, 0));
    const crown = boneEnd(slots, 'head');
    const tip = boneEnd(slots, 'mitre');
    const tops = hurtboxes[stance].map(({ y, height }) => (y + height) / SUBUNITS_PER_UNIT);
    expect(tops).toHaveLength(1);
    const top = tops[0]!;
    expect(top, `crown ${crown}`).toBeGreaterThanOrEqual(crown);
    expect(top, `crown ${crown}`).toBeLessThanOrEqual(crown + 10);
    expect(tip, `mitre tip ${tip}`).toBeGreaterThan(top);
  });
});
