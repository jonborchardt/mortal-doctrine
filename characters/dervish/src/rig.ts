// The Dervish's rig: a side view facing right (+x), y-up, in world units; angles in degrees. His
// left side is the near one: the left arm and leg are drawn in front of the body, the right ones
// (and the streamer in his right hand) behind it. Parts: docs/characters/dervish.md, "Art notes".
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
  head: 28,
  hat: 40,
  upperArm: 32,
  forearm: 30,
  thigh: 44,
  shin: 44,
  pelvis: 50,
  skirt: 62,
  wand: 24,
  ribbon: 18,
} as const;

/** The streamer, hand to tip: the wand and the ribbon's chain of three bones. */
export const STREAMER = [
  'streamer-wand',
  'streamer-ribbon',
  'streamer-ribbon-mid',
  'streamer-ribbon-tip',
] as const;

/**
 * One slot per bone that is drawn, back to front. A slot's id is its bone's and its default
 * attachment's (the one other slot is `WHIRL_SLOT`). The skirt's panels are named as the design names them: `skirt-left` is the one
 * that swings to his front, `skirt-right` the one that swings behind him.
 */
export const SLOT_ORDER: readonly string[] = [
  'streamer-ribbon-tip',
  'streamer-ribbon-mid',
  'streamer-ribbon',
  'streamer-wand',
  'upper-arm-right',
  'forearm-right',
  'thigh-right',
  'shin-right',
  'thigh-left',
  'shin-left',
  'pelvis',
  'skirt-right',
  'skirt-left',
  'torso',
  'head',
  'hat',
  'upper-arm-left',
  'forearm-left',
];

/**
 * The slot of the sash's tails, on the `pelvis` bone: empty by default, it shows one, two or three
 * tails (`WHIRL_TAILS`) for 1, 2 or 3 whirl (`clips.ts`, `stateAttachment`). No clip keys it.
 */
export const WHIRL_SLOT = 'sash-tails';
/** The attachments of `WHIRL_SLOT` by whirl count; nothing is drawn at 0. */
export const WHIRL_TAILS = { 1: 'sash-tails-1', 2: 'sash-tails-2', 3: 'sash-tails-3' } as const;

/** Every slot, back to front: `SLOT_ORDER` with the sash's tails over the skirt's front panel. */
export const DRAW_ORDER: readonly string[] = SLOT_ORDER.flatMap((slot) =>
  slot === 'skirt-left' ? [slot, WHIRL_SLOT] : [slot],
);

const L = LENGTHS;

/**
 * The Dervish at rest, origin on the ground between the feet: legs and arms straight down. `hips`
 * points up, so for the bones above it local +x is world up and local +y is world back (-x).
 *
 * Rest world positions: hips (0, 88); shoulders (±2, 134); neck (0, 140); brow (0, 162); hat top
 * (0, 202); hands (±2, 72); feet (4, 0) and (-4, 0); skirt hem y 32.
 *
 * A sprite starts at its bone's pivot and runs along +x, so every part hangs from a joint: the
 * skirt's panels and the waist (`pelvis`) from 6 above the hip pivot, under the jacket's sash;
 * the wand from the right hand; each ribbon bone from the end of the one before it.
 */
export const RIG: RigData = {
  schemaVersion: 1,
  id: 'dervish',
  bones: [
    bone('root', undefined, 0, 0, 0, 0),
    bone('hips', 'root', 0, 88, 90, 0),
    bone('torso', 'hips', 0, 0, 0, L.spine),
    bone('head', 'torso', 52, 0, 0, L.head),
    bone('hat', 'head', 22, 0, 0, L.hat),
    bone('upper-arm-left', 'torso', 46, -2, 180, L.upperArm),
    bone('forearm-left', 'upper-arm-left', L.upperArm, 0, 0, L.forearm),
    bone('upper-arm-right', 'torso', 46, 2, 180, L.upperArm),
    bone('forearm-right', 'upper-arm-right', L.upperArm, 0, 0, L.forearm),
    bone('streamer-wand', 'forearm-right', L.forearm, 0, 0, L.wand),
    bone('streamer-ribbon', 'streamer-wand', L.wand, 0, 0, L.ribbon),
    bone('streamer-ribbon-mid', 'streamer-ribbon', L.ribbon, 0, 0, L.ribbon),
    bone('streamer-ribbon-tip', 'streamer-ribbon-mid', L.ribbon, 0, 0, L.ribbon),
    bone('thigh-left', 'hips', 0, -4, 180, L.thigh),
    bone('shin-left', 'thigh-left', L.thigh, 0, 0, L.shin),
    bone('thigh-right', 'hips', 0, 4, 180, L.thigh),
    bone('shin-right', 'thigh-right', L.thigh, 0, 0, L.shin),
    bone('pelvis', 'hips', 6, 0, 180, L.pelvis),
    bone('skirt-left', 'hips', 6, -2, 186, L.skirt),
    bone('skirt-right', 'hips', 6, 2, 174, L.skirt),
  ],
  slots: DRAW_ORDER.map((id, drawOrder) =>
    id === WHIRL_SLOT
      ? { id, bone: 'pelvis', drawOrder }
      : { id, bone: id, drawOrder, attachment: id },
  ),
  attachments: [
    ...SLOT_ORDER.map((id) => ({ id, slot: id })),
    // The face of the trance: eyes shut, smiling.
    { id: 'head-trance', slot: 'head' },
    ...Object.values(WHIRL_TAILS).map((id) => ({ id, slot: WHIRL_SLOT })),
  ],
  anchors: [
    { id: 'root', bone: 'root', position: { x: 0, y: 0 } },
    { id: 'hat-top', bone: 'hat', position: { x: L.hat, y: 0 } },
    { id: 'grip-right', bone: 'streamer-wand', position: { x: 0, y: 0 } },
    { id: 'ribbon-end', bone: 'streamer-ribbon-tip', position: { x: L.ribbon, y: 0 } },
  ],
};
