// No detached limb: in every frame of every clip each part's pivot sits on its parent's joint,
// and the two props sit where he holds or carries them (the pole in the left hand or the crook
// of the right arm, the box in the right hand or at the belt).
import { sample } from '@mortal-doctrine/animation';
import { evaluate } from '@mortal-doctrine/rig';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';
import { ALL_CLIPS, framesOf, RIG } from './poses';

const REST = new Map(BISHOP.presentation.rig.bones.map((bone) => [bone.id, bone]));
const lengthOf = (id: string) => REST.get(id)?.length ?? 0;
/** `hips` carries the body; `pole-held` slides through the hand (checked on its own below). */
const MOVING = ['root', 'hips', 'pole-held'];
const JOINTED = RIG.bones.filter(({ id }) => !MOVING.includes(id));
/** The two-bone limbs: the lower part starts where the upper part ends. */
const LIMBS = [
  ['upper-arm-left', 'forearm-left'],
  ['upper-arm-right', 'forearm-right'],
  ['thigh-left', 'shin-left'],
  ['thigh-right', 'shin-right'],
] as const;

describe('the Bishop limbs', () => {
  it('draws every part of the design on its own bone', () => {
    const slot = (id: string) => RIG.slots.find((candidate) => candidate.id === id);
    for (const id of [
      'head',
      'mitre',
      'torso',
      'pelvis',
      'cope-tail',
      'upper-arm-left',
      'upper-arm-right',
      'forearm-left',
      'forearm-right',
      'thigh-left',
      'thigh-right',
      'shin-left',
      'shin-right',
    ]) {
      expect(slot(id), id).toMatchObject({ bone: id, attachment: id });
    }
    expect(slot('pole-crook')?.attachment).toBe('appeal-pole-crook');
    expect(slot('box-belt')?.attachment).toBe('collection-box-belt');
    // The near (left) arm is drawn over the body, the far one behind it.
    const order = (id: string) => slot(id)?.drawOrder ?? Number.NaN;
    expect(order('upper-arm-left')).toBeGreaterThan(order('torso'));
    expect(order('upper-arm-right')).toBeLessThan(order('torso'));
    expect(order('thigh-left')).toBeLessThan(order('pelvis'));
  });

  it('covers every clip of the clip table', () => {
    // 27 moves, 2 throw sequences, 4 stance stuns, 14 single clips and the 4 neutral clips of
    // the Old Testament (#663).
    expect(ALL_CLIPS).toHaveLength(51);
    expect(ALL_CLIPS.map(([key]) => key)).toEqual(
      expect.arrayContaining(['idle', 'walk', 'crouch', 'air'].map((key) => `neutral.old.${key}`)),
    );
  });

  it.each(ALL_CLIPS)('keeps every part on its joint and the props in place: %s', (key, clip) => {
    for (const frame of framesOf(clip)) {
      const at = `${key} ${frame}`;
      const { bones, slots, anchors } = evaluate(RIG, sample(clip, frame));
      const world = (id: string) => bones.find((bone) => bone.id === id)!.transform;
      const anchor = (id: string) => anchors.find((entry) => entry.id === id)!.position;
      const shown = (id: string) => slots.find((slot) => slot.id === id)!.attachment !== null;
      /** A point of `id`'s local space, in rig space. */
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
      for (const [upper, lower] of LIMBS) {
        expectAt(point(lower, 0, 0), point(upper, lengthOf(upper), 0), lower);
      }

      // The pole: in the left hand or in the crook of the right arm, never both or neither.
      expect(shown('pole-held'), `${at} pole`).toBe(!shown('pole-crook'));
      const pole = shown('pole-held') ? 'pole-held' : 'pole-crook';
      const grip = anchor(shown('pole-held') ? 'grip-left' : 'crook-right');
      const { a, b, tx, ty } = world(pole);
      // Where the grip is along the pole, and how far off its axis.
      const along = (grip.x - tx) * a + (grip.y - ty) * b;
      const off = (grip.x - tx) * b - (grip.y - ty) * a;
      expect(Math.abs(off), `${at} ${pole} off its grip`).toBeLessThan(1e-9);
      expect(along, `${at} ${pole}`).toBeGreaterThan(0);
      expect(along, `${at} ${pole}`).toBeLessThan(lengthOf(pole));

      // The box: on its chain in the right hand or at the belt, never both or neither.
      expect(shown('box-held'), `${at} box`).toBe(!shown('box-belt'));
      expectAt(
        point('box-held', 0, 0),
        point('forearm-right', lengthOf('forearm-right'), 0),
        'box',
      );
      expectAt(point('box-held', 0, 0), anchor('grip-right'), 'grip-right');
      expectAt(point('box-belt', 0, 0), anchor('belt'), 'belt');
    }
  });
});
