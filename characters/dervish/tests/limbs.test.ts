// No detached limb: in every frame of every clip each part's pivot sits on its parent's joint:
// the limbs, the hat on his head, both skirt panels at his waist, the wand in his right hand and
// each bone of the ribbon on the end of the one before it.
import { sample } from '@mortal-doctrine/animation';
import { evaluate } from '@mortal-doctrine/rig';
import { describe, expect, it } from 'vitest';
import { DERVISH } from '../src/index';
import { ALL_CLIPS, framesOf, RIG } from './poses';

const REST = new Map(DERVISH.presentation.rig.bones.map((bone) => [bone.id, bone]));
const lengthOf = (id: string) => REST.get(id)?.length ?? 0;
/** `hips` carries the body: the one bone a clip moves. */
const MOVING = ['root', 'hips'];
const JOINTED = RIG.bones.filter(({ id }) => !MOVING.includes(id));
/** The chains: each bone starts where the one before it ends. */
const CHAINS = [
  ['upper-arm-left', 'forearm-left'],
  ['upper-arm-right', 'forearm-right'],
  ['thigh-left', 'shin-left'],
  ['thigh-right', 'shin-right'],
  ['forearm-right', 'streamer-wand'],
  ['streamer-wand', 'streamer-ribbon'],
  ['streamer-ribbon', 'streamer-ribbon-mid'],
  ['streamer-ribbon-mid', 'streamer-ribbon-tip'],
] as const;
/** The 16 parts of the design and the ribbon's two further bones: a slot, a bone and an
 *  attachment of the same id each. */
const PARTS = [
  'head',
  'hat',
  'torso',
  'pelvis',
  'skirt-left',
  'skirt-right',
  'upper-arm-left',
  'upper-arm-right',
  'forearm-left',
  'forearm-right',
  'thigh-left',
  'thigh-right',
  'shin-left',
  'shin-right',
  'streamer-wand',
  'streamer-ribbon',
  'streamer-ribbon-mid',
  'streamer-ribbon-tip',
];

describe('the Dervish limbs', () => {
  it('draws every part of the design on its own bone', () => {
    const slot = (id: string) => RIG.slots.find((candidate) => candidate.id === id);
    // The one other slot: the sash's tails (the whirl count), on the waist, empty by default.
    expect(RIG.slots.map(({ id }) => id).sort()).toEqual([...PARTS, 'sash-tails'].sort());
    expect(slot('sash-tails')).toMatchObject({ bone: 'pelvis', attachment: null });
    for (const id of PARTS) expect(slot(id), id).toMatchObject({ bone: id, attachment: id });
    // The near (left) arm is drawn over the body, the far one and its streamer behind it; the
    // legs are under the skirt.
    const order = (id: string) => slot(id)?.drawOrder ?? Number.NaN;
    expect(order('upper-arm-left')).toBeGreaterThan(order('torso'));
    expect(order('upper-arm-right')).toBeLessThan(order('torso'));
    expect(order('streamer-wand')).toBeLessThan(order('forearm-right'));
    expect(order('thigh-left')).toBeLessThan(order('skirt-right'));
    expect(order('pelvis')).toBeLessThan(order('skirt-right'));
    expect(order('skirt-left')).toBeLessThan(order('torso'));
  });

  it('covers every clip of the clip table', () => {
    // 26 moves, 2 throw sequences, 4 stance stuns, 14 single clips and the 4 neutral clips of
    // the trance.
    expect(ALL_CLIPS).toHaveLength(50);
  });

  it.each(ALL_CLIPS)('keeps every part on its joint: %s', (key, clip) => {
    for (const frame of framesOf(clip)) {
      const at = `${key} ${frame}`;
      const { bones, anchors } = evaluate(RIG, sample(clip, frame));
      const world = (id: string) => bones.find((bone) => bone.id === id)!.transform;
      const anchor = (id: string) => anchors.find((entry) => entry.id === id)!.position;
      /** A point of `id`'s rest-length local space, in rig space. */
      const point = (id: string, x: number, y: number) => {
        const { a, b, c, d, tx, ty } = world(id);
        return { x: a * x + c * y + tx, y: b * x + d * y + ty };
      };
      const expectAt = (
        actual: { x: number; y: number },
        expected: { x: number; y: number },
        what: string,
      ) => {
        expect(actual.x, `${at} ${what} x`).toBeCloseTo(expected.x, 9);
        expect(actual.y, `${at} ${what} y`).toBeCloseTo(expected.y, 9);
      };

      // Each part's pivot is where the rig puts it on its parent: no clip moves a joint.
      for (const { id, parent } of JOINTED) {
        const { x, y } = REST.get(id)!.translation;
        expectAt(point(id, 0, 0), point(parent!, x, y), id);
      }
      for (const [upper, lower] of CHAINS) {
        expectAt(point(lower, 0, 0), point(upper, lengthOf(upper), 0), lower);
      }
      // No clip stretches a limb or the streamer: only the skirt is shortened, in a crouch.
      for (const id of CHAINS.flat()) {
        const { a, b } = world(id);
        expect(Math.hypot(a, b), `${at} ${id} length`).toBeCloseTo(1, 9);
      }
      expectAt(point('streamer-wand', 0, 0), anchor('grip-right'), 'grip-right');
      expectAt(point('hat', lengthOf('hat'), 0), anchor('hat-top'), 'hat-top');
    }
  });
});
