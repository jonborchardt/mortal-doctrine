// Ticket 0304: the placeholder match's mannequin draws its arms and legs, so the staff in the
// right hand is held at the end of a drawn right arm in every move pose.
import { loadClip, sample } from '@mortal-doctrine/animation';
import { MOVE_CLIPS } from '@mortal-doctrine/animation/testing';
import { evaluate } from '@mortal-doctrine/rig';
import { describe, expect, it } from 'vitest';
import { STAGE } from '../src/testing';

const ARM_AND_LEG_BONES = [
  'upper-arm-left',
  'forearm-left',
  'upper-arm-right',
  'forearm-right',
  'thigh-left',
  'shin-left',
  'thigh-right',
  'shin-right',
];
// Forearm length: hand-right sits 28 along forearm-right in the rig testing fixture.
const FOREARM_LENGTH = 28;

describe('placeholder mannequin limbs', () => {
  it('draws a slot on every limb bone, behind the body, face and staff', () => {
    expect(STAGE.characters[0].rig.id).toBe('mannequin');
    const slot = (bone: string) =>
      STAGE.characters[0].rig.slots.find((candidate) => candidate.bone === bone);
    expect(slot('spine')).toMatchObject({ id: 'body', drawOrder: 0, attachment: 'body-plain' });
    expect(slot('head')).toMatchObject({ id: 'face', drawOrder: 1, attachment: 'face-neutral' });
    expect(slot('hand-right')).toMatchObject({ id: 'held-right', drawOrder: 2 });
    for (const bone of ARM_AND_LEG_BONES) {
      expect(slot(bone)?.attachment, bone).toEqual(expect.any(String));
      expect(slot(bone)?.drawOrder, bone).toBeLessThan(0);
    }
  });

  it.each(Object.entries(MOVE_CLIPS))(
    'ends the right arm where the staff begins: %s',
    (id, data) => {
      const clip = loadClip(data);
      for (let frame = 0; frame <= clip.duration; frame += 1) {
        const { slots } = evaluate(STAGE.characters[0].rig, sample(clip, frame));
        const forearm = slots.find((slot) => slot.id === 'forearm-right')!.transform;
        const held = slots.find((slot) => slot.id === 'held-right')!.transform;
        expect(forearm.tx + forearm.a * FOREARM_LENGTH, `${id} ${frame}`).toBeCloseTo(held.tx, 9);
        expect(forearm.ty + forearm.b * FOREARM_LENGTH, `${id} ${frame}`).toBeCloseTo(held.ty, 9);
      }
    },
  );
});
