// The boxes sit where the art strikes: on a move's first active frame the part the design names
// as its striking surface (dervish.md, "Striking surface"; the README's authoring table) is
// inside or touching each hitbox of the first hit, or the throw's box. The costume (hat, skirt,
// jacket) is never a striking part.
import { sample } from '@mortal-doctrine/animation';
import { evaluate } from '@mortal-doctrine/rig';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import { CLIPS, LOADED, RIG } from './poses';

/** A stretch of a bone, as fractions of its length (the hand reaches past the forearm's end). */
type Part = readonly [bone: string, from: number, to: number];
const PALM_LEFT: Part = ['forearm-left', 0.7, 1.2];
const HANDS: readonly Part[] = [PALM_LEFT, ['forearm-right', 0.7, 1.2]];
const FOREARM_LEFT: Part = ['forearm-left', 0, 1.2];
const FOREARM_RIGHT: Part = ['forearm-right', 0, 1.2];
const KNEE_LEFT: Part = ['thigh-left', 0.8, 1.1];
const SHIN_LEFT: Part = ['shin-left', 0, 1];
/** The foot, toe and heel: the end of the shin. */
const FOOT_LEFT: Part = ['shin-left', 0.75, 1.1];
const STREAMER: readonly Part[] = [
  ['streamer-wand', 0, 1],
  ['streamer-ribbon', 0, 1],
  ['streamer-ribbon-mid', 0, 1],
  ['streamer-ribbon-tip', 0, 1.15],
];

/** Each move's striking parts; `null` for the one move without a hitbox. */
const STRIKES_WITH: Record<string, readonly Part[] | null> = {
  palm: [PALM_LEFT],
  'toe-tap': [FOOT_LEFT],
  'air-knee': [KNEE_LEFT],
  'streamer-snap': STREAMER,
  'streamer-skim': STREAMER,
  'air-heel': [FOOT_LEFT],
  'streamer-lash': STREAMER,
  'heel-sweep': [FOOT_LEFT],
  'air-lash': STREAMER,
  throw: HANDS,
  'back-throw': HANDS,
  'guard-cancel': [FOREARM_LEFT],
  'guard-cancel-low': [FOREARM_LEFT],
  spin: [FOREARM_LEFT],
  'trance-spin': [FOREARM_LEFT],
  'low-spin': [FOOT_LEFT],
  // One forearm to each side of him: its two boxes.
  'air-spin': [FOREARM_LEFT, FOREARM_RIGHT],
  reel: [FOREARM_LEFT],
  'trance-reel': [FOREARM_LEFT],
  updraft: [FOREARM_LEFT],
  'over-turn': [FOOT_LEFT],
  'trance-over-turn': [FOOT_LEFT],
  'under-turn': [SHIN_LEFT],
  'trance-under-turn': [SHIN_LEFT],
  'enter-trance': null,
  // Its first hits are the forearms; the heel is its last hit, with no pose of its own (M4.13).
  'grand-finale': [FOREARM_LEFT],
};
const COSTUME = ['hat', 'torso', 'pelvis', 'skirt-left', 'skirt-right', 'head'];

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
type Point = readonly [x: number, y: number];

/** Whether the segment from `a` to `b` is inside or touches `box` (all in world units). */
function touches([ax, ay]: Point, [bx, by]: Point, box: Box): boolean {
  // Liang-Barsky: the stretch of the segment inside the box's four edges.
  let enter = 0;
  let leave = 1;
  const edges: readonly Point[] = [
    [-(bx - ax), ax - box.x],
    [bx - ax, box.x + box.width - ax],
    [-(by - ay), ay - box.y],
    [by - ay, box.y + box.height - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) enter = Math.max(enter, q / p);
    else leave = Math.min(leave, q / p);
  }
  return enter <= leave;
}

describe('the Dervish striking parts', () => {
  const { moves } = LOADED.gameplay.combat;

  it('names a striking part for every move, never the costume', () => {
    expect(Object.keys(STRIKES_WITH).sort()).toEqual(moves.map(({ id }) => id).sort());
    for (const parts of Object.values(STRIKES_WITH)) {
      for (const [bone] of parts ?? []) expect(COSTUME).not.toContain(bone);
    }
    // Exactly the move without a hitbox or a throw strikes with nothing.
    expect(moves.filter((move) => STRIKES_WITH[move.id] === null).map(({ id }) => id)).toEqual(
      moves.filter((move) => move.hitboxes.length === 0 && !move.throw).map(({ id }) => id),
    );
  });

  it.each(moves.flatMap((move) => (STRIKES_WITH[move.id] ? [[move.id, move] as const] : [])))(
    'puts the striking part in or on each box of the first hit: %s',
    (id, move) => {
      const { bones } = evaluate(RIG, sample(CLIPS.moves.get(id)!, move.startup));
      const segments = STRIKES_WITH[id]!.map(([bone, from, to]) => {
        const { a, b, tx, ty } = bones.find((entry) => entry.id === bone)!.transform;
        const length = RIG.bones.find((entry) => entry.id === bone)!.length;
        const at = (t: number): Point => [tx + a * length * t, ty + b * length * t];
        return [bone, at(from), at(to)] as const;
      });
      const first = move.throw ? [move.throw.box] : move.hitboxes[0]!.boxes;
      expect(first.length).toBeGreaterThan(0);
      for (const box of first) {
        const units = {
          x: box.x / SUBUNITS_PER_UNIT,
          y: box.y / SUBUNITS_PER_UNIT,
          width: box.width / SUBUNITS_PER_UNIT,
          height: box.height / SUBUNITS_PER_UNIT,
        };
        const reached = segments.filter(([, from, to]) => touches(from, to, units));
        expect(
          reached.map(([bone]) => bone),
          `${id}: ${JSON.stringify(segments)} against ${JSON.stringify(units)}`,
        ).not.toEqual([]);
      }
    },
  );
});
