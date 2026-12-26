// Shared by the Dervish's pose tests: the loaded character, its clips by clip table key, and the
// span of what a pose draws.
import type { Clip } from '@mortal-doctrine/animation';
import { loadCharacter } from '@mortal-doctrine/match-view';
import { evaluate, type Pose } from '@mortal-doctrine/rig';
import { DERVISH } from '../src/index';

export const LOADED = loadCharacter(DERVISH);
export const { rig: RIG, clips: CLIPS } = LOADED;

const { moves } = DERVISH.gameplay.combat;
const stanceOf = (id: string) => moves.find((move) => move.id === id)?.stance;

/** Every clip of the clip table, by its table key (`moves.palm`, `hitstun.standing`, `idle`). */
export const ALL_CLIPS: readonly (readonly [key: string, clip: Clip])[] = [
  ...[...CLIPS.moves].map(([id, clip]) => [`moves.${id}`, clip] as const),
  ...[...CLIPS.throws].map(([id, clip]) => [`throws.${id}`, clip] as const),
  ['hitstun.standing', CLIPS.hitstun.standing],
  ['hitstun.crouching', CLIPS.hitstun.crouching],
  ['blockstun.standing', CLIPS.blockstun.standing],
  ['blockstun.crouching', CLIPS.blockstun.crouching],
  ...(
    [
      'airStun',
      'landing',
      'falling',
      'down',
      'wakeup',
      'thrown',
      'idle',
      'walk',
      'crouch',
      'air',
      'intro',
      'win',
      'timeOutLoss',
      'ko',
    ] as const
  ).map((key) => [key, CLIPS[key]!] as const),
  // The neutral clips of each listed trance value: `neutral.on.idle`.
  ...Object.entries(CLIPS.neutral?.values ?? {}).flatMap(([value, clips]) =>
    Object.entries(clips).map(([key, clip]) => [`neutral.${value}.${key}`, clip] as const),
  ),
];

/** The clips shown off the ground or on the way up from the floor: not held to the ground line. */
const OFF_THE_GROUND = [
  'airStun',
  'falling',
  'thrown',
  'air',
  'neutral.on.air',
  'down',
  'ko',
  'wakeup',
];
/** The clips of a fighter standing or crouching on the ground: neutral, stuns, grounded moves,
 *  throw sequences and match clips. */
export const GROUNDED_CLIPS = ALL_CLIPS.filter(([key]) => {
  const [table, id] = key.split('.');
  if (table === 'moves' && id !== undefined) return stanceOf(id) !== 'airborne';
  return !OFF_THE_GROUND.includes(key);
});

/** The longest run of consecutive frames in `from` to `to` (exclusive) that `shown` draws the same. */
export function longestRun(shown: (frame: number) => string, from: number, to: number): number {
  let longest = 1;
  let run = 1;
  for (let frame = from + 1; frame < to; frame++) {
    run = shown(frame) === shown(frame - 1) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

/** The frames a clip can be sampled on: 0 to its duration. */
export const framesOf = (clip: Clip) =>
  Array.from({ length: clip.duration + 1 }, (_, frame) => frame);

/**
 * The lowest and highest y and the leftmost and rightmost x, rig space, of the bone segments
 * under the drawn slots (a slot with an attachment), and the ids of those slots.
 */
export function drawnSpan(pose: Pose) {
  const drawn = evaluate(RIG, pose).slots.filter((slot) => slot.attachment !== null);
  const ends = drawn.map(({ bone, transform: { a, b, tx, ty } }) => {
    const length = RIG.bones.find((candidate) => candidate.id === bone)?.length ?? 0;
    return { xs: [tx, tx + a * length], ys: [ty, ty + b * length] };
  });
  const xs = ends.flatMap(({ xs }) => xs);
  const ys = ends.flatMap(({ ys }) => ys);
  return {
    lowest: Math.min(...ys),
    highest: Math.max(...ys),
    left: Math.min(...xs),
    right: Math.max(...xs),
    slots: drawn.map(({ id }) => id),
  };
}
