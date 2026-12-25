// The Bishop's rig: a side view facing right (+x), y-up, in world units; angles in degrees. His
// left side is the near one: the left arm and leg are drawn in front of the body, the right ones
// behind it. Parts: docs/characters/bishop.md, "Art notes".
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

/** Limb lengths, shared with the clips' pose maths (`clips.ts`) and the tests. */
export const LENGTHS = {
  spine: 56,
  head: 30,
  mitre: 44,
  upperArm: 34,
  forearm: 32,
  thigh: 44,
  shin: 44,
  pelvis: 80,
  pole: 180,
  box: 60,
  beltBox: 26,
  copeTail: 78,
} as const;

/**
 * One slot per part, back to front. A slot's id is its bone's, and its default attachment has
 * the same id unless named here. The two props have two slots each, one shown at a time:
 * the appeal pole in the crook of the right arm (`pole-crook`) or in the left hand
 * (`pole-held`), the collection box at the belt (`box-belt`) or on its chain in the right hand
 * (`box-held`). Which one is pose data (`clips.ts`).
 */
const SLOTS: readonly (readonly [slot: string, attachment: string | undefined])[] = [
  ['cope-tail', 'cope-tail'],
  ['pole-crook', 'appeal-pole-crook'],
  ['box-held', undefined],
  ['upper-arm-right', 'upper-arm-right'],
  ['forearm-right', 'forearm-right'],
  ['thigh-right', 'thigh-right'],
  ['shin-right', 'shin-right'],
  ['thigh-left', 'thigh-left'],
  ['shin-left', 'shin-left'],
  ['pelvis', 'pelvis'],
  ['torso', 'torso'],
  ['box-belt', 'collection-box-belt'],
  ['head', 'head'],
  ['mitre', 'mitre'],
  ['pole-held', undefined],
  ['upper-arm-left', 'upper-arm-left'],
  ['forearm-left', 'forearm-left'],
];

/** The slot ids in their default draw order, back to front. */
export const SLOT_ORDER: readonly string[] = SLOTS.map(([slot]) => slot);

const L = LENGTHS;

/**
 * The Bishop at rest, origin on the ground between the feet: legs and arms straight down. `hips`
 * points up, so for the bones above it local +x is world up and local +y is world back (-x).
 *
 * Rest world positions: hips (0, 88); shoulders (±2, 134); neck (0, 140); crown (0, 170);
 * mitre tip (0, 208); hands (±2, 68); feet (5, 0) and (-5, 0); skirt hem y 20.
 *
 * A sprite starts at its bone's pivot and runs along +x, so every part hangs from a joint: the
 * skirt (`pelvis`) from 12 above the hip pivot, under the torso, so a leaning torso opens no gap;
 * each pole from a bone that slides it through the hand or the elbow (`pole-held`,
 * `pole-crook`); the held box from the right hand.
 */
export const RIG: RigData = {
  schemaVersion: 1,
  id: 'bishop',
  bones: [
    bone('root', undefined, 0, 0, 0, 0),
    bone('hips', 'root', 0, 88, 90, 0),
    bone('torso', 'hips', 0, 0, 0, L.spine),
    bone('head', 'torso', 52, 0, 0, L.head),
    bone('mitre', 'head', 24, 0, 0, L.mitre),
    bone('cope-tail', 'torso', 50, 10, 180, L.copeTail),
    bone('upper-arm-left', 'torso', 46, -2, 180, L.upperArm),
    bone('forearm-left', 'upper-arm-left', L.upperArm, 0, 0, L.forearm),
    bone('hand-left', 'forearm-left', L.forearm, 0, 0, 0),
    // The held pole, butt first: the hand is 60 along it at rest; a clip slides it.
    bone('pole-held', 'hand-left', -60, 0, 0, L.pole),
    bone('upper-arm-right', 'torso', 46, 2, 180, L.upperArm),
    bone('forearm-right', 'upper-arm-right', L.upperArm, 0, 0, L.forearm),
    // The held box: its chain starts in the right hand.
    bone('box-held', 'forearm-right', L.forearm, 0, 0, L.box),
    // The right elbow, turned so the carried pole stays near upright whatever the arm does.
    bone('crook-right', 'upper-arm-right', L.upperArm, 0, 180, 0),
    bone('pole-crook', 'crook-right', -56, 0, 0, L.pole),
    bone('thigh-left', 'hips', 0, -5, 180, L.thigh),
    bone('shin-left', 'thigh-left', L.thigh, 0, 0, L.shin),
    bone('thigh-right', 'hips', 0, 5, 180, L.thigh),
    bone('shin-right', 'thigh-right', L.thigh, 0, 0, L.shin),
    bone('pelvis', 'hips', 12, 0, 180, L.pelvis),
    bone('box-belt', 'hips', 4, -13, 180, L.beltBox),
  ],
  slots: SLOTS.map(([id, attachment], drawOrder) => ({
    id,
    bone: id,
    drawOrder,
    ...(attachment !== undefined && { attachment }),
  })),
  attachments: [
    ...SLOTS.flatMap(([slot, id]) => (id === undefined ? [] : [{ id, slot }])),
    { id: 'appeal-pole', slot: 'pole-held' },
    { id: 'collection-box', slot: 'box-held' },
    // The stern face of the Old Testament.
    { id: 'head-stern', slot: 'head' },
    // The skirt bunched up over the knees, for a crouch.
    { id: 'pelvis-crouch', slot: 'pelvis' },
  ],
  anchors: [
    { id: 'root', bone: 'root', position: { x: 0, y: 0 } },
    { id: 'mitre-tip', bone: 'mitre', position: { x: L.mitre, y: 0 } },
    { id: 'grip-left', bone: 'hand-left', position: { x: 0, y: 0 } },
    { id: 'grip-right', bone: 'box-held', position: { x: 0, y: 0 } },
    { id: 'crook-right', bone: 'crook-right', position: { x: 0, y: 0 } },
    { id: 'belt', bone: 'box-belt', position: { x: 0, y: 0 } },
  ],
};
