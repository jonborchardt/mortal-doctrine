// The mannequin's rig. A front view, y-up, in world units; angles in degrees, every one a
// multiple of 45, so world positions can be computed by hand.
import type { RigData } from '@mortal-doctrine/rig';

type BoneData = RigData['bones'][number];

function bone(
  id: string,
  parent: string | undefined,
  x: number,
  y: number,
  rotation: number,
  length: number,
): BoneData {
  return { id, parent, translation: { x, y }, rotation, scale: { x: 1, y: 1 }, length };
}

/**
 * The limbs that are drawn, back to front: one slot each, behind the body. `pelvis` is the hip
 * joint cover, whose part hides the thighs' tops as they turn (a sprite starts at its bone's
 * pivot, so the `hips` part cannot reach below it).
 */
const LIMB_BONES = [
  'upper-arm-left',
  'forearm-left',
  'upper-arm-right',
  'forearm-right',
  'thigh-left',
  'thigh-right',
  'shin-left',
  'shin-right',
  'pelvis',
  'hips',
];

/**
 * The mannequin in a T-pose, origin on the ground between the feet. `hips` points up, so for the
 * bones above it local +x is world up and local +y is world left. The figure stands on its origin
 * and holds the staff at the end of its right arm.
 *
 * Rest world positions: crown (0, 175); shoulders (-10, 146) and (10, 146); hands start at
 * (-68, 146) and (68, 146); `grip-right` (73, 146); feet (-8, 0) and (8, 0).
 */
export const RIG: RigData = {
  schemaVersion: 1,
  id: 'mannequin',
  bones: [
    bone('root', undefined, 0, 0, 0, 0),
    bone('hips', 'root', 0, 90, 90, 20),
    bone('spine', 'hips', 20, 0, 0, 40),
    bone('head', 'spine', 40, 0, 0, 25),
    bone('upper-arm-left', 'spine', 36, 10, 90, 30),
    bone('forearm-left', 'upper-arm-left', 30, 0, 0, 28),
    bone('hand-left', 'forearm-left', 28, 0, 0, 10),
    bone('upper-arm-right', 'spine', 36, -10, -90, 30),
    bone('forearm-right', 'upper-arm-right', 30, 0, 0, 28),
    bone('hand-right', 'forearm-right', 28, 0, 0, 10),
    bone('thigh-left', 'hips', 0, 8, 180, 45),
    bone('shin-left', 'thigh-left', 45, 0, 0, 45),
    bone('thigh-right', 'hips', 0, -8, 180, 45),
    bone('shin-right', 'thigh-right', 45, 0, 0, 45),
    // Points down from the hip pivot.
    bone('pelvis', 'hips', 0, 0, 180, 8),
  ],
  slots: [
    { id: 'body', bone: 'spine', drawOrder: 0, attachment: 'body-plain' },
    { id: 'face', bone: 'head', drawOrder: 1, attachment: 'face-neutral' },
    { id: 'held-right', bone: 'hand-right', drawOrder: 2 },
    ...LIMB_BONES.map((id, index) => ({
      id,
      bone: id,
      drawOrder: index - LIMB_BONES.length,
      attachment: `${id}-plain`,
    })),
  ],
  attachments: [
    { id: 'body-plain', slot: 'body' },
    { id: 'body-robe', slot: 'body' },
    { id: 'face-neutral', slot: 'face' },
    { id: 'face-angry', slot: 'face' },
    { id: 'staff', slot: 'held-right' },
    ...LIMB_BONES.map((slot) => ({ id: `${slot}-plain`, slot })),
  ],
  anchors: [
    { id: 'root', bone: 'root', position: { x: 0, y: 0 } },
    { id: 'crown', bone: 'head', position: { x: 25, y: 0 } },
    { id: 'grip-right', bone: 'hand-right', position: { x: 5, y: 0 } },
  ],
};
